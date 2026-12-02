import type { CreationAttributes } from "sequelize";
import { RegistrationFormDefault } from "../models/index.js";
import type { RegistrationFormDefaultRow } from "../models/registration-form-default.js";
import { toPlain } from "../utils/sequelize.js";
import { txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

const attributes = ["id", "organization_id", "category_key", "form_id", "created_at", "updated_at"] as const satisfies readonly (keyof RegistrationFormDefaultRow)[];

export type FormDefaultRecord = Pick<RegistrationFormDefaultRow, (typeof attributes)[number]>;

/** The organizer's default for one category, or null. */
async function findByOrganizationAndCategory(organizationId: string, categoryKey: string, options: RepoOptions = {}): Promise<FormDefaultRecord | null> {
  const row = await RegistrationFormDefault.findOne({ where: { organization_id: organizationId, category_key: categoryKey }, attributes: [...attributes], ...txOptions(options) });
  return toPlain<FormDefaultRecord>(row);
}

async function listByOrganization(organizationId: string, options: RepoOptions = {}): Promise<FormDefaultRecord[]> {
  const rows = await RegistrationFormDefault.findAll({ where: { organization_id: organizationId }, attributes: [...attributes], order: [["category_key", "ASC"]], ...txOptions(options) });
  return rows.map((row) => row.get({ plain: true }));
}

async function create(values: CreationAttributes<RegistrationFormDefault>, options: WriteOptions = {}): Promise<void> {
  await RegistrationFormDefault.create(values, txOptions(options));
}

/** Points the category at another form (the row is unique per organization and category). */
async function updateForm(organizationId: string, categoryKey: string, formId: string, actorId: string | null, options: WriteOptions = {}): Promise<void> {
  await RegistrationFormDefault.update({ form_id: formId, updated_by: actorId }, { where: { organization_id: organizationId, category_key: categoryKey }, ...txOptions(options) });
}

async function destroyByOrganizationAndCategory(organizationId: string, categoryKey: string, options: WriteOptions = {}): Promise<number> {
  return RegistrationFormDefault.destroy({ where: { organization_id: organizationId, category_key: categoryKey }, ...txOptions(options) });
}

export const registrationFormDefaultRepository = { findByOrganizationAndCategory, listByOrganization, create, updateForm, destroyByOrganizationAndCategory };
