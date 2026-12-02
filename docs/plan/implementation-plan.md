# Events API — implementation plan

Version 1 · 24 November 2026 · Backend first

This file is the working plan for Claude Code. Work **one phase at a time**. Each phase ends with a short report and a demo; the next phase starts only after that phase is verified.

How to use it:

- **Phase 0:** done (24 November 2026). The project lives in the repository `github.com/amikingo/events-api`. Next is Phase 1.
- **Later phases:** say: *"Carry out Phase N of docs/plan/implementation-plan.md. Do not start Phase N+1."*

---

## Fixed decisions (do not re-open during implementation)

| Topic | Decision |
|---|---|
| Starting point | The verified TypeScript starter from the `ts-backend-blueprint` skill (derived from `bookings_api`). Node 24, Express 5, TypeScript 6 (strict, ESM), Sequelize 6, PostgreSQL, Umzug migrations, Zod 4, `node:test`. |
| Project identity | Folder `events-api`, slug `events`, title `Events API`, **no table prefix**. |
| Architecture rules | The generated project's `AGENTS.md` and `docs/architecture/backend-module-standard.md` are binding. |
| Identity | Staff log in through Central Auth (**auth-cheche**). The API never stores credentials, only the Central Auth `user_id`. |
| Product behaviour (phases 3–5) | The *MVP 1 product and schema specification* of 23 November 2026. Review suggestions made after it are backlog, not scope. |
| Infrastructure for now | Local PostgreSQL: the PostgreSQL 17 already installed with Homebrew on the developer's machine. No Docker, CI or devcontainer files until the real repository exists (it brings its own). Every connection detail lives in `.env`, so moving to the real repository and database later changes no code. |

## What only the project owner can provide

These are needed for the **live** checks only. Building and automated tests use test doubles until they arrive; live checks are reported as *pending* until then.

