import { NotFoundError } from "../errors/app-errors.js";
import { toReceiptDto, type ReceiptDto } from "../mappers/receipt.mapper.js";
import { eventRepository } from "../repositories/event.repository.js";
import { orderPaymentRepository } from "../repositories/order-payment.repository.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import { registrationRepository } from "../repositories/registration.repository.js";
import { ticketOrderRepository } from "../repositories/ticket-order.repository.js";
import { venueRepository } from "../repositories/venue.repository.js";
import { receiptLink } from "../utils/receipt-link.js";
import { ensureFound } from "./helpers.js";

/**
 * The receipt behind the link in the order confirmation SMS. A wrong key, an unknown reference and an order that
 * never completed (waiting for payment, or expired unpaid) all look the same: 404.
 */
async function getReceipt(reference: string, key: string): Promise<ReceiptDto> {
  if (!receiptLink.matches(reference, key)) throw new NotFoundError("Receipt not found");
  const order = await ticketOrderRepository.findByReference(reference);
  if (!order || order.status === "PENDING_PAYMENT" || order.status === "EXPIRED") throw new NotFoundError("Receipt not found");

  const event = ensureFound(await eventRepository.findByOrganizationAndId(order.organization_id, order.event_id), "Event not found");
  const organization = ensureFound(await organizationRepository.findById(order.organization_id), "Organization not found");
  const venue = event.venue_id ? await venueRepository.findByOrganizationAndId(order.organization_id, event.venue_id) : null;
  const tickets = await registrationRepository.listByOrder(order.organization_id, order.event_id, order.id);
  const payment = await orderPaymentRepository.findByOrder(order.organization_id, order.id);
  return toReceiptDto(order, tickets, payment, {
    organization: { name: organization.name, slug: organization.slug },
    event: { name: event.name, slug: event.slug, starts_at: event.starts_at, timezone: event.timezone, venue: venue ? { name: venue.name, city: venue.city } : null },
  });
}

export const receiptService = { getReceipt };
