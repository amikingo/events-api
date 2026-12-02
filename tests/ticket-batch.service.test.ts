import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { Transaction } from "sequelize";
import {
  CapacityReachedError,
  HolderDetailsRequiredError,
  IdempotencyKeyReusedError,
  InvalidEventStateError,
  TicketTypeInactiveError,
} from "../src/errors/app-errors.js";
import type { EventRow } from "../src/models/event.js";
import type { RegistrationRow } from "../src/models/registration.js";
import type { TicketBatchRow } from "../src/models/ticket-batch.js";
import type { TicketTypeRow } from "../src/models/ticket-type.js";
import type { TicketTypePriceWindowRow } from "../src/models/ticket-type-price-window.js";
import { eventRepository } from "../src/repositories/event.repository.js";
import { messageOutboxRepository } from "../src/repositories/message-outbox.repository.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { registrationRepository, type BatchTicketRow } from "../src/repositories/registration.repository.js";
import { submissionKeyRepository } from "../src/repositories/submission-key.repository.js";
import { ticketAdmissionRepository } from "../src/repositories/ticket-admission.repository.js";
import { ticketBatchRepository } from "../src/repositories/ticket-batch.repository.js";
import { ticketOrderRepository } from "../src/repositories/ticket-order.repository.js";
import { ticketTypePriceWindowRepository } from "../src/repositories/ticket-type-price-window.repository.js";
import { ticketTypeRepository } from "../src/repositories/ticket-type.repository.js";
import { transactionManager } from "../src/services/helpers.js";
import { ticketBatchService } from "../src/services/ticket-batch.service.js";
import { ticketDesignService } from "../src/services/ticket-design.service.js";
import { REGISTRATION_CODE_PATTERN } from "../src/utils/registration-code.js";
import { eventRow, IDS, organizationRow, registrationRow, ticketTypeRow } from "./helpers/fixtures.js";

/**
 * Printed ticket batches against an in-memory event: places taken, codes, returns and admissions. No database.
 * "Available" below is what checkout would see: the event's capacity minus every place-taking ticket.
 */
const FAKE_TX = { id: "fake-transaction" } as unknown as Transaction;
const KEY = "batch-issue-0001";
const QUICK_FESTIVAL = { status: "PUBLISHED" as const, published_at: new Date("2026-11-01T00:00:00Z"), registration_mode: "QUICK" as const, capacity: 100 };

type State = {
  event: EventRow;
  ticketTypes: TicketTypeRow[];
  windows: TicketTypePriceWindowRow[];
  batches: TicketBatchRow[];
  tickets: RegistrationRow[];
  admitted: Set<string>;
  returned: Map<string, string>;
  locks: string[];
};
let state: State;