1. The auth-cheche base URL for development.
2. The shared JWT secret (auth-cheche's `APP_AUTH_TOKEN`).
3. A `service_id` registered in auth-cheche for the Events product.
4. Test accounts (mobile, password), ideally three: one future owner, one future viewer, one with no role.

## Rules for every phase

- Follow `AGENTS.md`. Read the closest existing module (`branch`) before writing a new one, and copy its shape.
- **Databases and `.env`:** the agent never runs migrations, seeds, database-connected tests (`TEST_DATABASE=1`), or scripts that load `.env` (`dev`, `db:migrate*`, `bootstrap:super-admin` and the scripts added later). It writes the files and gives the exact commands; the project owner runs them, against `events_dev` and `events_test` only. Integration tests migrate **down to zero** at start and end, so they run against `events_test` only, never `events_dev`.
- **Git:** the project lives in the repository `github.com/amikingo/events-api`. The agent runs read-only git commands only (`status`, `diff`, `log`, `show`); the project owner stages, commits and pushes. The agent proposes commit messages instead.
- **Asking first:** the agent asks before every install, test, type-check or build run.
- **Env files:** the agent may read and edit `.env.example` only. It never reads or touches `.env` or any other env file.
- **Dependencies:** add none unless the phase says so. If one is unavoidable, list it in the report with the reason.
- **End every phase with a report** containing: files created or changed; commands to reproduce the demo; test results (unit, route, integration); and which checks used test doubles versus live auth-cheche.

---

## Phase 0 — Local setup

**Goal:** a generated Events API that passes the starter's full check suite against local PostgreSQL.

**Status: done on 24 November 2026.** Verified on the developer's machine:

- `TEST_DATABASE=1 npm test`: 50 of 50 passed, none skipped (the integration tests ran on `events_test`).
- `npm run db:migrate`: all 8 migrations applied to `events_dev`. `npm run db:migrate:status`: nothing pending.
- `npm run dev`: the API starts and listens on port 5010.
- After moving into the repository: `npm run check` passes (47 passed, 3 database tests skipped), and the project was pushed.
- Not reported: the `/health/ready` and `/v1/docs` checks.
- Known issue, not fixed yet: `npm run db:migrate:status` fails with "Validation error" on a database that has never been migrated. Run `npm run db:migrate` first.

### Prerequisites (on the developer's machine)

Node 24 and npm, Python 3, Homebrew PostgreSQL 17 listening on `127.0.0.1:5432`, and the skill at `/Users/joedee/typescript-backend-blueprint/skill/ts-backend-blueprint`.

### Steps

1. **Generate the project** (agent). Done.

   ```bash
   python3 /Users/joedee/typescript-backend-blueprint/skill/ts-backend-blueprint/scripts/init_project.py \
     /Users/joedee/cheche-projects/Event_management/events-api \
     --slug events --title "Events API" --table-prefix ""
   ```

   The script printed no "possible leftovers" warning. No `git init`.

2. **Remove the Docker/CI items the starter ships** (agent). Done: `Dockerfile`, `.dockerignore`, `.github/`, `.devcontainer/`. `.gitignore` stays, because it keeps `.env` out of the real repository.

3. **Move this plan into the project** at `docs/plan/implementation-plan.md` (agent). Done.

4. **Install packages:** `npm ci` in the project folder. Done.

5. **Run the check suite** (agent): `npm run check` (typecheck, lint, unit + route + contract tests, OpenAPI snapshot). No database, `.env` or network involved; the database tests are skipped. Done.

6. **Create the database login and databases** (project owner). In `psql -d postgres` as the Homebrew superuser. Run the check queries first; each must return 0 rows. `CREATE DATABASE` cannot run inside a transaction, so these take effect immediately.

   ```sql
   -- check first: both must return 0 rows
   SELECT rolname FROM pg_roles WHERE rolname = 'events';
   SELECT datname FROM pg_database WHERE datname IN ('events_dev', 'events_test');

   CREATE ROLE events LOGIN PASSWORD 'events';
   CREATE DATABASE events_dev OWNER events;
   CREATE DATABASE events_test OWNER events;

   -- verify: two rows, owner = events
   SELECT datname, pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname LIKE 'events\_%';
   ```

   `events` / `events` is a local-only development login. It matches the defaults in `tests/setup-env.ts`, so integration tests need no extra configuration. It gets no superuser or create-database rights; owning its databases is enough for migrations.

7. **Create `.env`** (project owner): `cp .env.example .env`, then set:

   ```ini
   NODE_ENV=development
   PORT=5010
   LOG_LEVEL=debug
   TRUST_PROXY_HOPS=0
   JSON_BODY_LIMIT=1mb
   CORS_ALLOWED_ORIGINS=http://localhost:3000
   API_DOCS_ENABLED=true

   POSTGRES_HOST=127.0.0.1
   POSTGRES_PORT=5432
   POSTGRES_DATABASE=events_dev
   POSTGRES_USER=events
   POSTGRES_PASSWORD=events
   POSTGRES_SSL=disable
   POSTGRES_POOL_MAX=10

   # Lifetime of this API's staff access tokens, in seconds.
   APP_TOKEN_TTL_SECONDS=900

   # auth-cheche base URL WITHOUT the trailing /v1 (the client adds /v1/... itself).
   # Placeholder until the real URL is provided:
   CENTRAL_AUTH_API=http://localhost:5003
   # auth-cheche's shared secret (same name there). Also signs this API's staff tokens (one secret,
   # like bookings_api). Placeholder until provided (must be 32+ chars):
   APP_AUTH_TOKEN=placeholder-central-auth-secret-0000000000
   # The Events product's service_id in auth-cheche. Placeholder until provided:
   CENTRAL_AUTH_SERVICE_ID=00000000-0000-4000-8000-000000000000
   CENTRAL_AUTH_TIMEOUT_MS=10000

   AUTH_REFRESH_COOKIE_SAME_SITE=lax
   # auth-cheche refresh tokens live 7 days
   AUTH_REFRESH_TTL_SECONDS=604800
   AUTH_REFRESH_TRUSTED_ORIGINS=http://localhost:3000
   ```

   `PORT=5010` avoids the ports auth-cheche uses locally (5000 and 5003). There is no separate token secret: `APP_AUTH_TOKEN` also signs this API's staff tokens (see "Known risk / later" in `docs/authentication.md`). The real value is never pasted into chat.

8. **Database-backed checks** (project owner), in the project folder:
   1. `env | grep POSTGRES` prints **nothing** (shell values override the test defaults and could point the tests at another database).
   2. `TEST_DATABASE=1 npm test`: all tests pass, none skipped. Uses `events_test` and migrates it up and back down to zero.
   3. `npm run db:migrate`: 8 migrations applied to `events_dev`.
   4. `npm run db:migrate:status`: `"pending": []`.
   5. `npm run dev`, then `curl -i http://localhost:5010/health/ready` returns `200 {"status":"ready"}`, and `http://localhost:5010/v1/docs` shows the API docs.

### Done when

- `npm run check` passes.
- `TEST_DATABASE=1 npm test` passes all tests, including the integration tests.
- `GET http://localhost:5010/health/ready` returns 200, and `/v1/docs` shows the API docs.
- `npm run db:migrate:status` on `events_dev` shows no pending migrations.

---

## Phase 1 — Authentication against auth-cheche

**Goal:** staff log in through auth-cheche; `/v1/auth/staff/me` works; refresh and logout behave as the starter defines.

**Status (24 November 2026): built and tested with stand-ins; live check pending.**

- **Built:**
  - staff sign-in with mobile **or** email + password through auth-cheche, sending our `service_id`;
  - one fixed refusal message, with auth-cheche's reason in the server log;
  - 429 handling (`central_auth_rate_limited`);
  - startup refuses a `CENTRAL_AUTH_API` ending in `/v1`;
  - `pin` hidden in logs.
- **Checks:**
  - `npm run check` steps pass: typecheck, lint, OpenAPI snapshot, and 70 tests (67 passed, 3 database tests skipped).
  - `TEST_DATABASE=1 npm test`: 66 of 66 passed before email sign-in was added; not yet re-run after it.
- **Live check (step 8): pending the auth-cheche values.** It should answer:
  - what the server log shows for a wrong password and for an unknown mobile;
  - whether `platform: "web"` is accepted;
  - whether logout returns `revoked: true`;
  - whether refresh rotates the refresh cookie (test with `AUTH_CENTRAL_SESSION_TTL_SECONDS=0`);
  - whether email sign-in works for an account with an email.

  Also ask the auth-cheche team whether our server is exempt from their 5-requests-per-second-per-IP limit.

The starter's auth flow (Central Auth login → local staff token → HttpOnly refresh cookie → `/me`) stays as it is. What changes is the Central Auth client and the login contract, because the current auth-cheche contract differs from what the starter was written against.

### Already done before Phase 1 (bookings_api updates)

Built and tested with test doubles (see `docs/authentication.md` and `docs/rbac-application-flow.md`):

1. Only the signed-in assignment counts for permissions; other roles need a switch (`POST /v1/auth/staff/switch-assignment`).
2. Logout revokes the Central Auth session (`POST /v1/auth/logout` `{ refresh_token }`), best effort; `data.revoked` says whether Central confirmed.
3. A central-session confirmation cookie (`events_staff_central_session`) lets staff refresh skip Central Auth for up to `AUTH_CENTRAL_SESSION_TTL_SECONDS` (default 6 hours).
4. `AUTH_REFRESH_COOKIE_PATH_PREFIX` for running behind a proxy path such as `/api`.

Planned Central Auth integrations (creating staff accounts, reading users, editing details, forgot password) and the role-assignment rules are documented there as *not built yet*.

### auth-cheche facts to implement against (auth-cheche's live spec, `https://auth.cheche.et/api/v1/swagger/doc.json`)

Decisions (24 November 2026): PIN sign-in is the legacy setup. Staff log in with **mobile + password** or
**email + password** (exactly one of mobile or email per request).

| Topic | auth-cheche contract |
|---|---|
| Base URL | Production `https://auth.cheche.et/api`; every path starts with `/v1`. (The guide's `https://auth.cheche.et/v1` is out of date.) |
| Sign-in | `POST /v1/users/signin/password?service_id=<uuid>` with body `{ mobile, password, device_id?, device_name?, platform? }`. `service_id` makes auth-cheche refuse accounts not registered for the service. |
| Email sign-in | `POST /v1/users/signin/email?service_id=<uuid>` with body `{ email, password, device_id?, device_name?, platform? }`; same replies as mobile sign-in. Only for accounts that have an email in auth-cheche. |
| Sign-in replies | 200 not wrapped: `{ message, access_token, refresh_token, … }`. 400 invalid input · 401 invalid credentials · 403 not verified or not registered for the service · 404 user not found · 429 account locked after too many failed attempts. A sign-in attempt on an unverified account resends an OTP. |
| Refresh | `POST /v1/auth/refresh` with body `{ refresh_token }`; returns a new access **and** refresh token (rotation) |
| Logout | `POST /v1/auth/logout` with optional body `{ refresh_token }`; no Bearer token required |
| Token | HS256, signed with the shared secret (`APP_AUTH_TOKEN` on auth-cheche's side) |
| Claims | `user_id`, `sub`, `firstname`, `middlename`, `lastname`, `mobile`, `service_ids`, `token_type` (`"access"` or `"refresh"`), `auth_role`, `session_id`, `iss = "auth_api"`, `exp`, `iat` |
| Lifetimes | Access 3 days, refresh 7 days |
| Mobile format | `+251XXXXXXXXX` |
| Errors | `{ "error": "…" }`; OTP endpoints `{ "response": "…" }`; 429 `{ "message": "Too many requests" }` |
| Rate limit | 5 requests per second per IP (all of this API's calls share the server's IP) |

### Steps

1. **Inspect first.** Read `src/clients/central-auth.client.ts`, `src/validators/auth.ts`, `src/services/auth.service.ts`, `src/services/auth-token.service.ts`, `src/routes/v1/auth.ts`, the auth tests and fixtures. Report anything that contradicts the table above before changing code.

2. **Central Auth client** (`src/clients/central-auth.client.ts`):
   - `passwordLogin(input)` keeps calling `POST /v1/users/signin/password`, now with the query parameter `service_id = CENTRAL_AUTH_SERVICE_ID` and the body `{ mobile, password, device_id?, device_name?, platform? }`. Keep `credentialsFlow: true` and `requireRefresh: true`.
   - `refreshAccessToken` keeps calling `POST /v1/auth/refresh` with `{ refresh_token }`.
   - Make the upstream error-message reader accept `error`, `response` and `message` fields.
   - Map an upstream **429** to a new error `CentralAuthRateLimitedError` (HTTP 429, code `central_auth_rate_limited`), added to `src/errors/app-errors.ts` following the existing class shape.
   - Login and refresh refusals (400, 401, 403, 404) all become `invalid_credentials` with one fixed message, so the screen never learns whether the account exists; the real reason goes to the server log.

3. **Login contract** (`src/validators/auth.ts`): `staffLoginRequest` body becomes:
   - `mobile`: the existing mobile schema, normalised to `+251XXXXXXXXX`
   - `password`: non-empty string, max 128
   - `device_id`, `device_name`: optional strings, max 128
   - `platform`: optional enum `ios | android | web`

   No `pin`: a body that still sends one is rejected (400). `src/services/auth.service.ts` passes these through to `passwordLogin`. Nothing else in the login logic changes: the user still needs an active staff assignment, and the starter's assignment selection rules stay.

4. **Token verification** (`src/services/auth-token.service.ts`): the starter's Central Auth claim schema already accepts the claims above (loose object, `token_type = "access"`, issuer `auth_api`). Confirm with a test that a token shaped exactly like the auth-cheche example verifies, and that a token with `token_type = "refresh"` is rejected. Do **not** add a `service_ids` check; the staff assignment is the gate.

5. **Secret length:** if the real auth-cheche secret turns out shorter than 32 characters, lower the minimum for `APP_AUTH_TOKEN` in `src/config/env.ts`. Because it is the only secret, this also shortens the key that signs this API's staff tokens: state that in the Phase 1 report.

6. **Documentation:** update `.env.example` comments (base URL without `/v1`; 7-day refresh) and `docs/authentication.md`. Regenerate the OpenAPI snapshot with `npm run openapi`.

7. **Tests** (test double for auth-cheche: `mock.method(centralAuthClient, …)`; Central Auth-style tokens signed in fixtures with `APP_AUTH_TOKEN`, using the claim shape above):
   - Login success: 200; body has `accessToken` and **no** refresh token; `Set-Cookie: events_staff_refresh` is `HttpOnly`, `Path=/v1/auth/staff`.
   - Login with valid credentials but no active assignment: 403 `staff_assignment_not_found`.
   - Login with wrong credentials (upstream 401): 401 `invalid_credentials`.
   - Upstream 429: 429 `central_auth_rate_limited`. Upstream down or timing out: 503 `central_auth_unavailable`.
   - Unknown body field (including a legacy `pin`): 400 `validation_error`, and auth-cheche is not called.
   - Refresh with cookie: 200 and a new access token. Without cookie: 401 `refresh_token_missing`. From an untrusted `Origin`: 403 `refresh_origin_not_allowed`.
   - Logout: 200 and both cookies are cleared; `data.revoked` is `true` when Central Auth confirms the revoke, `false` when it fails or no cookie was sent (already built and tested, see above).
   - `GET /v1/auth/staff/me` with a valid staff token: 200 with user, assignment, permissions and navigation. With an expired token: 401 `expired_token`. Without a token: 401 `authentication_required`.

8. **Live check** (only when auth-cheche access is available; the project owner runs the commands that load `.env`):
   1. Get the test user's Central Auth `user_id`: call auth-cheche sign-in directly and read `user_id` from the access token's payload (the middle segment of the JWT, base64-decoded).
   2. Give that user a platform assignment: `npm run bootstrap:super-admin -- --user-id <id>` (preview), then the same with `--confirm`.
   3. Exercise the API:

      ```bash
      curl -i -c cookies.txt -H 'Content-Type: application/json' -H 'Origin: http://localhost:3000' \
        -d '{"mobile":"09XXXXXXXX","password":"XXXX","platform":"web"}' \
        http://localhost:5010/v1/auth/staff/login
      curl -i -H "Authorization: Bearer <accessToken>" http://localhost:5010/v1/auth/staff/me
      curl -i -b cookies.txt -c cookies.txt -X POST -H 'Origin: http://localhost:3000' \
        http://localhost:5010/v1/auth/staff/refresh
      curl -i -b cookies.txt -c cookies.txt -X POST -H 'Origin: http://localhost:3000' \
        http://localhost:5010/v1/auth/staff/logout
      ```

### Done when

- All Phase 1 tests pass, `npm run check` passes, and `TEST_DATABASE=1 npm test` passes.
- The report states whether the live check ran, or is pending credentials.

---

## Phase 2 — Authorization and tenant isolation

**Goal:** prove with real database data that an owner can act in their own organization, a viewer's write is denied, office-scoped staff are limited to their office, and nobody reaches another organization or platform administration.

**Status (24 November 2026): done, verified on the real database.**

- **Built:** default `OWNER` and `VIEWER` roles; the provisioning service and scripts (`provision:organizer`, `assign:staff`, `dev:staff-token`); and organizations without branches (`has_branches`, hidden `MAIN` branch, migration `20261124000000-add-organization-has-branches`).
- **Checks:**
  - `TEST_DATABASE=1 npm test`: 104 of 104 passed, none skipped. That includes all 21 rows of the authorization matrix on `events_test`.
  - The migration was applied to `events_dev`.
- **Not run by hand yet:** the demo scripts on `events_dev`. Their logic runs in the tests; their command-line handling has only been type-checked and linted.

The starter already contains the RBAC engine (modules, roles, role grants, assignments, overrides, Super Admin, explicit scope, `/me` permissions and menu) and protected routes for organizations and branches. This phase adds the provisioning the pilot needs and proves the rules end to end. **No new HTTP endpoints** are added in this phase.

### Steps

1. **Default tenant roles** as a constant in `src/utils/default-roles.ts`, using existing module codes only:

   | Role code | Name | Grants |
   |---|---|---|
   | `OWNER` | Owner | `ORGANIZATIONS`: view, update · `BRANCHES`: view, create, update · `ROLES`: view · `USER_ROLES`: view |
   | `VIEWER` | Viewer | `ORGANIZATIONS`: view · `BRANCHES`: view |

   Later phases add their modules (`CUSTOMERS`, `EVENTS`, `REGISTRATIONS`) and extend these grants through migrations.

2. **Provisioning service** `src/services/organization-provisioning.service.ts`, an aggregate service running in **one** `runTransaction`:
   - `provisionOrganizer({ name, slug?, ownerUserId }, actorId)`: creates the organization and its default `MAIN` branch (reuse the existing organization creation logic), creates the `OWNER` and `VIEWER` roles for that organization with their grants, and creates the owner's organization-wide assignment.
   - `assignStaff({ organizationId, userId, roleCode, branchCode? }, actorId)`: creates an assignment, scoped to the branch when `branchCode` is given. Friendly errors for an unknown role or branch and a user already assigned in another organization, counting inactive assignments like the trigger does (the database trigger stays as the backstop). An identical active assignment is left unchanged; an identical inactive one is reactivated (decided 24 November 2026).
   - Add the repository methods these need (role create and find by organization and code, role grant bulk create, branch find by organization and code, assignment create), following the `branch` repository conventions.

3. **Scripts** following the `bootstrap-super-admin.ts` template (preview by default, `--confirm` to write, JSON output):
   - `src/scripts/provision-organizer.ts --name "Selam Events" --owner-user-id <uuid> [--slug selam-events] [--confirm]`
   - `src/scripts/assign-staff.ts --organization-slug selam-events --user-id <uuid> --role-code VIEWER [--branch-code ADDIS] [--confirm]`
   - `src/scripts/dev-staff-token.ts --user-id <uuid>`: **development only**. Refuses to run when `NODE_ENV=production`. Signs a staff token with `APP_AUTH_TOKEN` for that user's active assignment, so the demo below works before auth-cheche access arrives.
   - Add the matching `npm` scripts in `package.json`.

4. **Integration test** `tests/integration/authorization.test.ts`. Real PostgreSQL (`events_test`), real app via `createApp()` + `withServer`, real signed staff tokens, **no** stubbed permission engine. Fixture, built through the provisioning service:
   - **Selam Events:** branches `MAIN` and `ADDIS`. Users: `SELAM_OWNER` (OWNER), `SELAM_VIEWER` (VIEWER), `SELAM_ADDIS` (VIEWER, scoped to `ADDIS`).
   - **Horn Health Alliance:** branch `MAIN`. User: `HORN_OWNER` (OWNER).
   - `SUPER` (platform Super Admin, via the bootstrap service) and `NO_ROLE` (no assignment).

   | # | Caller | Request | Expected |
   |---|---|---|---|
   | 1 | SELAM_OWNER | `GET /v1/organizations/{selam}/branches` | 200, exactly Selam's 2 branches |
   | 2 | SELAM_OWNER | `POST /v1/organizations/{selam}/branches` | 201 |
   | 3 | SELAM_VIEWER | `GET /v1/organizations/{selam}/branches` | 200 |
   | 4 | SELAM_VIEWER | `POST /v1/organizations/{selam}/branches` | 403 `permission_denied`; no row created |
   | 5 | SELAM_VIEWER | `PATCH …/branches/{selamMain}` | 403 |
   | 6 | SELAM_ADDIS | `GET …/branches/{selamAddis}` | 200 |
   | 7 | SELAM_ADDIS | `GET …/branches/{selamMain}` | 403 |
   | 8 | SELAM_ADDIS | `GET /v1/organizations/{selam}/branches` (organization-wide) | 403 |
   | 9 | SELAM_OWNER | `GET /v1/organizations/{horn}/branches` | 403 |
   | 10 | SELAM_OWNER | `GET /v1/organizations/{horn}` | 403 |
   | 11 | SELAM_OWNER | `POST /v1/organizations` (platform) | 403 |
   | 12 | SUPER | `POST /v1/organizations` | 201 |
   | 13 | SUPER | `GET /v1/organizations/{horn}/branches` | 200 |
   | 14 | SELAM_VIEWER | `GET /v1/auth/staff/me` | `permissions.BRANCHES` = view only; the menu shows Administration › Organizations and Branches (VIEWER has `ORGANIZATIONS` view) and no Access Control |
   | 15 | SELAM_OWNER | `GET /v1/auth/staff/me` | `BRANCHES` view/create/update; Access Control visible |
   | 16 | SELAM_VIEWER + override `BRANCHES.can_create = true` | `POST …/branches` | 201 (override allows) |
   | 17 | SELAM_OWNER + override `BRANCHES.can_create = false` | `POST …/branches` | 403 (deny wins) |
   | 18 | — | `assignStaff` for HORN_OWNER into Selam | rejected (one person, one organization) |
   | 19 | HORN_OWNER (Horn has no branches) | `GET /v1/auth/staff/me` | `organization.has_branches = false`; Administration shows Organizations only |
   | 20 | — | `assignStaff` with a branch code in Horn | rejected (`invalid_branch_state`) |
   | 21 | HORN_OWNER | `POST …/branches`, then `GET /v1/auth/staff/me` | 201; then `has_branches = true` and Branches visible |

   **Organizations without branches** (decided 24 November 2026): every organization keeps a default `MAIN` branch, created with it. `organization.has_branches` (default `false`, new migration `20261124000000-add-organization-has-branches`) decides whether its staff see branches. Adding a branch turns it on. Selam is provisioned with `--has-branches`; Horn without.

   Also unit-test the provisioning service (transaction propagation, role and grant creation, errors) with the `transactionManager` and repository mocks, like `branch.service.test.ts`.

   Test files run one at a time (`--test-concurrency=1` in `npm test`), because this file and `tests/integration/database.test.ts` both migrate `events_test` down and up.

5. **Docs:** `docs/rbac-application-flow.md` gets the default roles, the scripts and organizations without branches; `docs/database-foundation.md` gets the `has_branches` column (no new tables).

### Demo (on `events_dev`)

```bash
npm run provision:organizer -- --name "Selam Events" --owner-user-id <owner-uuid> --confirm
npm run assign:staff -- --organization-slug selam-events --user-id <viewer-uuid> --role-code VIEWER --confirm
npm run dev:staff-token -- --user-id <owner-uuid>     # or log in through auth-cheche if live
curl -H "Authorization: Bearer <owner token>"  http://localhost:5010/v1/organizations/<selam-id>/branches   # 200
curl -X POST -H "Authorization: Bearer <viewer token>" -H 'Content-Type: application/json' \
  -d '{"code":"ADDIS","name":"Addis Office"}' http://localhost:5010/v1/organizations/<selam-id>/branches  # 403
```

### Done when

- All 21 rows of the matrix pass in `TEST_DATABASE=1 npm test`, and `npm run check` passes.
- The demo reproduces an allowed and a denied request from the command line.
- **This completes the first milestone:** a staff member signs in, sees their permissions in `/me`, can act in their own organization, and is denied everywhere else.

### Phase 2b — Roles and Staff Assignments over HTTP (25 November 2026)

**Why:** Phase 2 managed staff through scripts only. events-web showed 6 of the 11 menu items, because the *Access Control* items had no endpoints, while owners were already granted view on Roles and Staff Assignments.

**Decisions (25 November 2026):**
- **Build:** Staff Assignments (list, look up, add, change role or branch, activate or deactivate) and Roles (read only).
- **Leave hidden:** Modules, Role Templates and Permission Overrides.
- **Adding staff = look up only:** the person needs a Cheche account, found by mobile. This API never creates accounts or handles passwords.
- **Owners** gain create and update on `USER_ROLES`.
- **The last active Owner** can't be removed.
- **Screens:** your colleague's AI builds them from the spec in `docs/frontend-integration.md`, after this is pushed.

Details are in `docs/rbac-application-flow.md` ("Managing staff over HTTP").

**Status: done.** Migration `20261127000000-grant-staff-management-to-owners` was applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 256 of 256 on the real database, none skipped. That includes matrix rows 51–55, with auth-cheche stubbed: roles, lookup and assign, refusals, the last-Owner guard, access limits, and names being best effort. `npm run check` passed beforehand, with the OpenAPI snapshot up to date. Not verified yet: the service token against the real auth-cheche (check it by hand with `staff-lookup`).

**Fix found by the frontend (25 November 2026):** `POST /v1/organizations` created no roles, so organizations made in the app had empty Roles and Staff pages. It now creates the default `OWNER` and `VIEWER` in the same transaction, the same code as `provision:organizer`. Migration `20261127000100-backfill-default-roles` repairs existing bare organizations. The first Owner is added by the Super Admin through Staff Assignments. Matrix row 56 covers it. **Status: done.** The migration was applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 259 of 259 on the real database, none skipped, including row 56. `npm run check` passed beforehand.

### Phase 2c — Custom roles and organization management (25 November 2026)

**Why:** after Phase 2b, roles could only be read: every organization had just Owner and Viewer. A review of all endpoints found three more gaps: an organization's name and description couldn't be edited, an organization couldn't be switched off or on, and the first Owner couldn't be added when creating the organization.

**Decisions (25 November 2026):**
- **What a tenant role may hold:** the code constant `TENANT_GRANTABLE` (`src/utils/rbac.ts`): view, create and update on the tenant modules, only view and update on `ORGANIZATIONS`, nothing on platform modules. This settles the open decision in `docs/rbac-application-flow.md`.
- **No escalation:** nobody grants an action they don't hold in their signed-in assignment (`403 grant_exceeds_own_access`).
- **`OWNER` is locked; `VIEWER` is editable.** Codes are fixed after creation.
- **Switching off a role staff still hold is refused** (`409 role_in_use`) until they're reassigned.
- **Owners** gain create and update on `ROLES` (migration `20261128000000-grant-role-management-to-owners`; `default-roles.ts` for new organizations).
- **Organizations:** name and description become editable (the slug never changes); switching off and on is Super Admin only; `owner_mobile` adds the first Owner when creating one.
- **Who builds what:** the API here; the screens by Antigravity from `docs/ui-brief-phase-2c.md`.

Details are in `docs/rbac-application-flow.md` ("Custom roles and organization switching").

**Status: done (25 November 2026).**
- **Database:** migration `20261128000000-grant-role-management-to-owners` was applied to `events_dev`.
- **Tests:** `TEST_DATABASE=1 npm test` passed on the real database, including matrix rows 57–62. The first run found that an impossible grant was refused with 403 instead of 400, because escalation was checked first. The grants are now checked before escalation. `npm run check` passed: typecheck, lint, the tests on fakes, and the OpenAPI snapshot.
- **Screens:** Antigravity built them in events-web from `docs/ui-brief-phase-2c.md`. A review found one bug: saving a role in an organization without branches dropped its hidden Branches grant. It's fixed. events-web typecheck and lint pass. Both repositories are committed and pushed.
- **Checked by hand:** the project owner checked the screens and the flows in the app, and they work.

---

## Phases 3–5 — outline

Each of these phases gets its detailed version (steps, tables, endpoints, test matrix) in this file **after the previous phase is verified**. Scope is the 23 November MVP 1 specification.

### Phase 3 — Events

**Source of truth:** `docs/event-management-mvp1-final.md` (sections 3, 4, 5, 7). Feature doc: `docs/events.md`.
**Steps:**
- **3a** clients (`customer_account`) and venues, plus the `EVENTS` and `CUSTOMERS` modules and menu;
- **3b** `event` and `ticket_type`, plus tenant-scoped `file` metadata and a nullable `cover_file_id`;
- **3c** the public catalog and event detail;
- **3d** cover upload and the storage provider. 3d stays on the MVP 1 list, so covers are ready for launch.

**Decisions (24 November 2026):**
- `customer_account` is the commissioning client, never an attendee.
- One name and description per event; map links, translated fields and a category table come later.
- An organization-wide event uses `branch_id = NULL`, even when a default `MAIN` branch exists. Organizations without branches therefore never involve the hidden branch.

**3a status: done.** The 4 migrations were applied to `events_dev`; `TEST_DATABASE=1 npm test` passed 116 of 116, none skipped; committed separately.

**3b decisions (25 November 2026), detailed in `docs/events.md`:**
- the organization gets editable defaults `ET` / `Africa/Addis_Ababa` / `ETB`, and an event copies the timezone once;
- the slug is generated with `-2`, `-3` on a clash and frozen after the first publication;
- publishing needs a name, slug, timezone, `starts_at < ends_at` and an active ticket type, while capacity, venue and cover stay optional;
- `DRAFT → PUBLISHED | CANCELLED` and `PUBLISHED → CLOSED | CANCELLED`, with CLOSED and CANCELLED terminal;
- stopping sign-ups means setting `registration_closes_at` while the event stays PUBLISHED;
- a ticket limit fits within the event limit;
- General Admission is created in the same transaction, with no own limit;
- events start as DRAFT and UNLISTED, and category is free text;
- `branch_id = NULL` means organization-wide, any active branch of the organization may be chosen, and branch-only staff get 403.

**3b status: done.** The 4 migrations (`20261125000100` to `…103`) were applied to `events_dev`; `TEST_DATABASE=1 npm test` passed 145 of 145 on the real database, none skipped (including matrix rows 26–31); committed separately. Four product rules were accepted on 25 November 2026 (see `docs/events.md`).

**3c decisions (25 November 2026):**
- **Catalog:** upcoming and live `PUBLISHED` + `PUBLIC` events of active organizations (`now < ends_at`), by `starts_at` then id. Filters: exact, case-insensitive `category`, and `organization` (an organization slug).
- **Direct links:** any event published at least once (`published_at` set) stays reachable by both slugs, including UNLISTED, ended, CLOSED or CANCELLED-after-publication events. Drafts, never-published cancellations and inactive organizations get 404.
- **Visitor fields:** the commissioning client, staff, internal ids and audit fields stay private.
- **`registration_open`:** a PUBLISHED event that hasn't ended and is inside its window. The opening time is inclusive, the closing time exclusive, and an unset boundary adds no limit. Capacity joins in Phase 4.

**3c status: done.** Migration `20261125000200-add-event-published-at` was applied to `events_dev`; `TEST_DATABASE=1 npm test` passed 153 of 153 on the real database, none skipped (including matrix rows 32–37 through the public endpoints).

**3d decisions (25 November 2026), detailed in `docs/events.md`:**
- **Storage:** local disk in `FILES_DIR` (default `/assets/uploads`, a mounted volume in production), covers under `events/covers/<uuid>.<ext>`, behind a `save`/`delete`/`url` interface so a bucket can come later. No S3 SDK.
- **Upload:** `multipart/form-data` through the API (multer, memory storage), one file in `file` and nothing else; JPEG, PNG or WebP by contents, up to 5 MB, no resizing.
- **Serving:** `express.static` at `/assets/uploads` with CORP `cross-origin`; `cover: { url }` on staff and public replies.
- **Records:** one `file` row per upload (`EVENT_COVER`, the event as entity, `uploaded_by`); old files are cleaned up later.

**3d status: done.** Migration `20261125000300-add-file-entity-uploader-provider` was applied to `events_dev`; `TEST_DATABASE=1 npm test` passed 174 of 174 on the real database, none skipped (including matrix rows 38–40 through the cover endpoints and the static `/assets/uploads` folder). `npm run check` passed beforehand, with the OpenAPI snapshot up to date.

**Sign-in change (25 November 2026):** staff sign-in no longer sends `?service_id=` to auth-cheche, like bookings_api. With it, auth-cheche answered `403 User is not registered for this service` for accounts not registered to that service. Access is decided by this API's own `user_role` rows. Verified by signing in from events-web.

- **Tables:** `customer_account`, `venue`, `event`, `ticket_type`, plus `file` for cover images.
- **Permission modules** (seeded by migration, added to `OWNER`, read-only for `VIEWER`): `CUSTOMERS`, `EVENTS`.
- **Event states:** `DRAFT`, `PUBLISHED`, `CLOSED`, `CANCELLED`. *Live* is derived from dates. A new event gets **General Admission** automatically.
- **Public read endpoints:** catalog (published + `PUBLIC`), and event detail by organization slug + event slug (published, `PUBLIC` or `UNLISTED`).
- **Proof:** Selam publishes an organization-wide forum for ABC Bank; it appears in the catalog; an unlisted workshop opens by link only; a draft stays private; PostgreSQL rejects a venue from another organization.

### Phase 4 — Registration

- **Tables:** `person`, `registration`, the message outbox, and a durable retry key for public submissions.
- **Module:** `REGISTRATIONS`.
- **One registration service** behind staff entry and public entry: lock the event, then the ticket type; check status, registration window and both capacities; store `CONFIRMED`, source, actor and a random code; record the privacy notice shown; queue the confirmation in the same transaction; an outbox worker sends it.
- **Proof:** two guests race for the last seat and only one wins; a retried submission returns the original registration with one confirmation in total; cancelling frees the seat.

**Split (25 November 2026), built and verified one at a time like 3a–3d** (feature doc: `docs/registrations.md`):
- **4a:** guest profiles (`person`), staff registration and the guest list. Adds `registration`, `message_outbox` and the `REGISTRATIONS` module ("Guests"). The one registration service locks the event, then the ticket type, then the registration. Confirmations are queued in the same transaction.
- **4b:** public registration without login. The `submission_key` table makes an `Idempotency-Key` retry return the original result. Privacy-notice evidence is recorded, and the public POST gets its own rate limit.
- **4c:** sending. An SMS sender interface (`log` and AfroMessage; the token only from `PLATFORM_SMS_AFROMESSAGE_TOKEN`), the outbox worker, the Ethiopian calendar, the English message text (Ethiopian date and clock first, then Gregorian 12-hour), and abuse caps.

**Phase 4 decisions (25 November 2026):**
- Staff follow the public form's rules: published, not ended, inside the window, an active ticket type and room.
- One registration per guest per event: a repeat is harmless, another ticket type gets 409, and a cancelled guest is reactivated on the same row and code.
- Public guests always get a new, unlinked profile; retries are recognised only by `Idempotency-Key`.
- Codes are 8 characters with no look-alikes, unique across the platform.
- Only `CONFIRMED` registrations count, and a capacity can't drop below them.
- Cancelling is staff only, for PUBLISHED or CLOSED events, with no SMS.
- `VIEWER` reads the guest list.
- The privacy notice version is a platform constant, and staff entries record no consent.
- SMS in English through AfroMessage, with `log` mode by default.

**4a status: done.** Migrations `20261126000000` to `…004` (`person`, `registration`, `message_outbox`, the `REGISTRATIONS` module and its grants) were applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 202 of 202 on the real database, none skipped. That includes matrix rows 41–46: row 42 has five guests racing for the last place, and exactly one wins. `npm run check` passed beforehand, with the OpenAPI snapshot up to date.

**4b status: done.** Migration `20261126000100-create-submission-key` was applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 221 of 221 on the real database, none skipped. That includes matrix rows 47–49: a retried submission, even two copies sent at the same moment, returns the original registration with one confirmation in total. `npm run check` passed beforehand, with the OpenAPI snapshot up to date. Refinements to the approved plan:
- `Idempotency-Key` is checked by the request contract, so a missing key gives 400 `validation_error` at `headers.idempotency-key`;
- only successful registrations store a key;
- the privacy notice version starts as `2026-11-26`.

**4c status: done.** There's no migration. `TEST_DATABASE=1 npm test` passed 237 of 237 on the real database, none skipped. That includes matrix row 50: the outbox worker, using the log sender, sends every due confirmation exactly once and leaves leased messages alone, and staff see `SENT`. `npm run check` passed beforehand, with the OpenAPI snapshot unchanged. Settings: `SMS_DELIVERY` (default `log`), `PLATFORM_SMS_AFROMESSAGE_TOKEN`, `PLATFORM_SMS_AFROMESSAGE_FROM_ID` and `PLATFORM_SMS_SENDER` (required for `afromessage`), plus the worker settings.

**Phase 4 status: done (25 November 2026).** Staff entry, public registration with retry keys, and confirmation SMS work through one registration service. The outline's three proofs pass on PostgreSQL: the race for the last place (row 42), the retried submission (row 47), and cancelling to free a place (row 43). Not verified yet: a real AfroMessage send, which needs your token. Do that by hand with your own number.

**4d: changing a ticket type and exporting the guest list (25 November 2026).** The last two "not built" items from the gap review. Details in `docs/registrations.md` (4d).
- **Changing a ticket type:** `PATCH …/registrations/{id}/ticket-type`, `REGISTRATIONS.update`. The same row and code, no SMS. PUBLISHED events at any time; only CONFIRMED guests; the new ticket type must be active with room under its own limit. Lock order: the event, both ticket types by id, the registration.
- **Export:** `GET …/registrations/export`, its own right `REGISTRATIONS.export` (Owners yes, Viewers no). CSV with a byte-order mark, the list's filters, Ethiopian then Gregorian 12-hour dates in the event's time zone, formula cells neutralised, Ethiopian mobiles as `0911 234 567`.
- **The Export right:** `export` is grantable on Guests only; left out on a role edit, the role keeps it. Migration `20261129000000-grant-guest-export-to-owners` (data only) gives it to existing Owners.
- **Who builds what:** the API here; the screens by Antigravity from `docs/ui-brief-phase-4d.md`.
- **Proof:** matrix rows 63–65.

**4d status: done (API, 25 November 2026).** `npm run check` passed, with the OpenAPI snapshot up to date. Migration `20261129000000-grant-guest-export-to-owners` was applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 309 of 309 on the real database, none skipped. That includes matrix rows 63–65: two moves racing for the last VIP place leave exactly one winner, the CSV keeps Amharic names and neutralises formulas, and existing Owners gain Export through the migration. The screens follow from `docs/ui-brief-phase-4d.md`. Not checked yet: opening a downloaded file in Excel by hand.

### Phase 5 — Pilot walkthrough

Connect the staff and public screens to the API and run the full flow against PostgreSQL: a guest discovers an event, registers, receives a code, and appears once on the staff guest list.

- The staff app never sees the refresh token: it lives only in the HttpOnly cookie. Do not copy the auth-cheche guide's frontend example, which keeps tokens in `localStorage`.

### Phase 6 — Guest accounts and My Tickets (25 November 2026)

**Why:** the public site's sign-in, sign-up and account page were simulated in the browser, and My Tickets only said "your ticket is your code".

**Decisions (25 November 2026):**
- **Accounts:** guests use Cheche accounts in auth-cheche, like staff. Sign-up with name, mobile and password, confirmed by an SMS code; sign-in with an SMS code or a password. events-api makes every auth-cheche call; the refresh token stays in the HttpOnly cookie, and the guest's access token is auth-cheche's own.
- **Confirming a sign-up** sends the code and the password again (confirm, then password sign-in), so it doesn't depend on whether a code can be used twice. A "resend code" path uses `send-otp`.
- **The mobile** always comes from the account (the token, or auth-cheche by user id), never from the browser.
- **Registering while signed in** uses or creates the account's linked profile in the organization. **My Tickets** lists only registrations made while signed in; claiming earlier ones stays for later.
- **Limits:** 10 a minute per IP for sign-up, codes and sign-in; 3 codes every 10 minutes per mobile.
- **Pages:** only the landing page itself stays off-limits (`app/(home)/page.tsx`, `app/(home)/layout.tsx`, `components/marketplace/home/*`, `components/marketplace/site-footer.tsx`).
- **Step 0 (checking auth-cheche's replies by hand) was skipped at the project owner's request.** The code reads replies leniently instead; the assumptions are listed in `docs/authentication.md` ("Guest accounts") and checked when the owner first signs up on the site.
- **Who builds what:** the API here; the screens by Antigravity from `docs/ui-brief-phase-6.md`.

**Status: API done (25 November 2026).** `npm run check` passed, with the OpenAPI snapshot up to date. Migration `20261130000000-add-person-user-id-index` was applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 337 of 337 on the real database, none skipped, including matrix rows 66–70: sign-up and session, one account at two organizers, My Tickets, no linking by mobile, and the race for the linked profile. Rows 67–68 use Abay Pilot as the second organizer, because row 37 leaves Horn switched off. **Not verified yet:** auth-cheche's real replies (auth-cheche is stubbed in every test). The assumptions are in `docs/authentication.md` ("Guest accounts"); check them on the first real sign-up.

### Phase 2d — Access control administration (25 November 2026)

**Why:** the tables and the permission engine for overrides existed, but nothing could manage permission overrides, role templates or modules (the docs' "the scripts cover them" was wrong).

**Decisions (25 November 2026):**
- **Overrides:** Owners manage them for their own staff (Staff Assignments › update), with the same rules as roles; never on an Owner's assignment or your own. They stay when the role changes, and the reply warns.
- **Role templates:** a platform library, copied. The OWNER template is locked; without it new organizations fall back to the code's defaults.
- **Modules:** the Super Admin edits name, description, order and icon only.
- **Shared rules:** `src/services/grant-rules.ts` (grantable and held), used by roles, overrides and templates.
- **Who builds what:** the API here; the screens by Antigravity from `docs/ui-brief-phase-2d.md`.

**Status: API done (25 November 2026).** `npm run check` passed, with the OpenAPI snapshot up to date. Migrations `20261201000000-create-role-template`, `…001-create-role-template-module-access` and `…002-seed-role-templates` were applied to `events_dev`. `TEST_DATABASE=1 npm test` passed 359 of 359 on the real database, none skipped, including matrix rows 71–75: overrides allow and deny on the next request; the Owner, own-assignment, platform-module and escalation refusals; a template reaching new organizations only once marked; a role made from a template staying a copy; module names and order following in `/me`. The screens follow from `docs/ui-brief-phase-2d.md`.

### Phase 2e — Access control brought up to bookings (26 November 2026)

**Why:** comparing with the bookings project showed management that events-api lacked: R1–R5, U1–U6 and M1–M4 (platform roles and staff, roles remembering their template, a role's members, counts, all 7 actions; reading one assignment, filters, the overlap rule, creating Cheche accounts, editing names, deleting assignments; a grantable modules list, switching modules, creating and editing modules, feature gates). Bookings' security holes are not copied.

**Decisions (26 November 2026):** all 7 actions on every module (Organizations never create or delete); the Owner sets a new staff member's password, shown once; any assignment may be deleted except the last active Owner. Six steps, each verified and committed before the next; a UI brief per step.

**Step 1 (U1, U2, R3, R4, U3): API done (26 November 2026).** No migration. `npm run check` passed, with the OpenAPI snapshot up to date. `TEST_DATABASE=1 npm test` passed 366 of 366 on the real database, none skipped, including matrix rows 76–77 (one assignment read, role and branch filters, counts; the overlap rule on assign, change and switch-on).

**Step 2 (R5, M1, U6): API done (26 November 2026).** The project owner applied the migrations, ran `TEST_DATABASE=1 npm test` and committed. Migrations `20261202000000-grant-all-actions-to-owner-roles` and `20261202000001-grant-all-actions-to-owner-template`. Older tests and matrix rows that pinned the 4-action rules were updated to the new decision (rows 15, 51 and 65; the default-roles, seed, provisioning, role, template and override tests). **API done (26 November 2026):** both migrations applied to `events_dev`; `npm run check` passed with the OpenAPI snapshot up to date; `TEST_DATABASE=1 npm test` passed 372 of 372, none skipped, including matrix rows 78–80 (Guests delete and import grantable, Organizations create and delete refused, notify not grantable without holding it; existing Owners hold all 7 and the grantable modules list matches; deleting an assignment removes its overrides, the last Owner and your own refused).

**Step 3 (R2): API done (26 November 2026).** Migration `20261203000000-add-role-template-id-to-role` applied to `events_dev`; `npm run check` passed (314 unit tests, OpenAPI snapshot up to date); the project owner ran `TEST_DATABASE=1 npm test` (row 81 included) and committed.

**Step 4 (U4, U5): API done (26 November 2026).** No migration. `npm run check` passed (321 unit tests, OpenAPI snapshot up to date); the project owner ran `TEST_DATABASE=1 npm test` (row 82 included) and committed. By hand later: one staff member added with a new account on a test mobile, then renamed (confirms `create-verified` and `PUT /users/{id}` accept the service token).

**Step 5 (R1): API done (26 November 2026).** No migration. `npm run check` passed (327 unit tests, OpenAPI snapshot up to date); the project owner ran `TEST_DATABASE=1 npm test` (rows 83–84 included) and committed. The account look-up and creation moved into the shared `src/services/staff-accounts.ts`, used by tenant and platform staff.

**Step 6 (M2, M3, M4): built; `npm run check` passed (339 unit tests, OpenAPI snapshot up to date); waiting on `TEST_DATABASE=1 npm test` (rows 85–86).** No migration. `POST /v1/modules`; `PATCH /v1/modules/{id}` takes the parent, route, menu and permission flags (core modules keep their route and permission flag, no loops, a granted module stays a permission module); `PATCH /v1/modules/{id}/status` (Modules, Role Templates, Organizations, Roles and Staff Assignments always on; switched off denies everyone, the Super Admin included). Grants on switched-off modules are kept when a role, template or override set is replaced, and new organizations still get them. Organization feature gates in the permission engine (`feature_disabled`): *Branches* everything but `create` when `has_branches` is false, replacing the menu-only special case. A 403 says `details.reason` when a module is switched off or gated. Matrix rows 85–86; UI brief `docs/ui-brief-phase-2e-6.md`.

**Screens:** at the project owner's request, the UI briefs for every step (`docs/ui-brief-phase-2e-<n>.md`) go to Antigravity together, once all six backend steps are done.

### Phase 7 — Free and paid ticket checkout (26 November 2026)

**Why:** the handoff `events-ticketing-claude-handoff.md` (26 November 2026): ticket prices, staff-only ticket types, quick or detailed registration, a per-mobile purchase limit, group orders, and paid checkout that pays the event's organizer directly. Two increments: free group checkout (steps 1–2), then paid checkout (steps 3–4). The real payment provider is chosen in step 4, from the bookings project.

**Decisions (26 November 2026):** new events start DETAILED with today's form; the purchase limit counts every order with that buyer mobile, staff ones included; staff can't issue a paid type until step 3 (then the buyer pays through the same checkout); at most 20 tickets per order; detailed holders become new unlinked guest profiles and quick tickets have none; a payment that arrives after its places were released takes them again if all are still free, otherwise the order is marked `REFUND_REQUIRED`.

**Step 1 (event and ticket-type settings): done (26 November 2026).** `npm run check` passed; the project owner applied the migrations, ran `TEST_DATABASE=1 npm test` (rows 87–88) and committed. Migrations `20261204000000-add-event-checkout-settings` (`event`: `registration_mode`, `holder_fields`, `purchase_limit_per_mobile`) and `20261204000001-add-ticket-type-pricing` (`ticket_type`: `price`, `currency`, `audience`). The public page lists only public types with prices; `registration_open` needs an active public type; the public form refuses staff-only types (404) and enforces a DETAILED event's holder fields; both single-ticket endpoints refuse paid types (409 `payment_required`). The purchase limit is stored now and enforced from step 2. Matrix rows 87–88. Details in `docs/events.md` (Phase 7 step 1).

**Step 2 (orders and group checkout): done (26 November 2026).** `npm run check` passed; the project owner applied the migrations, ran `TEST_DATABASE=1 npm test` (rows 89–92) and committed. Migrations `20261205000000-create-ticket-order`, `…001-backfill-ticket-orders` (data), `…002-add-registration-order`, `…003-add-submission-key-order`, `…004-add-message-outbox-order`. Checkout core `checkout.service.ts` (staff and public endpoints, `checkoutOnce` retries, one SMS per order), the purchase limit on every path, single registrations as one-ticket orders, unnamed QUICK tickets in the guest list, CSV and status changes, My Tickets for orders bought signed in. Decided while building: an event that hides the holder's name collects no other holder details, and a holder's details need their first name. Matrix rows 89–92. Details in `docs/registrations.md` (Phase 7 step 2).

**Step 3 (paid checkout, first on Cheche Pay's legacy API): built, verified on PostgreSQL and pushed on 26 November 2026.** Holds, the order token, issuing, late payments and the worker came from this step. Its legacy service code and unsigned callback were replaced in Step 3b.

**Step 3b (Cheche Pay v2, as bookings uses it): done (26 November 2026).** `npm run check` passed; the project owner applied the migrations, ran `TEST_DATABASE=1 npm test` (rows 93–95) and committed. Step 4 (the sandbox run) is still open. Migrations `20261207000000-drop-organization-cheche-pay-service`, `…001-create-organization-cheche-pay-credential`, `…002-reshape-order-payment-for-cheche-pay-v2`. The Super Admin saves each organizer's own Cheche Pay secret key, stored encrypted; there is no platform key. Each payment attempt calls `transactions/initialize` with a fresh `tx_ref`. Webhooks (signed when a webhook secret is saved) and the buyer's return (`POST /v1/public/orders/{reference}/check`) are only triggers: tickets are issued only after `merchant-verify` confirms `SUCCEEDED` for the stored amount in ETB. Another amount is `MISMATCH`, a second paid attempt is flagged `PAID_TWICE`, and repeats change nothing. Payments can no longer be faked. Matrix rows 93–95 with the client stubbed. Details in `docs/registrations.md` (Phase 7 step 3b).

### Phase 8 — Physical-event pilot (27 November 2026)

Four steps, built one at a time:
1. the mobile limit on capped events;
2. check-in, with the QR payload being the ticket code;
3. payment cases and the Payments module;
4. partial returns.

The plan follows the 27 November handoff.

**Step 1 (the mobile limit): done (27 November 2026).** `npm run check` passed; the project owner ran `TEST_DATABASE=1 npm test` (row 96, and row 91 updated to the new rule) and committed. No migration.
- Tests written first showed three paths skipping the limit when no mobile was known:
  - a free staff order;
  - a staff registration of a guest without an Ethiopian mobile;
  - bringing back an unnamed ticket whose order had no mobile.
- On a capped event these now answer 400 `buyer_mobile_required`. Uncapped events are unchanged.

**Step 2 (check-in and the QR payload): done (27 November 2026).** `npm run check` passed; the project owner applied the migration, ran `TEST_DATABASE=1 npm test` (rows 97–98; row 89's code comparison made order-independent) and committed. Migration `20261208000000-create-ticket-admission`.
- `POST …/events/{eventId}/check-ins` (Guests › update, an `Idempotency-Key` header, body `{ code }`). It answers `ADMITTED` or `ALREADY_CHECKED_IN`.
- The QR payload is the existing ticket code, which events-web draws.
- The summary, guest list, single registration and CSV gain the check-in fields.

**Step 3 (payment cases and the Payments module): done (27 November 2026).** `npm run check` passed; the project owner applied the 5 migrations, ran `TEST_DATABASE=1 npm test` (row 99; row 76's OWNER template count updated to 8) and committed.
- **Migrations:** `20261208000001`–`000005` (the module, the Owner role and template grants, `payment_case`, and the backfill).
- **Cases:** `paymentService.settle` opens one case per payment attempt for `REFUND_REQUIRED`, `PAID_TWICE` and `AMOUNT_MISMATCH`.
- **Endpoints:** staff with Payments list, read and resolve cases (`REFUNDED` with the merchant reference, or `CLOSED_WITHOUT_REFUND` with a note). Resolving never changes tickets or orders.

**Step 4 (partial returns): done (27 November 2026).** `npm run check` passed; the project owner ran `TEST_DATABASE=1 npm test` (row 100, which found and confirmed the fix for a check-in/return deadlock) and committed. No migration.
- `POST …/registrations/{id}/return` (Guests › update) returns one confirmed, unused ticket. It frees one event place, one place of its type and one unit of the buyer's allowance.
- A paid ticket opens one `TICKET_RETURN` case for its stored price in the same transaction.
- A repeat gives the original result.
- The status route's `CANCELLED` shares the same logic.
- Under the locks, a ticket used at the door is refused, so a return and a check-in can't both succeed.

### Phase 9 — Event changes after sales (27 November 2026)

**Done (27 November 2026).** `npm run check` passed; the project owner applied migrations `20261209000000`–`000003`,
ran `TEST_DATABASE=1 npm test` (rows 101–106; rows 97, 98 and 100 given a past `doors_open_at`) and committed.

**What it covers:**
- **cancel** (`POST …/cancel`, and `PATCH …/status` `CANCELLED`): holds released, unused tickets cancelled, admitted
  ones kept, one `EVENT_CANCELLATION` case per paid charge, one SMS per affected order;
- **payment timing:** around a sales cutoff and stopped ticket types, by the success time merchant-verify gives, with
  manual review when it doesn't;
- **the door window:** `doors_open_at` up to `ends_at`;
- **reschedule** (`POST …/reschedule`, and published date edits) before the first admission, with one SMS per order;
- **the capacity floor:** confirmed tickets plus unexpired holds;
- **stopped ticket types:** issued tickets stay usable.

**Still open:**
- whether merchant-verify returns a success time (the sandbox run);
- real delivery of the two new SMS.

Details in `docs/registrations.md` (Phase 9).

### Phase 10 — Payment callback safety net and profile editing (27 November 2026)

**Done (27 November 2026).** `npm run check` passed; the project owner ran `TEST_DATABASE=1 npm test` (rows 107–110;
row 82 updated; row 107's other-organization check moved to Abay, since Horn is switched off earlier) and committed.
No migration.

**What it covers:**
- **Cheche Pay addresses, as bookings:** `CHECHE_PAY_CALLBACK_URL` with `{organization_id}` and
  `CHECHE_PAY_RETURN_URL` with `{tx_ref}` (plus `{reference}`). The older names still work with a warning, and
  localhost and private addresses stay out of the initialize call.
- **The safety net:** the payment worker asks merchant-verify before releasing a hold, and asks again for holds
  released elsewhere or links still open after the hold, so a lost callback still ends in tickets or a refund case.
- **Staff profiles, as bookings:** an admin with Staff Assignments update edits names, email, sex and date of birth
  (`GET`/`PATCH …/staff-assignments/{id}/profile`). Only changed fields are sent, never mobile, status, PIN or
  password, and a Central 401/403 is 409.
- **Own account:** staff edit their own names (a new token carries them) and change their password (the old one is
  checked first). Forgot password sends a code only to staff but always answers the same; reset uses the code.
  Guests edit their own names.

**Still open:**
- confirm on the first real use that auth-cheche accepts the service token for `PUT /v1/users/{id}`, and the
  password update and reset for these accounts;
- the sandbox payment run (the real callback URL and the success-time field).

Details in `docs/authentication.md` and `docs/registrations.md` (Phase 10). UI brief: `docs/ui-brief-phase-10.md`.

### Phase 11 — Purchase-time pricing (27 November 2026)

**Done (27 November – 1 December 2026).** The project owner applied migration
`20261210000000-create-ticket-type-price-window`, ran `TEST_DATABASE=1 npm test` (rows 111–115), and committed and
pushed it.

**What it covers:**
- **Price windows:** each ticket type keeps its regular `price` and may have one-off `price_windows`
  (`starts_at` included, `ends_at` excluded or open, an exact price; no overlaps). They're set through the existing
  ticket-type create and PATCH, under the same permissions.
- **One resolver** (`utils/ticket-pricing.ts`, `ticketing.quotePrices`) for the public page, the back office,
  checkout and the free-only single-ticket paths.
- **Checkout** prices an order at one instant right after the event and ticket-type locks. Orders keep those prices
  for payment, late payment, returns and cancellation.
- **Free-only paths** check the price right now (409 `payment_required`). A ticket that was paid for never comes back
  for free (decided 27 November 2026).

**Decisions (27 November 2026):** reactivation also refuses a stored paid price; overlaps are checked in the service
under the locks, with CHECKs in the database and no extension.

Details in `docs/events.md` and `docs/registrations.md` (Phase 11). UI brief: `docs/ui-brief-phase-11.md`.

### Printed ticket batches (29 November 2026)

**Backend: done (30 November 2026).** `npm run check` passed; the project owner applied migrations
`20261213000000`–`000003` (`ticket_batch`, `registration.batch_id`, `ticket_batch_return`, `event.online_sales`), ran
`TEST_DATABASE=1 npm test` (rows 116–120) and pushed. The temporary server's deploy runs these migrations itself.
**Website: done (30 November – 1 December 2026)**, built in events-web and pushed (see "The website" below).

**What it covers:**
- **Batches:** staff set aside places of one ticket type as paper tickets at a fixed face value. Endpoints, under
  `…/events/{id}/ticket-batches`:
  - issue (Guests › create, `Idempotency-Key`);
  - list and read counts (Guests › view, no codes);
  - print or reprint (Guests › create, with codes);
  - return unsold codes (Guests › update).
- **A printed ticket is an ordinary confirmed ticket without an order:** it counts once toward capacity, is admitted
  by the usual gate rules, and never touches a buyer's allowance, receipts, SMS, payments or refund cases.
- **A return and a scan of the same ticket:** exactly one succeeds (event lock first). A returned code is void, and
  its place is freed once.
- **Paper-only events** (`online_sales: false`) keep public checkout closed. Staff orders and batches still work.
- **Blank tickets** need every attendee detail to be optional. Otherwise guests are registered first and their order
  tickets are printed.

**The website (events-web):**
- **Printed tickets tab** beside Guests and Orders: each batch with exactly Issued, Returned and Scanned, and its
  creation date (printing itself isn't recorded: the browser doesn't report it).
  - *Print a batch*: ticket type, quantity and face value; no shop, seller or place of sale.
  - The batch page: Print tickets and Return unused tickets.
  - A *Print tickets* shortcut in the event's actions menu.
  - When printing isn't possible (the event has ended, or is closed or cancelled), the button is greyed out with the
    reason.
- **Print screen**, shared by batches, reprints and a single registered ticket (from its order):
  - **Presets:** artwork on A4, pocket 90 × 50 mm, receipt roll 80 and 58 mm, wristband, badge / lanyard, one
    ticket-sized page each, and Custom.
  - **Design picker:** the event's design (or Poster when none is saved), any of the 20 ready-made designs, the compact
    stub, the wristband or the badge. It applies to this print only.
  - **Settings:** finished size in mm (artwork keeps its proportions); paper (A4, A5, A3, Letter, custom or
    ticket-sized); orientation; one or as many as fit; margin and cut lines.
    - Turn each ticket 90° (for printers that feed lengthwise).
    - Match a die-cut sheet template (first ticket's offsets and the gaps).
    - Black and white for thermal printers.
    - The wristband's printable area.
  - **Rules for every format:** each ticket's own code and QR; the stored face value; the event's name and price rules,
    plus a *Show the price* switch for this print.
  - **Preview:** to scale, with tickets per page, pages and the printed QR size. Printing stops when a ticket doesn't
    fit or the QR would be under 15 mm, with a warning under 20 mm.
  - **Printing:** one print job for the whole selection (system dialog or Save as PDF), at actual size, never split
    across pages. Reprints skip used, returned and cancelled tickets by default.
- **Mobile printer** (1 December 2026), adapted from Bora's proven code (`bora-amusement-park/src/lib/thermal.ts`):
  - **Routes:** Web Bluetooth from Chrome or Edge, a USB cable (Web Serial), or the RawBT app on Android.
  - **What's sent:** the compact stub at the printer's width, or the chosen design dithered to black and white, one
    ticket at a time, with *Continue from ticket N* after an interruption.
  - **Printer options:** 58 or 80 mm paper, choose another printer, Safe mode, Forget printer, and a preview.
  - **Tested by the project owner on an MPT-II from Chrome on macOS.** `chrome://bluetooth-internals` only shows that
    printer's classic pairing record (`UNSUPPORTED_DEVICE`); its BLE side is reached through the chooser.
- **Returns:** scan with the camera or type and paste codes, check the list (newest first), return them together,
  and see each code's outcome.
- **Elsewhere:** a *Sell online* switch on the event form; "sold in person" on the public page of a paper-only event;
  printed tickets marked in the guest list and at the door.

**Still to check physically:**
- **Gate scans:** a real ticket scanned at the gate for each format (sheet, pocket, receipt roll, wristband fastened,
  badge in its holder).
- **Mobile printer:** a full batch, and the RawBT and USB routes.

**Note:** this phase was started in another session. That session left the work uncommitted, without database rows
and without a regenerated OpenAPI snapshot. This session finished those parts.

Details in `docs/ticket-batches.md`.

### Public event link and guest sign-up fix (30 November – 1 December 2026)

- **Public link:** a published event's actions menu offers *Copy public link*, *Open public page* and *Share* (the
  phone's share sheet, or copy on a computer). Its details show the full link (`{site}/events/{organizer}/{web
  address}`), taken from the address the admin is opened from. Website only.
- **Guest sign-up needs a middle name:** auth-cheche's live server refuses a sign-up without one ("Middlename cannot
  be empty"), although its published API docs (`/api/v1/swagger/doc.json`) list only `mobile` and `password` as
  required.
  - **What changed:** `POST /v1/auth/customer/signup` now requires `middle_name` and sends it as `middlename`. The
    sign-up form has a required *Middle name* field ("Your father's name"). `npm run check` passed.
  - **Still open:**
    - tell the auth-cheche team their docs are out of date;
    - check whether adding staff with a new account (`create-verified`) and clearing a middle name in profile
      editing hit the same rule.

### Percentage price windows (1 December 2026)

**Done (1 December 2026).** `npm run check` passed; the project owner applied migration
`20261214000000-add-price-window-percent`, ran `TEST_DATABASE=1 npm test` (row 121), and committed and pushed the
backend and the website. The temporary server's deploy applies the migration itself.

**What it covers:**
- **Percent windows:** a price window can be a **percent** of the regular price (−100 to +500, one decimal) instead of
  an exact price.
- **The sum:** worked out at each new order (regular price × (100 + percent)%), rounded to the nearest whole birr,
  so it follows later regular-price changes. Orders keep their prices.
- **Your decisions:** the window follows the regular price; whole-birr rounding; discounts and increases both allowed.
- **The website:** the price windows editor offers *Exact price* or *% of regular* per window and shows the result.

Details in `docs/events.md` (Phase 11).

### Ticket QR links, the one-ticket page and a clearer stub (1 December 2026)

**Done (1–2 December 2026).** No migration. `npm run check` passed (542 unit tests; the OpenAPI snapshot is up to
date with the new operation, 141 in all). The project owner ran `TEST_DATABASE=1 npm test` (row 122), and committed and
pushed the backend and the website. The project owner set `NEXT_PUBLIC_TICKET_LINK_BASE` for the deployed site. It's
built into the website at image build time, like `NEXT_PUBLIC_API_URL`, so QRs there hold
`https://eventra-dev.duckdns.org/t/{code}`. Without it, QRs stay code-only.

**What it covers:**
- **QR links:** every ticket's QR holds a short link, `{site}/t/{code}`. This replaces the Phase 8 "code only" choice.
  - **Where:** buyers' tickets, the receipt, the staff order page, every print format and the mobile printer.
  - **The fallback:** the 8-character code is still printed under it.
  - **Without the setting:** QRs stay code-only.
- **Scanners:** the gate and the return scanner take the code out of our links (the configured domain, or their own
  site). Older code-only QRs and typed codes still work, and any other QR is refused at the door before anything is
  sent.
- **The one-ticket page:** `/t/{code}` on the website, backed by `GET /v1/public/tickets/{code}` (no login, rate
  limited, not cached).
  - **It shows** that pass and its event: event, ticket type, date, door time, venue with a map, and the ticket with
    its QR, laid out as one wallet-style pass with a countdown (see "Attendee countdown" below).
  - **It never shows** the buyer, price, order, payment, receipt, other tickets or door use.
  - **404:** held, returned, cancelled and unknown codes, and events never published.
- **The compact stub:** the event name and ticket type stand out, with the date and door time underneath. The QR has
  its own white space, with the bold 8-character code under it and "Scan for ticket details.". Solid ink throughout,
  for thermal printers.

**Still open (by hand, on the deployed site):**
- a receipt-roll ticket printed on the MPT-II: a phone camera opens that ticket's page;
- the door admits a link QR, then says "already checked in";
- an older code-only ticket and a typed code are still admitted;
- another site's QR is refused;
- *Return unused tickets* reads link QRs.

Details in `docs/registrations.md` ("Ticket QR links and the one-ticket page").

### Attendee countdown (1 December 2026)

**Done (1–2 December 2026).** Built in events-web only; no API change and no migration. Typecheck and lint passed. The
project owner checked it in the browser and committed and pushed it.

A countdown sits beside the schedule on the public event page and the one-ticket page (`/t/{code}`). The real date and
time stay visible next to it. The design went through several rounds with the project owner:
1. a text line;
2. door-style tiles;
3. a frosted panel on the cover;
4. the one-ticket page as a single pass, with the organizer's design carried over and their ticket picture behind Full
   screen.

| Moment | Event page | Ticket page |
|---|---|---|
| Before doors open (doors earlier than the start) | Event starts in … | Doors open in … |
| Doors open, not started | Event starts in … | Doors are open · Event starts in … |
| Before the start, no earlier door time | Event starts in … | Event starts in … |
| From the start up to the end | Live now | Live now |
| At or after the end | Ended | Ended |
| Cancelled, at any point | Cancelled | Cancelled |

- **Cancelled wins** over every time-based label. Closed sales or a sold-out event never mean Ended.
- **How it looks:**
  - **Ticket page: one wallet-style pass** (chosen 1 December 2026, so the QR is on the first phone screen):
    - **Top:** the event's cover or its generated artwork, darkened, with the organizer, the event name and a frosted
      panel ticking Days, Hours, Min and Sec. Afterwards it shows "Live now" with a pulsing dot and the end time, or
      "Ended" or "Cancelled" on a greyed-out cover.
    - **A tear line,** then the ticket type, the real start, the door time and venue when set, the QR on white and the
      8-character code.
    - **Under it:** Full screen, Open map and See the event. Full screen, or tapping the QR, fills the screen with the
      organizer's designed ticket picture, with Download, Share and Print.
    - **The organizer's ticket design carries over:**
      - its background picture replaces the cover;
      - its logo sits in the cover strip's corner;
      - its colour paints a strip along the top and the tear line (never the text, which must read in light and dark
        mode);
      - its note shows under the code;
      - "hide venue" hides the venue line.
  - **Event page:** the same frosted panel under the schedule row before the start. Afterwards, one line.
  - **Screen readers** hear whole minutes ("Event starts in 1 hr 30 min"), not every second.
  - **The door page** keeps its own tile countdown (`components/countdown-tiles.tsx`).
- **One shared calculation:** `lib/event-countdown.ts` (the labels, and `countdownParts`, which the door uses too). The
  clock is `useCountdown` in `components/marketplace/event-countdown.tsx`. The panel is `countdown-glass.tsx`, and the
  pass is `public/ticket-pass.tsx`.
- **Keeping it current:** it updates when its text would change and when the tab comes back into view. Coming back also
  rechecks the schedule (at most every 30 seconds): the event page asks the server for the page again, and the ticket
  page reloads its ticket. A reschedule or cancellation shows straight away.


### No "Unnamed ticket" text (2 December 2026)

**Built in events-web only; no API change and no migration.** Typecheck and lint passed. It's waiting on the project
owner's check in the browser and a commit.

**The rule:** a ticket without a guest name (a Quick event's order, or a printed batch ticket) shows nothing where the
name would be. It used to say "Unnamed ticket". This was the project owner's choice: no stand-in text.
- **Guest list and staff order page:** the name is blank. Copied order lines drop the name.
- **Return and change-type dialogs:** "Return this ticket?" and "Change this ticket type".
- **Door:** the answer and the recent scans leave out the name line. The ticket type, code and batch still show.
- **Buyer's checkout and order tickets:** the ticket type becomes the main line, and the ticket picture draws no guest
  name.

The settings wording "Quick: tickets can be unnamed" stays, since it describes the setting.

### Attendee registration forms and category presets (2 December 2026)

**Step 1 (API): built; waiting on `npm run openapi` and `npm run check`, then you apply 4 migrations and run
`TEST_DATABASE=1 npm test` (rows 123–128).** The migrations:
- `20261217000000-add-event-registration-form`
- `20261217000001-add-registration-form-answers`
- `20261217000002-create-registration-form`
- `20261217000003-create-registration-form-default`

**Step 1 is done:** `npm run check` passed, you ran `TEST_DATABASE=1 npm test` (rows 123–128), and you pushed it.

**Step 2 (website, 2 December 2026): built; typecheck and lint passed for the first part. Waiting on the checks for the
category chips, your browser check and a commit.**
- **The event editor:**
  - **The category** is picked from chips: 10 preset categories, each with an icon, and **Custom**, which opens a box
    to type the organizer's own category (it starts with a blank form). Clicking the chosen chip clears it; an older
    typed category opens as Custom.
  - **A "Registration form" section** replaces the Quick/Detailed choice:
    - a new event takes the category's form until its questions are edited; after that a category change offers it;
    - **Choose a saved form** and **Start blank**;
    - the builder: Show on form and Required, reorder, short text and multiple choice, Preview;
    - **Save as a reusable form**, optionally as the category's default.
- **The Registration forms page** (`/admin/events/forms`): saved forms, the starters with "Copy as my form", and each
  form's page with its category defaults, Copy and Delete.
- **Checkout and staff entry:** public checkout, staff Issue tickets and Register a guest ask the form's questions in
  order and check the required ones before sending. The guest list and order pages show the answers.
- **The 10 preset categories** (events-api `STARTERS`) each bring a starter form of what such events commonly ask. The
  table is in `docs/events.md`.
- **A small events-api change:** staff entry checks only the built-in details the form requires. Hidden ones aren't
  refused there, because a guest profile always has a name.

**What it covers:**
- **One form per event** for all ticket types: the five built-in details and up to 20 custom questions (short text or
  multiple choice), in order, each hidden, optional or required.
- **Events saved before forms** keep their behaviour.
- **Saving a form** keeps `holder_fields` and `registration_mode` in step.
- **Saved forms and category defaults:** organizers save their own forms, with one default per category. The
  suggestion order is the organizer's default, then the platform starter (Festival: no questions; Conference: name and
  affiliation), else none.
- **Copies:** applying copies the form into the event, so later edits to saved forms or defaults never change it.
- **Enforcement:** the same server rules for public and staff checkout, single registrations, and free and paid
  orders.
  - **Answers** are kept on the ticket with the wording they were given with.
  - **Refusals** name the ticket and question, and take no seat.
  - **Retries and payment completion** never ask for a changed form.
- **Printed batches:** a required question, built-in or custom, blocks anonymous batches.
- **Who sees answers:** staff, in the guest list and order detail. Never in public responses.
- **Tenant safety:** another organizer's form id is 404 everywhere.

**My assumption:** "Selam's starter" in the handoff is read as the platform's built-in starter.

Details in `docs/events.md` and `docs/registrations.md` (2 December 2026 sections).
