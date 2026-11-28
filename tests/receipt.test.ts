import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createApp } from "../src/app.js";
import { smsClient } from "../src/clients/sms/index.js";
import { parseEnv } from "../src/config/env.js";
import { NotFoundError } from "../src/errors/app-errors.js";
import type { MessageOutboxRow, OrderConfirmationPayload } from "../src/models/message-outbox.js";
import { eventRepository } from "../src/repositories/event.repository.js";
import { messageOutboxRepository } from "../src/repositories/message-outbox.repository.js";
import { orderPaymentRepository } from "../src/repositories/order-payment.repository.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { registrationRepository, type RegistrationWithDetails } from "../src/repositories/registration.repository.js";
import { ticketOrderRepository } from "../src/repositories/ticket-order.repository.js";
import { venueRepository } from "../src/repositories/venue.repository.js";
import { outboxDeliveryService } from "../src/services/outbox-delivery.service.js";
import { receiptService } from "../src/services/receipt.service.js";
import { orderConfirmationText } from "../src/utils/confirmation-message.js";
import { receiptLink } from "../src/utils/receipt-link.js";
import { LOG_REDACT_PATHS } from "../src/utils/redact.js";
import { eventRow, IDS, orderPaymentRow, orderRow, organizationRow, personRow, registrationRow, ticketTypeRow, venueRow } from "./helpers/fixtures.js";
import { withServer } from "./helpers/http.js";

/** The receipt link in the order SMS, and what it opens, against mocked repositories: no database, nothing sent. */
const REFERENCE = "ABCDE23456";
const app = createApp();

afterEach(() => mock.restoreAll());

function ticket(overrides: Parameters<typeof registrationRow>[0] = {}): RegistrationWithDetails {
  return { ...registrationRow({ price_amount: "500.00", currency: "ETB", ...overrides }), person: personRow(), ticketType: ticketTypeRow(), order: null } as unknown as RegistrationWithDetails;
}

function arrange(options: { status?: "CONFIRMED" | "PENDING_PAYMENT" | "EXPIRED" | "REFUND_REQUIRED"; paid?: boolean } = {}) {
  const paid = options.paid ?? true;
  mock.method(eventRepository, "findByOrganizationAndId", async () => eventRow({ venue_id: IDS.venue }));
  mock.method(organizationRepository, "findById", async () => organizationRow({ name: "Selam Events" }));
  mock.method(venueRepository, "findByOrganizationAndId", async () => venueRow());
  mock.method(registrationRepository, "listByOrder", async () => [ticket(), ticket({ status: "CANCELLED" })]);
  mock.method(orderPaymentRepository, "findByOrder", async () =>
    paid ? orderPaymentRow({ provider_transaction_id: "TXN-1", verified_at: new Date("2026-11-26T08:05:00Z") }) : null,
  );
  return mock.method(ticketOrderRepository, "findByReference", async () =>
    orderRow({ reference: REFERENCE, status: options.status ?? "CONFIRMED", buyer_mobile: "+251911234567", total_amount: paid ? "1000.00" : "0.00" }),
  );
}

test("the link carries the reference and, a key that opens only that order", () => {
  const key = receiptLink.keyFor(REFERENCE);
  assert.match(key, /^[0-9a-f]{20}$/);
  assert.ok(receiptLink.matches(REFERENCE, key));
  assert.ok(!receiptLink.matches("ABCDE23457", key), "another order's reference");
  assert.ok(!receiptLink.matches(REFERENCE, `${key.slice(0, -1)}${key.endsWith("0") ? "1" : "0"}`));
  assert.ok(!receiptLink.matches(REFERENCE, ""));
});

test("only the last part of an order's SMS carries the receipt link, on its own line", () => {
  const payload: OrderConfirmationPayload = { organization_name: "Selam Events", event_name: "Jazz Night", starts_at: null, timezone: "Africa/Addis_Ababa", ticket_count: 1, codes: ["K7M2Q9XP"], part: 1, parts: 1 };
  const url = "https://events.example/r/ABCDE23456?k=00112233445566778899";
  assert.ok(orderConfirmationText(payload, url).includes(`\nReceipt: ${url}\n`));
  assert.doesNotMatch(orderConfirmationText({ ...payload, part: 1, parts: 2 }, url), /Receipt/);
  assert.ok(orderConfirmationText({ ...payload, part: 2, parts: 2 }, url).includes(url));
  assert.doesNotMatch(orderConfirmationText(payload), /Receipt/, "no receipt page configured");
});

