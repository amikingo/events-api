import { Router } from "express";
import { registrationFormController } from "../../controllers/registration-form.controller.js";
import { requireStaffAuthentication } from "../../middleware/authentication.js";
import { organizationScopeFromParams, requirePermission } from "../../middleware/permission.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import { getEventFormRequest, saveEventFormRequest } from "../../validators/registration-form.js";

/**
 * Mounted at /v1/organizations/:organizationId/events/:eventId/registration-form: the event's own copy of its attendee
 * registration form. Part of the event, so it uses the Events permission.
 */
export const eventRegistrationFormRouter = Router({ mergeParams: true });

eventRegistrationFormRouter.get(
  "/",
  requireStaffAuthentication,
  validate(getEventFormRequest),
  requirePermission({ moduleCode: MODULE_CODES.EVENTS, action: "view", scope: organizationScopeFromParams }),
  registrationFormController.getEventForm,
);

eventRegistrationFormRouter.put(
  "/",
  requireStaffAuthentication,
  validate(saveEventFormRequest),
  requirePermission({ moduleCode: MODULE_CODES.EVENTS, action: "update", scope: organizationScopeFromParams }),
  registrationFormController.saveEventForm,
);