function arrange(options: { event?: Partial<EventRow>; ticketType?: Partial<TicketTypeRow>; windows?: TicketTypePriceWindowRow[] } = {}) {
  state = {
    event: eventRow({ ...QUICK_FESTIVAL, ...options.event }),
    ticketTypes: [ticketTypeRow({ price: "500.00", ...options.ticketType })],
    windows: options.windows ?? [],
    batches: [],
    tickets: [],
    admitted: new Set(),
    returned: new Map(),
    locks: [],
  };
  const withType = (batch: TicketBatchRow) => {
    const type = state.ticketTypes.find((row) => row.id === batch.ticket_type_id) as TicketTypeRow;
    return { ...batch, ticketType: { id: type.id, code: type.code, name: type.name } };
  };
  const placeTaking = (filter: (ticket: RegistrationRow) => boolean) => state.tickets.filter((ticket) => (ticket.status === "CONFIRMED" || ticket.status === "HELD") && filter(ticket)).length;

  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  mock.method(eventRepository, "findByOrganizationAndId", async (_o: string, _e: string, repo?: { lock?: boolean }) => {
    if (repo?.lock) state.locks.push("event:lock");
    return { ...state.event };
  });
  mock.method(ticketTypeRepository, "findByEventAndId", async (_o: string, _e: string, id: string, repo?: { lock?: boolean }) => {
    if (repo?.lock) state.locks.push("ticket_type:lock");
    return state.ticketTypes.find((row) => row.id === id) ?? null;
  });
  mock.method(ticketTypePriceWindowRepository, "listByTicketTypes", async (_o: string, _e: string, ids: readonly string[]) => state.windows.filter((row) => ids.includes(row.ticket_type_id)));
  mock.method(ticketOrderRepository, "listExpiredPendingByEvent", async () => []);
  mock.method(registrationRepository, "countConfirmedByEvent", async () => placeTaking(() => true));
  mock.method(registrationRepository, "countConfirmedByTicketType", async (_o: string, _e: string, id: string) => placeTaking((ticket) => ticket.ticket_type_id === id));
  mock.method(registrationRepository, "existingCodes", async (codes: readonly string[]) => {
    return new Set(codes.filter((code) => state.tickets.some((ticket) => ticket.code === code)));
  });
  const createMany = mock.method(registrationRepository, "createMany", async (values: ReadonlyArray<Partial<RegistrationRow>>, repo?: { transaction?: unknown }) => {
    assert.equal(repo?.transaction, FAKE_TX, "the tickets are written with their batch, atomically");
    for (const value of values) state.tickets.push(registrationRow({ ...value, id: `ticket-${state.tickets.length + 1}` }));
  });
  mock.method(registrationRepository, "lockByBatchAndCodes", async (_o: string, _e: string, batchId: string, codes: readonly string[]) => {
    state.locks.push("registrations:lock");
    return state.tickets.filter((ticket) => ticket.batch_id === batchId && codes.includes(ticket.code as string)).map((ticket) => ({ ...ticket }));
  });
  const update = mock.method(registrationRepository, "updateByEventAndId", async (_o: string, _e: string, id: string, values: Partial<RegistrationRow>) => {
    const ticket = state.tickets.find((row) => row.id === id) as RegistrationRow;
    Object.assign(ticket, values);
    return { ...ticket };
  });
  mock.method(registrationRepository, "listByBatch", async (_o: string, _e: string, batchId: string): Promise<BatchTicketRow[]> =>
    state.tickets
      .filter((ticket) => ticket.batch_id === batchId)
      .map((ticket) => ({
        id: ticket.id,
        code: ticket.code,
        status: ticket.status,
        created_at: ticket.created_at,
        admission: state.admitted.has(ticket.id) ? { admitted_at: new Date() } : null,
        batchReturn: state.returned.has(ticket.id) ? { returned_at: new Date() } : null,
      })),
  );
  mock.method(ticketAdmissionRepository, "findByRegistration", async (_o: string, id: string) => (state.admitted.has(id) ? ({ id: `admission-${id}` } as never) : null));
  mock.method(ticketBatchRepository, "findByKey", async (_o: string, key: string) => state.batches.find((batch) => batch.idempotency_key === key) ?? null);
  mock.method(ticketBatchRepository, "findByEventAndId", async (_o: string, eventId: string, id: string) => {
    const batch = state.batches.find((row) => row.id === id && row.event_id === eventId);
    return batch ? withType(batch) : null;
  });
  mock.method(ticketBatchRepository, "listByEvent", async () => ({ rows: [...state.batches].reverse().map(withType), count: state.batches.length }));
  mock.method(ticketBatchRepository, "maxNumberByEvent", async () => Math.max(0, ...state.batches.map((batch) => batch.number)));
  const createBatch = mock.method(ticketBatchRepository, "create", async (values: Omit<TicketBatchRow, "id" | "created_at" | "updated_at">) => {
    const batch = { ...values, id: `batch-${state.batches.length + 1}`, created_at: new Date(), updated_at: new Date() } as TicketBatchRow;
    state.batches.push(batch);
    return batch;
  });
  const createReturn = mock.method(ticketBatchRepository, "createReturn", async (values: { registration_id: string; batch_id: string }) => {
    assert.ok(!state.returned.has(values.registration_id), "a code is returned once (uq_ticket_batch_return_registration)");
    state.returned.set(values.registration_id, values.batch_id);
    return values as never;
  });
  mock.method(ticketBatchRepository, "findReturnByRegistration", async (_o: string, id: string) => (state.returned.has(id) ? ({ id: `return-${id}` } as never) : null));
  mock.method(ticketBatchRepository, "countReturnsByBatches", async (_o: string, ids: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const batchId of state.returned.values()) if (ids.includes(batchId)) counts.set(batchId, (counts.get(batchId) ?? 0) + 1);
    return counts;
  });
  mock.method(ticketBatchRepository, "countAdmissionsByBatches", async (_o: string, ids: readonly string[]) => {
    const counts = new Map<string, number>();
    for (const ticket of state.tickets) {
      if (ticket.batch_id && ids.includes(ticket.batch_id) && state.admitted.has(ticket.id)) counts.set(ticket.batch_id, (counts.get(ticket.batch_id) ?? 0) + 1);
    }
    return counts;
  });
  mock.method(organizationRepository, "findById", async () => organizationRow({ name: "Selam Events" }));
  mock.method(ticketDesignService, "getTicketDesign", async () => null);
  // Issuing a batch must never touch orders, SMS, retry keys of checkout or the buyer allowance.
  const untouched = [
    mock.method(ticketOrderRepository, "create", async () => assert.fail("no order for a printed batch")),
    mock.method(messageOutboxRepository, "create", async () => assert.fail("no SMS for a printed batch")),
    mock.method(submissionKeyRepository, "create", async () => assert.fail("the batch keeps its own retry key")),
    mock.method(registrationRepository, "countConfirmedByBuyerMobile", async () => assert.fail("printed tickets use no buyer allowance")),
  ];
  return { createMany, createBatch, createReturn, update, untouched };
}

