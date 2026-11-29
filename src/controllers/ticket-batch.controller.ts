import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { ticketBatchService } from "../services/ticket-batch.service.js";
import { sendList, sendSuccess } from "../utils/http.js";
import { createTicketBatchRequest, getTicketBatchRequest, listTicketBatchesRequest, printTicketBatchRequest, returnTicketBatchRequest } from "../validators/ticket-batch.js";
import { getActorId } from "./helpers.js";

/** Printed ticket batches: 201 for a new batch; 200 with the original batch when the same request is sent again. */
async function issue(req: Request, res: Response): Promise<void> {
  const { params, headers, body } = getValidated(req, createTicketBatchRequest);
  const { batch, outcome } = await ticketBatchService.issue({
    organizationId: params.organizationId,
    eventId: params.eventId,
    body,
    idempotencyKey: headers["idempotency-key"],
    actorId: getActorId(req) as string,
  });
  if (outcome === "REPLAYED") {
    sendSuccess(res, 200, batch, "Same request already processed");
    return;
  }
  sendSuccess(res, 201, batch, batch.quantity === 1 ? "1 ticket set aside for printing" : `${batch.quantity} tickets set aside for printing`);
}

async function list(req: Request, res: Response): Promise<void> {
  const { params, query } = getValidated(req, listTicketBatchesRequest);
  const { rows, count } = await ticketBatchService.list(params.organizationId, params.eventId, query);
  sendList(res, 200, rows, { count, page: query.page, pageSize: query.pageSize }, "Batches retrieved");
}

async function get(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getTicketBatchRequest);
  sendSuccess(res, 200, await ticketBatchService.get(params.organizationId, params.eventId, params.batchId), "Batch retrieved");
}

async function print(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, printTicketBatchRequest);
  sendSuccess(res, 200, await ticketBatchService.print(params.organizationId, params.eventId, params.batchId), "Batch ready to print");
}

async function returnCodes(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, returnTicketBatchRequest);
  const result = await ticketBatchService.returnCodes(params.organizationId, params.eventId, params.batchId, body, getActorId(req));
  const returned = result.results.filter((entry) => entry.outcome === "RETURNED").length;
  sendSuccess(res, 200, result, returned === 1 ? "1 ticket returned" : `${returned} tickets returned`);
}

export const ticketBatchController = { issue, list, get, print, returnCodes };
