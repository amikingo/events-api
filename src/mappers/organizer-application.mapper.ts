import type { OrganizerApplicationRow } from "../models/organizer-application.js";
import type { OrganizerDocumentMeta } from "../repositories/organizer-document.repository.js";

/** What platform staff see in the list: enough to pick one, and no bank details. */
function toSummary(row: OrganizerApplicationRow) {
  return {
    id: row.id,
    full_name: row.full_name,
    mobile: row.mobile,
    organization_name: row.organization_name,
    organizer_type: row.organizer_type,
    city: row.city,
    status: row.status,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at,
    organization_id: row.organization_id,
  };
}

/** A file's name and size; its contents are a separate download. */
function toDocument(file: Pick<OrganizerDocumentMeta, "file_name" | "content_type" | "size_bytes">) {
  return { file_name: file.file_name, content_type: file.content_type, size_bytes: file.size_bytes };
}

/** The whole application, for the platform staff who decide it. */
function toDetail(row: OrganizerApplicationRow, file: OrganizerDocumentMeta | null) {
  return {
    ...toSummary(row),
    email: row.email,
    description: row.description,
    social_links: row.social_links,
    trade_license_number: row.trade_license_number,
    tin: row.tin,
    address: row.address,
    contact_role: row.contact_role,
    document: file ? toDocument(file) : null,
    events_run: row.events_run,
    typical_attendance: row.typical_attendance,
    experience: row.experience,
    categories: row.categories,
    payout:
      row.bank_name && row.bank_account_name && row.bank_account_number
        ? { bank_name: row.bank_name, account_name: row.bank_account_name, account_number: row.bank_account_number }
        : null,
    terms_version: row.terms_version,
    terms_accepted_at: row.terms_accepted_at,
    review_note: row.review_note,
  };
}

/** The applicant's own view: where it stands, never who decided. */
function toApplicant(row: OrganizerApplicationRow) {
  return {
    id: row.id,
    organization_name: row.organization_name,
    status: row.status,
    review_note: row.status === "REJECTED" ? row.review_note : null,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at,
  };
}

export const organizerApplicationMapper = { toSummary, toDetail, toApplicant, toDocument };