const available = () => (state.event.capacity as number) - state.tickets.filter((ticket) => ticket.status === "CONFIRMED" || ticket.status === "HELD").length;
const issueInput = (body: Partial<{ ticket_type_id: string; quantity: number; price_amount: string }> = {}, key = KEY) => ({
  organizationId: IDS.orgA,
  eventId: IDS.event,
  body: { ticket_type_id: IDS.ticketType, quantity: 30, ...body },
  idempotencyKey: key,
  actorId: IDS.user,
});
const codesOf = (batchId: string) => state.tickets.filter((ticket) => ticket.batch_id === batchId).map((ticket) => ticket.code as string);

afterEach(() => mock.restoreAll());

test("acceptance: 100 places, a batch of 30 leaves 70; a reprint leaves 70; 5 returned leaves 75; a repeat return or 12 admissions leave 75; counts 30/5/12", async () => {
  arrange();
  assert.equal(available(), 100);
  const { batch, outcome } = await ticketBatchService.issue(issueInput());
  assert.deepEqual([outcome, batch.number, batch.quantity, batch.price, batch.counts], ["CREATED", 1, 30, { amount: "500.00", currency: "ETB" }, { issued: 30, returned: 0, scanned: 0, outstanding: 30 }]);
  assert.equal(available(), 70);

  const printed = await ticketBatchService.print(IDS.orgA, IDS.event, batch.id);
  const reprinted = await ticketBatchService.print(IDS.orgA, IDS.event, batch.id);
  assert.deepEqual(reprinted.tickets, printed.tickets, "a reprint shows the original codes");
  assert.equal(printed.tickets.length, 30);
  assert.equal(available(), 70, "printing takes no place");

  const codes = codesOf(batch.id);
  const unsold = codes.slice(0, 5);
  const first = await ticketBatchService.returnCodes(IDS.orgA, IDS.event, batch.id, { codes: unsold }, IDS.user);
  assert.deepEqual(first.results.map((entry) => entry.outcome), Array(5).fill("RETURNED"));
  assert.equal(available(), 75);
  const again = await ticketBatchService.returnCodes(IDS.orgA, IDS.event, batch.id, { codes: unsold }, IDS.user);
  assert.deepEqual(again.results.map((entry) => entry.outcome), Array(5).fill("ALREADY_RETURNED"));
  assert.equal(available(), 75, "a repeated return frees nothing twice");

  // Twelve guests enter with tickets of the batch: an admission never changes the ticket, so its place stays taken.
  for (const ticket of state.tickets.filter((row) => row.batch_id === batch.id && row.status === "CONFIRMED").slice(0, 12)) state.admitted.add(ticket.id);
  assert.equal(available(), 75);
  const counted = await ticketBatchService.get(IDS.orgA, IDS.event, batch.id);
  assert.deepEqual(counted.counts, { issued: 30, returned: 5, scanned: 12, outstanding: 13 });
  const sheet = await ticketBatchService.print(IDS.orgA, IDS.event, batch.id);
  assert.deepEqual(
    [sheet.tickets.filter((ticket) => ticket.state === "RETURNED").length, sheet.tickets.filter((ticket) => ticket.state === "ADMITTED").length, sheet.tickets.filter((ticket) => ticket.state === "AVAILABLE").length],
    [5, 12, 13],
  );
});

