import { Router } from "express";
import { ticketBatchController } from "../../controllers/ticket-batch.controller.js";
import { requireStaffAuthentication } from "../../middleware/authentication.js";
import { organizationScopeFromParams, requirePermission } from "../../middleware/permission.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import {
  createTicketBatchRequest,
  getTicketBatchRequest,
  listTicketBatchesRequest,
  printTicketBatchRequest,
  returnTicketBatchRequest,
} from "../../validators/ticket-batch.js";

/**
 * Mounted at /v1/organizations/:organizationId/events/:eventId/ticket-batches: printed ticket batches, part of the
 * guest list, so the Guests module (REGISTRATIONS). Issuing a batch and reading its codes (the print view) need
 * Guests › create, like issuing tickets; the counts need Guests › view and carry no codes; returning unsold codes needs
 * Guests › update, like the door.
 */
export const ticketBatchesRouter = Router({ mergeParams: true });

// Every route reads top to bottom: authenticate -> validate -> authorize -> controller.
ticketBatchesRouter.post(
  "/",
  requireStaffAuthentication,
  validate(createTicketBatchRequest),
  requirePermission({ moduleCode: MODULE_CODES.REGISTRATIONS, action: "create", scope: organizationScopeFromParams }),
  ticketBatchController.issue,
);

ticketBatchesRouter.get(
  "/",
  requireStaffAuthentication,
  validate(listTicketBatchesRequest),
  requirePermission({ moduleCode: MODULE_CODES.REGISTRATIONS, action: "view", scope: organizationScopeFromParams }),
  ticketBatchController.list,
);

ticketBatchesRouter.get(
  "/:batchId",
  requireStaffAuthentication,
  validate(getTicketBatchRequest),
  requirePermission({ moduleCode: MODULE_CODES.REGISTRATIONS, action: "view", scope: organizationScopeFromParams }),
  ticketBatchController.get,
);

ticketBatchesRouter.get(
  "/:batchId/print",
  requireStaffAuthentication,
  validate(printTicketBatchRequest),
  requirePermission({ moduleCode: MODULE_CODES.REGISTRATIONS, action: "create", scope: organizationScopeFromParams }),
  ticketBatchController.print,
);

ticketBatchesRouter.post(
  "/:batchId/returns",
  requireStaffAuthentication,
  validate(returnTicketBatchRequest),
  requirePermission({ moduleCode: MODULE_CODES.REGISTRATIONS, action: "update", scope: organizationScopeFromParams }),
  ticketBatchController.returnCodes,
);
