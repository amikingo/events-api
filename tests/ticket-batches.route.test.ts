import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import { createApp } from "../src/app.js";
import type { TicketBatchDto, TicketBatchPrintDto } from "../src/mappers/ticket-batch.mapper.js";
import { permissionResolutionService, type PermissionScope } from "../src/services/permission-resolution.service.js";
import { ticketBatchService, type TicketBatchIssueInput } from "../src/services/ticket-batch.service.js";
import type { TicketBatchReturnInput } from "../src/validators/ticket-batch.js";
import { IDS, staffToken } from "./helpers/fixtures.js";
import { withServer, type TestResponse } from "./helpers/http.js";

/** HTTP-level tests of the printed-batch routes: real auth, validation and envelope; the service is stubbed. */
const app = createApp();
const BATCH_ID = "c0000000-0000-4000-8000-000000000001";
const path = `/v1/organizations/${IDS.orgA}/events/${IDS.event}/ticket-batches`;
const KEY = "0b9c1a52-6f1e-4c35-8d2a-2a9f9d3c7e11";
const BATCH: TicketBatchDto = {
  id: BATCH_ID,
  event_id: IDS.event,
  number: 1,
  ticket_type: { id: IDS.ticketType, code: "GA", name: "General Admission" },
  price: { amount: "500.00", currency: "ETB" },
  quantity: 30,
  issued_by: IDS.user,
  issued_at: new Date("2026-11-29T08:00:00Z"),
  counts: { issued: 30, returned: 0, scanned: 0, outstanding: 30 },
};

function allowPermissions(allowed: boolean) {
  return mock.method(permissionResolutionService, "resolvePermission", async (input: { scope: PermissionScope }) => ({
    allowed,
    source: allowed ? ("role_permission" as const) : ("default_deny" as const),
    scope: input.scope,
    roleIds: [],
  }));
}

