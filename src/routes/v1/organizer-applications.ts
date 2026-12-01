import { Router } from "express";
import { organizerApplicationController } from "../../controllers/organizer-application.controller.js";
import { requireCustomerAuthentication, requireStaffAuthentication } from "../../middleware/authentication.js";
import { noStore } from "../../middleware/auth-refresh-security.js";
import { requirePermission } from "../../middleware/permission.js";
import { organizerApplicationLimiter } from "../../middleware/rate-limit.js";
import { singleDocumentUpload } from "../../middleware/upload.js";
import { validate } from "../../middleware/validate.js";
import { MODULE_CODES } from "../../utils/module-codes.js";
import {
  approveOrganizerApplicationRequest,
  getMyOrganizerApplicationRequest,
  getOrganizerApplicationDocumentRequest,
  getOrganizerApplicationRequest,
  listOrganizerApplicationsRequest,
  rejectOrganizerApplicationRequest,
  submitOrganizerApplicationRequest,
  uploadOrganizerDocumentRequest,
} from "../../validators/organizer-application.js";

/**
 * Mounted at /v1/customer/organizer-application: a person signed in with a Cheche account applies to become an
 * organizer and follows their own application. The identity comes from the access token only.
 */
export const myOrganizerApplicationRouter = Router();

myOrganizerApplicationRouter.get("/", requireCustomerAuthentication, noStore, validate(getMyOrganizerApplicationRequest), organizerApplicationController.getMine);
myOrganizerApplicationRouter.post(
  "/",
  organizerApplicationLimiter,
  requireCustomerAuthentication,
  noStore,
  validate(submitOrganizerApplicationRequest),
  organizerApplicationController.submit,
);

myOrganizerApplicationRouter.put(
  "/document",
  organizerApplicationLimiter,
  requireCustomerAuthentication,
  noStore,
  validate(uploadOrganizerDocumentRequest),
  singleDocumentUpload,
  organizerApplicationController.uploadDocument,
);

/**
 * Mounted at /v1/platform/organizer-applications: platform staff review applications. Deciding one needs the same
 * right as creating an organization, because approving it does exactly that.
 */
export const organizerApplicationsRouter = Router();

const platform = (action: "view" | "create") => requirePermission({ moduleCode: MODULE_CODES.ORGANIZATIONS, action, scope: "platform" });

organizerApplicationsRouter.get("/", requireStaffAuthentication, noStore, validate(listOrganizerApplicationsRequest), platform("view"), organizerApplicationController.list);
organizerApplicationsRouter.get("/:applicationId", requireStaffAuthentication, noStore, validate(getOrganizerApplicationRequest), platform("view"), organizerApplicationController.get);
organizerApplicationsRouter.get("/:applicationId/document", requireStaffAuthentication, noStore, validate(getOrganizerApplicationDocumentRequest), platform("view"), organizerApplicationController.getDocument);
organizerApplicationsRouter.post("/:applicationId/approve", requireStaffAuthentication, validate(approveOrganizerApplicationRequest), platform("create"), organizerApplicationController.approve);
organizerApplicationsRouter.post("/:applicationId/reject", requireStaffAuthentication, validate(rejectOrganizerApplicationRequest), platform("create"), organizerApplicationController.reject);
