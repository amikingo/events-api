import { env } from "./env.js";

/**
 * events-web's address, for the links in the organizer decision SMS. Unset: the SMS says what to do without a link.
 */
export const webConfig = Object.freeze({
  baseUrl: env.WEB_APP_URL?.replace(/\/+$/, "") ?? null,
});
