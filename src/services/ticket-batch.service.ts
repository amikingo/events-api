import type { Transaction } from "sequelize";
import { HolderDetailsRequiredError, IdempotencyKeyReusedError, InvalidEventStateError, TicketTypeInactiveError } from "../errors/app-errors.js";
import {
  batchCounts,
  toBatchPrintTickets,
  toTicketBatchDto,
  type TicketBatchDto,
  type TicketBatchPrintDto,
} from "../mappers/ticket-batch.mapper.js";
import type { EventRow } from "../models/event.js";
import type { RegistrationRow } from "../models/registration.js";
import type { TicketBatchRow } from "../models/ticket-batch.js";
import { eventRepository } from "../repositories/event.repository.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import { registrationRepository } from "../repositories/registration.repository.js";
import { ticketAdmissionRepository } from "../repositories/ticket-admission.repository.js";
import { ticketBatchRepository, type TicketBatchWithType } from "../repositories/ticket-batch.repository.js";
import { ticketTypeRepository } from "../repositories/ticket-type.repository.js";
import { venueRepository } from "../repositories/venue.repository.js";
import { buildPagination } from "../utils/pagination.js";
import { generateRegistrationCode } from "../utils/registration-code.js";
import { effectiveForm, requiredQuestions } from "../utils/registration-form.js";
import { requestHash } from "../utils/request-hash.js";
import type { TicketBatchCreateInput, TicketBatchListQuery, TicketBatchReturnInput } from "../validators/ticket-batch.js";
import { ensureFound, runTransaction } from "./helpers.js";
import { ticketDesignService } from "./ticket-design.service.js";
import { ticketing } from "./ticketing.js";

/**
 * Printed ticket batches. Staff set aside some of an event's places as paper tickets of one ticket type, at one face
 * value, print them and hand them out anywhere; each guest enters with one scan.
 * - A printed ticket is an ordinary CONFIRMED registration with a code from the same platform-wide code space, tied to
 *   its batch instead of an order. Every count of places taken (checkout, capacity edits, the staff summary) reads
 *   registration rows by status, so each printed ticket takes its place exactly once, and the gate admits it under the
 *   usual rules (check-in.service). The per-mobile allowance counts tickets of orders only, so it never applies.
 * - Issuing records no buyer, order, payment, receipt or SMS. No seller or sales location either (pilot rule).
 * - Lock order, the same as every place change: the event FOR UPDATE, then the ticket type, then the tickets. A gate
 *   key-share locks the event, so a return and an admission of the same ticket run one after the other.
 */

/** Code generation: up to this many rounds of fresh draws to replace codes that turn out to be taken. */
const MAX_CODE_ROUNDS = 5;

export type IssueOutcome = "CREATED" | "REPLAYED";

export type TicketBatchIssueInput = {
  organizationId: string;
  eventId: string;
  body: TicketBatchCreateInput;
  idempotencyKey: string;
  actorId: string;
};

/** Outcome of one returned code. */
export type BatchReturnOutcome = "RETURNED" | "ALREADY_RETURNED" | "ALREADY_ADMITTED" | "NOT_RETURNABLE" | "NOT_IN_BATCH";
export type BatchReturnResultDto = { results: Array<{ code: string; outcome: BatchReturnOutcome }>; batch: TicketBatchDto };

/**
 * Anonymous tickets need every attendee question of the event's registration form to be optional or hidden: a form
 * that asks nothing (a QUICK event) qualifies, and so does one whose questions are all optional. A required question,
 * built-in (a name) or custom (a session choice), blocks it: each guest is registered first (a staff order) and their
 * tickets printed. `required` lists the question ids (built-in keys or custom ids), `questions` their wording.
 */
function assertAnonymousTicketsAllowed(event: EventRow): void {
  const questions = requiredQuestions(effectiveForm(event));
  if (questions.length > 0) throw new HolderDetailsRequiredError(undefined, { required: questions.map((question) => question.id), questions });
}

/** DRAFT or PUBLISHED and not ended. The online sales window doesn't apply to paper. */
function assertIssuable(event: EventRow, now: Date): void {
  if (event.status !== "DRAFT" && event.status !== "PUBLISHED") {
    throw new InvalidEventStateError(`Tickets can't be printed for a ${event.status} event`, { status: event.status });
  }
  if (event.ends_at !== null && now >= event.ends_at) {
    throw new InvalidEventStateError("Tickets can't be printed for an event that has ended", { status: event.status, ends_at: event.ends_at });
  }
}

/** `count` codes no ticket on the platform has yet (one lookup per round); uq_registration_code is the backstop. */
async function freeCodes(count: number, transaction: Transaction): Promise<string[]> {
  const codes = new Set<string>();
  for (let round = 0; round < MAX_CODE_ROUNDS && codes.size < count; round += 1) {
    const drawn = new Set<string>();
    while (drawn.size < count - codes.size) {
      const code = generateRegistrationCode();
      if (!codes.has(code)) drawn.add(code);
    }
    const taken = await registrationRepository.existingCodes([...drawn], { transaction });
    for (const code of drawn) if (!taken.has(code)) codes.add(code);
  }
  if (codes.size < count) throw new Error("Could not generate enough free ticket codes");
  return [...codes];
}

