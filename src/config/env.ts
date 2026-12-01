import { isAbsolute } from "node:path";
import { z } from "zod";
import { StartupConfigError } from "../errors/app-errors.js";

/** Comma-separated list; trims items and trailing slashes (origins). */
const csv = z
  .string()
  .transform((value) =>
    value
      .split(",")
      .map((item) => item.trim().replace(/\/$/, ""))
      .filter(Boolean),
  );

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(5000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(10).default(0),
  JSON_BODY_LIMIT: z.string().default("1mb"),
  CORS_ALLOWED_ORIGINS: csv.default([]),
  API_DOCS_ENABLED: z.stringbool().default(true),

  POSTGRES_HOST: z.string().min(1),
  POSTGRES_PORT: z.coerce.number().int().min(1).max(65_535).default(5432),
  POSTGRES_DATABASE: z.string().min(1),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  POSTGRES_SSL: z.enum(["disable", "no-verify", "verify-full"]).default("disable"),
  POSTGRES_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),

  APP_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),

  // Base URL without /v1, e.g. https://auth.cheche.et/api: the client adds /v1/... itself.
  CENTRAL_AUTH_API: z
    .url()
    .refine((value) => !/\/v1\/?$/i.test(value), "must not end in /v1: the client adds /v1/... itself"),
  // auth-cheche's shared secret (same name there). Verifies Central Auth tokens and signs this API's own
  // tokens (one secret, like bookings_api).
  APP_AUTH_TOKEN: z.string().min(32),
  CENTRAL_AUTH_SERVICE_ID: z.uuid(),
  CENTRAL_AUTH_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(10_000),

  AUTH_REFRESH_COOKIE_SECURE: z.stringbool().optional(),
  AUTH_REFRESH_COOKIE_SAME_SITE: z.enum(["strict", "lax", "none"]).default("lax"),
  AUTH_REFRESH_COOKIE_DOMAIN: z.string().min(1).optional(),
  AUTH_REFRESH_TTL_SECONDS: z.coerce.number().int().min(60).max(604_800).default(86_400),
  AUTH_REFRESH_TRUSTED_ORIGINS: csv.default([]),
  // Proxy path prefix put in front of every auth cookie path, e.g. "/api" -> "/api/v1/auth/staff".
  AUTH_REFRESH_COOKIE_PATH_PREFIX: z
    .string()
    .regex(/^(\/[A-Za-z0-9._~-]+)+$/, "must look like /segment[/segment], with no // and no trailing /")
    .optional(),
  // How long a "Central Auth confirmed this person" cookie lets staff refresh skip Central. 0 = always ask Central.
  AUTH_CENTRAL_SESSION_TTL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(21_600),
  // Where uploaded files live (e.g. event covers). Default /assets/uploads, as in bookings_api. Must be absolute:
  // in production it is a mounted volume; a folder inside the app would be wiped on every redeploy.
  FILES_DIR: z
    .string()
    .trim()
    .refine((value) => isAbsolute(value), "must be an absolute path, e.g. /assets/uploads (never a folder inside the app)")
    .optional(),

  // Confirmation SMS (Phase 4c). `log` (the default) only logs the text; `afromessage` sends through Cheche's
  // platform AfroMessage account and then needs the three PLATFORM_SMS_* values (same names as bookings_api; no
  // defaults in code; the token is never logged).
  SMS_DELIVERY: z.enum(["log", "afromessage"]).default("log"),
  PLATFORM_SMS_AFROMESSAGE_TOKEN: z.string().min(1).optional(),
  PLATFORM_SMS_AFROMESSAGE_FROM_ID: z.string().min(1).optional(),
  PLATFORM_SMS_SENDER: z.string().min(1).optional(),
  SMS_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(10_000),
  // Platform-wide cap on SMS sent in a rolling 24 hours; over it, messages are SKIPPED (registrations still stand).
  SMS_DAILY_LIMIT: z.coerce.number().int().min(1).max(1_000_000).default(2000),
  OUTBOX_WORKER_ENABLED: z.stringbool().default(true),
  OUTBOX_POLL_INTERVAL_MS: z.coerce.number().int().min(1000).max(600_000).default(10_000),

  // Paid checkout through Cheche Pay v2 (Phase 7 step 3b), as bookings_api: each organizer's own secret key (saved
  // encrypted by the Super Admin) starts payments (transactions/initialize) and confirms them (merchant-verify).
  // All optional: without the finance base URL or the credentials key, paid sales are simply unavailable.
  // - CHECHE_PAY_FINANCE_BASE_URL: Cheche Pay's v2 API base (from Cheche Pay).
  // - CHECHE_PAY_CREDENTIALS_KEY: 32 bytes (64 hex characters or base64) that encrypt the stored keys. Generate with
  //   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))". Changing it makes saved keys unreadable.
  // - CHECHE_PAY_CALLBACK_URL (as bookings): where Cheche Pay calls us, with {organization_id}, e.g.
  //   https://api.example/v1/payments/cheche/webhook/{organization_id}, or ending in /webhook (the id is added).
  // - CHECHE_PAY_RETURN_URL (as bookings): where Cheche Pay sends the buyer back, with {tx_ref} and/or {reference}
  //   (our order page needs the reference), e.g. https://events.example/orders/{reference}?tx_ref={tx_ref}; without
  //   placeholders, ?reference=…&tx_ref=… is added.
  // - PAYMENT_RETURN_URL and PUBLIC_API_BASE_URL: the older names, still read when the new ones are unset (deprecated).
  // Held places are released after PAYMENT_HOLD_MINUTES.
  CHECHE_PAY_FINANCE_BASE_URL: z.url().optional(),
  CHECHE_PAY_CREDENTIALS_KEY: z
    .string()
    .trim()
    .refine(
      (value) => /^[0-9a-fA-F]{64}$/.test(value) || (/^[A-Za-z0-9+/]+={0,2}$/.test(value) && Buffer.from(value, "base64").length === 32),
      "must be 32 bytes: 64 hex characters or base64",
    )
    .optional(),
  CHECHE_PAY_CALLBACK_URL: z
    .string()
    .trim()
    .refine((value) => /^https?:\/\//i.test(value), "must be an http(s) address")
    .refine((value) => value.includes("{organization_id}") || /\/webhook\/?$/.test(value), "must contain {organization_id} or end in /webhook")
    .optional(),
  CHECHE_PAY_RETURN_URL: z.string().trim().refine((value) => /^https?:\/\//i.test(value), "must be an http(s) address").optional(),
  PAYMENT_RETURN_URL: z.url().optional(),
  PUBLIC_API_BASE_URL: z.url().optional(),
  CHECHE_PAY_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(45_000),
  PAYMENT_HOLD_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  PAYMENT_WORKER_ENABLED: z.stringbool().default(true),
  PAYMENT_POLL_INTERVAL_MS: z.coerce.number().int().min(5000).max(600_000).default(60_000),

  // The receipt link in the order confirmation SMS: events-web's receipt page, e.g. https://events.example/r. The
  // order reference and its key are added (…/r/{reference}?k={key}). Unset: the SMS carries no link.
  ORDER_RECEIPT_URL: z
    .string()
    .trim()
    .refine((value) => /^https?:\/\//i.test(value), "must be an http(s) address")
    .refine((value) => !/[?#{}]/.test(value), "must be a plain address, without ?, # or placeholders")
    .optional(),

  // events-web's address, e.g. https://events.example, for the sign-in and apply-again links in the organizer
  // decision SMS. Unset: the SMS carries no link.
  WEB_APP_URL: z
    .string()
    .trim()
    .refine((value) => /^https?:\/\//i.test(value), "must be an http(s) address")
    .refine((value) => !/[?#{}]/.test(value), "must be a plain address, without ?, # or placeholders")
    .optional(),
}).superRefine((value, ctx) => {
  if (value.SMS_DELIVERY !== "afromessage") return;
  for (const key of ["PLATFORM_SMS_AFROMESSAGE_TOKEN", "PLATFORM_SMS_AFROMESSAGE_FROM_ID", "PLATFORM_SMS_SENDER"] as const) {
    if (value[key] === undefined) ctx.addIssue({ code: "custom", path: [key], message: "required when SMS_DELIVERY=afromessage" });
  }
});

export type Env = z.output<typeof EnvSchema>;

/**
 * The only place in the codebase that reads `process.env`.
 * Empty strings count as "unset". Errors list keys, never values.
 */
export function parseEnv(source: NodeJS.ProcessEnv): Readonly<Env> {
  const present = Object.fromEntries(
    Object.entries(source).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].trim() !== "",
    ),
  );

  const result = EnvSchema.safeParse(present);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
    throw new StartupConfigError(`Invalid environment configuration:\n  - ${problems.join("\n  - ")}`, {
      keys: result.error.issues.map((issue) => issue.path.join(".")),
    });
  }

  return Object.freeze(result.data);
}

export const env = parseEnv(process.env);
