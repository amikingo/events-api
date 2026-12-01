import { Router } from "express";
import { websiteIntegrationController } from "../../controllers/website-integration.controller.js";
import { requireWebsiteKeyAuthentication } from "../../middleware/authentication.js";
import { noStore } from "../../middleware/auth-refresh-security.js";
import { websiteKeyFailureLimiter, websiteKeyReadLimiter } from "../../middleware/rate-limit.js";
import { validate } from "../../middleware/validate.js";
import { getWebsiteContextRequest, listWebsiteEventsRequest, listWebsiteEventTotalsRequest } from "../../validators/website-integration.js";

/**
 * Mounted at /v1/integrations/website: read-only, signed in with an organizer's website key (server to server). Failed
 * keys are limited per IP before the key is looked up; accepted ones are limited per key.
 */
export const websiteIntegrationRouter = Router();

websiteIntegrationRouter.get(
  "/context",
  websiteKeyFailureLimiter,
  requireWebsiteKeyAuthentication,
  websiteKeyReadLimiter,
  noStore,
  validate(getWebsiteContextRequest),
  websiteIntegrationController.getContext,
);
websiteIntegrationRouter.get(
  "/events",
  websiteKeyFailureLimiter,
  requireWebsiteKeyAuthentication,
  websiteKeyReadLimiter,
  noStore,
  validate(listWebsiteEventsRequest),
  websiteIntegrationController.listEvents,
);
websiteIntegrationRouter.get(
  "/event-totals",
  websiteKeyFailureLimiter,
  requireWebsiteKeyAuthentication,
  websiteKeyReadLimiter,
  noStore,
  validate(listWebsiteEventTotalsRequest),
  websiteIntegrationController.listEventTotals,
);
