import type { CreationAttributes } from "sequelize";
import { OrganizerApplication } from "../models/index.js";
import type { OrganizerApplicationRow } from "../models/organizer-application.js";
import type { ApplicationStatus } from "../utils/organizer-application.js";
import { toPlain, toPlainList } from "../utils/sequelize.js";
import { txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

/** Explicit projection: never `SELECT *`. */
const attributes = [
  "id",
  "user_id",
  "mobile",
  "full_name",
  "email",
  "organization_name",
  "organizer_type",
  "description",
  "social_links",
  "trade_license_number",
  "tin",
  "city",
  "address",
  "contact_role",
  "events_run",
  "typical_attendance",
  "experience",
  "categories",
  "bank_name",
  "bank_account_name",
  "bank_account_number",
  "terms_version",
  "terms_accepted_at",
  "status",
  "review_note",
  "reviewed_by",
  "reviewed_at",
  "organization_id",
  "created_at",
  "updated_at",
] as const satisfies readonly (keyof OrganizerApplicationRow)[];

export type OrganizerApplicationDecision = Pick<OrganizerApplicationRow, "status" | "review_note" | "reviewed_by" | "reviewed_at" | "organization_id">;

// Platform data: an application belongs to a person until it becomes an organization, so it has no tenant filter.
async function findById(id: string, options: RepoOptions = {}): Promise<OrganizerApplicationRow | null> {
  const row = await OrganizerApplication.findByPk(id, { attributes: [...attributes], ...txOptions(options) });
  return toPlain<OrganizerApplicationRow>(row);
}

/** The person's newest application. */
async function findLatestByUser(userId: string, options: RepoOptions = {}): Promise<OrganizerApplicationRow | null> {
  const row = await OrganizerApplication.findOne({
    where: { user_id: userId },
    attributes: [...attributes],
    order: [
      ["created_at", "DESC"],
      ["id", "DESC"],
    ],
    ...txOptions(options),
  });
  return toPlain<OrganizerApplicationRow>(row);
}

/** Newest first. */
async function list(
  filters: { status?: ApplicationStatus | undefined; limit: number; offset: number },
  options: RepoOptions = {},
): Promise<{ rows: OrganizerApplicationRow[]; count: number }> {
  const { rows, count } = await OrganizerApplication.findAndCountAll({
    where: filters.status ? { status: filters.status } : {},
    attributes: [...attributes],
    order: [
      ["created_at", "DESC"],
      ["id", "DESC"],
    ],
    limit: filters.limit,
    offset: filters.offset,
    ...txOptions(options),
  });
  return { rows: toPlainList<OrganizerApplicationRow>(rows), count };
}

async function create(values: CreationAttributes<OrganizerApplication>, options: WriteOptions = {}): Promise<OrganizerApplicationRow> {
  const row = await OrganizerApplication.create(values, txOptions(options));
  return row.get({ plain: true });
}

async function decide(id: string, values: OrganizerApplicationDecision, options: WriteOptions = {}): Promise<void> {
  await OrganizerApplication.update(values, { where: { id }, ...txOptions(options) });
}

export const organizerApplicationRepository = { findById, findLatestByUser, list, create, decide };