test("each ticket is CONFIRMED with its own code from the shared code space, the batch's price, no order and no holder; a taken code is drawn again", async () => {
  const calls = arrange();
  state.tickets.push(registrationRow({ id: "online-1", code: "K7M2Q9XP" }));
  let collided = false;
  const lookups = mock.method(registrationRepository, "existingCodes", async (codes: readonly string[]) => {
    // The first round collides on one code: it must be replaced, not reused.
    if (collided) return new Set<string>();
    collided = true;
    return new Set(codes.slice(0, 1));
  });
  const { batch } = await ticketBatchService.issue(issueInput({ quantity: 10 }));
  const rows = state.tickets.filter((ticket) => ticket.batch_id === batch.id);
  assert.equal(rows.length, 10);
  assert.equal(new Set(rows.map((ticket) => ticket.code)).size, 10, "unique codes");
  for (const ticket of rows) {
    assert.match(ticket.code as string, REGISTRATION_CODE_PATTERN);
    assert.deepEqual(
      [ticket.status, ticket.source, ticket.registered_by, ticket.order_id, ticket.person_id, ticket.price_amount, ticket.currency],
      ["CONFIRMED", "STAFF", IDS.user, null, null, "500.00", "ETB"],
    );
  }
  assert.equal(calls.createMany.mock.callCount(), 1, "the whole batch in one write");
  assert.deepEqual(lookups.mock.calls.map((entry) => entry.arguments[0].length), [10, 1], "one lookup for the batch, one more for the replaced code");
  for (const spy of calls.untouched) assert.equal(spy.mock.callCount(), 0);
});

test("locks: the event, then the ticket type for an issue; the event, the ticket type, then the tickets for a return", async () => {
  arrange();
  const { batch } = await ticketBatchService.issue(issueInput({ quantity: 2 }));
  assert.deepEqual(state.locks, ["event:lock", "ticket_type:lock"]);
  state.locks = [];
  await ticketBatchService.returnCodes(IDS.orgA, IDS.event, batch.id, { codes: codesOf(batch.id) }, IDS.user);
  assert.deepEqual(state.locks, ["event:lock", "ticket_type:lock", "registrations:lock"]);
});

test("a retried issue returns the original batch; the same key with another body is refused; nothing is issued twice", async () => {
  const calls = arrange();
  const first = await ticketBatchService.issue(issueInput());
  const retried = await ticketBatchService.issue(issueInput());
  assert.deepEqual([retried.outcome, retried.batch.id], ["REPLAYED", first.batch.id]);
  await assert.rejects(ticketBatchService.issue(issueInput({ quantity: 31 })), IdempotencyKeyReusedError);
  assert.equal(calls.createBatch.mock.callCount(), 1);
  assert.equal(available(), 70);
});

