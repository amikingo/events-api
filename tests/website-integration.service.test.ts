import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { DataNotSharedError } from "../src/errors/app-errors.js";
import { eventRepository, type PublicEventRow } from "../src/repositories/event.repository.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { ticketTypePriceWindowRepository } from "../src/repositories/ticket-type-price-window.repository.js";
import { ticketTypeRepository } from "../src/repositories/ticket-type.repository.js";
import { registrationService } from "../src/services/registration.service.js";
import { websiteIntegrationService } from "../src/services/website-integration.service.js";
import type { WebsiteIdentity } from "../src/services/website-key.service.js";
import { eventRow, IDS, organizationRow, ticketTypeRow } from "./helpers/fixtures.js";

/** What a website reads with a key, against mocked repositories: no database. */
afterEach(() => mock.restoreAll());

const website = (sharing: Partial<WebsiteIdentity["sharing"]> = {}): WebsiteIdentity => ({
  organizationId: IDS.orgA,
  keyId: "key-1",
  sharing: { events: true, registration_totals: false, check_in_totals: false, ...sharing },
});

const row: PublicEventRow = {
  ...eventRow({ status: "PUBLISHED", visibility: "PUBLIC", description: "Come along", doors_open_at: new Date("2027-01-01T08:00:00Z") }),
  organization: { name: "Selam Events", slug: "selam-events" },
  venue: null,
  coverFile: null,
};

const summary = { capacity: 100, confirmed: 40, remaining: 60, checked_in: 12, ticket_types: [] };

test("context names the key's organizer and what it shares", async () => {
  const find = mock.method(organizationRepository, "findById", async () => organizationRow({ name: "Selam Events", slug: "selam-events" }));
  const context = await websiteIntegrationService.getContext(website());
  assert.deepEqual(context, {
    organization: { id: IDS.orgA, name: "Selam Events", slug: "selam-events" },
    sharing: { events: true, registration_totals: false, check_in_totals: false },
  });
  assert.equal(find.mock.calls[0]?.arguments[0], IDS.orgA);
});

test("events are the key's organizer's public catalog, with description and times but no checkout settings or ids", async () => {
  const catalog = mock.method(eventRepository, "listPublicCatalog", async () => ({ rows: [row], count: 1 }));
  mock.method(ticketTypeRepository, "listActivePublicByEvents", async () => [ticketTypeRow({ price: "500.00" })]);
  mock.method(ticketTypePriceWindowRepository, "listByTicketTypesAcrossEvents", async () => []);
  const { rows, count } = await websiteIntegrationService.listEvents(website(), { page: 1, pageSize: 20 });
  assert.equal(count, 1);
  assert.equal((catalog.mock.calls[0]?.arguments[0] as { organizationId?: string }).organizationId, IDS.orgA);
  assert.deepEqual(Object.keys(rows[0] ?? {}).sort(), [
    "category", "cover", "description", "display_status", "doors_open_at", "ends_at", "name", "online_sales", "organization",
    "registration_closes_at", "registration_open", "registration_opens_at", "slug", "starts_at", "ticket_types", "timezone", "venue",
  ]);
  assert.equal(rows[0]?.description, "Come along");
  assert.ok(!JSON.stringify(rows).includes(IDS.orgA), "no internal ids");
});

test("events that aren't shared are refused before anything is read", async () => {
  const catalog = mock.method(eventRepository, "listPublicCatalog", async () => ({ rows: [], count: 0 }));
  await assert.rejects(websiteIntegrationService.listEvents(website({ events: false }), { page: 1, pageSize: 20 }), DataNotSharedError);
  assert.equal(catalog.mock.callCount(), 0);
});

test("totals need at least one total shared; each part that isn't is null", async () => {
  const list = mock.method(eventRepository, "listPublishedEndingAfter", async () => ({ rows: [eventRow({ status: "PUBLISHED" })], count: 1 }));
  const read = mock.method(registrationService, "getRegistrationSummary", async () => summary);
  await assert.rejects(websiteIntegrationService.listEventTotals(website(), { page: 1, pageSize: 25 }), DataNotSharedError);
  assert.equal(list.mock.callCount(), 0);

  const onlyRegistrations = await websiteIntegrationService.listEventTotals(website({ registration_totals: true }), { page: 1, pageSize: 25 });
  assert.deepEqual([onlyRegistrations.rows[0]?.registration, onlyRegistrations.rows[0]?.check_in], [{ capacity: 100, confirmed: 40, remaining: 60 }, null]);
  const onlyCheckIns = await websiteIntegrationService.listEventTotals(website({ check_in_totals: true }), { page: 1, pageSize: 25 });
  assert.deepEqual([onlyCheckIns.rows[0]?.registration, onlyCheckIns.rows[0]?.check_in], [null, { checked_in: 12 }]);
  assert.equal(read.mock.calls[0]?.arguments[0], IDS.orgA);
});

test("totals reach back 30 days after an event ends, and only for the key's organizer", async () => {
  const list = mock.method(eventRepository, "listPublishedEndingAfter", async () => ({ rows: [], count: 0 }));
  await websiteIntegrationService.listEventTotals(website({ check_in_totals: true }), { page: 2, pageSize: 10 });
  const [organizationId, filters] = list.mock.calls[0]?.arguments as [string, { endsAfter: Date; limit: number; offset: number }];
  assert.equal(organizationId, IDS.orgA);
  const daysBack = (Date.now() - filters.endsAfter.getTime()) / 86_400_000;
  assert.ok(daysBack > 29.99 && daysBack < 30.01);
  assert.deepEqual([filters.limit, filters.offset], [10, 10]);
});
