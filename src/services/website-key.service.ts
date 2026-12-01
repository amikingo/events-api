import { InvalidWebsiteKeyError, NotFoundError, OrganizationInactiveError, WebsiteKeyExistsError } from "../errors/app-errors.js";
import { organizationRepository } from "../repositories/organization.repository.js";
import {
  organizationWebsiteKeyRepository,
  type WebsiteKeyRecord,
  type WebsiteKeyUpdateValues,
} from "../repositories/organization-website-key.repository.js";
import { pickDefined } from "../utils/patch.js";
import { websiteKeys } from "../utils/website-key.js";
import type { WebsiteSharingInput } from "../validators/website-key.js";
import { ensureFound, runTransaction } from "./helpers.js";

/**
 * The key an organizer gives their website (managed by whoever may update the organization, the Owner by default).
 * One key per organizer is in use; it is returned once, when made, and only its hash is kept.
 */

export type WebsiteSharing = { events: boolean; registration_totals: boolean; check_in_totals: boolean };

export type WebsiteKeyDto = {
  id: string;
  key_last4: string;
  sharing: WebsiteSharing;
  /** When a website last read with this key (kept to the minute); null if never. */
  last_read_at: Date | null;
  created_at: Date;
};

/** Who a website request is: one organizer, through one key, seeing what that key shares. */
export type WebsiteIdentity = { organizationId: string; keyId: string; sharing: WebsiteSharing };

const READ_STAMP_EVERY_MS = 60_000;

function sharingOf(row: WebsiteKeyRecord): WebsiteSharing {
  return { events: row.share_events, registration_totals: row.share_registration_totals, check_in_totals: row.share_check_in_totals };
}

function toDto(row: WebsiteKeyRecord): WebsiteKeyDto {
  return { id: row.id, key_last4: row.key_last4, sharing: sharingOf(row), last_read_at: row.last_read_at ?? null, created_at: row.created_at };
}

function sharingValues(input: WebsiteSharingInput): WebsiteKeyUpdateValues {
  return pickDefined(
    { share_events: input.events, share_registration_totals: input.registration_totals, share_check_in_totals: input.check_in_totals },
    ["share_events", "share_registration_totals", "share_check_in_totals"],
  );
}

async function get(organizationId: string): Promise<WebsiteKeyDto | null> {
  ensureFound(await organizationRepository.findById(organizationId), "Organization not found");
  const row = await organizationWebsiteKeyRepository.findInUseByOrganization(organizationId);
  return row ? toDto(row) : null;
}

async function create(organizationId: string, input: WebsiteSharingInput, actorId: string | null): Promise<WebsiteKeyDto & { website_key: string }> {
  const made = websiteKeys.generate();
  const row = await runTransaction(async (transaction) => {
    // The organization row is locked, so two people can't make two keys at once.
    const organization = ensureFound(await organizationRepository.findById(organizationId, { transaction, lock: true }), "Organization not found");
    if (!organization.is_active) throw new OrganizationInactiveError();
    if (await organizationWebsiteKeyRepository.findInUseByOrganization(organizationId, { transaction })) throw new WebsiteKeyExistsError();
    await organizationWebsiteKeyRepository.create(
      {
        organization_id: organizationId,
        key_hash: made.hash,
        key_last4: made.last4,
        share_events: input.events ?? true,
        share_registration_totals: input.registration_totals ?? false,
        share_check_in_totals: input.check_in_totals ?? false,
        created_by: actorId,
        updated_by: actorId,
      },
      { transaction },
    );
    return ensureFound(await organizationWebsiteKeyRepository.findInUseByOrganization(organizationId, { transaction }), "Website key not found");
  });
  return { ...toDto(row), website_key: made.key };
}

/** Changes what the key shares; it applies to the website's next read. */
async function update(organizationId: string, input: WebsiteSharingInput, actorId: string | null): Promise<WebsiteKeyDto> {
  await runTransaction(async (transaction) => {
    const row = ensureFound(
      await organizationWebsiteKeyRepository.findInUseByOrganization(organizationId, { transaction, lock: true }),
      "This organizer has no website key",
    );
    await organizationWebsiteKeyRepository.updateByOrganizationAndId(organizationId, row.id, { ...sharingValues(input), updated_by: actorId }, { transaction });
  });
  const saved = await get(organizationId);
  if (!saved) throw new NotFoundError("This organizer has no website key");
  return saved;
}

/** Cancels the key: the website stops getting anything. */
async function revoke(organizationId: string, actorId: string | null): Promise<void> {
  await runTransaction(async (transaction) => {
    const row = ensureFound(
      await organizationWebsiteKeyRepository.findInUseByOrganization(organizationId, { transaction, lock: true }),
      "This organizer has no website key",
    );
    await organizationWebsiteKeyRepository.updateByOrganizationAndId(
      organizationId,
      row.id,
      { revoked_at: new Date(), revoked_by: actorId, updated_by: actorId },
      { transaction },
    );
  });
}

/** Sign-in by key: 401 for an unknown or cancelled key, 409 when the organizer is switched off. */
async function authenticate(key: string, now: Date = new Date()): Promise<WebsiteIdentity> {
  if (!websiteKeys.isWellFormed(key)) throw new InvalidWebsiteKeyError();
  const row = await organizationWebsiteKeyRepository.findInUseByHash(websiteKeys.hash(key));
  if (!row) throw new InvalidWebsiteKeyError();
  const organization = await organizationRepository.findById(row.organization_id);
  if (!organization?.is_active) throw new OrganizationInactiveError();
  await organizationWebsiteKeyRepository.markRead(row.organization_id, row.id, now, new Date(now.getTime() - READ_STAMP_EVERY_MS));
  return { organizationId: row.organization_id, keyId: row.id, sharing: sharingOf(row) };
}

export const websiteKeyService = { get, create, update, revoke, authenticate };
