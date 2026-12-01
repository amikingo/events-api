import { DataNotSharedError } from "../errors/app-errors.js";
import { eventDisplayStatus, toWebsiteEventDto, type EventDisplayStatus, type WebsiteEventDto } from "../mappers/event.mapper.js";
import { eventRepository } from "../repositories/event.repository.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import { ticketTypeRepository } from "../repositories/ticket-type.repository.js";
import type { EventRow } from "../models/event.js";
import { buildPagination } from "../utils/pagination.js";
import type { WebsiteEventsQuery, WebsiteTotalsQuery } from "../validators/website-integration.js";
import { ensureFound } from "./helpers.js";
import { publicEventService } from "./public-event.service.js";
import { registrationService } from "./registration.service.js";
import { ticketing } from "./ticketing.js";
import type { WebsiteIdentity, WebsiteSharing } from "./website-key.service.js";

/**
 * What an organizer's website reads with its key. Everything is the key's own organizer, and only what the key
 * shares: upcoming public events, and per-event numbers (never anything about a person, never money taken).
 */

export type WebsiteContextDto = { organization: { id: string; name: string; slug: string }; sharing: WebsiteSharing };

export type WebsiteEventTotalsDto = {
  name: string;
  slug: string;
  starts_at: Date | null;
  ends_at: Date | null;
  timezone: string;
  display_status: EventDisplayStatus;
  /** null when the key doesn't share it. */
  registration: { capacity: number | null; confirmed: number; remaining: number | null } | null;
  check_in: { checked_in: number } | null;
};

/** Totals stay readable this long after an event ends, so attendance can be looked at afterwards. */
const TOTALS_KEPT_MS = 30 * 24 * 60 * 60 * 1000;

async function getContext(website: WebsiteIdentity): Promise<WebsiteContextDto> {
  const organization = ensureFound(await organizationRepository.findById(website.organizationId), "Organization not found");
  return { organization: { id: organization.id, name: organization.name, slug: organization.slug }, sharing: website.sharing };
}

async function listEvents(website: WebsiteIdentity, query: WebsiteEventsQuery): Promise<{ rows: WebsiteEventDto[]; count: number }> {
  if (!website.sharing.events) throw new DataNotSharedError();
  const now = new Date();
  const { limit, offset } = buildPagination(query);
  const { rows, count } = await eventRepository.listPublicCatalog({ now, organizationId: website.organizationId, limit, offset });
  const ticketTypes = await ticketTypeRepository.listActivePublicByEvents(rows);
  const quotes = await ticketing.quotePricesAcrossEvents(ticketTypes, now);
  const events = rows.map((row) =>
    toWebsiteEventDto(
      row,
      ticketTypes.filter((type) => type.organization_id === row.organization_id && type.event_id === row.id),
      now,
      publicEventService.coverOf(row),
      quotes,
    ),
  );
  return { rows: events, count };
}

async function totalsOf(website: WebsiteIdentity, event: EventRow, now: Date): Promise<WebsiteEventTotalsDto> {
  const summary = await registrationService.getRegistrationSummary(website.organizationId, event.id);
  return {
    name: event.name,
    slug: event.slug,
    starts_at: event.starts_at,
    ends_at: event.ends_at,
    timezone: event.timezone,
    display_status: eventDisplayStatus(event, now),
    registration: website.sharing.registration_totals
      ? { capacity: summary.capacity, confirmed: summary.confirmed, remaining: summary.remaining }
      : null,
    check_in: website.sharing.check_in_totals ? { checked_in: summary.checked_in } : null,
  };
}

async function listEventTotals(website: WebsiteIdentity, query: WebsiteTotalsQuery): Promise<{ rows: WebsiteEventTotalsDto[]; count: number }> {
  if (!website.sharing.registration_totals && !website.sharing.check_in_totals) throw new DataNotSharedError();
  const now = new Date();
  const { limit, offset } = buildPagination(query);
  const { rows, count } = await eventRepository.listPublishedEndingAfter(website.organizationId, {
    endsAfter: new Date(now.getTime() - TOTALS_KEPT_MS),
    limit,
    offset,
  });
  // One event at a time: each needs a few counts, and a page must not take every database connection.
  const totals: WebsiteEventTotalsDto[] = [];
  for (const event of rows) totals.push(await totalsOf(website, event, now));
  return { rows: totals, count };
}

export const websiteIntegrationService = { getContext, listEvents, listEventTotals };
