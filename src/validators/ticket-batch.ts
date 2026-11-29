import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { idempotencyKeySchema, moneyAmountSchema, paginationQuerySchema, uuidSchema } from "./common.js";
import { ticketCodeSchema } from "./check-in.js";
import { eventParamsSchema } from "./event.js";

/** Most tickets one printed batch may hold (the database backstop is ck_ticket_batch_quantity_range). */
export const MAX_TICKETS_PER_BATCH = 500;

/** Most codes one return request may carry. */
export const MAX_CODES_PER_RETURN = 100;

/**
 * Printed ticket batches. Issuing one sets aside `quantity` places of one ticket type as paper tickets.
 * - `price_amount`: the face value printed on each ticket, in the ticket type's currency ("0" is free). Left out, it is
 *   the price a new order pays right now (a scheduled price window counts).
 * - The Idempotency-Key is required: a retried request returns the original batch instead of issuing another.
 * No buyer, seller or sales location is taken (pilot rule).
 */
export const ticketBatchCreateSchema = z.strictObject({
  ticket_type_id: uuidSchema,
  quantity: z.number().int().min(1).max(MAX_TICKETS_PER_BATCH),
  price_amount: moneyAmountSchema.optional(),
});

/** Unsold codes being given back, scanned or typed (lower case and spaces accepted). Duplicates count once. */
export const ticketBatchReturnSchema = z.strictObject({
  codes: z.array(ticketCodeSchema).min(1).max(MAX_CODES_PER_RETURN),
});

export const ticketBatchParamsSchema = eventParamsSchema.extend({ batchId: uuidSchema });

export const ticketBatchHeadersSchema = z.object({ "idempotency-key": idempotencyKeySchema });

export type TicketBatchCreateInput = z.output<typeof ticketBatchCreateSchema>;
export type TicketBatchReturnInput = z.output<typeof ticketBatchReturnSchema>;
export type TicketBatchListQuery = z.output<typeof paginationQuerySchema>;

// One contract per endpoint (see middleware/validate.ts).
export const createTicketBatchRequest = { params: eventParamsSchema, headers: ticketBatchHeadersSchema, body: ticketBatchCreateSchema } satisfies RequestContract;

export const listTicketBatchesRequest = { params: eventParamsSchema, query: paginationQuerySchema } satisfies RequestContract;

export const getTicketBatchRequest = { params: ticketBatchParamsSchema } satisfies RequestContract;

export const printTicketBatchRequest = { params: ticketBatchParamsSchema } satisfies RequestContract;

export const returnTicketBatchRequest = { params: ticketBatchParamsSchema, body: ticketBatchReturnSchema } satisfies RequestContract;
