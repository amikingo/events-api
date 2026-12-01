import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { Transaction } from "sequelize";
import { InvalidWebsiteKeyError, NotFoundError, OrganizationInactiveError, WebsiteKeyExistsError } from "../src/errors/app-errors.js";
import { organizationRepository } from "../src/repositories/organization.repository.js";
import { organizationWebsiteKeyRepository, type WebsiteKeyRecord } from "../src/repositories/organization-website-key.repository.js";
import { transactionManager } from "../src/services/helpers.js";
import { websiteKeyService } from "../src/services/website-key.service.js";
import { websiteKeys } from "../src/utils/website-key.js";
import { IDS, organizationRow } from "./helpers/fixtures.js";

/** Website keys against in-memory rows: no database. */
const FAKE_TX = { id: "fake-transaction" } as unknown as Transaction;
type Stored = WebsiteKeyRecord & { key_hash: string };
let stored: Stored[];

const inUse = (organizationId: string) => stored.find((row) => row.organization_id === organizationId && row.revoked_at === null) ?? null;
const publicRow = (row: Stored | null): WebsiteKeyRecord | null => {
  if (!row) return null;
  const { key_hash: _hash, ...rest } = row;
  void _hash;
  return rest;
};

function arrange(options: { active?: boolean } = {}) {
  stored = [];
  mock.method(transactionManager, "run", async (work: (tx: Transaction) => Promise<unknown>) => work(FAKE_TX));
  mock.method(organizationRepository, "findById", async (id: string) => organizationRow({ id, is_active: options.active ?? true }));
  const create = mock.method(organizationWebsiteKeyRepository, "create", async (values: Record<string, unknown>) => {
    const saved = values as unknown as Pick<Stored, "organization_id" | "key_hash" | "key_last4" | "share_events" | "share_registration_totals" | "share_check_in_totals">;
    // What the database would fill in.
    stored.push({
      ...saved,
      id: `key-${stored.length + 1}`,
      last_read_at: null,
      revoked_at: null,
      created_at: new Date("2026-12-01T00:00:00Z"),
      updated_at: new Date("2026-12-01T00:00:00Z"),
    });
  });
  mock.method(organizationWebsiteKeyRepository, "findInUseByOrganization", async (id: string) => publicRow(inUse(id)));
  mock.method(organizationWebsiteKeyRepository, "findInUseByHash", async (hash: string) =>
    publicRow(stored.find((row) => row.key_hash === hash && row.revoked_at === null) ?? null),
  );
  const update = mock.method(organizationWebsiteKeyRepository, "updateByOrganizationAndId", async (organizationId: string, id: string, values: Partial<Stored>) => {
    const row = stored.find((item) => item.organization_id === organizationId && item.id === id);
    if (row) Object.assign(row, values);
  });
  const markRead = mock.method(organizationWebsiteKeyRepository, "markRead", async () => {});
  return { create, update, markRead };
}

afterEach(() => mock.restoreAll());

test("a new key is returned once, only its hash is stored, and by default it shares public events only", async () => {
  const { create } = arrange();
  const made = await websiteKeyService.create(IDS.orgA, {}, IDS.user);
  assert.ok(websiteKeys.isWellFormed(made.website_key));
  assert.equal(made.key_last4, made.website_key.slice(-4));
  assert.deepEqual(made.sharing, { events: true, registration_totals: false, check_in_totals: false });
  assert.ok(!JSON.stringify(create.mock.calls[0]?.arguments[0]).includes(made.website_key), "never stored in plain text");
  assert.equal(stored[0]?.key_hash, websiteKeys.hash(made.website_key));
  const read = await websiteKeyService.get(IDS.orgA);
  assert.deepEqual(Object.keys(read ?? {}).sort(), ["created_at", "id", "key_last4", "last_read_at", "sharing"]);
});

test("one key per organizer: a second one is refused until the first is cancelled", async () => {
  arrange();
  const first = await websiteKeyService.create(IDS.orgA, {}, IDS.user);
  await assert.rejects(websiteKeyService.create(IDS.orgA, {}, IDS.user), WebsiteKeyExistsError);
  await websiteKeyService.revoke(IDS.orgA, IDS.user);
  const second = await websiteKeyService.create(IDS.orgA, {}, IDS.user);
  assert.notEqual(second.website_key, first.website_key);
  await assert.rejects(websiteKeyService.authenticate(first.website_key), InvalidWebsiteKeyError);
  assert.equal((await websiteKeyService.authenticate(second.website_key)).organizationId, IDS.orgA);
});

test("a switched-off organizer gets no key, and an existing key stops working", async () => {
  arrange();
  const made = await websiteKeyService.create(IDS.orgA, {}, IDS.user);
  mock.method(organizationRepository, "findById", async () => organizationRow({ is_active: false }));
  await assert.rejects(websiteKeyService.authenticate(made.website_key), OrganizationInactiveError);
  await assert.rejects(websiteKeyService.create(IDS.orgB, {}, IDS.user), OrganizationInactiveError);
});

test("the key names the organizer; each organizer's key opens only its own", async () => {
  const { markRead } = arrange();
  const a = await websiteKeyService.create(IDS.orgA, { registration_totals: true }, IDS.user);
  const b = await websiteKeyService.create(IDS.orgB, { events: false }, IDS.user);
  const asA = await websiteKeyService.authenticate(a.website_key);
  const asB = await websiteKeyService.authenticate(b.website_key);
  assert.deepEqual([asA.organizationId, asA.sharing.registration_totals, asB.organizationId, asB.sharing.events], [IDS.orgA, true, IDS.orgB, false]);
  assert.equal(markRead.mock.callCount(), 2);
});

test("junk and unknown keys are refused alike, junk without a lookup", async () => {
  arrange();
  const lookup = mock.method(organizationWebsiteKeyRepository, "findInUseByHash", async () => null);
  await assert.rejects(websiteKeyService.authenticate("evw_short"), InvalidWebsiteKeyError);
  assert.equal(lookup.mock.callCount(), 0);
  await assert.rejects(websiteKeyService.authenticate(websiteKeys.generate().key), InvalidWebsiteKeyError);
  assert.equal(lookup.mock.callCount(), 1);
});

test("changing what is shared touches only what was sent, and without a key there is nothing to change or cancel", async () => {
  const { update } = arrange();
  await assert.rejects(websiteKeyService.update(IDS.orgA, { events: false }, IDS.user), NotFoundError);
  await assert.rejects(websiteKeyService.revoke(IDS.orgA, IDS.user), NotFoundError);
  const made = await websiteKeyService.create(IDS.orgA, {}, IDS.user);
  const changed = await websiteKeyService.update(IDS.orgA, { check_in_totals: true }, IDS.user);
  assert.deepEqual(changed.sharing, { events: true, registration_totals: false, check_in_totals: true });
  assert.deepEqual(update.mock.calls.at(-1)?.arguments[2], { share_check_in_totals: true, updated_by: IDS.user });
  assert.deepEqual((await websiteKeyService.authenticate(made.website_key)).sharing, changed.sharing, "applies to the next read");
});
