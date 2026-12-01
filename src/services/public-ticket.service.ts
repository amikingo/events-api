import { NotFoundError } from "../errors/app-errors.js";
import { toPublicTicketDto, type PublicTicketDto } from "../mappers/public-ticket.mapper.js";
import { eventRepository } from "../repositories/event.repository.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import { registrationRepository } from "../repositories/registration.repository.js";
import { ticketTypeRepository } from "../repositories/ticket-type.repository.js";
import { venueRepository } from "../repositories/venue.repository.js";

/**
 * The page a ticket's QR link opens (decided 1 December 2026): read only, for that one pass. If Hana gives a friend one
 * of her three tickets, the friend's link shows only that ticket: never her contact details, payment, receipt, order
 * or other tickets. Only an issued ticket (CONFIRMED) of an event published at least once is shown; a held, released,
 * returned or cancelled code, or an unknown one, is 404 alike. Whether the ticket was used at the door isn't said.
 */
async function get(code: string): Promise<PublicTicketDto> {
  const notFound = () => new NotFoundError("Ticket not found");
  const ticket = await registrationRepository.findByCode(code);
  if (!ticket || ticket.status !== "CONFIRMED" || !ticket.code) throw notFound();
  const event = await eventRepository.findByOrganizationAndId(ticket.organization_id, ticket.event_id);
  if (!event || event.published_at === null) throw notFound();
  const [ticketType, organization, venue] = await Promise.all([
    ticketTypeRepository.findByEventAndId(ticket.organization_id, ticket.event_id, ticket.ticket_type_id),
    organizationRepository.findById(ticket.organization_id),
    event.venue_id ? venueRepository.findByOrganizationAndId(ticket.organization_id, event.venue_id) : Promise.resolve(null),
  ]);
  if (!ticketType || !organization) throw notFound();
  return toPublicTicketDto({
    code: ticket.code,
    ticketTypeName: ticketType.name,
    event,
    venue: venue ? { name: venue.name, address: venue.address, city: venue.city } : null,
    organization: { name: organization.name, slug: organization.slug },
    now: new Date(),
  });
}

export const publicTicketService = { get };
