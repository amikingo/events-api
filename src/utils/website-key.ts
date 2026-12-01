import { createHash, randomBytes } from "node:crypto";

/**
 * The keys a website (the web builder) reads an organizer's data with: `evw_` + 32 random bytes. Only the SHA-256 is
 * stored, so a saved key can never be read back; the random part is long enough that a fast hash is safe.
 */

const PREFIX = "evw_";
const PATTERN = /^evw_[A-Za-z0-9_-]{43}$/;

export type NewWebsiteKey = { key: string; hash: string; last4: string };

function hash(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

function generate(): NewWebsiteKey {
  const key = `${PREFIX}${randomBytes(32).toString("base64url")}`;
  return { key, hash: hash(key), last4: key.slice(-4) };
}

/** Cheap shape check, so obvious junk never reaches the database. */
function isWellFormed(key: string): boolean {
  return PATTERN.test(key);
}

export const websiteKeys = { generate, hash, isWellFormed };
