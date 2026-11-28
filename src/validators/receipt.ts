import { z } from "zod";
import type { RequestContract } from "../middleware/validate.js";
import { publicOrderParamsSchema } from "./payment.js";

/** A receipt: the order reference in the path and the key from the SMS link in `X-Receipt-Key` (kept out of logs). */
export const receiptKeyHeadersSchema = z.object({ "x-receipt-key": z.string().trim().regex(/^[0-9a-f]{20}$/, "The key from the receipt link") });

// One contract per endpoint (see middleware/validate.ts).
export const getPublicReceiptRequest = { params: publicOrderParamsSchema, headers: receiptKeyHeadersSchema } satisfies RequestContract;
