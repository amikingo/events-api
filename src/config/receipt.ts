import { createHmac } from "node:crypto";
import { env } from "./env.js";

/**
 * The receipt link in the order confirmation SMS. Without ORDER_RECEIPT_URL (events-web's receipt page) no link is
 * sent. The signing key is derived from APP_AUTH_TOKEN for this one use, so links need no secret of their own and
 * nothing is stored; changing APP_AUTH_TOKEN makes old links stop opening.
 */
export const receiptConfig = Object.freeze({
  baseUrl: env.ORDER_RECEIPT_URL?.replace(/\/+$/, "") ?? null,
  signingKey: createHmac("sha256", env.APP_AUTH_TOKEN).update("events-api:order-receipt:v1").digest(),
});
