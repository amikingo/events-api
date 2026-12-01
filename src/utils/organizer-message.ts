import type { OrganizerApprovedPayload, OrganizerRejectedPayload } from "../models/message-outbox.js";

/** Long names and reasons are cut so the SMS stays short. Plain "..." (an ellipsis character costs a dearer encoding). */
function shortened(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 3).trimEnd()}...`;
}

/**
 * The applicant's application was approved: how to start, one step a line. They sign in with the Cheche account they
 * applied with, under Team sign-in.
 *
 * "Dear Hana, your organizer application for Selam Events is approved.
 *  To start:
 *  1. Open https://…/auth?next=/admin
 *  2. Use Team sign-in with this mobile and your password.
 *  3. Create your first event."
 */
export function organizerApprovedText(payload: OrganizerApprovedPayload, webUrl: string | null): string {
  return [
    `Dear ${shortened(payload.first_name, 30)}, your organizer application for ${shortened(payload.organization_name, 60)} is approved.`,
    "To start:",
    webUrl ? `1. Open ${webUrl}/auth?next=/admin` : "1. Open the sign-in page of our website.",
    "2. Use Team sign-in with this mobile and your password.",
    "3. Create your first event.",
  ].join("\n");
}

/**
 * The application was not approved: the reviewer's reason, and where to apply again.
 *
 * "Dear Hana, your organizer application for Selam Events was not approved.
 *  Reason: We couldn't confirm the trade licence number.
 *  Fix this and apply again: https://…/organizers/register"
 */
export function organizerRejectedText(payload: OrganizerRejectedPayload, webUrl: string | null): string {
  return [
    `Dear ${shortened(payload.first_name, 30)}, your organizer application for ${shortened(payload.organization_name, 60)} was not approved.`,
    `Reason: ${shortened(payload.reason.replace(/\s+/g, " "), 200)}`,
    webUrl ? `Fix this and apply again: ${webUrl}/organizers/register` : "You can fix this and apply again on our website.",
  ].join("\n");
}
