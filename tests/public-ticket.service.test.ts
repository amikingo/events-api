import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createApp } from "../src/app.js";
import { NotFoundError } from "../src/errors/app-errors.js";
import type { RegistrationRow } from "../src/models/registration.js";
import { eventRepository } from "../src/repositories/event.repository.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { registrationRepository } from "../src/repositories/registration.repository.js";
import { ticketTypeRepository } from "../src/repositories/ticket-type.repository.js";
import { venueRepository } from "../src/repositories/venue.repository.js";
import { publicTicketService } from "../src/services/public-ticket.service.js";
import { eventRow, organizationRow, registrationRow, ticketTypeRow, venueRow } from "./helpers/fixtures.js";
import { call, withServer } from "./helpers/http.js";

/** The one-ticket page a ticket's QR link opens (1 December 2026), against fakes: no database. */
const CODE = "339GJQTC";
const app = createApp();

afterEach(() => mock.restoreAll());

function arrange(ticket: Partial<RegistrationRow> | null = {}, event: Parameters<typeof eventRow>[0] = {}) {
  mock.method(registrationRepository, "findByCode", async () => (ticket === null ? null : registrationRow({ code: CODE, status: "CONFIRMED", ...ticket })));
  mock.method(eventRepository, "findByOrganizationAndId", async () =>
    eventRow({ name: "Pilot Gala", slug: "pilot-gala", status: "PUBLISHED", published_at: new Date("2026-11-20T00:00:00Z"), venue_id: "venue-1", ...event }),
  );
  mock.method(ticketTypeRepository, "findByEventAndId", async () => ticketTypeRow({ name: "General Admission", price: "2000.00" }));
  mock.method(organizationRepository, "findById", async () => organizationRow({ name: "Selam Events", slug: "selam-events" }));
  mock.method(venueRepository, "findByOrganizationAndId", async () => venueRow({ name: "Skyline Hotel", address: "Bole Road", city: "Addis Ababa" }));
}

test("an issued ticket shows that pass and its event: code, ticket type, dates, door time, venue and organizer", async () => {
  arrange();
  const page = await publicTicketService.get(CODE);
  assert.deepEqual([page.code, page.ticket_type.name, page.event.name, page.event.organization, page.event.venue], [
    CODE,
    "General Admission",
    "Pilot Gala",
    { name: "Selam Events", slug: "selam-events" },
    { name: "Skyline Hotel", address: "Bole Road", city: "Addis Ababa" },
  ]);
  assert.ok("doors_open_at" in page.event && "timezone" in page.event && "display_status" in page.event);
});

test("nothing private: no holder, buyer, price, order, payment, receipt, other tickets, or whether it was used", async () => {
  arrange({ person_id: "person-1", order_id: "order-1", price_amount: "2000.00" });
  const text = JSON.stringify(await publicTicketService.get(CODE));
  for (const secret of ["person", "order", "price", "buyer", "mobile", "payment", "receipt", "checked_in", "admission", "organization_id", "event_id", '"id"']) {
    assert.ok(!text.includes(secret), `${secret} must not reach the page`);
  }
});

test("held, released, returned or cancelled codes, unknown codes and never-published events are all 404 alike", async () => {
  for (const status of ["HELD", "RELEASED", "CANCELLED"] as const) {
    mock.restoreAll();
    arrange({ status });
    await assert.rejects(publicTicketService.get(CODE), NotFoundError, status);
  }
  mock.restoreAll();
  arrange(null);
  await assert.rejects(publicTicketService.get(CODE), NotFoundError);
  mock.restoreAll();
  arrange({}, { status: "DRAFT", published_at: null });
  await assert.rejects(publicTicketService.get(CODE), NotFoundError);
});

test("a cancelled event still shows its pass, marked cancelled", async () => {
  arrange({}, { status: "CANCELLED" });
  assert.equal((await publicTicketService.get(CODE)).event.display_status, "CANCELLED");
});

test("GET /v1/public/tickets/{code}: no login, the code is tidied, a malformed one is 400, and the reply isn't cached", async () => {
  const get = mock.method(publicTicketService, "get", async (code: string) => ({ code, ticket_type: { name: "GA" } }) as never);
  await withServer(app, async (baseUrl) => {
    const ok = await call(baseUrl, "GET", "/v1/public/tickets/339gjqtc");
    assert.equal(ok.status, 200);
    assert.match(String(ok.headers.get("cache-control")), /no-store/);
    assert.equal((await call(baseUrl, "GET", "/v1/public/tickets/not-a-code")).status, 400);
    assert.equal((await call(baseUrl, "GET", "/v1/public/tickets/ABC0O1IL")).status, 400, "look-alike characters aren't in the code alphabet");
  });
  assert.deepEqual(get.mock.calls[0]?.arguments, ["339GJQTC"]);
});
