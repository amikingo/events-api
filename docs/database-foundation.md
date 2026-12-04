# Database Foundation

Conventions: singular snake_case tables (no prefix); UUID primary keys (`gen_random_uuid()` default,
`UUIDV4` in models); audit columns `created_at`, `updated_at` (`timestamptz`, default `now()`), `created_by`,
`updated_by`; soft status `is_active`; every constraint and index named; external Central Auth ids are logical
references without FKs.

## Migration order

1. `organization` 2. `branch` 3. `module` 4. `role` 5. `role_module_access`
6. `user_role` (+ `fn_user_role_scope_guard` trigger) 7. `user_module_access`
8. seed: platform modules + `SUPER_ADMIN` role
9. `organization.has_branches` (column)
10. `customer_account` 11. `venue` 12. seed: `EVENTS` + `CUSTOMERS` modules and menu
13. grants: `EVENTS` + `CUSTOMERS` for existing `OWNER`/`VIEWER` roles
14. `organization` defaults (columns) 15. `file` 16. `event` 17. `ticket_type`
18. `event.published_at` (column, with backfill)
19. `file` entity, uploader and storage provider (columns)
20. `person` 21. `registration` 22. `message_outbox`
23. seed: `REGISTRATIONS` module and menu 24. grants: `REGISTRATIONS` for existing `OWNER`/`VIEWER` roles
25. `submission_key`

## Tables

### `organization`
- Constraints: `uq_organization_slug`, `ck_organization_slug_format`
- Indexes: `idx_organization_is_active`
- Triggers: none
- `has_branches` (boolean, default `false`, added by `20261124000000-add-organization-has-branches`): whether the
  organization's staff see branches. Every organization still has a default `MAIN` branch, created with it; when
  `has_branches` is false that branch stays hidden. Adding a branch sets it to true (`branch.service.createBranch`).

### `branch`
- Constraints: `fk_branch_organization_id`, `uq_branch_organization_id_id` (tenant-safe composite key),
  `uq_branch_organization_id_code`, `ck_branch_code_format`,
  partial unique `uq_branch_organization_default_active` (one active default per organization)
- Indexes: `idx_branch_organization_active`
- Triggers: none

### `module`
- Constraints: `fk_module_parent_id` (SET NULL), `uq_module_code`, `ck_module_code_format`,
  `ck_module_parent_not_self`, `ck_module_sno_non_negative`
- Indexes: `idx_module_parent_id_sno`
- Triggers: none
- Cycles (A → B → A through `parent_id`): the constraints only stop a module being its own parent. Since Phase 2e
  the module service refuses a parent that is the module itself or one of its descendants (400 `parent_cycle`),
  under the module-tree advisory lock, so two moves at once can't build one.

### `role`
- Constraints: `fk_role_organization_id`, `ck_role_code_format`, partial uniques
  `uq_role_organization_code` (tenant roles) and `uq_role_platform_code` (platform roles)
- Indexes: `idx_role_organization_active`
- Triggers: none

### `role_module_access`
- Constraints: FKs to role and module (CASCADE), `uq_role_module_access_role_id_module_id`
- Triggers: none

### `user_role`
- Constraints: FKs to role and organization (RESTRICT), composite `fk_user_role_organization_branch_id`,
  `ck_user_role_branch_requires_organization`, partial uniques per scope (`_platform`, `_organization`, `_branch`)
- Indexes: `idx_user_role_user_active`, `idx_user_role_organization_active`
- Triggers: `trg_user_role_scope_guard` → `fn_user_role_scope_guard()` — role scope must equal assignment
  scope; one user cannot hold assignments in different scopes/organizations (SQLSTATE 23514/23503)

### `user_module_access`
- Constraints: FKs (CASCADE), `uq_user_module_access_user_role_id_module_id`,
  `ck_user_module_access_has_override` (at least one non-null flag)
- Triggers: none

### `customer_account` (Phase 3a)
The client commissioning an event (spec §3); not an attendee.
- Columns: `name`, `kind` (`ORGANIZATION` default / `INDIVIDUAL`), `type` (sector, free text), `primary_contact_name`,
  `primary_contact_email`, `primary_contact_phone`, `is_active`
- Constraints: `fk_customer_account_organization_id` (RESTRICT), `uq_customer_account_organization_id_id`
  (tenant-safe composite key for events), `ck_customer_account_kind`, `ck_customer_account_type_organization_only`
  (an individual has no `type`)
