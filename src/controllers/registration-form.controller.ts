import type { Request, Response } from "express";
import { getValidated } from "../middleware/validate.js";
import { registrationFormService } from "../services/registration-form.service.js";
import { sendNoContent, sendSuccess } from "../utils/http.js";
import {
  clearFormDefaultRequest,
  copyFormRequest,
  createFormRequest,
  deleteFormRequest,
  getEventFormRequest,
  getFormRequest,
  listFormDefaultsRequest,
  listFormsRequest,
  saveEventFormRequest,
  setFormDefaultRequest,
  suggestFormRequest,
  updateFormRequest,
} from "../validators/registration-form.js";
import { getActorId } from "./helpers.js";

/** Attendee registration forms: saved forms, category defaults, suggestions and each event's own copy. */
async function list(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, listFormsRequest);
  sendSuccess(res, 200, await registrationFormService.list(params.organizationId), "Registration forms retrieved");
}

async function create(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, createFormRequest);
  sendSuccess(res, 201, await registrationFormService.create(params.organizationId, body, getActorId(req)), "Registration form saved");
}

async function get(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getFormRequest);
  sendSuccess(res, 200, await registrationFormService.get(params.organizationId, params.formId), "Registration form retrieved");
}

async function update(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, updateFormRequest);
  sendSuccess(res, 200, await registrationFormService.update(params.organizationId, params.formId, body, getActorId(req)), "Registration form updated");
}

async function copy(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, copyFormRequest);
  sendSuccess(res, 201, await registrationFormService.copy(params.organizationId, params.formId, body.name, getActorId(req)), "Registration form copied");
}

async function remove(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, deleteFormRequest);
  await registrationFormService.remove(params.organizationId, params.formId);
  sendNoContent(res);
}

async function suggest(req: Request, res: Response): Promise<void> {
  const { params, query } = getValidated(req, suggestFormRequest);
  sendSuccess(res, 200, await registrationFormService.suggest(params.organizationId, query.category), "Suggested registration form retrieved");
}

async function listDefaults(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, listFormDefaultsRequest);
  sendSuccess(res, 200, await registrationFormService.listDefaults(params.organizationId), "Default registration forms retrieved");
}

async function setDefault(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, setFormDefaultRequest);
  sendSuccess(res, 200, await registrationFormService.setDefault(params.organizationId, params.categoryKey, body.form_id, getActorId(req)), "Default registration form set");
}

async function clearDefault(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, clearFormDefaultRequest);
  await registrationFormService.clearDefault(params.organizationId, params.categoryKey);
  sendNoContent(res);
}

async function getEventForm(req: Request, res: Response): Promise<void> {
  const { params } = getValidated(req, getEventFormRequest);
  sendSuccess(res, 200, await registrationFormService.getEventForm(params.organizationId, params.eventId), "Event registration form retrieved");
}

async function saveEventForm(req: Request, res: Response): Promise<void> {
  const { params, body } = getValidated(req, saveEventFormRequest);
  sendSuccess(res, 200, await registrationFormService.saveEventForm(params.organizationId, params.eventId, body.form, getActorId(req)), "Event registration form saved");
}

export const registrationFormController = { list, create, get, update, copy, remove, suggest, listDefaults, setDefault, clearDefault, getEventForm, saveEventForm };
