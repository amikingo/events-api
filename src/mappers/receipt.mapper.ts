import { maskPhone } from "../clients/sms/sms-sender.js";
import type { OrderPaymentRow } from "../models/order-payment.js";
import type { RegistrationStatus } from "../models/registration.js";
import type { OrderStatus, TicketOrderRow } from "../models/ticket-order.js";
import type { RegistrationWithDetails } from "../repositories/registration.repository.js";
import { multiplyAmount } from "../utils/money.js";

/**
 * What a receipt link shows: who sold what, for how much, how it was paid, and the tickets themselves (decided
 * 28 November 2026), so the link lets its holder in, like the codes in the same SMS. A code is given only while its
 * ticket is CONFIRMED. Never the whole phone number, a holder's contact details or an internal id.
 */
export type ReceiptDto = {
  reference: string;
  status: OrderStatus;
  total_amount: string;
  currency: string;
  ordered_at: Date;
  /** When Cheche Pay's payment was confirmed; null for a free order. */
  paid_at: Date | null;
  /** null for a free order. `test` marks a payment made with a test key: no money moved. */
  payment: { provider: "CHECHE_PAY"; transaction_id: string | null; test: boolean } | null;
  /** Masked: "+2519****4567". */
  buyer_mobile: string | null;
  organization: { name: string; slug: string };
  event: { name: string; slug: string; starts_at: Date | null; timezone: string; venue: { name: string; city: string | null } | null };
  /** One line per ticket type and price paid. */
  items: Array<{ ticket_type: string; unit_amount: string; quantity: number; amount: string }>;
  ticket_count: number;
  /** Tickets cancelled since the order was made. */
  cancelled_count: number;
  /** Each ticket, shaped as on the buyer's order page. */
  tickets: Array<{
    /** null once the ticket can't be used (cancelled, or never issued). */
    code: string | null;
    status: RegistrationStatus;
    ticket_type: { name: string };
    price: { amount: string; currency: string };
    holder: { first_name: string; last_name: string | null } | null;
  }>;
};

export type ReceiptContext = Pick<ReceiptDto, "organization" | "event">;

function toItems(tickets: RegistrationWithDetails[]): ReceiptDto["items"] {
  const lines = new Map<string, { ticket_type: string; unit_amount: string; quantity: number }>();
  for (const ticket of tickets) {
    const key = `${ticket.ticketType.id}|${ticket.price_amount}`;
    const line = lines.get(key);
    if (line) line.quantity += 1;
    else lines.set(key, { ticket_type: ticket.ticketType.name, unit_amount: ticket.price_amount, quantity: 1 });
  }
  return [...lines.values()].map((line) => ({ ...line, amount: multiplyAmount(line.unit_amount, line.quantity) }));
}

export function toReceiptDto(order: TicketOrderRow, tickets: RegistrationWithDetails[], payment: OrderPaymentRow | null, context: ReceiptContext): ReceiptDto {
  return {
    reference: order.reference,
    status: order.status,
    total_amount: order.total_amount,
    currency: order.currency,
    ordered_at: order.created_at,
    paid_at: payment?.verified_at ?? null,
    payment: payment ? { provider: "CHECHE_PAY", transaction_id: payment.provider_transaction_id, test: payment.key_mode === "test" } : null,
    buyer_mobile: order.buyer_mobile === null ? null : maskPhone(order.buyer_mobile),
    organization: context.organization,
    event: context.event,
    items: toItems(tickets),
    ticket_count: tickets.length,
    cancelled_count: tickets.filter((ticket) => ticket.status === "CANCELLED").length,
    tickets: tickets.map((ticket) => ({
      code: ticket.status === "CONFIRMED" ? ticket.code : null,
      status: ticket.status,
      ticket_type: { name: ticket.ticketType.name },
      price: { amount: ticket.price_amount, currency: ticket.currency },
      holder: ticket.person ? { first_name: ticket.person.first_name, last_name: ticket.person.last_name } : null,
    })),
  };
}