- Indexes: `idx_customer_account_organization_active`
- Triggers: none

### `venue` (Phase 3a)
A reusable physical location (spec §4).
- Columns: `name`, `address`, `city`, `country` (ISO alpha-2), `capacity`, `is_active`
- Constraints: `fk_venue_organization_id` (RESTRICT), `uq_venue_organization_id_id` (tenant-safe composite key for
  events), `ck_venue_capacity_positive`, `ck_venue_country_format`
- Indexes: `idx_venue_organization_active`
- Triggers: none

### `organization` defaults (Phase 3b)
- Columns added by `20261125000100-add-organization-defaults`: `country` (default `ET`), `timezone` (default
  `Africa/Addis_Ababa`), `default_currency` (default `ETB`)
- Constraints: `ck_organization_country_format`, `ck_organization_default_currency_format`, `ck_organization_timezone_present`

### `file` (Phase 3b)
Tenant-scoped metadata for stored files; uploading arrives in 3d.
- Columns: `purpose` (`EVENT_COVER`), `storage_key`, `content_type`, `size_bytes`, `original_name`
- Constraints: `fk_file_organization_id` (RESTRICT), `uq_file_organization_id_id`, `uq_file_storage_key`,
  `ck_file_purpose`, `ck_file_size_positive`

### `event` (Phase 3b)
- Columns: `branch_id`, `customer_account_id`, `venue_id`, `cover_file_id` (all optional), `name`, `slug`,
  `description`, `starts_at`, `ends_at`, `timezone`, `status`, `capacity`, `registration_opens_at`,
  `registration_closes_at`, `visibility`, `category`; Phase 7: `registration_mode` (`QUICK`/`DETAILED`),
  `holder_fields` (JSONB, five keys, each `REQUIRED`/`OPTIONAL`/`HIDDEN`), `purchase_limit_per_mobile`
- Constraints: `fk_event_organization_id`, `uq_event_organization_id_id` (for ticket types and registrations),
  `uq_event_organization_id_slug`; composite FKs `fk_event_organization_branch`, `fk_event_organization_customer_account`,
  `fk_event_organization_venue`, `fk_event_organization_cover_file` (same organization; NULL links unchecked);
  `ck_event_slug_format`, `ck_event_status`, `ck_event_visibility`, `ck_event_capacity_positive`, `ck_event_dates_order`,
  `ck_event_registration_window_order`, `ck_event_published_has_dates`, `ck_event_timezone_present`
- Phase 7 constraints: `ck_event_registration_mode`, `ck_event_holder_fields`, `ck_event_purchase_limit_positive`
- Indexes: `idx_event_organization_status`, `idx_event_catalog` (`status`, `visibility`, `starts_at`)
- Triggers: none

