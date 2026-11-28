import { createHmac, timingSafeEqual } from "node:crypto";
import { receiptConfig } from "../config/receipt.js";

/** 20 hex characters: 80 bits, short enough for an SMS and far past guessing. */
export const RECEIPT_KEY_LENGTH = 20;

/** The key that opens one order's receipt (and nothing else: it is not the order token). */
function keyFor(reference: string): string {
  return createHmac("sha256", receiptConfig.signingKey).update(reference).digest("hex").slice(0, RECEIPT_KEY_LENGTH);
}

/** Constant-time comparison of a presented key with the order's. */
function matches(reference: string, key: string): boolean {
  const presented = Buffer.from(key, "utf8");
  const expected = Buffer.from(keyFor(reference), "utf8");
  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

/**
 * `{ORDER_RECEIPT_URL}/{reference}?k={key}`, or null when no receipt page is configured. A query parameter, not a
 * `#`, as bookings does: some SMS apps cut a link at the `#`.
 */
function urlFor(reference: string): string | null {
  return receiptConfig.baseUrl === null ? null : `${receiptConfig.baseUrl}/${reference}?k=${keyFor(reference)}`;
}

export const receiptLink = { keyFor, matches, urlFor };
