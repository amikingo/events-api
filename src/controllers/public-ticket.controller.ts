import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { publicTicketService } from "../services/public-ticket.service.js";
import { sendSuccess } from "../utils/http.js";
import { getPublicTicketRequest } from "../validators/public-ticket.js";

/** The one-ticket page a ticket's QR link opens: that pass and its event only. */
async function getPublicTicket(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getPublicTicketRequest);
  sendSuccess(res, 200, await publicTicketService.get(params.code), "Ticket retrieved");
}

export const publicTicketController = { getPublicTicket };
