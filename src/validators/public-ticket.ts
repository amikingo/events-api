import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { ticketCodeSchema } from "./check-in.js";

/** A ticket's QR link (`{site}/t/{code}`) opens the one-ticket page, which asks for the ticket by its code. */
export const publicTicketParamsSchema = z.strictObject({ code: ticketCodeSchema });

// One contract per endpoint (see middleware/validate.ts).
export const getPublicTicketRequest = { params: publicTicketParamsSchema } satisfies RequestContract;
