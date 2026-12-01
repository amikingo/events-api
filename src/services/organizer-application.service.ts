import type { Transaction } from "sequelize";
import { centralAuthClient } from "../clients/central-auth.client.js";
import {
  AlreadyStaffError,
  ApplicationPendingError,
  ApplicationReviewedError,
  NotFoundError,
  UnsupportedFileTypeError,
  ValidationAppError,
} from "../errors/app-errors.js";
import { organizerApplicationMapper } from "../mappers/organizer-application.mapper.js";
import type { OrganizerApplicationRow } from "../models/organizer-application.js";
import { messageOutboxRepository } from "../repositories/message-outbox.repository.js";
import { organizerApplicationRepository } from "../repositories/organizer-application.repository.js";
import { organizerDocumentRepository } from "../repositories/organizer-document.repository.js";
import { userRoleRepository } from "../repositories/user-role.repository.js";
import { detectDocumentType } from "../utils/document-type.js";
import { buildPagination } from "../utils/pagination.js";
import { normalizeEthiopianMobile } from "../utils/mobile.js";
import type {
  OrganizerApplicationApproveInput,
  OrganizerApplicationListQuery,
  OrganizerApplicationRejectInput,
  OrganizerApplicationSubmitInput,
} from "../validators/organizer-application.js";
import type { IdentityProfile } from "./auth-token.service.js";
import { ensureFound, runTransaction } from "./helpers.js";
import { organizationService } from "./organization.service.js";

/**
 * Organizer onboarding. A person with a Cheche account applies; platform staff approve (which creates the
 * organization and makes the applicant its Owner) or reject with a reason. Every write locks the person first, the
 * same lock every staff assignment takes, so nobody can be approved twice or become staff elsewhere in between.
 */
export type Applicant = { userId: string; profile: IdentityProfile };

const NOT_FOUND = "Application not found";

async function getMine(userId: string) {
  const row = await organizerApplicationRepository.findLatestByUser(userId);
  return row ? organizerApplicationMapper.toApplicant(row) : null;
}

/** The name and mobile come from the Cheche account, never from the request. Looked up before the transaction. */
async function identityOf(applicant: Applicant): Promise<{ mobile: string; full_name: string }> {
  let { mobile, firstname, middlename, lastname } = applicant.profile;
  if (!mobile || !firstname) {
    const account = (await centralAuthClient.getUsersByIds([applicant.userId]))[0];
    mobile ||= account?.mobile ?? null;
    firstname ||= account?.firstname ?? null;
    middlename ||= account?.middlename ?? null;
    lastname ||= account?.lastname ?? null;
  }
  const fullName = [firstname, middlename, lastname].filter(Boolean).join(" ").trim();
  if (!mobile || !fullName) throw new ValidationAppError("Your Cheche account needs a name and a mobile number before you can apply");
  return { mobile: normalizeEthiopianMobile(mobile) ?? mobile, full_name: fullName.slice(0, 255) };
}

/** Takes the person's lock, then refuses staff and anyone whose application is already waiting. */
async function lockApplicant(userId: string, transaction: Transaction): Promise<void> {
  await userRoleRepository.lockAssignmentsOfUser(userId, { transaction });
  if ((await userRoleRepository.listAllByUser(userId, { transaction })).length > 0) throw new AlreadyStaffError();
  const latest = await organizerApplicationRepository.findLatestByUser(userId, { transaction });
  if (latest?.status === "PENDING") throw new ApplicationPendingError();
}

/**
 * Keeps the business licence until the application is sent (`document_id`); uploading again replaces it. Checked by
 * its contents, never by its name.
 */
async function uploadDocument(userId: string, upload: { bytes: Buffer; originalName: string | null }) {
  const type = detectDocumentType(upload.bytes);
  if (!type) throw new UnsupportedFileTypeError("Upload a PDF, JPEG or PNG file");
  return runTransaction(async (transaction) => {
    await lockApplicant(userId, transaction);
    const file = await organizerDocumentRepository.replaceUnattached(
      {
        user_id: userId,
        file_name: upload.originalName?.trim().slice(0, 255) || "document",
        content_type: type.contentType,
        size_bytes: upload.bytes.length,
        content: upload.bytes,
      },
      { transaction },
    );
    return { id: file.id, ...organizerApplicationMapper.toDocument(file) };
  });
}

