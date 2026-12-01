import type { EventRow } from "../models/event.js";
import { eventDisplayStatus, type EventDisplayStatus } from "./event.mapper.js";

/**
 * The one-ticket page behind a ticket's QR link (1 December 2026): that pass and its event, nothing else. Never the
 * holder or buyer, the price, the order, payment, receipt, other tickets, or whether the ticket was used at the door.
 */
export type PublicTicketDto = {
  code: string;
  ticket_type: { name: string };
  event: {
    name: string;
    slug: string;
    starts_at: Date | null;
    ends_at: Date | null;
    doors_open_at: Date | null;
    timezone: string;
    display_status: EventDisplayStatus;
    venue: { name: string; address: string | null; city: string | null } | null;
    organization: { name: string; slug: string };
  };
};

export function toPublicTicketDto(input: {
  code: string;
  ticketTypeName: string;
  event: EventRow;
  venue: { name: string; address: string | null; city: string | null } | null;
  organization: { name: string; slug: string };
  now: Date;
}): PublicTicketDto {
  const { event } = input;
  return {
    code: input.code,
    ticket_type: { name: input.ticketTypeName },
    event: {
      name: event.name,
      slug: event.slug,
      starts_at: event.starts_at,
      ends_at: event.ends_at,
      doors_open_at: event.doors_open_at,
      timezone: event.timezone,
      display_status: eventDisplayStatus(event, input.now),
      venue: input.venue,
      organization: input.organization,
    },
  };
}