### `ticket_type` (Phase 3b)
- Columns: `event_id`, `code`, `name`, `capacity`, `display_order`, `is_active`; Phase 7: `price` (NUMERIC(12,2),
  default 0), `currency` (the organizer's, copied), `audience` (`PUBLIC`/`STAFF_ONLY`)
- Constraints: composite `fk_ticket_type_organization_event` → `event (organization_id, id)`,
  `uq_ticket_type_organization_event_id` (for Phase 4's registration FK), `uq_ticket_type_event_code`,
  `ck_ticket_type_code_format`, `ck_ticket_type_capacity_positive`, `ck_ticket_type_display_order_non_negative`,
  Phase 7: `ck_ticket_type_price_non_negative`, `ck_ticket_type_currency_format`, `ck_ticket_type_audience`
- Indexes: `idx_ticket_type_organization_event`
- Triggers: none

### `event.published_at` (Phase 3c)
- Column added by `20261125000200-add-event-published-at`: when the event was first published; server-managed,
  set once, kept after closing or cancelling. Public direct links require it.
- Backfill: PUBLISHED/CLOSED rows got `updated_at` (fallback: no earlier record); CANCELLED and DRAFT rows stay NULL.
- Constraint: `ck_event_published_at_consistent` (DRAFT → NULL; PUBLISHED/CLOSED → NOT NULL; CANCELLED → either)

### `file` entity, uploader and storage provider (Phase 3d)
- Columns added by `20261125000300-add-file-entity-uploader-provider`:
  - `entity_type` (`EVENT`, nullable), `entity_id` (UUID, nullable): what the file belongs to;
  - `uploaded_by` (UUID, nullable): the staff member's Central Auth user id;
  - `storage_provider` (NOT NULL, default `'local'`): where the bytes live. The only NOT NULL addition, and the
    default fills any existing rows.
- Constraints: `ck_file_storage_provider` (`local` only for now), `ck_file_event_cover_entity` (an `EVENT_COVER` row
  names an `EVENT` and its id)
- Indexes: `idx_file_organization_entity` (`organization_id`, `entity_type`, `entity_id`)
- `storage_key` is the path inside `FILES_DIR` (e.g. `events/covers/<uuid>.png`). The bytes are on disk, not in the
  database. Replaced covers keep their row until a later clean-up.

### `person` (Phase 4a)
- Columns: `first_name`, `last_name`, `email`, `phone`, `affiliation_name`, `country`, `is_active`, `user_id` (Central
  Auth user, logical reference, never set by staff)
- Constraints: `fk_person_organization_id` (RESTRICT), `uq_person_organization_id_id` (for registrations),
  `uq_person_organization_user_id` (partial: non-null `user_id`), `ck_person_country_format`
- Indexes: `idx_person_organization_phone`, `idx_person_organization_email` (on `lower(email)`),
  `idx_person_organization_active`

### `registration` (Phase 4a)
- Columns: `event_id`, `person_id`, `ticket_type_id`, `status`, `source`, `registered_by`, `registered_at`,
  `cancelled_at`, `code`, `privacy_notice_version`, `privacy_notice_shown_at`, `consent_purpose`, `consent_version`,
  `consented_at`
- Constraints:
  - composite FKs `fk_registration_organization_event` → `event (organization_id, id)`,
    `fk_registration_organization_person` → `person (organization_id, id)`, and
    `fk_registration_organization_event_ticket_type` → `ticket_type (organization_id, event_id, id)`, so a ticket
    type of another event is rejected (spec rule 2);
  - `uq_registration_organization_event_person` (one row per guest per event), `uq_registration_code`,
    `uq_registration_organization_id_id`;
  - `ck_registration_status` (`CONFIRMED`, `CANCELLED`), `ck_registration_source` (`STAFF`, `PUBLIC`),
    `ck_registration_registered_by_source` (STAFF rows have `registered_by`, PUBLIC rows don't),
    `ck_registration_cancelled_at_status`, `ck_registration_privacy_notice_pair`, `ck_registration_consent_triple`,
    `ck_registration_code_format`
- Indexes: `idx_registration_event_status`, `idx_registration_ticket_type_status` (the capacity counts),
  `idx_registration_person`

### `message_outbox` (Phase 4a; sent from 4c)
- Columns: `registration_id`, `kind` (`REGISTRATION_CONFIRMATION`), `channel` (`SMS`), `recipient`, `payload` (JSONB:
  first name, organization and event names, `starts_at`, `timezone`, code), `status` (`PENDING`, `SENT`, `FAILED`,
  `SKIPPED`), `attempts`, `next_attempt_at`, `last_error`, `sent_at`, `provider_message_id`
- Constraints: composite `fk_message_outbox_organization_registration`, `ck_message_outbox_kind`,
  `ck_message_outbox_channel`, `ck_message_outbox_status`, `ck_message_outbox_attempts_non_negative`,
  `ck_message_outbox_sent_at_status`
- Indexes: `idx_message_outbox_due` (partial: `PENDING` rows by `next_attempt_at`), `idx_message_outbox_registration`
- Written in the same transaction as the registration it confirms (spec rule 5). Supporting infrastructure, not one
  of the eight business tables.

### `submission_key` (Phase 4b)
- Columns: `scope` (`PUBLIC_REGISTRATION`, `STAFF_REGISTRATION`), `key` (the `Idempotency-Key`), `request_hash`
  (sha256 of the event and the request body), `registration_id`
- Constraints: `uq_submission_key_organization_scope_key`, composite `fk_submission_key_organization_registration` →
  `registration (organization_id, id)`, `ck_submission_key_scope`, `ck_submission_key_key_format`,
  `ck_submission_key_request_hash_format`
- Indexes: `idx_submission_key_registration`
- Stored only by a successful registration, in the same transaction. Kept for now; a clean-up job comes later.
  Supporting infrastructure, not one of the eight business tables.

### `ticket_order` (Phase 7 step 2)
- One buyer's checkout at one event. Columns: `event_id`, `reference` (public, unique; 10 characters, or the
  registration's 8-character code for orders backfilled from existing registrations), `source` (`STAFF`/`PUBLIC`),
  `status` (`CONFIRMED`), `buyer_mobile` (E.164, nullable), `buyer_user_id` (Cheche account of a signed-in buyer,
  logical reference), `total_amount` (NUMERIC(12,2)), `currency`, audit columns
- Constraints: composite `fk_ticket_order_organization_event`, `uq_ticket_order_organization_id_id` (for
  registrations, retry keys and messages), `uq_ticket_order_reference`, `ck_ticket_order_reference_format`,
  `ck_ticket_order_source`, `ck_ticket_order_status`, `ck_ticket_order_buyer_mobile_format`,
  `ck_ticket_order_total_non_negative`, `ck_ticket_order_currency_format`
- Indexes: `idx_ticket_order_event_buyer_mobile` (the purchase limit), `idx_ticket_order_event_created`,
  `idx_ticket_order_buyer_user_id` (My Tickets)
- Backfill (`20261205000001`): one free order per registration that existed, sharing its id

### Phase 7 step 2 changes to existing tables
- `registration`: `order_id` (NOT NULL, composite `fk_registration_organization_order`, `idx_registration_order`),
  `price_amount` (NUMERIC(12,2), `ck_registration_price_non_negative`), `currency` (`ck_registration_currency_format`);
  `person_id` is now nullable (a QUICK ticket has no holder profile). `uq_registration_organization_event_person` stays.
- `submission_key`: `order_id` (composite FK), `registration_id` nullable, `ck_submission_key_one_target` (exactly
  one), scopes `PUBLIC_CHECKOUT` and `STAFF_CHECKOUT`.
- `message_outbox`: `order_id` (composite FK), `registration_id` nullable, `ck_message_outbox_one_subject`, kind
  `ORDER_CONFIRMATION`.

### Phase 7 step 3 (paid checkout)
- `ticket_order`: statuses `PENDING_PAYMENT`, `EXPIRED`, `REFUND_REQUIRED` added; `hold_expires_at`
  (`ck_ticket_order_pending_has_expiry`); `access_token_hash` (SHA-256 of the order token,
  `ck_ticket_order_access_token_hash_format`); `idx_ticket_order_status_hold_expires`.
- `registration`: statuses `HELD` and `RELEASED`; `code` nullable for those only (`ck_registration_issued_has_code`);
  `ck_registration_cancelled_at_status` now reads "cancelled_at exactly when CANCELLED".
- `order_payment` (new, `20261206000003`): one per paid order (`uq_order_payment_order_id`, tenant composite
  `fk_order_payment_organization_order`), `amount` (`ck_order_payment_amount_positive`), `currency`, `status`
  (`INITIATED`, `PAID`, `MISMATCH`), `checkout_url`, `request_object`, `response_object`, `last_error`. Its
  legacy-only columns were reshaped in step 3b, below.

### Phase 7 step 3b (Cheche Pay v2)
- `organization`: `cheche_pay_service` (added in step 3) is dropped (`20261207000000`).
- `organization_cheche_pay_credential` (new, `20261207000001`): one per organizer
  (`uq_organization_cheche_pay_credential_organization_id`, FK `organization`):
  - `key_mode` (`test` / `live`, `ck_organization_cheche_pay_credential_key_mode`);
  - `secret_key_encrypted`, `secret_key_last4` (`ck_organization_cheche_pay_credential_last4`),
    `webhook_secret_encrypted` (nullable): the secrets are AES-256-GCM, encrypted by the app;
  - `is_active`, and the audit columns.
- `order_payment` (`20261207000002`):
  - **dropped:** `payment_option_id`, `cheche_pay_service`, `provider_order_id`;
  - **renamed, keeping the data:** `vendor_ref` to `paid_tx_ref` (`uq_order_payment_paid_tx_ref`), `notify_time` to
    `verified_at`, `last_notification` to `last_verification`;
  - **added:** `tx_ref` (the latest attempt, `uq_order_payment_tx_ref`), `provider_transaction_id`,
    `checkout_expires_at`, `key_mode` (`ck_order_payment_key_mode`);
  - **constraint:** a `PAID` row has `paid_tx_ref` and `verified_at` (`ck_order_payment_paid_verified`).

### In-app checkout
- `organization_cheche_pay_credential.publishable_key` (new, `20261218000000`, nullable): the organizer's public `pk_` key, stored in plain text.

### Phase 8 step 2 (admission at the door)
- `ticket_admission` (new, `20261208000000`):
  - columns: `organization_id`, `event_id`, `registration_id`, `admitted_at`, `admitted_by` (the staff user),
    `idempotency_key` (the gate request's retry key), `created_at`;
  - constraints: `uq_ticket_admission_registration` (one admission per ticket, for the whole event),
    `uq_ticket_admission_organization_key`, tenant composite `fk_ticket_admission_organization_event` and
    `fk_ticket_admission_organization_registration`, `idx_ticket_admission_organization_event`.
- The registration row is never changed by check-in.

### Phase 8 step 3 (payment cases)
- `module` (`20261208000001`): `PAYMENTS`, "Payments" under Event Management (sno 4, `/payments`).
- `role_module_access` (`20261208000002`): every action on `PAYMENTS` for existing tenant OWNER roles.
- `role_template_module_access` (`20261208000003`): the same for the OWNER template.
- `payment_case` (new, `20261208000004`):
  - **columns:** `organization_id`, `event_id`, `order_id`, `order_payment_id`, `registration_id`, `kind`, `tx_ref`,
    `amount`, `currency`, `status` (`OPEN` / `RESOLVED`), `resolution` (`REFUNDED` / `CLOSED_WITHOUT_REFUND`),
    `refunded_amount`, `refunded_currency`, `merchant_reference`, `note`, `resolved_by`, `resolved_at`, `created_by`,
    and the timestamps;
  - **checks:** the kind, the subject (a return has `registration_id`, the others `tx_ref`), the amount, the currency,
    the status and resolution, a resolved case's staff and time, a refund's amount, currency and reference, and a
    closure's note;
  - **one case per issue:** `uq_payment_case_attempt` (`organization_id`, `tx_ref`, kinds other than a return) and
    `uq_payment_case_return` (`registration_id`);
  - **foreign keys:** tenant composite FKs to `event`, `ticket_order` and `registration`, and a plain FK to
    `order_payment` (it has no `(organization_id, id)` key; the order's composite FK keeps the tenant boundary).
- Backfill (`20261208000005`): cases for orders already `REFUND_REQUIRED`, payments already `MISMATCH`, and
  `PAID_TWICE` notes.

### Phase 9 (event changes after sales)
- `event` (`20261209000000`):
  - new columns: `doors_open_at`, `cancelled_at`, `cancelled_by`, `refund_admitted_tickets`;
  - checks: `ck_event_doors_before_end`, and `ck_event_cancelled_at_status` (set exactly when `CANCELLED`; existing
    cancelled events were backfilled with `updated_at`).
- `order_payment` (`20261209000001`): `succeeded_at`, the success time merchant-verify reports, when it does.
- `message_outbox` (`20261209000002`): the kinds `EVENT_CANCELLED` and `EVENT_RESCHEDULED`.
- `payment_case` (`20261209000003`): the kind `EVENT_CANCELLATION`, keyed by the paying `tx_ref` like the other
  payment kinds.

### Ticket designs
- `event_ticket_design` (new, `20261211000000`): how an event's tickets look, at most one per event.
  - **columns:** `organization_id`, `event_id`, `design`, `color`, `note`, `show_price`, `show_venue`, `show_guest`,
    `qr_x`, `qr_y`, `qr_size`, `logo_file_id`, `picture_file_id`, `artwork_file_id`, audit columns;
  - **keys:** `uq_event_ticket_design_organization_id_id`, `uq_event_ticket_design_organization_event`; tenant composite
    FKs `fk_event_ticket_design_event` (cascade) and `fk_event_ticket_design_{logo,picture,artwork}_file` (restrict);
  - **checks:** `ck_event_ticket_design_design`, `_color`, `_qr_place`, `_qr_size`, and `_custom_artwork` (a `custom`
    design has artwork).
- `file` (same migration): `ck_file_purpose` also allows `EVENT_TICKET_LOGO`, `EVENT_TICKET_PICTURE` and
  `EVENT_TICKET_ARTWORK`; `ck_file_event_ticket_entity` makes each name its event. `down()` fails while such rows
  exist.
- See `docs/ticket-designs.md`.

### Venue map pins
- `venue_location` (new, `20261212000000`): `organization_id`, `venue_id`, `latitude`, `longitude`, audit columns.
  - **keys:** `uq_venue_location_organization_id_id`, `uq_venue_location_organization_venue`, tenant composite
    `fk_venue_location_venue` (cascade); **checks:** `ck_venue_location_latitude`, `ck_venue_location_longitude`.

### Printed ticket batches
- `ticket_batch` (new, `20261213000000`): one printed batch of an event.
  - **columns:** `organization_id`, `event_id`, `ticket_type_id`, `number` (1, 2, 3… per event), `quantity`,
    `price_amount`, `currency`, `issued_by`, `issued_at`, `idempotency_key`, `request_hash`, timestamps;
  - **keys:** `uq_ticket_batch_organization_id_id`, `uq_ticket_batch_organization_event_id`,
    `uq_ticket_batch_event_number`, `uq_ticket_batch_organization_key`; tenant composite FKs
    `fk_ticket_batch_organization_event` and `fk_ticket_batch_organization_event_ticket_type`;
  - **checks:** `ck_ticket_batch_number_positive`, `_quantity_range` (1 to 500), `_price_non_negative`, `_currency_format`.
- `registration` (`20261213000001`): `batch_id` (tenant composite FK `fk_registration_organization_event_batch`,
  `idx_registration_batch`); `order_id` becomes nullable; `ck_registration_order_or_batch` (exactly one of the two).
  `down()` fails while printed tickets exist.
- `ticket_batch_return` (new, `20261213000002`): `organization_id`, `event_id`, `batch_id`, `registration_id`,
  `returned_by`, `returned_at`, `created_at`. **keys:** `uq_ticket_batch_return_registration` (a code is returned once),
  tenant composite FKs to the batch and the registration, `idx_ticket_batch_return_batch`.
- `event.online_sales` (`20261213000003`): boolean, default true; false closes new public checkout (paper only).
- See `docs/ticket-batches.md`.

### Organizer applications
- `organizer_application` (new, `20261214000000`): a request to become an organizer. Platform data, not tenant-owned:
  `organization_id` is set when approved (FK `organization`, restrict).
  - **columns:** `user_id`, `mobile`, `full_name`, `email`, organization details, `social_links` and `categories`
    (JSONB), experience answers, optional bank account, `terms_version`, `terms_accepted_at`, `status`,
    `review_note`, `reviewed_by`, `reviewed_at`, timestamps;
  - **keys:** `uq_organizer_application_pending_user` (one waiting application per person), indexes by person and by
    status; **checks:** the fixed answers, status, bank all-or-none, and that a decision has its time, organization
    (approved) or reason (rejected).
- `message_outbox` (`20261214000001`): `organizer_application_id` (FK, restrict), the kinds `ORGANIZER_APPROVED` and
  `ORGANIZER_REJECTED`, `organization_id` nullable only for application messages (`ck_message_outbox_organization`),
  and `ck_message_outbox_one_subject` counts all three subjects.
- See `docs/organizer-applications.md`.
- `organizer_application.contact_role` and `organizer_document` (new, `20261215000000`): the applicant's business
  licence, bytes included (private).
  - **keys:** `uq_organizer_document_unattached_user`, `uq_organizer_document_application`; FK to the application
    (cascade); **checks:** `ck_organizer_document_type`, `ck_organizer_document_size` (1 byte to 5 MB).


### Website keys
- `organization_website_key` (new, `20261216000000`): the key an organizer gives their own website.
  - **columns:** `key_hash` (SHA-256; the key itself is never stored), `key_last4`, `share_events` (default true),
    `share_registration_totals` and `share_check_in_totals` (default false), `last_read_at`, `revoked_at`,
    `revoked_by`, audit columns;
  - **keys:** FK `organization` (restrict), `uq_organization_website_key_organization_id_id`,
    `uq_organization_website_key_key_hash`, and `uq_organization_website_key_in_use` (partial: one key not cancelled
    per organization); **checks:** `ck_organization_website_key_key_hash`, `_last4`.
- See `docs/website-keys.md`.