async function submit(applicant: Applicant, input: OrganizerApplicationSubmitInput) {
  const identity = await identityOf(applicant);
  return runTransaction(async (transaction) => {
    await lockApplicant(applicant.userId, transaction);

    const row = await organizerApplicationRepository.create(
      {
        user_id: applicant.userId,
        ...identity,
        email: input.email ?? null,
        organization_name: input.organization_name,
        organizer_type: input.organizer_type,
        description: input.description ?? null,
        social_links: input.social_links ?? {},
        trade_license_number: input.trade_license_number ?? null,
        tin: input.tin ?? null,
        city: input.city,
        address: input.address ?? null,
        contact_role: input.contact_role ?? null,
        events_run: input.events_run,
        typical_attendance: input.typical_attendance,
        experience: input.experience ?? null,
        categories: [...new Set(input.categories)],
        bank_name: input.payout?.bank_name ?? null,
        bank_account_name: input.payout?.account_name ?? null,
        bank_account_number: input.payout?.account_number ?? null,
        terms_version: input.terms_version,
        terms_accepted_at: new Date(),
      },
      { transaction },
    );
    // Only the person's own upload can be attached; a refusal sends nothing.
    if (input.document_id && !(await organizerDocumentRepository.attach(input.document_id, applicant.userId, row.id, { transaction }))) {
      throw new ValidationAppError("Request validation failed", { issues: [{ path: "body.document_id", message: "Upload the file again" }] });
    }
    return organizerApplicationMapper.toApplicant(row);
  });
}

async function list(query: OrganizerApplicationListQuery) {
  const { limit, offset } = buildPagination(query);
  const { rows, count } = await organizerApplicationRepository.list({ status: query.status, limit, offset });
  return { rows: rows.map(organizerApplicationMapper.toSummary), count };
}

async function get(applicationId: string) {
  const row = ensureFound(await organizerApplicationRepository.findById(applicationId), NOT_FOUND);
  return organizerApplicationMapper.toDetail(row, await organizerDocumentRepository.findByApplication(applicationId));
}

/** The licence itself, for the platform staff deciding the application. */
async function getDocument(applicationId: string) {
  const file = await organizerDocumentRepository.findContentByApplication(applicationId);
  if (!file) throw new NotFoundError("This application has no document");
  return file;
}

/** What both decision messages say about the person: their first name and what they applied for. */
function messageAbout(application: OrganizerApplicationRow) {
  return { first_name: application.full_name.split(" ")[0] ?? application.full_name, organization_name: application.organization_name };
}

/**
 * Creates the organization (as POST /v1/organizations does), makes the applicant its Owner, records it, and queues
 * the SMS telling them how to start.
 */
async function approve(applicationId: string, input: OrganizerApplicationApproveInput, actorId: string | null) {
  const found = ensureFound(await organizerApplicationRepository.findById(applicationId), NOT_FOUND);
  // Resolved first, so a name that can't make a web address is refused before any transaction opens.
  const slug = organizationService.resolveSlug(found.organization_name, input.slug);

  await runTransaction(async (transaction) => {
    await userRoleRepository.lockAssignmentsOfUser(found.user_id, { transaction });
    // Read again under the lock: someone else may have decided it.
    const current = ensureFound(await organizerApplicationRepository.findById(applicationId, { transaction }), NOT_FOUND);
    if (current.status !== "PENDING") throw new ApplicationReviewedError();

    const { organization } = await organizationService.createOrganizationWithOwnerInTransaction(
      { name: current.organization_name, slug, description: current.description, hasBranches: false },
      current.user_id,
      actorId,
      transaction,
    );
    await organizerApplicationRepository.decide(
      applicationId,
      { status: "APPROVED", review_note: null, reviewed_by: actorId, reviewed_at: new Date(), organization_id: organization.id },
      { transaction },
    );
    // Queued with the decision (spec rule 5): sent after commit, and retried without deciding again.
    await messageOutboxRepository.create(
      {
        organization_id: organization.id,
        organizer_application_id: applicationId,
        registration_id: null,
        order_id: null,
        kind: "ORGANIZER_APPROVED",
        channel: "SMS",
        recipient: current.mobile,
        payload: messageAbout(current),
      },
      { transaction },
    );
  });
  return get(applicationId);
}

async function reject(applicationId: string, input: OrganizerApplicationRejectInput, actorId: string | null) {
  const found = ensureFound(await organizerApplicationRepository.findById(applicationId), NOT_FOUND);

  await runTransaction(async (transaction) => {
    await userRoleRepository.lockAssignmentsOfUser(found.user_id, { transaction });
    const current = ensureFound(await organizerApplicationRepository.findById(applicationId, { transaction }), NOT_FOUND);
    if (current.status !== "PENDING") throw new ApplicationReviewedError();
    await organizerApplicationRepository.decide(
      applicationId,
      { status: "REJECTED", review_note: input.reason, reviewed_by: actorId, reviewed_at: new Date(), organization_id: null },
      { transaction },
    );
    await messageOutboxRepository.create(
      {
        organization_id: null,
        organizer_application_id: applicationId,
        registration_id: null,
        order_id: null,
        kind: "ORGANIZER_REJECTED",
        channel: "SMS",
        recipient: current.mobile,
        payload: { ...messageAbout(current), reason: input.reason },
      },
      { transaction },
    );
  });
  return get(applicationId);
}

export const organizerApplicationService = { getMine, uploadDocument, submit, list, get, getDocument, approve, reject };
