import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { websiteKeyService } from "../services/website-key.service.js";
import { sendNoContent, sendSuccess } from "../utils/http.js";
import { createWebsiteKeyRequest, getWebsiteKeyRequest, revokeWebsiteKeyRequest, updateWebsiteKeyRequest } from "../validators/website-key.js";
import { getActorId } from "./helpers.js";

/** An organizer's website key. Only making one returns the key itself. */
async function get(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getWebsiteKeyRequest);
  sendSuccess(res, 200, await websiteKeyService.get(params.organizationId), "Website key retrieved");
}

async function create(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, createWebsiteKeyRequest);
  sendSuccess(res, 201, await websiteKeyService.create(params.organizationId, body, getActorId(req)), "Website key created. Copy it now: it isn't shown again");
}

async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, updateWebsiteKeyRequest);
  sendSuccess(res, 200, await websiteKeyService.update(params.organizationId, body, getActorId(req)), "Website key updated");
}

async function revoke(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, revokeWebsiteKeyRequest);
  await websiteKeyService.revoke(params.organizationId, getActorId(req));
  sendNoContent(res);
}

export const websiteKeyController = { get, create, update, revoke };