test("the batch must fit the event and the ticket type, counting existing tickets and active holds; nothing is written otherwise", async () => {
  let calls = arrange({ event: { capacity: 40 } });
  state.tickets.push(...Array.from({ length: 15 }, (_, index) => registrationRow({ id: `online-${index}`, code: null, status: index < 5 ? "HELD" : "CONFIRMED" })));
  await assert.rejects(ticketBatchService.issue(issueInput()), (error: unknown) => error instanceof CapacityReachedError && (error.details as { scope: string; remaining: number }).remaining === 25);
  assert.deepEqual([calls.createBatch.mock.callCount(), calls.createMany.mock.callCount()], [0, 0]);
  mock.restoreAll();

  calls = arrange({ ticketType: { capacity: 10 } });
  await assert.rejects(ticketBatchService.issue(issueInput({ quantity: 11 })), (error: unknown) => error instanceof CapacityReachedError && (error.details as { scope: string }).scope === "TICKET_TYPE");
  assert.equal(calls.createBatch.mock.callCount(), 0);
});

test("anonymous batches need every attendee detail to be optional: QUICK, or DETAILED with nothing required", async () => {
  arrange({ event: { registration_mode: "DETAILED", holder_fields: { name: "REQUIRED", mobile: "OPTIONAL", email: "OPTIONAL", affiliation: "HIDDEN", country: "HIDDEN" } } });
  await assert.rejects(ticketBatchService.issue(issueInput()), (error: unknown) => error instanceof HolderDetailsRequiredError && JSON.stringify((error.details as { required: string[] }).required) === JSON.stringify(["name"]));
  mock.restoreAll();

  arrange({ event: { registration_mode: "DETAILED", holder_fields: { name: "OPTIONAL", mobile: "OPTIONAL", email: "OPTIONAL", affiliation: "HIDDEN", country: "HIDDEN" } } });
  assert.equal((await ticketBatchService.issue(issueInput())).outcome, "CREATED", "a festival with optional names can print blank tickets");
});

