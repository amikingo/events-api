import { Op, col, fn, where, type CreationAttributes } from "sequelize";
import { SavedRegistrationForm } from "../models/index.js";
import type { SavedRegistrationFormRow } from "../models/saved-registration-form.js";
import { toPlain } from "../utils/sequelize.js";
import { lockOptions, txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

const attributes = ["id", "organization_id", "name", "form", "created_at", "updated_at", "created_by", "updated_by"] as const satisfies readonly (keyof SavedRegistrationFormRow)[];

export type SavedFormUpdateValues = Partial<Pick<SavedRegistrationFormRow, "name" | "form" | "updated_by">>;

async function create(values: CreationAttributes<SavedRegistrationForm>, options: WriteOptions = {}): Promise<SavedRegistrationFormRow> {
  const row = await SavedRegistrationForm.create(values, txOptions(options));
  return row.get({ plain: true });
}

// Every read and write is keyed by organization_id + id: another organizer's form id is simply not found.
async function findByOrganizationAndId(organizationId: string, id: string, options: RepoOptions = {}): Promise<SavedRegistrationFormRow | null> {
  const row = await SavedRegistrationForm.findOne({
    where: { organization_id: organizationId, id },
    attributes: [...attributes],
    ...txOptions(options),
    ...lockOptions(options),
  });
  return toPlain<SavedRegistrationFormRow>(row);
}

/** The organizer's form with this name, ignoring case (names are unique per organizer). */
async function findByOrganizationAndName(organizationId: string, name: string, options: RepoOptions = {}): Promise<SavedRegistrationFormRow | null> {
  const row = await SavedRegistrationForm.findOne({
    where: { organization_id: organizationId, [Op.and]: [where(fn("lower", col("name")), name.trim().toLowerCase())] },
    attributes: [...attributes],
    ...txOptions(options),
  });
  return toPlain<SavedRegistrationFormRow>(row);
}

async function listByOrganization(organizationId: string, options: RepoOptions = {}): Promise<SavedRegistrationFormRow[]> {
  const rows = await SavedRegistrationForm.findAll({
    where: { organization_id: organizationId },
    attributes: [...attributes],
    order: [
      [fn("lower", col("name")), "ASC"],
      ["id", "ASC"],
    ],
    ...txOptions(options),
  });
  return rows.map((row) => row.get({ plain: true }));
}

async function updateByOrganizationAndId(organizationId: string, id: string, values: SavedFormUpdateValues, options: WriteOptions = {}): Promise<void> {
  await SavedRegistrationForm.update(values, { where: { organization_id: organizationId, id }, ...txOptions(options) });
}

/** Removes the form; its category defaults go with it (ON DELETE CASCADE). Events keep their own copies. */
async function destroyByOrganizationAndId(organizationId: string, id: string, options: WriteOptions = {}): Promise<number> {
  return SavedRegistrationForm.destroy({ where: { organization_id: organizationId, id }, ...txOptions(options) });
}

export const savedRegistrationFormRepository = {
  create,
  findByOrganizationAndId,
  findByOrganizationAndName,
  listByOrganization,
  updateByOrganizationAndId,
  destroyByOrganizationAndId,
};
