import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { websiteIntegrationService } from "../services/website-integration.service.js";
import { sendList, sendSuccess } from "../utils/http.js";
import { getWebsiteContextRequest, listWebsiteEventsRequest, listWebsiteEventTotalsRequest } from "../validators/website-integration.js";
import { getWebsiteAuth } from "./helpers.js";

async function getContext(req: Request, res: Response): Promise<void> {
  getValidated(req, getWebsiteContextRequest);
  sendSuccess(res, 200, await websiteIntegrationService.getContext(getWebsiteAuth(req)), "Website connection retrieved");
}

async function listEvents(req: Request, res: Response): Promise<void> {
  const { query } = getValidated(req, listWebsiteEventsRequest);
  const { rows, count } = await websiteIntegrationService.listEvents(getWebsiteAuth(req), query);
  sendList(res, 200, rows, { count, page: query.page, pageSize: query.pageSize }, "Events retrieved");
}

async function listEventTotals(req: Request, res: Response): Promise<void> {
  const { query } = getValidated(req, listWebsiteEventTotalsRequest);
  const { rows, count } = await websiteIntegrationService.listEventTotals(getWebsiteAuth(req), query);
  sendList(res, 200, rows, { count, page: query.page, pageSize: query.pageSize }, "Event totals retrieved");
}

export const websiteIntegrationController = { getContext, listEvents, listEventTotals };