async function send(baseUrl: string, method: string, url: string, options: { body?: unknown; key?: string; token?: string | null } = {}): Promise<TestResponse> {
  const token = options.token === undefined ? staffToken() : options.token;
  const response = await fetch(`${baseUrl}${url}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options.key ? { "Idempotency-Key": options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null, headers: response.headers };
}

afterEach(() => mock.restoreAll());

test("issuing and printing need Guests › create, the counts Guests › view, returns Guests › update, in the path's organization", async () => {
  const permission = allowPermissions(false);
  await withServer(app, async (baseUrl) => {
    assert.equal((await send(baseUrl, "GET", path, { token: null })).status, 401);
    const denied = await send(baseUrl, "POST", path, { key: KEY, body: { ticket_type_id: IDS.ticketType, quantity: 1 } });
    assert.deepEqual([denied.status, denied.body.error.code], [403, "permission_denied"]);
    await send(baseUrl, "GET", path);
    await send(baseUrl, "GET", `${path}/${BATCH_ID}`);
    await send(baseUrl, "GET", `${path}/${BATCH_ID}/print`);
    await send(baseUrl, "POST", `${path}/${BATCH_ID}/returns`, { body: { codes: ["K7M2Q9XP"] } });
  });
  const organization = { level: "organization", organizationId: IDS.orgA, branchId: null };
  assert.deepEqual(
    permission.mock.calls.map((entry) => {
      const input = entry.arguments[0] as { moduleCode: string; action: string; scope: PermissionScope };
      return [input.moduleCode, input.action, input.scope];
    }),
    [
      ["REGISTRATIONS", "create", organization],
      ["REGISTRATIONS", "view", organization],
      ["REGISTRATIONS", "view", organization],
      ["REGISTRATIONS", "create", organization],
      ["REGISTRATIONS", "update", organization],
    ],
  );
});

test("issuing: Idempotency-Key required, a whole quantity of 1-500, an optional face value, nothing else; 201, or 200 on a replay", async () => {
  allowPermissions(true);
  let issued = 0;
  const issue = mock.method(ticketBatchService, "issue", async (_input: TicketBatchIssueInput) => {
    issued += 1;
    return { batch: BATCH, outcome: issued === 1 ? ("CREATED" as const) : ("REPLAYED" as const) };
  });
  await withServer(app, async (baseUrl) => {
    const valid = { ticket_type_id: IDS.ticketType, quantity: 30, price_amount: "500" };
    assert.equal((await send(baseUrl, "POST", path, { body: valid })).status, 400, "no Idempotency-Key");
    for (const body of [
      {},
      { ...valid, quantity: 0 },
      { ...valid, quantity: 501 },
      { ...valid, quantity: 2.5 },
      { ...valid, price_amount: "-1" },
      { ...valid, ticket_type_id: "GA" },
      { ...valid, shop: "Abel kiosk" },
      { ...valid, buyer_mobile: "0913000001" },
    ]) {
      assert.equal((await send(baseUrl, "POST", path, { key: KEY, body })).status, 400, JSON.stringify(body));
    }
    const created = await send(baseUrl, "POST", path, { key: KEY, body: valid });
    assert.deepEqual([created.status, created.body.message, created.body.data.counts.issued], [201, "30 tickets set aside for printing", 30]);
    const replay = await send(baseUrl, "POST", path, { key: KEY, body: valid });
    assert.deepEqual([replay.status, replay.body.message], [200, "Same request already processed"]);
  });
  const input = issue.mock.calls[0]?.arguments[0];
  assert.deepEqual([input?.organizationId, input?.eventId, input?.idempotencyKey, input?.actorId, input?.body], [IDS.orgA, IDS.event, KEY, IDS.user, { ticket_type_id: IDS.ticketType, quantity: 30, price_amount: "500.00" }]);
});

test("returns: 1-100 codes, tidied (spaces, lower case); malformed codes are refused before the service", async () => {
  allowPermissions(true);
  const returned = mock.method(ticketBatchService, "returnCodes", async (_o: string, _e: string, _b: string, body: TicketBatchReturnInput) => ({
    results: body.codes.map((code) => ({ code, outcome: "RETURNED" as const })),
    batch: BATCH,
  }));
  await withServer(app, async (baseUrl) => {
    for (const body of [{}, { codes: [] }, { codes: ["SHORT"] }, { codes: Array(101).fill("K7M2Q9XP") }, { codes: ["K7M2Q9X0"] }]) {
      assert.equal((await send(baseUrl, "POST", `${path}/${BATCH_ID}/returns`, { body })).status, 400, JSON.stringify(body).slice(0, 60));
    }
    const ok = await send(baseUrl, "POST", `${path}/${BATCH_ID}/returns`, { body: { codes: ["k7m2 q9xp", "M2Q9XPK7"] } });
    assert.deepEqual([ok.status, ok.body.message], [200, "2 tickets returned"]);
    assert.equal((await send(baseUrl, "POST", `${path}/not-a-uuid/returns`, { body: { codes: ["K7M2Q9XP"] } })).status, 400);
  });
  assert.deepEqual(returned.mock.calls[0]?.arguments[3], { codes: ["K7M2Q9XP", "M2Q9XPK7"] });
});

test("the list and one batch carry counts only; the print view is the one that carries codes", async () => {
  allowPermissions(true);
  const PRINT: TicketBatchPrintDto = {
    batch: BATCH,
    event: { name: "Coffee Festival", starts_at: null, ends_at: null, doors_open_at: null, timezone: "Africa/Addis_Ababa", venue: null, organization: { name: "Selam Events" } },
    design: null,
    tickets: [{ code: "K7M2Q9XP", position: 1, state: "AVAILABLE" }],
  };
  mock.method(ticketBatchService, "list", async () => ({ rows: [BATCH], count: 1 }));
  mock.method(ticketBatchService, "get", async () => BATCH);
  mock.method(ticketBatchService, "print", async () => PRINT);
  await withServer(app, async (baseUrl) => {
    const list = await send(baseUrl, "GET", `${path}?page=1&pageSize=20`);
    assert.deepEqual([list.status, list.body.meta, list.body.data[0].counts], [200, { count: 1, page: 1, pageSize: 20 }, BATCH.counts]);
    const one = await send(baseUrl, "GET", `${path}/${BATCH_ID}`);
    assert.equal(one.status, 200);
    for (const body of [list.body, one.body]) assert.ok(!JSON.stringify(body).includes("K7M2Q9XP") && !JSON.stringify(body).includes('"tickets"'));
    const printed = await send(baseUrl, "GET", `${path}/${BATCH_ID}/print`);
    assert.deepEqual([printed.status, printed.body.data.tickets[0].code], [200, "K7M2Q9XP"]);
  });
});
