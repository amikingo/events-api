import type { Request, Response } from "express";
import { ValidationAppError } from "../errors/app-errors.js";
import { getValidated } from "../middleware/validate.js";
import { organizerApplicationService } from "../services/organizer-application.service.js";
import { sendList, sendSuccess } from "../utils/http.js";
import {
  approveOrganizerApplicationRequest,
  getOrganizerApplicationDocumentRequest,
  getOrganizerApplicationRequest,
  listOrganizerApplicationsRequest,
  rejectOrganizerApplicationRequest,
  submitOrganizerApplicationRequest,
} from "../validators/organizer-application.js";
import { getActorId, getCustomerAuth } from "./helpers.js";

async function getMine(req: Request, res: Response): Promise<void> {
  sendSuccess(res, 200, await organizerApplicationService.getMine(getCustomerAuth(req).userId), "Your application");
}

async function uploadDocument(req: Request, res: Response): Promise<void> {
  if (!req.file) {
    throw new ValidationAppError("Request validation failed", {
      issues: [{ path: "body.file", message: "Attach the document as multipart/form-data in the field 'file'", code: "file_required" }],
    });
  }
  const upload = { bytes: req.file.buffer, originalName: req.file.originalname };
  sendSuccess(res, 200, await organizerApplicationService.uploadDocument(getCustomerAuth(req).userId, upload), "Document uploaded");
}

/** Always a download, never shown inside the API's own origin: the file came from a stranger. */
async function getDocument(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getOrganizerApplicationDocumentRequest);
  const file = await organizerApplicationService.getDocument(params.applicationId);
  res
    .status(200)
    .set({
      "Content-Type": file.content_type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.file_name)}`,
      "X-Content-Type-Options": "nosniff",
    })
    .send(file.content);
}

async function submit(req: Request, res: Response): Promise<void> {
  const { body } = getValidated(req, submitOrganizerApplicationRequest);
  const { userId, profile } = getCustomerAuth(req);
  sendSuccess(res, 201, await organizerApplicationService.submit({ userId, profile }, body), "Application sent");
}

async function list(req: Request, res: Response): Promise<void> {
  const { query } = getValidated(req, listOrganizerApplicationsRequest);
  const { rows, count } = await organizerApplicationService.list(query);
  sendList(res, 200, rows, { count, page: query.page, pageSize: query.pageSize }, "Applications retrieved");
}

async function get(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getOrganizerApplicationRequest);
  sendSuccess(res, 200, await organizerApplicationService.get(params.applicationId), "Application retrieved");
}

async function approve(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, approveOrganizerApplicationRequest);
  const application = await organizerApplicationService.approve(params.applicationId, body, getActorId(req));
  sendSuccess(res, 200, application, "Application approved");
}

async function reject(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, rejectOrganizerApplicationRequest);
  const application = await organizerApplicationService.reject(params.applicationId, body, getActorId(req));
  sendSuccess(res, 200, application, "Application rejected");
}

export const organizerApplicationController = { getMine, uploadDocument, submit, list, get, getDocument, approve, reject };
