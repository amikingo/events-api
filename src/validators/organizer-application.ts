import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { APPLICATION_STATUSES, EVENTS_RUN, ORGANIZER_TYPES, TYPICAL_ATTENDANCE } from "../utils/organizer-application.js";
import { contactEmailSchema, nullableText, paginationQuerySchema, uuidSchema } from "./common.js";
import { slugSchema } from "./organization.js";

const link = z.string().trim().min(1).max(255).optional();

export const organizerApplicationSubmitSchema = z.strictObject({
  email: contactEmailSchema,
  organization_name: z.string().trim().min(1).max(255),
  organizer_type: z.enum(ORGANIZER_TYPES),
  description: nullableText(4000),
  social_links: z.strictObject({ website: link, facebook: link, instagram: link, telegram: link, tiktok: link }).optional(),
  trade_license_number: nullableText(80),
  tin: nullableText(40),
  city: z.string().trim().min(1).max(120),
  address: nullableText(255),
  contact_role: nullableText(80),
  /** The id from uploading the business licence, if one was uploaded. */
  document_id: uuidSchema.optional(),
  events_run: z.enum(EVENTS_RUN),
  typical_attendance: z.enum(TYPICAL_ATTENDANCE),
  experience: nullableText(4000),
  categories: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
  /** Where ticket money should go; all three together, or left out. */
  payout: z
    .strictObject({
      bank_name: z.string().trim().min(1).max(120),
      account_name: z.string().trim().min(1).max(150),
      account_number: z
        .string()
        .trim()
        .regex(/^[0-9]{6,30}$/, "Use the account number's digits only (6 to 30)"),
    })
    .optional(),
  /** Which text of the terms the person agreed to. */
  terms_version: z.string().trim().min(1).max(20),
  accept_terms: z.literal(true, "Accept the terms to send your application"),
});

export const organizerApplicationListQuerySchema = paginationQuerySchema.extend({ status: z.enum(APPLICATION_STATUSES).optional() });
const applicationIdParamsSchema = z.strictObject({ applicationId: uuidSchema });
/** The web address is made from the organization's name; send one for a name with no Latin letters. */
export const organizerApplicationApproveSchema = z.strictObject({ slug: slugSchema.optional() });
export const organizerApplicationRejectSchema = z.strictObject({ reason: z.string().trim().min(3).max(1000) });

export type OrganizerApplicationSubmitInput = z.output<typeof organizerApplicationSubmitSchema>;
export type OrganizerApplicationListQuery = z.output<typeof organizerApplicationListQuerySchema>;
export type OrganizerApplicationApproveInput = z.output<typeof organizerApplicationApproveSchema>;
export type OrganizerApplicationRejectInput = z.output<typeof organizerApplicationRejectSchema>;

/** The applicant is whoever the access token says: nothing about identity is sent. */
export const getMyOrganizerApplicationRequest = {} satisfies RequestContract;
export const submitOrganizerApplicationRequest = { body: organizerApplicationSubmitSchema } satisfies RequestContract;
/** The file arrives as multipart/form-data and is checked by the service. */
export const uploadOrganizerDocumentRequest = {} satisfies RequestContract;
export const listOrganizerApplicationsRequest = { query: organizerApplicationListQuerySchema } satisfies RequestContract;
export const getOrganizerApplicationRequest = { params: applicationIdParamsSchema } satisfies RequestContract;
export const getOrganizerApplicationDocumentRequest = { params: applicationIdParamsSchema } satisfies RequestContract;
export const approveOrganizerApplicationRequest = { params: applicationIdParamsSchema, body: organizerApplicationApproveSchema } satisfies RequestContract;
export const rejectOrganizerApplicationRequest = { params: applicationIdParamsSchema, body: organizerApplicationRejectSchema } satisfies RequestContract;