test("sending adds the link for an order that has a reference, and none for older queued messages", async () => {
  const row = (reference?: string) =>
    ({
      id: reference ?? "old",
      kind: "ORDER_CONFIRMATION",
      recipient: "+251911234567",
      attempts: 1,
      payload: { organization_name: "Selam Events", event_name: "Jazz Night", starts_at: null, timezone: "Africa/Addis_Ababa", ticket_count: 1, codes: ["K7M2Q9XP"], part: 1, parts: 1, ...(reference ? { reference } : {}) },
    }) as unknown as MessageOutboxRow;
  mock.method(messageOutboxRepository, "claimDue", async () => [row(REFERENCE), row()]);
  mock.method(messageOutboxRepository, "countSentSince", async () => 0);
  mock.method(messageOutboxRepository, "countSentToRecipientSince", async () => 0);
  mock.method(messageOutboxRepository, "markSent", async () => undefined);
  mock.method(receiptLink, "urlFor", (reference: string) => `https://events.example/r/${reference}?k=key`);
  const send = mock.method(smsClient, "send", async (_message: { to: string; text: string }) => ({ providerMessageId: null }));

  await outboxDeliveryService.processDue(new Date());
  const texts = send.mock.calls.map((call) => call.arguments[0].text);
  assert.ok(texts[0]?.includes(`\nReceipt: https://events.example/r/${REFERENCE}?k=key\n`));
  assert.doesNotMatch(texts[1] as string, /Receipt/);
});

test("a receipt shows the sale, the payment and the tickets, and never the whole mobile or an id", async () => {
  arrange();
  const receipt = await receiptService.getReceipt(REFERENCE, receiptLink.keyFor(REFERENCE));
  assert.deepEqual(receipt.items, [{ ticket_type: ticketTypeRow().name, unit_amount: "500.00", quantity: 2, amount: "1000.00" }]);
  assert.deepEqual([receipt.total_amount, receipt.ticket_count, receipt.cancelled_count, receipt.buyer_mobile], ["1000.00", 2, 1, "+2519****4567"]);
  assert.deepEqual(receipt.payment, { provider: "CHECHE_PAY", transaction_id: "TXN-1", test: true });
  assert.equal(receipt.event.venue?.name, venueRow().name);
  const text = JSON.stringify(receipt);
  assert.deepEqual(
    receipt.tickets.map((t) => [t.code, t.status, t.holder?.first_name]),
    [
      [registrationRow().code, "CONFIRMED", personRow().first_name],
      [null, "CANCELLED", personRow().first_name],
    ],
    "a cancelled ticket keeps its row without a code",
  );
  assert.deepEqual([receipt.organization.slug, receipt.event.slug], [organizationRow().slug, eventRow().slug]);
  for (const secret of ["+251911234567", IDS.orgA, IDS.registration]) {
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  }
});

test("a free order has a receipt without a payment", async () => {
  arrange({ paid: false });
  const receipt = await receiptService.getReceipt(REFERENCE, receiptLink.keyFor(REFERENCE));
  assert.deepEqual([receipt.payment, receipt.paid_at, receipt.total_amount], [null, null, "0.00"]);
});

test("a wrong key reads nothing; unknown and unfinished orders are the same 404", async () => {
  const find = arrange();
  await assert.rejects(receiptService.getReceipt(REFERENCE, "0".repeat(20)), NotFoundError);
  assert.equal(find.mock.callCount(), 0);
  mock.restoreAll();
  for (const status of ["PENDING_PAYMENT", "EXPIRED"] as const) {
    arrange({ status });
    await assert.rejects(receiptService.getReceipt(REFERENCE, receiptLink.keyFor(REFERENCE)), NotFoundError);
    mock.restoreAll();
  }
  mock.method(ticketOrderRepository, "findByReference", async () => null);
  await assert.rejects(receiptService.getReceipt(REFERENCE, receiptLink.keyFor(REFERENCE)), NotFoundError);
});

test("visitors open a receipt with the key in X-Receipt-Key, which request logs hide", async () => {
  arrange();
  await withServer(app, async (baseUrl) => {
    const get = (headers: Record<string, string>) => fetch(`${baseUrl}/v1/public/receipts/${REFERENCE}`, { headers });
    assert.equal((await get({})).status, 400);
    assert.equal((await get({ "X-Receipt-Key": "0".repeat(20) })).status, 404);
    assert.equal((await get({ "X-Receipt-Key": receiptLink.keyFor(REFERENCE) })).status, 200);
  });
  assert.ok(LOG_REDACT_PATHS.includes('req.headers["x-receipt-key"]'));
});

test("ORDER_RECEIPT_URL is a plain web address", () => {
  const withUrl = (value: string) => () => parseEnv({ ...process.env, ORDER_RECEIPT_URL: value });
  assert.equal(withUrl("https://events.example/r")().ORDER_RECEIPT_URL, "https://events.example/r");
  for (const bad of ["events.example/r", "https://events.example/r?x=1", "https://events.example/r/{reference}"]) assert.throws(withUrl(bad));
});
