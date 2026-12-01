import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { Transaction } from "sequelize";
import { createApp } from "../src/app.js";
import { AlreadyStaffError, ApplicationPendingError, ApplicationReviewedError, NotFoundError, UnsupportedFileTypeError, ValidationAppError } from "../src/errors/app-errors.js";
import type { OrganizerApplicationRow } from "../src/models/organizer-application.js";
import { messageOutboxRepository } from "../src/repositories/message-outbox.repository.js";
import { organizerApplicationRepository } from "../src/repositories/organizer-application.repository.js";
import { organizerDocumentRepository } from "../src/repositories/organizer-document.repository.js";
import { userRoleRepository } from "../src/repositories/user-role.repository.js";
import { transactionManager } from "../src/services/helpers.js";
import { organizationService } from "../src/services/organization.service.js";
import { organizerApplicationService } from "../src/services/organizer-application.service.js";
import { permissionResolutionService, type PermissionScope } from "../src/services/permission-resolution.service.js";
import { messageText } from "../src/utils/confirmation-message.js";
import { organizerApplicationSubmitSchema } from "../src/validators/organizer-application.js";
import { assignment, centralAccessToken, IDS, organizationRow, staffToken } from "./helpers/fixtures.js";
import { call, withServer } from "./helpers/http.js";

/** Organizer onboarding against mocked repositories and permissions: no database. */
const FAKE_TX = { id: "fake-transaction" } as unknown as Transaction;
const app = createApp();
const APPLICATION = "abababab-abab-4bab-8bab-abababababab";
const applicant = { userId: IDS.user, profile: { mobile: "0911223344", firstname: "Hana", middlename: "Bekele", lastname: "Alemu" } };

const body = {
  organization_name: "Selam Events",
  organizer_type: "EVENT_COMPANY",
  city: "Addis Ababa",
  events_run: "FROM_1_TO_5",
  typical_attendance: "FROM_100_TO_500",
  categories: ["music", "music", "tech"],
  terms_version: "2026-12",
  accept_terms: true,
};
const input = () => organizerApplicationSubmitSchema.parse(body);

