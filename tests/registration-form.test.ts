import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { Transaction } from "sequelize";
import { createApp } from "../src/app.js";
import { FormNameTakenError, InvalidEventStateError, NotFoundError, UseRegistrationFormError } from "../src/errors/app-errors.js";
import type { EventRow } from "../src/models/event.js";
import type { SavedRegistrationFormRow } from "../src/models/saved-registration-form.js";
import { eventRepository } from "../src/repositories/event.repository.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { registrationFormDefaultRepository } from "../src/repositories/registration-form-default.repository.js";
import { savedRegistrationFormRepository } from "../src/repositories/saved-registration-form.repository.js";
import { eventService } from "../src/services/event.service.js";
import { transactionManager } from "../src/services/helpers.js";
import { permissionResolutionService, type PermissionScope } from "../src/services/permission-resolution.service.js";
import { registrationFormService } from "../src/services/registration-form.service.js";
import {
  answerIssues,
  blankForm,
  categoryKey,
  derivedSettings,
  effectiveForm,
  legacyForm,
  requiredQuestions,
  snapshotAnswers,
  STARTERS,
  starterFor,
  visibleQuestions,
  type RegistrationForm,
} from "../src/utils/registration-form.js";
import { formInputSchema } from "../src/validators/registration-form.js";
import { eventRow, IDS, organizationRow, staffToken } from "./helpers/fixtures.js";
import { call, withServer } from "./helpers/http.js";

/** Attendee registration forms (2 December 2026): the rules, the request shape, the service and the routes, against fakes. */
const FAKE_TX = { id: "fake-transaction" } as unknown as Transaction;
const SESSION = "d0000000-0000-4000-8000-000000000001";
const MORNING = "d0000000-0000-4000-8000-000000000002";
const AFTERNOON = "d0000000-0000-4000-8000-000000000003";
const JOB = "d0000000-0000-4000-8000-000000000004";
const FORM_ID = "d0000000-0000-4000-8000-0000000000f1";
const OTHER_FORM_ID = "d0000000-0000-4000-8000-0000000000f2";

