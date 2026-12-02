import { Router } from "express";
import { registrationFormController } from "../../controllers/registration-form.controller.js";
import { requireStaffAuthentication } from "../../middleware/authentication.js";
import { organizationScopeFromParams, requirePermission } from "../../middleware/permission.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import { clearFormDefaultRequest, listFormDefaultsRequest, setFormDefaultRequest } from "../../validators/registration-form.js";

/**
 * Mounted at /v1/organizations/:organizationId/registration-form-defaults: an organizer's default registration form per
 * event category (one per category; one form may serve several). Changing one only affects events set up afterwards.
 */
export const registrationFormDefaultsRouter = Router({ mergeParams: true });

const can = (action: "view" | "update") => requirePermission({ moduleCode: MODULE_CODES.EVENTS, action, scope: organizationScopeFromParams });

registrationFormDefaultsRouter.get("/", requireStaffAuthentication, validate(listFormDefaultsRequest), can("view"), registrationFormController.listDefaults);
registrationFormDefaultsRouter.put("/:categoryKey", requireStaffAuthentication, validate(setFormDefaultRequest), can("update"), registrationFormController.setDefault);
registrationFormDefaultsRouter.delete("/:categoryKey", requireStaffAuthentication, validate(clearFormDefaultRequest), can("update"), registrationFormController.clearDefault);