test("2 December 2026: a required custom question alone blocks anonymous batches; with every question optional or hidden they print", async () => {
  const session = "c0000000-0000-4000-8000-000000000001";
  const form = (setting: "REQUIRED" | "OPTIONAL" | "HIDDEN") => ({
    version: 1 as const,
    source: { kind: "BLANK" as const, id: null, name: null },
    questions: [
      { id: "name" as const, kind: "BUILT_IN" as const, setting: "OPTIONAL" as const },
      { id: "mobile" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
      { id: "email" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
      { id: "affiliation" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
      { id: "country" as const, kind: "BUILT_IN" as const, setting: "HIDDEN" as const },
      { id: session, kind: "CHOICE" as const, prompt: "Which session will you attend?", options: [{ id: "c0000000-0000-4000-8000-000000000002", label: "Morning" }, { id: "c0000000-0000-4000-8000-000000000003", label: "Afternoon" }], setting },
    ],
  });
  arrange({ event: { registration_mode: "DETAILED", registration_form: form("REQUIRED") } });
  await assert.rejects(ticketBatchService.issue(issueInput()), (error: unknown) => {
    const details = (error as HolderDetailsRequiredError).details as { required: string[]; questions: Array<{ label: string }> };
    return error instanceof HolderDetailsRequiredError && details.required.join() === session && details.questions[0]?.label === "Which session will you attend?";
  });
  mock.restoreAll();

  for (const setting of ["OPTIONAL", "HIDDEN"] as const) {
    arrange({ event: { registration_mode: "DETAILED", registration_form: form(setting) } });
    assert.equal((await ticketBatchService.issue(issueInput())).outcome, "CREATED", setting);
    mock.restoreAll();
  }
});

test("DRAFT and PUBLISHED events can print (the online sales window doesn't matter); CLOSED, CANCELLED, ended events and inactive ticket types can't", async () => {
  for (const event of [{ status: "DRAFT" as const }, { registration_closes_at: new Date(Date.now() - 1000) }, { online_sales: false }]) {
    arrange({ event });
    assert.equal((await ticketBatchService.issue(issueInput({ quantity: 1 }))).outcome, "CREATED", JSON.stringify(event));
    mock.restoreAll();
  }
  for (const event of [{ status: "CLOSED" as const }, { status: "CANCELLED" as const }, { ends_at: new Date(Date.now() - 1000) }]) {
    arrange({ event });
    await assert.rejects(ticketBatchService.issue(issueInput({ quantity: 1 })), InvalidEventStateError, JSON.stringify(event));
    mock.restoreAll();
  }
  arrange({ ticketType: { is_active: false } });
  await assert.rejects(ticketBatchService.issue(issueInput({ quantity: 1 })), TicketTypeInactiveError);
});

test("the face value: the price in effect now by default (a scheduled window counts), or the one given; free works; later price changes don't touch it", async () => {
  const now = Date.now();
  const window: TicketTypePriceWindowRow = {
    id: "window-1",
    organization_id: IDS.orgA,
    event_id: IDS.event,
    ticket_type_id: IDS.ticketType,
    starts_at: new Date(now - 60_000),
    ends_at: new Date(now + 60_000),
    price: "300.00",
    percent: null,
    created_at: new Date(),
    created_by: null,
  };
  arrange({ windows: [window] });
  const early = await ticketBatchService.issue(issueInput({ quantity: 2 }));
  assert.deepEqual(early.batch.price, { amount: "300.00", currency: "ETB" });
  const free = await ticketBatchService.issue(issueInput({ quantity: 2, price_amount: "0.00" }, "batch-issue-0002"));
  assert.deepEqual([free.batch.number, free.batch.price.amount], [2, "0.00"]);
  state.ticketTypes = [ticketTypeRow({ price: "700.00" })];
  state.windows = [];
  const reprint = await ticketBatchService.print(IDS.orgA, IDS.event, early.batch.id);
  assert.equal(reprint.batch.price.amount, "300.00", "a reprint keeps the batch's original face value");
});

test("returns: an admitted ticket can't come back, an event-voided one neither, a foreign code isn't in the batch; a cancelled event refuses", async () => {
  const calls = arrange();
  const { batch } = await ticketBatchService.issue(issueInput({ quantity: 3 }));
  const [used, voided, unsold] = state.tickets.filter((ticket) => ticket.batch_id === batch.id);
  state.admitted.add((used as RegistrationRow).id); // the gate scan won the race
  Object.assign(voided as RegistrationRow, { status: "CANCELLED", cancelled_at: new Date() });
  const result = await ticketBatchService.returnCodes(
    IDS.orgA,
    IDS.event,
    batch.id,
    { codes: [(used as RegistrationRow).code as string, (voided as RegistrationRow).code as string, (unsold as RegistrationRow).code as string, "ZZZZZZZZ", (unsold as RegistrationRow).code as string] },
    IDS.user,
  );
  assert.deepEqual(result.results.map((entry) => entry.outcome), ["ALREADY_ADMITTED", "NOT_RETURNABLE", "RETURNED", "NOT_IN_BATCH"], "duplicates count once");
  assert.equal(calls.update.mock.callCount(), 1, "only the unsold one is voided");
  assert.deepEqual(result.batch.counts, { issued: 3, returned: 1, scanned: 1, outstanding: 1 });
  mock.restoreAll();

  arrange({ event: { status: "CANCELLED" } });
  await assert.rejects(ticketBatchService.returnCodes(IDS.orgA, IDS.event, "batch-1", { codes: ["K7M2Q9XP"] }, IDS.user), InvalidEventStateError);
});

test("the list shows every batch with its counts, newest first, and never a code", async () => {
  arrange();
  await ticketBatchService.issue(issueInput({ quantity: 4 }));
  await ticketBatchService.issue(issueInput({ quantity: 6 }, "batch-issue-0002"));
  const { rows, count } = await ticketBatchService.list(IDS.orgA, IDS.event, { page: 1, pageSize: 20 });
  assert.deepEqual([count, rows.map((row) => [row.number, row.counts.issued])], [2, [[2, 6], [1, 4]]]);
  const text = JSON.stringify(rows);
  for (const code of state.tickets.map((ticket) => ticket.code as string)) assert.ok(!text.includes(code), "no live code in a count summary");
});
