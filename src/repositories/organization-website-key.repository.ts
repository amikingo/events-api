import { Op, type CreationAttributes } from "sequelize";
import { OrganizationWebsiteKey } from "../models/index.js";
import type { OrganizationWebsiteKeyRow } from "../models/organization-website-key.js";
import { toPlain } from "../utils/sequelize.js";
import { lockOptions, txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

/** Explicit projection. The hash is only ever matched in a WHERE clause, never read back. */
const attributes = [
  "id",
  "organization_id",
  "key_last4",
  "share_events",
  "share_registration_totals",
  "share_check_in_totals",
  "last_read_at",
  "revoked_at",
  "created_at",
  "updated_at",
] as const satisfies readonly (keyof OrganizationWebsiteKeyRow)[];

export type WebsiteKeyRecord = Pick<OrganizationWebsiteKeyRow, (typeof attributes)[number]>;

export type WebsiteKeyUpdateValues = Partial<
  Pick<OrganizationWebsiteKeyRow, "share_events" | "share_registration_totals" | "share_check_in_totals" | "revoked_at" | "revoked_by" | "updated_by">
>;

async function create(values: CreationAttributes<OrganizationWebsiteKey>, options: WriteOptions = {}): Promise<void> {
  await OrganizationWebsiteKey.create(values, txOptions(options));
}

/** The organizer's key in use (not cancelled), or null. */
async function findInUseByOrganization(organizationId: string, options: RepoOptions = {}): Promise<WebsiteKeyRecord | null> {
  const row = await OrganizationWebsiteKey.findOne({
    where: { organization_id: organizationId, revoked_at: null },
    attributes: [...attributes],
    ...txOptions(options),
    ...lockOptions(options),
  });
  return toPlain<WebsiteKeyRecord>(row);
}

/**
 * Sign-in by key: the one lookup that starts without an organization, because the key is what names it. Cancelled keys
 * never match.
 */
async function findInUseByHash(keyHash: string, options: RepoOptions = {}): Promise<WebsiteKeyRecord | null> {
  const row = await OrganizationWebsiteKey.findOne({
    where: { key_hash: keyHash, revoked_at: null },
    attributes: [...attributes],
    ...txOptions(options),
  });
  return toPlain<WebsiteKeyRecord>(row);
}

async function updateByOrganizationAndId(organizationId: string, id: string, values: WebsiteKeyUpdateValues, options: WriteOptions = {}): Promise<void> {
  await OrganizationWebsiteKey.update(values, { where: { organization_id: organizationId, id }, ...txOptions(options) });
}

/** Records that the key was read, at most once per `staleBefore` window, without touching updated_at. */
async function markRead(organizationId: string, id: string, readAt: Date, staleBefore: Date): Promise<void> {
  await OrganizationWebsiteKey.update(
    { last_read_at: readAt },
    {
      where: { organization_id: organizationId, id, [Op.or]: [{ last_read_at: null }, { last_read_at: { [Op.lt]: staleBefore } }] },
      silent: true,
    },
  );
}

export const organizationWebsiteKeyRepository = { create, findInUseByOrganization, findInUseByHash, updateByOrganizationAndId, markRead };
