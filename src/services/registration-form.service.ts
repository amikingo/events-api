import { randomUUID } from "node:crypto";
import { FormNameTakenError, InvalidEventStateError, NotFoundError } from "../errors/app-errors.js";
import type { SavedRegistrationFormRow } from "../models/saved-registration-form.js";
import { eventRepository } from "../repositories/event.repository.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import { registrationFormDefaultRepository } from "../repositories/registration-form-default.repository.js";
import { savedRegistrationFormRepository } from "../repositories/saved-registration-form.repository.js";
import {
  STARTERS,
  categoryKey,
  derivedSettings,
  effectiveForm,
  starterFor,
  type FormQuestion,
  type FormSource,
  type RegistrationForm,
} from "../utils/registration-form.js";
import type { FormInput, SavedFormCreateInput, SavedFormUpdateInput } from "../validators/registration-form.js";
import { ensureFound, runTransaction } from "./helpers.js";

/**
 * Attendee registration forms (2 December 2026): an organizer's saved forms, their default per event category, the
 * suggestion for a category, and each event's own copy. Under the Events permission. Every saved form is read by
 * organization and id, so another organizer's form id is "not found" for reading, editing, copying, setting as a
 * default or applying.
 *
 * Applying a form always copies it into the event: changing or deleting a saved form, or the category default, never
 * changes an event that already has its copy, nor the answers its guests gave.
 */

export type SavedFormDto = {
  id: string;
  name: string;
  form: RegistrationForm;
  /** The category keys this form is the organizer's default for. */
  default_for: string[];
  created_at: Date;
  updated_at: Date;
};

export type StarterDto = { key: string; name: string; form: RegistrationForm };
export type FormLibraryDto = { forms: SavedFormDto[]; starters: StarterDto[] };
export type FormDefaultDto = { category_key: string; form_id: string; form_name: string };
export type FormSuggestionDto = { category_key: string | null; source: "DEFAULT" | "STARTER" | "NONE"; form: RegistrationForm | null };
export type EventFormDto = { form: RegistrationForm; saved: boolean };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The stored shape of a form: ids kept where given, new ones for new questions and options, source filled in. */
function normalize(input: FormInput, source?: FormSource): RegistrationForm {
  const questions: FormQuestion[] = input.questions.map((question) => {
    if (question.kind === "BUILT_IN") return { id: question.id, kind: "BUILT_IN", setting: question.setting };
    if (question.kind === "TEXT") return { id: question.id ?? randomUUID(), kind: "TEXT", prompt: question.prompt, setting: question.setting };
    return {
      id: question.id ?? randomUUID(),
      kind: "CHOICE",
      prompt: question.prompt,
      options: question.options.map((option) => ({ id: option.id ?? randomUUID(), label: option.label })),
      setting: question.setting,
    };
  });
  const given = input.source;
  return {
    version: 1,
    source: source ?? { kind: given?.kind ?? "BLANK", id: given?.id ?? null, name: given?.name ?? null },
    questions,
  };
}

async function defaultsByForm(organizationId: string): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  for (const row of await registrationFormDefaultRepository.listByOrganization(organizationId)) {
    map.set(row.form_id, [...(map.get(row.form_id) ?? []), row.category_key]);
  }
  return map;
}

function toDto(row: SavedRegistrationFormRow, defaults: Map<string, string[]>): SavedFormDto {
  return { id: row.id, name: row.name, form: row.form, default_for: defaults.get(row.id) ?? [], created_at: row.created_at, updated_at: row.updated_at };
}

async function assertNameFree(organizationId: string, name: string, exceptId: string | null): Promise<void> {
  const taken = await savedRegistrationFormRepository.findByOrganizationAndName(organizationId, name);
  if (taken && taken.id !== exceptId) throw new FormNameTakenError(undefined, { name });
}

/** The organizer's saved forms (with the categories each is the default for) and the platform's starters. */
async function list(organizationId: string): Promise<FormLibraryDto> {
  ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  const defaults = await defaultsByForm(organizationId);
  const forms = await savedRegistrationFormRepository.listByOrganization(organizationId);
  return { forms: forms.map((row) => toDto(row, defaults)), starters: STARTERS.map(({ key, name, form }) => ({ key, name, form })) };
}

async function get(organizationId: string, formId: string): Promise<SavedFormDto> {
  const row = ensureFound(await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, formId), "Registration form not found");
  return toDto(row, await defaultsByForm(organizationId));
}

async function create(organizationId: string, input: SavedFormCreateInput, actorId: string | null): Promise<SavedFormDto> {
  ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  await assertNameFree(organizationId, input.name, null);
  const row = await savedRegistrationFormRepository.create({
    organization_id: organizationId,
    name: input.name,
    form: normalize(input.form),
    created_by: actorId,
    updated_by: actorId,
  });
  return toDto(row, new Map());
}

/** Renames or rewrites a saved form. Events that applied it keep their own copies. */
async function update(organizationId: string, formId: string, input: SavedFormUpdateInput, actorId: string | null): Promise<SavedFormDto> {
  const current = ensureFound(await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, formId), "Registration form not found");
  if (input.name !== undefined) await assertNameFree(organizationId, input.name, current.id);
  await savedRegistrationFormRepository.updateByOrganizationAndId(organizationId, formId, {
    ...(input.name === undefined ? {} : { name: input.name }),
    ...(input.form === undefined ? {} : { form: normalize(input.form) }),
    updated_by: actorId,
  });
  return get(organizationId, formId);
}