function row(overrides: Partial<OrganizerApplicationRow> = {}): OrganizerApplicationRow {
  return {
    id: APPLICATION,
    user_id: IDS.user,
    mobile: "+251911223344",
    full_name: "Hana Bekele Alemu",
    email: null,
    organization_name: "Selam Events",
    organizer_type: "EVENT_COMPANY",
    description: null,
    social_links: {},
    trade_license_number: null,
    tin: null,
    city: "Addis Ababa",
    address: null,
    contact_role: null,
    events_run: "FROM_1_TO_5",
    typical_attendance: "FROM_100_TO_500",
    experience: null,
    categories: ["music"],
    bank_name: "Example Bank",
    bank_account_name: "Selam Events",
    bank_account_number: "1000123456",
    terms_version: "2026-12",
    terms_accepted_at: new Date(),
    status: "PENDING",
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    organization_id: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

const FILE = { id: "d0d0d0d0-d0d0-4d0d-8d0d-d0d0d0d0d0d0", user_id: IDS.user, application_id: null, file_name: "licence.pdf", content_type: "application/pdf", size_bytes: 9, created_at: new Date() };

function arrange(options: { found?: OrganizerApplicationRow | null; latest?: OrganizerApplicationRow | null; staff?: boolean; attach?: boolean } = {}) {
  return {
    lock: mock.method(userRoleRepository, "lockAssignmentsOfUser", async () => undefined),
    staff: mock.method(userRoleRepository, "listAllByUser", async () => (options.staff ? [assignment()] : [])),
    find: mock.method(organizerApplicationRepository, "findById", async () => (options.found === undefined ? row() : options.found)),
    latest: mock.method(organizerApplicationRepository, "findLatestByUser", async () => options.latest ?? null),
    create: mock.method(organizerApplicationRepository, "create", async () => row()),
    decide: mock.method(organizerApplicationRepository, "decide", async () => undefined),
    sms: mock.method(messageOutboxRepository, "create", async () => ({}) as never),
    upload: mock.method(organizerDocumentRepository, "replaceUnattached", async () => FILE),
    attach: mock.method(organizerDocumentRepository, "attach", async () => options.attach !== false),
    document: mock.method(organizerDocumentRepository, "findByApplication", async () => null),
    organization: mock.method(organizationService, "createOrganizationWithOwnerInTransaction", async () => ({
      organization: organizationRow(),
      branches: [],
      owner: { user_id: IDS.user, assignment_id: "a" },
    })),
  };
}

beforeEach(() => {
  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
});
afterEach(() => mock.restoreAll());

test("an application takes the name and mobile from the account, under the person's lock", async () => {
  const calls = arrange();
  const sent = await organizerApplicationService.submit(applicant, input());
  assert.equal(sent.status, "PENDING");
  const saved = calls.create.mock.calls[0]?.arguments[0] as OrganizerApplicationRow;
  assert.deepEqual([saved.user_id, saved.mobile, saved.full_name], [IDS.user, "+251911223344", "Hana Bekele Alemu"]);
  assert.deepEqual(saved.categories, ["music", "tech"]);
  assert.deepEqual([saved.bank_name, saved.bank_account_name, saved.bank_account_number], [null, null, null]);
  assert.equal(calls.lock.mock.calls[0]?.arguments[0], IDS.user);
});

test("staff, and someone already waiting, can't apply; a rejected person can apply again", async () => {
  const staff = arrange({ staff: true });
  await assert.rejects(organizerApplicationService.submit(applicant, input()), AlreadyStaffError);
  assert.equal(staff.create.mock.callCount(), 0);
  mock.restoreAll();

  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  const waiting = arrange({ latest: row() });
  await assert.rejects(organizerApplicationService.submit(applicant, input()), ApplicationPendingError);
  assert.equal(waiting.create.mock.callCount(), 0);
  mock.restoreAll();

  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  const again = arrange({ latest: row({ status: "REJECTED", review_note: "Licence missing" }) });
  await organizerApplicationService.submit(applicant, input());
  assert.equal(again.create.mock.callCount(), 1);
});

test("the terms must be accepted, a bank account is digits and complete, and identity can't be sent", () => {
  const refused = (extra: object) => assert.equal(organizerApplicationSubmitSchema.safeParse({ ...body, ...extra }).success, false);
  refused({ accept_terms: false });
  refused({ categories: [] });
  refused({ payout: { bank_name: "Example Bank", account_name: "Selam" } });
  refused({ payout: { bank_name: "Example Bank", account_name: "Selam", account_number: "12ab5678" } });
  refused({ mobile: "0911000000" });
  refused({ user_id: IDS.user });
  assert.equal(organizerApplicationSubmitSchema.safeParse({ ...body, email: "" }).success, true);
});

test("a licence is checked by its contents, kept privately, and only the person's own upload is attached", async () => {
  const calls = arrange();
  const saved = await organizerApplicationService.uploadDocument(IDS.user, { bytes: Buffer.from("%PDF-1.7\n"), originalName: "licence.pdf" });
  assert.deepEqual(saved, { id: FILE.id, file_name: "licence.pdf", content_type: "application/pdf", size_bytes: 9 });
  await assert.rejects(organizerApplicationService.uploadDocument(IDS.user, { bytes: Buffer.from("<svg></svg>"), originalName: "licence.pdf" }), UnsupportedFileTypeError);
  assert.equal(calls.upload.mock.callCount(), 1);

  await organizerApplicationService.submit(applicant, organizerApplicationSubmitSchema.parse({ ...body, document_id: FILE.id, contact_role: "Founder" }));
  assert.deepEqual(calls.attach.mock.calls[0]?.arguments.slice(0, 3), [FILE.id, IDS.user, APPLICATION]);
  assert.equal((calls.create.mock.calls[0]?.arguments[0] as OrganizerApplicationRow).contact_role, "Founder");
  mock.restoreAll();

  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  arrange({ attach: false });
  await assert.rejects(organizerApplicationService.submit(applicant, organizerApplicationSubmitSchema.parse({ ...body, document_id: FILE.id })), ValidationAppError);
});

test("approving creates the organization with the applicant as Owner and records it", async () => {
  const calls = arrange();
  await organizerApplicationService.approve(APPLICATION, {}, "reviewer");
  const [draft, owner, actor] = calls.organization.mock.calls[0]!.arguments as unknown as [{ slug: string; name: string }, string, string];
  assert.deepEqual([draft.name, draft.slug, owner, actor], ["Selam Events", "selam-events", IDS.user, "reviewer"]);
  const decision = calls.decide.mock.calls[0]!.arguments[1] as { status: string; organization_id: string };
  assert.deepEqual([decision.status, decision.organization_id], ["APPROVED", organizationRow().id]);
  assert.equal(calls.lock.mock.callCount(), 1);
  const [message, options] = calls.sms.mock.calls[0]!.arguments as unknown as [Record<string, unknown>, { transaction: Transaction }];
  assert.deepEqual(
    [message.kind, message.recipient, message.organization_id, message.organizer_application_id, message.payload],
    ["ORGANIZER_APPROVED", "+251911223344", organizationRow().id, APPLICATION, { first_name: "Hana", organization_name: "Selam Events" }],
  );
  assert.equal(options.transaction, FAKE_TX);
});

test("a decision is made once, and an unknown application is 404; nothing is created", async () => {
  const done = arrange({ found: row({ status: "REJECTED", review_note: "No" }) });
  await assert.rejects(organizerApplicationService.approve(APPLICATION, {}, "reviewer"), ApplicationReviewedError);
  await assert.rejects(organizerApplicationService.reject(APPLICATION, { reason: "Again" }, "reviewer"), ApplicationReviewedError);
  assert.deepEqual([done.organization.mock.callCount(), done.decide.mock.callCount(), done.sms.mock.callCount()], [0, 0, 0]);
  mock.restoreAll();

  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  arrange({ found: null });
  await assert.rejects(organizerApplicationService.approve(APPLICATION, {}, "reviewer"), NotFoundError);
});

test("rejecting keeps the reason and creates no organization", async () => {
  const calls = arrange();
  await organizerApplicationService.reject(APPLICATION, { reason: "We couldn't confirm the licence" }, "reviewer");
  const decision = calls.decide.mock.calls[0]!.arguments[1] as { status: string; review_note: string; organization_id: null };
  assert.deepEqual([decision.status, decision.review_note, decision.organization_id], ["REJECTED", "We couldn't confirm the licence", null]);
  assert.equal(calls.organization.mock.callCount(), 0);
  const message = calls.sms.mock.calls[0]!.arguments[0] as unknown as Record<string, unknown>;
  assert.deepEqual(
    [message.kind, message.organization_id, message.payload],
    ["ORGANIZER_REJECTED", null, { first_name: "Hana", organization_name: "Selam Events", reason: "We couldn't confirm the licence" }],
  );
});

test("the approval SMS says how to start, and the rejection why and where to apply again", () => {
  const about = { first_name: "Hana", organization_name: "Selam Events" };
  assert.equal(
    messageText("ORGANIZER_APPROVED", about, { webUrl: "https://events.example" }),
    [
      "Dear Hana, your organizer application for Selam Events is approved.",
      "To start:",
      "1. Open https://events.example/auth?next=/admin",
      "2. Use Team sign-in with this mobile and your password.",
      "3. Create your first event.",
    ].join("\n"),
  );
  const rejected = messageText("ORGANIZER_REJECTED", { ...about, reason: `Licence\nmissing. ${"x".repeat(400)}` }, { webUrl: "https://events.example" });
  assert.match(rejected, /was not approved\.\nReason: Licence missing\. x+\.\.\.\nFix this and apply again: https:\/\/events\.example\/organizers\/register$/);
  assert.ok(rejected.length < 420);
  assert.equal(messageText("ORGANIZER_APPROVED", about).includes("http"), false);
});

test("the list has no bank details; the applicant never sees who decided", async () => {
  mock.method(organizerApplicationRepository, "list", async () => ({ rows: [row()], count: 1 }));
  const { rows } = await organizerApplicationService.list({ page: 1, pageSize: 20 });
  assert.equal(JSON.stringify(rows).includes("1000123456"), false);
  arrange({ latest: row({ status: "REJECTED", review_note: "No licence", reviewed_by: "someone", reviewed_at: new Date() }) });
  const mine = await organizerApplicationService.getMine(IDS.user);
  assert.equal(mine?.review_note, "No licence");
  assert.equal(JSON.stringify(mine).includes("someone"), false);
});

test("applicants use their Cheche sign-in; review needs staff with the platform right", async () => {
  const permission = mock.method(permissionResolutionService, "resolvePermission", async (asked: { scope: PermissionScope }) => ({
    allowed: true,
    source: "role_permission" as const,
    scope: asked.scope,
    roleIds: [],
  }));
  const submit = mock.method(organizerApplicationService, "submit", async () => ({}) as never);
  mock.method(organizerApplicationService, "getMine", async () => null);
  mock.method(organizerApplicationService, "list", async () => ({ rows: [], count: 0 }));
  mock.method(organizerApplicationService, "approve", async () => ({}) as never);

  await withServer(app, async (baseUrl) => {
    const mine = "/v1/customer/organizer-application";
    const review = "/v1/platform/organizer-applications";
    assert.equal((await call(baseUrl, "GET", mine)).status, 401);
    assert.equal((await call(baseUrl, "GET", mine, { token: staffToken() })).status, 401);
    const guest = centralAccessToken();
    assert.equal((await call(baseUrl, "GET", mine, { token: guest })).status, 200);
    assert.equal((await call(baseUrl, "POST", mine, { token: guest, body })).status, 201);
    assert.equal((await call(baseUrl, "GET", review)).status, 401);
    assert.equal((await call(baseUrl, "GET", review, { token: guest })).status, 401);
    const staff = staffToken({ organizationId: null });
    assert.equal((await call(baseUrl, "GET", review, { token: staff })).status, 200);
    assert.equal((await call(baseUrl, "POST", `${review}/${APPLICATION}/approve`, { token: staff, body: {} })).status, 200);
    assert.equal((await call(baseUrl, "POST", `${review}/${APPLICATION}/reject`, { token: staff, body: {} })).status, 400);
  });

  assert.equal(submit.mock.callCount(), 1);
  const asked = permission.mock.calls.map((entry) => entry.arguments[0] as { action: string; scope: unknown; moduleCode: string });
  assert.deepEqual(asked.map((a) => [a.moduleCode, a.action]), [["ORGANIZATIONS", "view"], ["ORGANIZATIONS", "create"]]);
});