async function countsFor(organizationId: string, batches: readonly TicketBatchRow[], transaction: Transaction | null = null) {
  const ids = batches.map((batch) => batch.id);
  const returned = await ticketBatchRepository.countReturnsByBatches(organizationId, ids, { transaction });
  const scanned = await ticketBatchRepository.countAdmissionsByBatches(organizationId, ids, { transaction });
  return (batch: TicketBatchRow) => batchCounts(batch.quantity, returned.get(batch.id) ?? 0, scanned.get(batch.id) ?? 0);
}

async function present(organizationId: string, batch: TicketBatchWithType, transaction: Transaction | null = null): Promise<TicketBatchDto> {
  const countOf = await countsFor(organizationId, [batch], transaction);
  return toTicketBatchDto(batch, countOf(batch));
}

/**
 * Issues a batch: `quantity` CONFIRMED tickets of one ticket type, each with a fresh code, all at the batch's face
 * value, in one transaction. 201 CREATED; the same Idempotency-Key with the same body returns the original batch
 * (REPLAYED, 200) and with another body is refused (409 idempotency_key_reused).
 */
async function issue(input: TicketBatchIssueInput): Promise<{ batch: TicketBatchDto; outcome: IssueOutcome }> {
  const { organizationId, eventId, body, idempotencyKey, actorId } = input;
  const hash = requestHash({ event_id: eventId, body });
  return runTransaction(async (transaction) => {
    // The event first: it serializes retries of the same request and every other place change of the event.
    const event = ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId, { transaction, lock: true }), "Event not found");
    const earlier = await ticketBatchRepository.findByKey(organizationId, idempotencyKey, { transaction });
    if (earlier) {
      if (earlier.event_id !== eventId || earlier.request_hash !== hash) throw new IdempotencyKeyReusedError();
      const original = ensureFound(await ticketBatchRepository.findByEventAndId(organizationId, eventId, earlier.id, { transaction }), "Batch not found");
      return { batch: await present(organizationId, original, transaction), outcome: "REPLAYED" as const };
    }

    const now = new Date();
    assertIssuable(event, now);
    assertAnonymousTicketsAllowed(event);
    await ticketing.releaseExpiredHolds(event, now, transaction);
    const ticketType = ensureFound(
      await ticketTypeRepository.findByEventAndId(organizationId, eventId, body.ticket_type_id, { transaction, lock: true }),
      "Ticket type not found",
    );
    if (!ticketType.is_active) throw new TicketTypeInactiveError(undefined, { ticket_type_code: ticketType.code });
    const price = body.price_amount ?? ticketing.quoteOf(await ticketing.quotePrices(organizationId, eventId, [ticketType], now, { transaction }), ticketType.id).price;
    await ticketing.assertRoom(event, [{ ticketType, quantity: body.quantity }], transaction);

    const batch = await ticketBatchRepository.create(
      {
        organization_id: organizationId,
        event_id: eventId,
        ticket_type_id: ticketType.id,
        number: (await ticketBatchRepository.maxNumberByEvent(organizationId, eventId, { transaction })) + 1,
        quantity: body.quantity,
        price_amount: price,
        currency: ticketType.currency,
        issued_by: actorId,
        issued_at: now,
        idempotency_key: idempotencyKey,
        request_hash: hash,
      },
      { transaction },
    );
    const codes = await freeCodes(body.quantity, transaction);
    await registrationRepository.createMany(
      codes.map((code) => ({
        organization_id: organizationId,
        event_id: eventId,
        person_id: null,
        order_id: null,
        batch_id: batch.id,
        ticket_type_id: ticketType.id,
        status: "CONFIRMED" as const,
        source: "STAFF" as const,
        registered_by: actorId,
        registered_at: now,
        cancelled_at: null,
        code,
        privacy_notice_version: null,
        privacy_notice_shown_at: null,
        consent_purpose: null,
        consent_version: null,
        consented_at: null,
        price_amount: price,
        currency: ticketType.currency,
        created_by: actorId,
        updated_by: actorId,
      })),
      { transaction },
    );
    const created = ensureFound(await ticketBatchRepository.findByEventAndId(organizationId, eventId, batch.id, { transaction }), "Batch not found");
    return { batch: toTicketBatchDto(created, batchCounts(created.quantity, 0, 0)), outcome: "CREATED" as const };
  });
}

/** The event's batches with their counts, newest first. No codes. */
async function list(organizationId: string, eventId: string, query: TicketBatchListQuery): Promise<{ rows: TicketBatchDto[]; count: number }> {
  ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId), "Event not found");
  const { limit, offset } = buildPagination(query);
  const { rows, count } = await ticketBatchRepository.listByEvent(organizationId, eventId, { limit, offset });
  const countOf = await countsFor(organizationId, rows);
  return { rows: rows.map((row) => toTicketBatchDto(row, countOf(row))), count };
}