/** A new saved form with the same questions (new ids, so the two never share answers' meaning), named "… (copy)". */
async function copy(organizationId: string, formId: string, name: string | undefined, actorId: string | null): Promise<SavedFormDto> {
  const original = ensureFound(await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, formId), "Registration form not found");
  const copyName = name ?? `${original.name} (copy)`.slice(0, 120);
  await assertNameFree(organizationId, copyName, null);
  const fresh = normalize({
    questions: original.form.questions.map((question) =>
      question.kind === "BUILT_IN"
        ? question
        : question.kind === "TEXT"
          ? { kind: "TEXT", prompt: question.prompt, setting: question.setting }
          : { kind: "CHOICE", prompt: question.prompt, setting: question.setting, options: question.options.map((option) => ({ label: option.label })) },
    ),
    source: original.form.source,
  });
  const row = await savedRegistrationFormRepository.create({ organization_id: organizationId, name: copyName, form: fresh, created_by: actorId, updated_by: actorId });
  return toDto(row, new Map());
}

/** Deletes a saved form and its category defaults. Events keep their copies. */
async function remove(organizationId: string, formId: string): Promise<void> {
  const deleted = await savedRegistrationFormRepository.destroyByOrganizationAndId(organizationId, formId);
  if (deleted === 0) throw new NotFoundError("Registration form not found");
}

async function listDefaults(organizationId: string): Promise<FormDefaultDto[]> {
  ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  const forms = new Map((await savedRegistrationFormRepository.listByOrganization(organizationId)).map((row) => [row.id, row.name]));
  return (await registrationFormDefaultRepository.listByOrganization(organizationId)).map((row) => ({
    category_key: row.category_key,
    form_id: row.form_id,
    form_name: forms.get(row.form_id) ?? "",
  }));
}

/** Makes a saved form the organizer's default for a category (replacing any other). Future events use it. */
async function setDefault(organizationId: string, key: string, formId: string, actorId: string | null): Promise<FormDefaultDto> {
  return runTransaction(async (transaction) => {
    // The organization row is locked, so two people setting the same category land one after the other.
    ensureFound(await organizationRepository.findById(organizationId, { transaction, lock: true }), "Organization not found");
    const form = ensureFound(await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, formId, { transaction }), "Registration form not found");
    const existing = await registrationFormDefaultRepository.findByOrganizationAndCategory(organizationId, key, { transaction });
    if (existing) {
      await registrationFormDefaultRepository.updateForm(organizationId, key, form.id, actorId, { transaction });
    } else {
      await registrationFormDefaultRepository.create(
        { organization_id: organizationId, category_key: key, form_id: form.id, created_by: actorId, updated_by: actorId },
        { transaction },
      );
    }
    return { category_key: key, form_id: form.id, form_name: form.name };
  });
}

async function clearDefault(organizationId: string, key: string): Promise<void> {
  const deleted = await registrationFormDefaultRepository.destroyByOrganizationAndCategory(organizationId, key);
  if (deleted === 0) throw new NotFoundError("No default form for this category");
}

/**
 * The form to suggest for an event category: the organizer's own default, then the platform's starter, else none (the
 * builder still works). The returned form is a fresh copy to apply, tagged with where it came from.
 */
async function suggest(organizationId: string, category: string | undefined): Promise<FormSuggestionDto> {
  ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  const key = categoryKey(category);
  if (key === null) return { category_key: null, source: "NONE", form: null };
  const preset = await registrationFormDefaultRepository.findByOrganizationAndCategory(organizationId, key);
  if (preset) {
    const saved = await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, preset.form_id);
    if (saved) return { category_key: key, source: "DEFAULT", form: { ...saved.form, source: { kind: "SAVED", id: saved.id, name: saved.name } } };
  }
  const starter = starterFor(key);
  if (starter) return { category_key: key, source: "STARTER", form: starter.form };
  return { category_key: key, source: "NONE", form: null };
}

/** The event's form: its own saved copy (`saved: true`), or the one its older settings describe (`saved: false`). */
async function getEventForm(organizationId: string, eventId: string): Promise<EventFormDto> {
  const event = ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId), "Event not found");
  return { form: effectiveForm(event), saved: event.registration_form !== null };
}

/**
 * Saves the event's own copy of its form, a blank one included, and keeps `holder_fields` and `registration_mode` in
 * step so every older path reads the same rules. Allowed after registrations: earlier answers keep their wording.
 * A form based on a saved form must name one of this organizer's forms.
 */
async function saveEventForm(organizationId: string, eventId: string, input: FormInput, actorId: string | null): Promise<EventFormDto> {
  return runTransaction(async (transaction) => {
    const event = ensureFound(await eventRepository.findByOrganizationAndId(organizationId, eventId, { transaction, lock: true }), "Event not found");
    if (event.status === "CLOSED" || event.status === "CANCELLED") {
      throw new InvalidEventStateError(`A ${event.status} event can no longer be edited`, { status: event.status });
    }
    if (input.source?.kind === "SAVED" && input.source.id) {
      const id = input.source.id;
      const exists = UUID.test(id) ? await savedRegistrationFormRepository.findByOrganizationAndId(organizationId, id, { transaction }) : null;
      if (!exists) throw new NotFoundError("Registration form not found", { form_id: id });
    }
    const form = normalize(input);
    const updated = ensureFound(
      await eventRepository.updateByOrganizationAndId(organizationId, eventId, { registration_form: form, ...derivedSettings(form), updated_by: actorId }, { transaction }),
      "Event not found",
    );
    return { form: effectiveForm(updated), saved: true };
  });
}

export const registrationFormService = { list, get, create, update, copy, remove, listDefaults, setDefault, clearDefault, suggest, getEventForm, saveEventForm };