const builtIns = (name: "REQUIRED" | "OPTIONAL" | "HIDDEN" = "REQUIRED") => [
  { id: "name" as const, kind: "BUILT_IN" as const, setting: name },
  { id: "mobile" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
  { id: "email" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
  { id: "affiliation" as const, kind: "BUILT_IN" as const, setting: name === "HIDDEN" ? ("HIDDEN" as const) : ("REQUIRED" as const) },
  { id: "country" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
];
const CONFERENCE: RegistrationForm = {
  version: 1,
  source: { kind: "BLANK", id: null, name: null },
  questions: [
    ...builtIns(),
    { id: JOB, kind: "TEXT", prompt: "Job title", setting: "OPTIONAL" },
    { id: SESSION, kind: "CHOICE", prompt: "Which session will you attend?", options: [{ id: MORNING, label: "Morning" }, { id: AFTERNOON, label: "Afternoon" }], setting: "REQUIRED" },
  ],
};
const savedRow = (overrides: Partial<SavedRegistrationFormRow> = {}): SavedRegistrationFormRow => ({
  id: FORM_ID,
  organization_id: IDS.orgA,
  name: "Our conference form",
  form: CONFERENCE,
  created_at: new Date("2026-12-01T08:00:00Z"),
  updated_at: new Date("2026-12-01T08:00:00Z"),
  created_by: IDS.user,
  updated_by: IDS.user,
  ...overrides,
});

afterEach(() => mock.restoreAll());

// --- The rules -----------------------------------------------------------------------------------------------------

test("an event from before forms keeps its behaviour: QUICK asks nothing, DETAILED asks the built-ins as set, with no custom questions", () => {
  const quick = effectiveForm(eventRow({ registration_mode: "QUICK" }));
  assert.equal(visibleQuestions(quick).length, 0);
  const detailed = legacyForm("DETAILED", { name: "REQUIRED", mobile: "REQUIRED", email: "OPTIONAL", affiliation: "OPTIONAL", country: "OPTIONAL" });
  assert.deepEqual(detailed.questions.map((question) => [question.id, question.setting]), [
    ["name", "REQUIRED"],
    ["mobile", "REQUIRED"],
    ["email", "OPTIONAL"],
    ["affiliation", "OPTIONAL"],
    ["country", "OPTIONAL"],
  ]);
  assert.deepEqual(effectiveForm(eventRow({ registration_form: CONFERENCE })), CONFERENCE, "a saved copy wins");
});

test("saving a form keeps the older settings in step: built-ins into holder_fields, QUICK when nothing is asked", () => {
  assert.deepEqual(derivedSettings(CONFERENCE), {
    holder_fields: { name: "REQUIRED", mobile: "HIDDEN", email: "HIDDEN", affiliation: "REQUIRED", country: "HIDDEN" },
    registration_mode: "DETAILED",
  });
  assert.equal(derivedSettings(blankForm()).registration_mode, "QUICK");
  const onlyCustom: RegistrationForm = { ...CONFERENCE, questions: [...builtIns("HIDDEN"), CONFERENCE.questions[6]!] };
  assert.equal(derivedSettings(onlyCustom).registration_mode, "DETAILED", "a custom question alone still asks each holder");
});

test("answers: required ones for every holder, hidden or unknown ones refused, a choice one of its options; the issue names the ticket and question", () => {
  assert.deepEqual(answerIssues(CONFERENCE, { [SESSION]: MORNING }, "p", "Ticket 1 (GA)"), [], "the optional job title may be left out");
  assert.deepEqual(
    answerIssues(CONFERENCE, { [JOB]: "Lecturer" }, "body.items.0.holders.1.answers", "Ticket 2 (VIP)").map((issue) => [issue.path, issue.code, issue.message]),
    [[`body.items.0.holders.1.answers.${SESSION}`, "required", "Ticket 2 (VIP): answer “Which session will you attend?”"]],
  );
  assert.deepEqual(answerIssues(CONFERENCE, { [SESSION]: "Evening" }, "p", "T").map((issue) => issue.code), ["invalid_choice"]);
  assert.deepEqual(answerIssues(CONFERENCE, { [SESSION]: MORNING, "d0000000-0000-4000-8000-0000000000aa": "x" }, "p", "T").map((issue) => issue.code), ["not_collected"]);
  const hiddenJob: RegistrationForm = { ...CONFERENCE, questions: CONFERENCE.questions.map((question) => (question.id === JOB ? { ...question, setting: "HIDDEN" as const } : question)) };
  assert.deepEqual(answerIssues(hiddenJob, { [SESSION]: MORNING, [JOB]: "Lecturer" }, "p", "T").map((issue) => issue.code), ["not_collected"]);
});

test("answers are kept with the wording and the chosen option's label as they are now; nothing answered keeps nothing", () => {
  assert.deepEqual(snapshotAnswers(CONFERENCE, { [SESSION]: AFTERNOON, [JOB]: "  Lecturer " }), [
    { question_id: JOB, kind: "TEXT", prompt: "Job title", value: "Lecturer", option_id: null },
    { question_id: SESSION, kind: "CHOICE", prompt: "Which session will you attend?", value: "Afternoon", option_id: AFTERNOON },
  ]);
  assert.equal(snapshotAnswers(CONFERENCE, {}), null);
  assert.equal(snapshotAnswers(CONFERENCE, undefined), null);
});

test("required questions (built-in and custom) are what block anonymous batches; categories match ignoring case; Festival and Conference starters", () => {
  assert.deepEqual(requiredQuestions(CONFERENCE).map((question) => question.id), ["name", "affiliation", SESSION]);
  assert.equal(categoryKey("  Conference "), "conference");
  assert.equal(categoryKey("Music & Arts"), "music-arts");
  assert.equal(categoryKey(""), null);
  assert.equal(visibleQuestions(starterFor("festival")!.form).length, 0, "a festival asks no attendee questions");
  assert.deepEqual(requiredQuestions(starterFor("conference")!.form).map((question) => question.id), ["name", "affiliation"]);
  assert.equal(starterFor("wedding"), null);
});

test("the 10 preset categories, in chip order, each find their own starter by name; every starter is a valid form", () => {
  assert.deepEqual(
    STARTERS.map((entry) => entry.name),
    ["Conference", "Workshop or training", "Seminar or talk", "Exhibition or expo", "Festival", "Concert or music", "Party or nightlife", "Sports", "Charity or fundraiser", "Community or faith"],
  );
  for (const entry of STARTERS) {
    assert.equal(starterFor(categoryKey(entry.name))?.name, entry.name, `${entry.name} finds its own starter`);
    assert.ok(formInputSchema.safeParse({ questions: entry.form.questions, source: entry.form.source }).success, `${entry.name} is a valid form`);
    assert.deepEqual(entry.form.source, { kind: "STARTER", id: entry.key, name: entry.name });
  }
  const ids = STARTERS.flatMap((entry) => entry.form.questions.filter((question) => question.kind !== "BUILT_IN").map((question) => question.id));
  assert.equal(new Set(ids).size, ids.length, "each starter question has its own id");

  const shown = (key: string) => visibleQuestions(starterFor(key)!.form).map((question) => `${question.kind === "BUILT_IN" ? question.id : question.prompt}:${question.setting}`);
  assert.deepEqual(shown("conference"), ["name:REQUIRED", "affiliation:REQUIRED", "email:OPTIONAL", "Job title:OPTIONAL", "Dietary needs:OPTIONAL", "How did you hear about it?:OPTIONAL"]);
  assert.deepEqual(shown("sports"), ["name:REQUIRED", "mobile:OPTIONAL", "T-shirt size:OPTIONAL", "Emergency contact (name and phone):OPTIONAL"]);
  for (const quick of ["festival", "concert-or-music", "party-or-nightlife"]) assert.deepEqual(shown(quick), [], `${quick}: the quick checkout`);
  assert.equal(starterFor(categoryKey("Book launch")), null, "a custom category has no starter: it starts blank");
  const sizes = starterFor("sports")!.form.questions.find((question) => question.kind === "CHOICE");
  assert.deepEqual(sizes?.kind === "CHOICE" && sizes.options.map((option) => option.label), ["S", "M", "L", "XL", "XXL"]);
});

// --- The request shape ---------------------------------------------------------------------------------------------

test("a form lists each built-in once, at most 20 custom questions, distinct non-empty choices, and no other detail when the name is hidden", () => {
  assert.ok(formInputSchema.safeParse({ questions: CONFERENCE.questions }).success);
  const missing = formInputSchema.safeParse({ questions: CONFERENCE.questions.filter((question) => question.id !== "country") });
  assert.equal(missing.success, false, "every built-in is listed");
  const twice = formInputSchema.safeParse({ questions: [...CONFERENCE.questions, { id: "name", kind: "BUILT_IN", setting: "OPTIONAL" }] });
  assert.equal(twice.success, false);
  const sameChoice = formInputSchema.safeParse({ questions: [...builtIns(), { kind: "CHOICE", prompt: "Session", options: [{ label: "Morning" }, { label: "morning " }], setting: "OPTIONAL" }] });
  assert.equal(sameChoice.success, false, "choices must differ, ignoring case");
  const oneChoice = formInputSchema.safeParse({ questions: [...builtIns(), { kind: "CHOICE", prompt: "Session", options: [{ label: "Morning" }], setting: "OPTIONAL" }] });
  assert.equal(oneChoice.success, false, "at least two choices");
  const blankChoice = formInputSchema.safeParse({ questions: [...builtIns(), { kind: "CHOICE", prompt: "Session", options: [{ label: "Morning" }, { label: "  " }], setting: "OPTIONAL" }] });
  assert.equal(blankChoice.success, false);
  const hiddenName = formInputSchema.safeParse({ questions: [{ id: "name", kind: "BUILT_IN", setting: "HIDDEN" }, ...builtIns().slice(1)] });
  assert.equal(hiddenName.success, false, "affiliation can't be collected without a name");
  const tooMany = formInputSchema.safeParse({ questions: [...builtIns(), ...Array.from({ length: 21 }, (_, index) => ({ kind: "TEXT", prompt: `Q${index}`, setting: "OPTIONAL" }))] });
  assert.equal(tooMany.success, false);
});

// --- The service ---------------------------------------------------------------------------------------------------

function arrangeService(options: { event?: Partial<EventRow>; saved?: SavedRegistrationFormRow[]; defaults?: Array<{ category_key: string; form_id: string }> } = {}) {
  const saved = options.saved ?? [savedRow()];
  const defaults = options.defaults ?? [];
  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  mock.method(organizationRepository, "findById", async () => organizationRow());
  // Keyed by organization and id, like the repository: another organizer's form is simply not there.
  mock.method(savedRegistrationFormRepository, "findByOrganizationAndId", async (organizationId: string, id: string) => saved.find((row) => row.organization_id === organizationId && row.id === id) ?? null);
  mock.method(savedRegistrationFormRepository, "findByOrganizationAndName", async (organizationId: string, name: string) =>
    saved.find((row) => row.organization_id === organizationId && row.name.toLowerCase() === name.trim().toLowerCase()) ?? null,
  );
  mock.method(savedRegistrationFormRepository, "listByOrganization", async (organizationId: string) => saved.filter((row) => row.organization_id === organizationId));
  const createSaved = mock.method(savedRegistrationFormRepository, "create", async (values: Partial<SavedRegistrationFormRow>) => savedRow({ ...values, id: "d0000000-0000-4000-8000-0000000000f9" }));
  mock.method(registrationFormDefaultRepository, "findByOrganizationAndCategory", async (_o: string, key: string) => {
    const row = defaults.find((entry) => entry.category_key === key);
    return row ? { id: "default-1", organization_id: IDS.orgA, ...row, created_at: new Date(), updated_at: new Date() } : null;
  });
  mock.method(registrationFormDefaultRepository, "listByOrganization", async () => defaults.map((row) => ({ id: "default-1", organization_id: IDS.orgA, ...row, created_at: new Date(), updated_at: new Date() })));
  const createDefault = mock.method(registrationFormDefaultRepository, "create", async () => undefined);
  const updateDefault = mock.method(registrationFormDefaultRepository, "updateForm", async () => undefined);
  let event = eventRow({ status: "PUBLISHED", category: "Conference", ...options.event });
  mock.method(eventRepository, "findByOrganizationAndId", async () => event);
  const updateEvent = mock.method(eventRepository, "updateByOrganizationAndId", async (_o: string, _e: string, values: Partial<EventRow>) => {
    event = { ...event, ...values };
    return event;
  });
  return { createSaved, createDefault, updateDefault, updateEvent };
}

test("the suggestion: the organizer's own default for the category, then the platform starter, else none", async () => {
  arrangeService({ defaults: [{ category_key: "conference", form_id: FORM_ID }] });
  const own = await registrationFormService.suggest(IDS.orgA, "Conference");
  assert.deepEqual([own.source, own.category_key, own.form?.source], ["DEFAULT", "conference", { kind: "SAVED", id: FORM_ID, name: "Our conference form" }]);
  mock.restoreAll();

  arrangeService();
  const starter = await registrationFormService.suggest(IDS.orgA, "conference");
  assert.deepEqual([starter.source, starter.form?.source.kind], ["STARTER", "STARTER"]);
  assert.deepEqual([(await registrationFormService.suggest(IDS.orgA, "Wedding")).source, (await registrationFormService.suggest(IDS.orgA, undefined)).source], ["NONE", "NONE"]);
});

test("another organizer can't read, change, copy, set as default or apply this organizer's form: 404 and nothing written", async () => {
  const calls = arrangeService({ saved: [savedRow({ id: OTHER_FORM_ID, organization_id: IDS.orgB })] });
  await assert.rejects(registrationFormService.get(IDS.orgA, OTHER_FORM_ID), NotFoundError);
  await assert.rejects(registrationFormService.update(IDS.orgA, OTHER_FORM_ID, { name: "Mine now" }, IDS.user), NotFoundError);
  await assert.rejects(registrationFormService.copy(IDS.orgA, OTHER_FORM_ID, undefined, IDS.user), NotFoundError);
  await assert.rejects(registrationFormService.setDefault(IDS.orgA, "conference", OTHER_FORM_ID, IDS.user), NotFoundError);
  await assert.rejects(registrationFormService.saveEventForm(IDS.orgA, IDS.event, { questions: CONFERENCE.questions, source: { kind: "SAVED", id: OTHER_FORM_ID } }, IDS.user), NotFoundError);
  assert.deepEqual([calls.createSaved.mock.callCount(), calls.createDefault.mock.callCount(), calls.updateDefault.mock.callCount(), calls.updateEvent.mock.callCount()], [0, 0, 0, 0]);
});

test("an event gets its own copy (a blank one included), with holder_fields and registration_mode kept in step; new questions get ids", async () => {
  const calls = arrangeService();
  const blank = await registrationFormService.saveEventForm(IDS.orgA, IDS.event, { questions: blankForm().questions, source: { kind: "BLANK" } }, IDS.user);
  assert.deepEqual([blank.saved, blank.form.source.kind, visibleQuestions(blank.form).length], [true, "BLANK", 0]);
  assert.equal(calls.updateEvent.mock.calls[0]?.arguments[2].registration_mode, "QUICK");

  const fresh = await registrationFormService.saveEventForm(
    IDS.orgA,
    IDS.event,
    { questions: [...builtIns(), { kind: "CHOICE", prompt: "Which session will you attend?", options: [{ label: "Morning" }, { id: AFTERNOON, label: "Afternoon" }], setting: "REQUIRED" }] },
    IDS.user,
  );
  const choice = fresh.form.questions.at(-1);
  assert.ok(choice?.kind === "CHOICE" && /^[0-9a-f-]{36}$/.test(choice.id) && /^[0-9a-f-]{36}$/.test(choice.options[0]!.id));
  assert.equal(choice?.kind === "CHOICE" && choice.options[1]?.id, AFTERNOON, "an existing option keeps its id");
  assert.deepEqual(calls.updateEvent.mock.calls[1]?.arguments[2].holder_fields, { name: "REQUIRED", mobile: "HIDDEN", email: "HIDDEN", affiliation: "REQUIRED", country: "HIDDEN" });
});

test("a CLOSED or CANCELLED event's form can't change; saved form names are unique per organizer; a default can be replaced", async () => {
  for (const status of ["CLOSED", "CANCELLED"] as const) {
    arrangeService({ event: { status } });
    await assert.rejects(registrationFormService.saveEventForm(IDS.orgA, IDS.event, { questions: blankForm().questions }, IDS.user), InvalidEventStateError);
    mock.restoreAll();
  }
  arrangeService();
  await assert.rejects(registrationFormService.create(IDS.orgA, { name: "our CONFERENCE form", form: { questions: CONFERENCE.questions } }, IDS.user), FormNameTakenError);
  mock.restoreAll();

  const calls = arrangeService({ saved: [savedRow(), savedRow({ id: OTHER_FORM_ID, name: "Second" })], defaults: [{ category_key: "conference", form_id: FORM_ID }] });
  const set = await registrationFormService.setDefault(IDS.orgA, "conference", OTHER_FORM_ID, IDS.user);
  assert.deepEqual([set.form_id, calls.updateDefault.mock.callCount(), calls.createDefault.mock.callCount()], [OTHER_FORM_ID, 1, 0]);
});

test("a copy gets new question ids and '(copy)' in its name", async () => {
  const calls = arrangeService();
  await registrationFormService.copy(IDS.orgA, FORM_ID, undefined, IDS.user);
  const values = calls.createSaved.mock.calls[0]?.arguments[0] as Partial<SavedRegistrationFormRow>;
  assert.equal(values.name, "Our conference form (copy)");
  const session = values.form?.questions.find((question) => question.kind === "CHOICE");
  assert.ok(session && session.id !== SESSION, "new ids: the copy never shares answers' meaning with the original");
});

test("once an event has its own form, PATCH can't set registration_mode or holder_fields (409 use_registration_form)", async () => {
  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  mock.method(eventRepository, "findByOrganizationAndId", async () => eventRow({ registration_form: CONFERENCE }));
  await assert.rejects(eventService.updateEvent(IDS.orgA, IDS.event, { registration_mode: "QUICK", description: undefined, category: undefined }, IDS.user), UseRegistrationFormError);
});

// --- The routes ----------------------------------------------------------------------------------------------------

const app = createApp();
const forms = `/v1/organizations/${IDS.orgA}/registration-forms`;

function permissions(allowed: boolean) {
  return mock.method(permissionResolutionService, "resolvePermission", async (input: { scope: PermissionScope }) => ({
    allowed,
    source: allowed ? ("role_permission" as const) : ("default_deny" as const),
    scope: input.scope,
    roleIds: [],
  }));
}

test("the routes use the Events permission: view to read, create, update or delete to change; without it nothing runs", async () => {
  const permission = permissions(false);
  const create = mock.method(registrationFormService, "create", async () => assert.fail("must not run"));
  const body = { name: "Form", form: { questions: CONFERENCE.questions } };
  await withServer(app, async (baseUrl) => {
    const routes: Array<[string, string, unknown?]> = [
      ["GET", forms],
      ["POST", forms, body],
      ["GET", `${forms}/suggestion?category=Conference`],
      ["PATCH", `${forms}/${FORM_ID}`, { name: "New" }],
      ["DELETE", `${forms}/${FORM_ID}`],
      ["PUT", `/v1/organizations/${IDS.orgA}/registration-form-defaults/conference`, { form_id: FORM_ID }],
      ["PUT", `/v1/organizations/${IDS.orgA}/events/${IDS.event}/registration-form`, { form: { questions: CONFERENCE.questions } }],
    ];
    for (const [method, path, payload] of routes) {
      assert.equal((await call(baseUrl, method, path, { token: staffToken(), ...(payload ? { body: payload } : {}) })).status, 403, `${method} ${path}`);
    }
  });
  assert.equal(create.mock.callCount(), 0);
  assert.deepEqual(
    permission.mock.calls.map((entry) => {
      const input = entry.arguments[0] as { moduleCode: string; action: string };
      return `${input.moduleCode}:${input.action}`;
    }),
    ["EVENTS:view", "EVENTS:create", "EVENTS:view", "EVENTS:update", "EVENTS:delete", "EVENTS:update", "EVENTS:update"],
  );
});

test("a saved form is created with 201; a malformed form or category key is 400 before the service runs", async () => {
  permissions(true);
  const create = mock.method(registrationFormService, "create", async () => ({ id: FORM_ID, name: "Form", form: CONFERENCE, default_for: [], created_at: new Date(), updated_at: new Date() }));
  await withServer(app, async (baseUrl) => {
    assert.equal((await call(baseUrl, "POST", forms, { token: staffToken(), body: { name: "Form", form: { questions: CONFERENCE.questions } } })).status, 201);
    assert.equal((await call(baseUrl, "POST", forms, { token: staffToken(), body: { name: "Form", form: { questions: [] } } })).status, 400);
    assert.equal((await call(baseUrl, "PUT", `/v1/organizations/${IDS.orgA}/registration-form-defaults/Conference!`, { token: staffToken(), body: { form_id: FORM_ID } })).status, 400);
  });
  assert.equal(create.mock.callCount(), 1);
});
