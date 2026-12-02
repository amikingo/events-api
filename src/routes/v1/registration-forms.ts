import { Router } from "express";
import { registrationFormController } from "../../controllers/registration-form.controller.js";
import { requireStaffAuthentication } from "../../middleware/authentication.js";
import { organizationScopeFromParams, requirePermission } from "../../middleware/permission.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import {
  copyFormRequest,
  createFormRequest,
  deleteFormRequest,
  getFormRequest,
  listFormsRequest,
  suggestFormRequest,
  updateFormRequest,
} from "../../validators/registration-form.js";

/**
 * Mounted at /v1/organizations/:organizationId/registration-forms: an organizer's saved attendee registration forms,
 * the platform's starters, and the suggestion for an event category. Part of setting up events, so under Events.
 */
export const registrationFormsRouter = Router({ mergeParams: true });

const can = (action: "view" | "create" | "update" | "delete") =>
  requirePermission({ moduleCode: MODULE_CODES.EVENTS, action, scope: organizationScopeFromParams });

registrationFormsRouter.get("/", requireStaffAuthentication, validate(listFormsRequest), can("view"), registrationFormController.list);
registrationFormsRouter.post("/", requireStaffAuthentication, validate(createFormRequest), can("create"), registrationFormController.create);
// Before /:formId, so "suggestion" is never read as an id.
registrationFormsRouter.get("/suggestion", requireStaffAuthentication, validate(suggestFormRequest), can("view"), registrationFormController.suggest);
registrationFormsRouter.get("/:formId", requireStaffAuthentication, validate(getFormRequest), can("view"), registrationFormController.get);
registrationFormsRouter.patch("/:formId", requireStaffAuthentication, validate(updateFormRequest), can("update"), registrationFormController.update);
registrationFormsRouter.post("/:formId/copy", requireStaffAuthentication, validate(copyFormRequest), can("create"), registrationFormController.copy);
registrationFormsRouter.delete("/:formId", requireStaffAuthentication, validate(deleteFormRequest), can("delete"), registrationFormController.remove);
