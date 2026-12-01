import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { paginationQuerySchema } from "./common.js";

/** Reads by an organizer's website. No organization in any of them: the key names it. */
export const websiteEventsQuerySchema = paginationQuerySchema;

/** Each event's totals take a few counts, so a page is small. */
export const websiteTotalsQuerySchema = z.strictObject({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(25).default(25),
});

export type WebsiteEventsQuery = z.output<typeof websiteEventsQuerySchema>;
export type WebsiteTotalsQuery = z.output<typeof websiteTotalsQuerySchema>;

// One contract per endpoint (see middleware/validate.ts).
export const getWebsiteContextRequest = {} satisfies RequestContract;
export const listWebsiteEventsRequest = { query: websiteEventsQuerySchema } satisfies RequestContract;
export const listWebsiteEventTotalsRequest = { query: websiteTotalsQuerySchema } satisfies RequestContract;
