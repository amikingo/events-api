import type { TicketDesignDto } from "./ticket-design.mapper.js";
import type { BatchTicketRow } from "../repositories/registration.repository.js";
import type { TicketBatchWithType } from "../repositories/ticket-batch.repository.js";

/**
 * Printed ticket batches. The summary shapes never carry ticket codes: only the print view (a separately authorized
 * staff request) does.
 */

/**
 * issued: tickets printed (never changes). returned: unsold tickets given back (each voided, its place free again).
 * scanned: tickets admitted at the door (first admissions). outstanding: neither returned nor scanned yet; such a
 * ticket may still be for sale or already with a guest who hasn't arrived.
 */
export type TicketBatchCounts = { issued: number; returned: number; scanned: number; outstanding: number };

export type TicketBatchDto = {
  id: string;
  event_id: string;
  number: number;
  ticket_type: { id: string; code: string; name: string };
  /** The face value printed on every ticket of the batch, fixed when it was issued. */
  price: { amount: string; currency: string };
  quantity: number;
  issued_by: string;
  issued_at: Date;
  counts: TicketBatchCounts;
};

export function batchCounts(quantity: number, returned: number, scanned: number): TicketBatchCounts {
  return { issued: quantity, returned, scanned, outstanding: Math.max(0, quantity - returned - scanned) };
}

export function toTicketBatchDto(row: TicketBatchWithType, counts: TicketBatchCounts): TicketBatchDto {
  return {
    id: row.id,
    event_id: row.event_id,
    number: row.number,
    ticket_type: { id: row.ticketType.id, code: row.ticketType.code, name: row.ticketType.name },
    price: { amount: row.price_amount, currency: row.currency },
    quantity: row.quantity,
    issued_by: row.issued_by,
    issued_at: row.issued_at,
    counts,
  };
}

/**
 * AVAILABLE: valid at the door (not yet used, not returned). ADMITTED: already used. RETURNED: given back unsold, void.
 * CANCELLED: voided with the event.
 */
export type BatchTicketState = "AVAILABLE" | "ADMITTED" | "RETURNED" | "CANCELLED";

export type BatchPrintTicketDto = { code: string; position: number; state: BatchTicketState };

/** What the website needs to draw and print the batch's tickets with the event's design. */
export type TicketBatchPrintDto = {
  batch: TicketBatchDto;
  event: {
    name: string;
    starts_at: Date | null;
    ends_at: Date | null;
    doors_open_at: Date | null;
    timezone: string;
    venue: { name: string; city: string | null } | null;
    organization: { name: string };
  };
  /** The event's saved ticket design; null means the standard designs apply. */
  design: TicketDesignDto | null;
  /** Every ticket of the batch in print order; the QR of each holds its code and nothing else. */
  tickets: BatchPrintTicketDto[];
};

export function batchTicketState(row: BatchTicketRow): BatchTicketState {
  if (row.admission) return "ADMITTED";
  if (row.batchReturn) return "RETURNED";
  return row.status === "CONFIRMED" ? "AVAILABLE" : "CANCELLED";
}

export function toBatchPrintTickets(rows: readonly BatchTicketRow[]): BatchPrintTicketDto[] {
  return rows.map((row, index) => ({ code: row.code ?? "", position: index + 1, state: batchTicketState(row) }));
}
