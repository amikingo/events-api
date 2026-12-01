import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { sequelize } from "../../src/db.js";
import { InvalidWebsiteKeyError, WebsiteKeyExistsError } from "../../src/errors/app-errors.js";
import { normalizeError } from "../../src/middleware/error-handler.js";
import { migrator } from "../../src/migrator.js";
import { eventRepository } from "../../src/repositories/event.repository.js";
import { organizationWebsiteKeyRepository } from "../../src/repositories/organization-website-key.repository.js";
import { organizationService } from "../../src/services/organization.service.js";
import { websiteIntegrationService } from "../../src/services/website-integration.service.js";
import { websiteKeyService } from "../../src/services/website-key.service.js";
import { websiteKeys } from "../../src/utils/website-key.js";

/**
 * Website keys against a real, disposable PostgreSQL (TEST_DATABASE=1): the one-key-in-use index, sign-in by hash,
 * and that each organizer's key reads only that organizer's events and totals.
 */
const enabled = process.env.TEST_DATABASE === "1";
const skip = enabled ? false : "set TEST_DATABASE=1 with a disposable Postgres to run";

const ADMIN = "a2222222-2222-4222-8222-222222222222";
const DAY = 86_400_000;

before(async () => {
  if (!enabled) return;
  await migrator.down({ to: 0 });
  await migrator.up();
});

after(async () => {
  if (enabled) {
    await sequelize.query('TRUNCATE "user_module_access", "user_role", "role_module_access", "branch", "organization" CASCADE');
    await migrator.down({ to: 0 });
  }
  await sequelize.close();
});

async function organizer(name: string, slug: string) {
  const { organization } = await organizationService.createOrganization({ organization: { name, slug, description: null } }, ADMIN);
  return organization.id;
}

async function event(organizationId: string, slug: string, options: { startsIn: number; status?: "DRAFT" | "PUBLISHED" | "CLOSED"; visibility?: "PUBLIC" | "UNLISTED" }) {
  const startsAt = new Date(Date.now() + options.startsIn * DAY);
  const status = options.status ?? "PUBLISHED";
  await eventRepository.create({
    organization_id: organizationId,
    name: slug,
    slug,
    timezone: "Africa/Addis_Ababa",
    status,
    visibility: options.visibility ?? "PUBLIC",
    starts_at: startsAt,
    ends_at: new Date(startsAt.getTime() + DAY / 4),
    published_at: status === "DRAFT" ? null : new Date(),
    created_by: ADMIN,
    updated_by: ADMIN,
  });
}

test("a key signs in as its own organizer only, and one key per organizer is in use", { skip }, async () => {
  const a = await organizer("Selam Events", "selam-events");
  const b = await organizer("Abay Events", "abay-events");
  await event(a, "a-upcoming", { startsIn: 5 });
  await event(a, "a-unlisted", { startsIn: 6, visibility: "UNLISTED" });
  await event(a, "a-draft", { startsIn: 7, status: "DRAFT" });
  await event(a, "a-last-week", { startsIn: -7, status: "CLOSED" });
  await event(a, "a-long-ago", { startsIn: -60 });
  await event(b, "b-upcoming", { startsIn: 3 });

  const made = await websiteKeyService.create(a, { registration_totals: true }, ADMIN);
  const other = await websiteKeyService.create(b, {}, ADMIN);
  await assert.rejects(websiteKeyService.create(a, {}, ADMIN), WebsiteKeyExistsError);
  // The database is the backstop: a second key in use is refused even past the service.
  await assert.rejects(
    organizationWebsiteKeyRepository.create({ organization_id: a, key_hash: websiteKeys.generate().hash, key_last4: "abcd", created_by: null, updated_by: null }),
    (error) => normalizeError(error).code === "conflict",
  );

  const website = await websiteKeyService.authenticate(made.website_key);
  assert.equal(website.organizationId, a);
  assert.ok((await websiteKeyService.get(a))?.last_read_at, "the read is stamped");

  const events = await websiteIntegrationService.listEvents(website, { page: 1, pageSize: 20 });
  assert.deepEqual(events.rows.map((row) => row.slug), ["a-upcoming"]);
  const totals = await websiteIntegrationService.listEventTotals(website, { page: 1, pageSize: 25 });
  assert.deepEqual(totals.rows.map((row) => row.slug), ["a-unlisted", "a-upcoming", "a-last-week"]);
  assert.deepEqual([totals.rows[0]?.registration?.confirmed, totals.rows[0]?.check_in], [0, null]);

  const asOther = await websiteKeyService.authenticate(other.website_key);
  assert.deepEqual((await websiteIntegrationService.listEvents(asOther, { page: 1, pageSize: 20 })).rows.map((row) => row.slug), ["b-upcoming"]);

  // Cancelling frees the slot, and the old key never works again.
  await websiteKeyService.revoke(a, ADMIN);
  await assert.rejects(websiteKeyService.authenticate(made.website_key), InvalidWebsiteKeyError);
  const next = await websiteKeyService.create(a, {}, ADMIN);
  assert.equal((await websiteKeyService.authenticate(next.website_key)).organizationId, a);
  assert.equal((await websiteKeyService.authenticate(other.website_key)).organizationId, b);
});
