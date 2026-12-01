import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createApp } from "../src/app.js";
import { InvalidWebsiteKeyError } from "../src/errors/app-errors.js";
import { permissionResolutionService, type PermissionScope } from "../src/services/permission-resolution.service.js";
import { websiteIntegrationService } from "../src/services/website-integration.service.js";
import { websiteKeyService } from "../src/services/website-key.service.js";
import { redactSensitiveData } from "../src/utils/redact.js";
import { websiteKeys } from "../src/utils/website-key.js";
import { IDS, staffToken } from "./helpers/fixtures.js";
import { call, withServer } from "./helpers/http.js";

/** The real wiring for website keys; only the permission engine and the services are stubbed. */
const app = createApp();
const manage = `/v1/organizations/${IDS.orgA}/website-key`;
const identity = { organizationId: IDS.orgA, keyId: "key-1", sharing: { events: true, registration_totals: false, check_in_totals: false } };

function allowPermissions(allowed: boolean) {
  return mock.method(permissionResolutionService, "resolvePermission", async (input: { scope: PermissionScope }) => ({
    allowed,
    source: allowed ? ("role_permission" as const) : ("default_deny" as const),
    scope: input.scope,
    roleIds: [],
  }));
}

afterEach(() => mock.restoreAll());

test("every management route needs ORGANIZATIONS update on that organization; without it nothing runs", async () => {
  const permission = allowPermissions(false);
  const create = mock.method(websiteKeyService, "create", async () => assert.fail("must not run"));
  await withServer(app, async (baseUrl) => {
    for (const [method, body] of [["GET"], ["POST", {}], ["PATCH", { events: false }], ["DELETE"]] as const) {
      assert.equal((await call(baseUrl, method, manage)).status, 401, `${method} without a token`);
      const denied = await call(baseUrl, method, manage, { token: staffToken(), ...(body ? { body } : {}) });
      assert.equal(denied.status, 403, method);
    }
  });
  assert.equal(create.mock.callCount(), 0);
  assert.deepEqual(
    permission.mock.calls.map((entry) => {
      const input = entry.arguments[0] as { moduleCode: string; action: string; scope: PermissionScope };
      return [input.moduleCode, input.action, (input.scope as { organizationId?: string }).organizationId];
    }),
    Array.from({ length: 4 }, () => ["ORGANIZATIONS", "update", IDS.orgA]),
  );
});

test("making a key answers 201, uncached; unknown fields are refused", async () => {
  allowPermissions(true);
  const key = websiteKeys.generate().key;
  mock.method(websiteKeyService, "create", async () => ({ id: "k", key_last4: key.slice(-4), sharing: identity.sharing, last_read_at: null, created_at: new Date(), website_key: key }));
  await withServer(app, async (baseUrl) => {
    const made = await call(baseUrl, "POST", manage, { token: staffToken(), body: {} });
    assert.equal(made.status, 201);
    assert.equal(made.body.data.website_key, key);
    assert.equal(made.headers.get("cache-control"), "no-store");
    const bad = await call(baseUrl, "POST", manage, { token: staffToken(), body: { organization_id: IDS.orgB } });
    assert.equal(bad.status, 400);
    const empty = await call(baseUrl, "PATCH", manage, { token: staffToken(), body: {} });
    assert.equal(empty.status, 400);
  });
});

test("website reads take the key as the bearer token; a staff token or nothing is refused", async () => {
  mock.method(websiteKeyService, "authenticate", async (value: string) => {
    if (value !== "evw_good") throw new InvalidWebsiteKeyError();
    return identity;
  });
  const context = mock.method(websiteIntegrationService, "getContext", async () => ({ organization: { id: IDS.orgA, name: "A", slug: "a" }, sharing: identity.sharing }));
  await withServer(app, async (baseUrl) => {
    assert.equal((await call(baseUrl, "GET", "/v1/integrations/website/context")).status, 401);
    const staff = await call(baseUrl, "GET", "/v1/integrations/website/context", { token: staffToken() });
    assert.equal(staff.body.error.code, "invalid_website_key");
    const good = await call(baseUrl, "GET", "/v1/integrations/website/context", { token: "evw_good" });
    assert.equal(good.status, 200);
    assert.equal(good.headers.get("cache-control"), "no-store");
    // Nothing a website sends can name another organization.
    const named = await call(baseUrl, "GET", `/v1/integrations/website/events?organizationId=${IDS.orgB}`, { token: "evw_good" });
    assert.equal(named.status, 400);
    const huge = await call(baseUrl, "GET", "/v1/integrations/website/event-totals?pageSize=100", { token: "evw_good" });
    assert.equal(huge.status, 400);
  });
  assert.deepEqual(context.mock.calls[0]?.arguments[0], { kind: "website", ...identity });
});

test("a key never reaches management routes", async () => {
  const key = websiteKeys.generate().key;
  await withServer(app, async (baseUrl) => {
    assert.equal((await call(baseUrl, "GET", manage, { token: key })).status, 401);
  });
});

test("guessing keys runs into the per-IP limit", async () => {
  mock.method(websiteKeyService, "authenticate", async () => {
    throw new InvalidWebsiteKeyError();
  });
  const fresh = createApp();
  await withServer(fresh, async (baseUrl) => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 32; attempt += 1) {
      statuses.push((await call(baseUrl, "GET", "/v1/integrations/website/context", { token: "evw_wrong" })).status);
    }
    assert.equal(statuses.at(-1), 429);
  });
});

test("the key is redacted wherever it would be logged", () => {
  assert.deepEqual(redactSensitiveData({ website_key: "evw_secret", nested: { websiteKey: "evw_secret" } }), {
    website_key: "[REDACTED]",
    nested: { websiteKey: "[REDACTED]" },
  });
});