/** One batch with its counts. No codes. */
async function get(organizationId: string, eventId: string, batchId: string): Promise<TicketBatchDto> {
  const batch = ensureFound(await ticketBatchRepository.findByEventAndId(organizationId, eventId, batchId), "Batch not found");
  return present(organizationId, batch);
}

/**
 * Everything the website needs to print (or reprint) the batch: its tickets' codes and states, the event and its
 * design. Reading never writes anything and takes no place: a reprint shows the original codes.
 */
async function print(organizationId: string, eventId: string, batchId: string): Promise<TicketBatchPrintDto> {
  const event = ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId), "Event not found");
  const batch = ensureFound(await ticketBatchRepository.findByEventAndId(organizationId, eventId, batchId), "Batch not found");
  const organization = ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  const venue = event.venue_id === null ? null : await venueRepository.findByOrganizationAndId(organizationId, event.venue_id);
  const tickets = await registrationRepository.listByBatch(organizationId, eventId, batchId);
  return {
    batch: await present(organizationId, batch),
    event: {
      name: event.name,
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      doors_open_at: event.doors_open_at,
      timezone: event.timezone,
      venue: venue ? { name: venue.name, city: venue.city } : null,
      organization: { name: organization.name },
    },
    design: await ticketDesignService.getTicketDesign(organizationId, eventId),
    tickets: toBatchPrintTickets(tickets),
  };
}

/**
 * Voids one unsold printed ticket under the caller's locks (event, ticket type, the ticket): CANCELLED, so its code no
 * longer admits anyone and one event place and one place of its type come back, plus the return row the batch's
 * "returned" count reads. No payment case: issuing a batch recorded no payment. Shared with the guest list's Return.
 */
async function voidPrintedTicket(event: EventRow, ticket: RegistrationRow, actorId: string | null, transaction: Transaction): Promise<void> {
  if (ticket.batch_id === null) throw new Error("Only a printed ticket can be voided as unsold");
  await registrationRepository.updateByEventAndId(event.organization_id, event.id, ticket.id, { status: "CANCELLED", cancelled_at: new Date(), updated_by: actorId }, { transaction });
  await ticketBatchRepository.createReturn(
    { organization_id: event.organization_id, event_id: event.id, batch_id: ticket.batch_id, registration_id: ticket.id, returned_by: actorId },
    { transaction },
  );
}

/**
 * Unsold printed tickets given back, by their exact codes. Each code gets its own outcome; retrying is harmless
 * (ALREADY_RETURNED). A ticket already admitted at the door can't be returned (ALREADY_ADMITTED), and one voided with
 * a cancelled event neither (NOT_RETURNABLE). A code that isn't this batch's is NOT_IN_BATCH. Refused for a cancelled
 * event (409 invalid_event_state).
 */
async function returnCodes(organizationId: string, eventId: string, batchId: string, input: TicketBatchReturnInput, actorId: string | null): Promise<BatchReturnResultDto> {
  const codes = [...new Set(input.codes)];
  return runTransaction(async (transaction) => {
    const event = ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId, { transaction, lock: true }), "Event not found");
    if (event.status === "CANCELLED") throw new InvalidEventStateError("Tickets of a cancelled event can't be returned", { status: event.status });
    const batch = ensureFound(await ticketBatchRepository.findByEventAndId(organizationId, eventId, batchId, { transaction }), "Batch not found");
    ensureFound(await ticketTypeRepository.findByEventAndId(organizationId, eventId, batch.ticket_type_id, { transaction, lock: true }), "Ticket type not found");
    const tickets = new Map((await registrationRepository.lockByBatchAndCodes(organizationId, eventId, batchId, codes, { transaction })).map((ticket) => [ticket.code, ticket]));

    const results: BatchReturnResultDto["results"] = [];
    for (const code of codes) {
      const ticket = tickets.get(code);
      if (!ticket) {
        results.push({ code, outcome: "NOT_IN_BATCH" });
        continue;
      }
      if (await ticketAdmissionRepository.findByRegistration(organizationId, ticket.id, { transaction })) {
        results.push({ code, outcome: "ALREADY_ADMITTED" });
        continue;
      }
      if (ticket.status !== "CONFIRMED") {
        const returned = await ticketBatchRepository.findReturnByRegistration(organizationId, ticket.id, { transaction });
        results.push({ code, outcome: returned ? "ALREADY_RETURNED" : "NOT_RETURNABLE" });
        continue;
      }
      await voidPrintedTicket(event, ticket, actorId, transaction);
      results.push({ code, outcome: "RETURNED" });
    }
    return { results, batch: await present(organizationId, batch, transaction) };
  });
}

export const ticketBatchService = { issue, list, get, print, returnCodes, voidPrintedTicket };
