import { Router } from "express";
import { websiteKeyController } from "../../controllers/website-key.controller.js";
import { requireStaffAuthentication } from "../../middleware/authentication.js";
import { noStore } from "../../middleware/auth-refresh-security.js";
import { organizationScopeFromParams, requirePermission } from "../../middleware/permission.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import { createWebsiteKeyRequest, getWebsiteKeyRequest, revokeWebsiteKeyRequest, updateWebsiteKeyRequest } from "../../validators/website-key.js";

/**
 * Mounted at /v1/organizations/:organizationId/website-key: the key an organizer gives their own website, and what it
 * shares. Whoever may update the organization (the Owner by default, never a Viewer) manages it.
 */
export const websiteKeysRouter = Router({ mergeParams: true });

const manage = requirePermission({ moduleCode: MODULE_CODES.ORGANIZATIONS, action: "update", scope: organizationScopeFromParams });

websiteKeysRouter.get("/", requireStaffAuthentication, validate(getWebsiteKeyRequest), manage, websiteKeyController.get);
websiteKeysRouter.post("/", requireStaffAuthentication, validate(createWebsiteKeyRequest), manage, noStore, websiteKeyController.create);
websiteKeysRouter.patch("/", requireStaffAuthentication, validate(updateWebsiteKeyRequest), manage, websiteKeyController.update);
websiteKeysRouter.delete("/", requireStaffAuthentication, validate(revokeWebsiteKeyRequest), manage, websiteKeyController.revoke);
