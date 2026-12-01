import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { organizationIdParamsSchema } from "./common.js";

/**
 * What an organizer's website key shares. Left out when making a key: public events yes, totals no. `events` covers
 * the upcoming public events; the totals are numbers only, never anything about a person.
 */
const sharingShape = {
  events: z.boolean().optional(),
  registration_totals: z.boolean().optional(),
  check_in_totals: z.boolean().optional(),
};

export const websiteKeyCreateSchema = z.strictObject(sharingShape);
export const websiteKeyUpdateSchema = z.strictObject(sharingShape).refine((value) => Object.keys(value).length > 0, "Send at least one field");

export type WebsiteSharingInput = z.output<typeof websiteKeyCreateSchema>;

// One contract per endpoint (see middleware/validate.ts).
export const getWebsiteKeyRequest = { params: organizationIdParamsSchema } satisfies RequestContract;
export const createWebsiteKeyRequest = { params: organizationIdParamsSchema, body: websiteKeyCreateSchema } satisfies RequestContract;
export const updateWebsiteKeyRequest = { params: organizationIdParamsSchema, body: websiteKeyUpdateSchema } satisfies RequestContract;
export const revokeWebsiteKeyRequest = { params: organizationIdParamsSchema } satisfies RequestContract;
