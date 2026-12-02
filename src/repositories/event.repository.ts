import { col, fn, literal, Op, where as sqlWhere, type CreationAttributes, type Includeable, type Transaction } from "sequelize";
import type { EventRow, EventStatus, EventVisibility } from "../models/event.js";
import { AppEvent, Organization, StoredFile, Venue } from "../models/index.js";
import type { OrganizationRow } from "../models/organization.js";
import type { StoredFileRow } from "../models/stored-file.js";
import type { VenueRow } from "../models/venue.js";
import { toPlain, toPlainList } from "../utils/sequelize.js";
import { acquireAdvisoryXactLock, lockOptions, txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

/** Explicit projection: never `SELECT *`. */
const attributes = [
  "id",
  "organization_id",
  "branch_id",
  "customer_account_id",
  "venue_id",
  "cover_file_id",
  "name",
  "slug",
  "description",
  "starts_at",
  "ends_at",
  "timezone",
  "status",
  "capacity",
  "registration_opens_at",
  "registration_closes_at",
  "visibility",
  "category",
  "registration_mode",
  "holder_fields",
  "registration_form",
  "purchase_limit_per_mobile",
  "online_sales",
  "published_at",
  "doors_open_at",
  "cancelled_at",
  "cancelled_by",
  "refund_admitted_tickets",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
] as const satisfies readonly (keyof EventRow)[];

export type EventUpdateValues = Partial<Omit<EventRow, "id" | "organization_id" | "created_at" | "updated_at" | "created_by">>;

async function create(values: CreationAttributes<AppEvent>, options: WriteOptions = {}): Promise<EventRow> {
  const row = await AppEvent.create(values, txOptions(options));
  return row.get({ plain: true });
}

// Every read/write is keyed by organization_id + id. An id alone is never a tenant boundary.
async function findByOrganizationAndId(organizationId: string, eventId: string, options: RepoOptions = {}): Promise<EventRow | null> {
  const row = await AppEvent.findOne({
    where: { organization_id: organizationId, id: eventId },
    attributes: [...attributes],
    ...txOptions(options),
    ...lockOptions(options),
  });
  return toPlain<EventRow>(row);
}

async function findByOrganizationAndSlug(organizationId: string, slug: string, options: RepoOptions = {}): Promise<EventRow | null> {
  const row = await AppEvent.findOne({ where: { organization_id: organizationId, slug }, attributes: [...attributes], ...txOptions(options) });
  return toPlain<EventRow>(row);
}

/** Slugs in the organization equal to `base` or of the form `base-…`, for picking the next free suffix. */
async function listSlugsWithPrefix(organizationId: string, base: string, options: RepoOptions = {}): Promise<string[]> {
  const rows = await AppEvent.findAll({
    where: { organization_id: organizationId, [Op.or]: [{ slug: base }, { slug: { [Op.like]: `${base}-%` } }] },
    attributes: ["slug"],
    ...txOptions(options),
  });
  return rows.map((row) => row.slug);
}

/** Serializes slug choice per organization until the transaction ends, so two new events never pick the same slug. */
async function lockSlugsOfOrganization(organizationId: string, options: { transaction: Transaction }): Promise<void> {
  await acquireAdvisoryXactLock("event_slug", organizationId, options);
}

async function listByOrganization(
  organizationId: string,
  filters: { status?: EventStatus | undefined; visibility?: EventVisibility | undefined; limit: number; offset: number },
  options: RepoOptions = {},
): Promise<{ rows: EventRow[]; count: number }> {
  const { rows, count } = await AppEvent.findAndCountAll({
    where: {
      organization_id: organizationId,
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.visibility ? { visibility: filters.visibility } : {}),
    },
    attributes: [...attributes],
    // Dated events by start time; undated drafts last, newest first.
    order: [
      ["starts_at", "ASC NULLS LAST"],
      ["created_at", "DESC"],
      ["id", "ASC"],
    ],
    limit: filters.limit,
    offset: filters.offset,
    ...txOptions(options),
  });
  return { rows: toPlainList<EventRow>(rows), count };
}

/** Tenant-scoped update + tenant-scoped read-back inside the same transaction. */
async function updateByOrganizationAndId(
  organizationId: string,
  eventId: string,
  values: EventUpdateValues,
  options: WriteOptions = {},
): Promise<EventRow | null> {
  await AppEvent.update(values, { where: { organization_id: organizationId, id: eventId }, ...txOptions(options) });
  return findByOrganizationAndId(organizationId, eventId, options);
}

// --- Public reads (Phase 3c) ---------------------------------------------------------------------

/** An event with only the organizer and venue fields a visitor may see (no client, no staff, no ids). */
export type PublicEventRow = EventRow & {
  organization: Pick<OrganizationRow, "name" | "slug">;
  venue: Pick<VenueRow, "name" | "address" | "city" | "country"> | null;
  coverFile: Pick<StoredFileRow, "storage_provider" | "storage_key"> | null;
  /** Phase 7: whether the event has an active PUBLIC ticket type (staff-only types never open it to the public). */
  has_public_tickets?: boolean;
};

/** Phase 7: one EXISTS per event, so the catalog can say "open" only when the public can actually get a ticket. */
const HAS_PUBLIC_TICKETS = [
  literal(
    `EXISTS (SELECT 1 FROM "ticket_type" t WHERE t."organization_id" = "AppEvent"."organization_id" AND t."event_id" = "AppEvent"."id" AND t."is_active" = true AND t."audience" = 'PUBLIC')`,
  ),
  "has_public_tickets",
] as const;

/** Only active organizations are public; the organization filter (by slug) goes into the same join. */
function publicIncludes(organizationSlug: string | undefined): Includeable[] {
  return [
    {
      model: Organization,
      as: "organization",
      required: true,
      attributes: ["name", "slug"],
      where: { is_active: true, ...(organizationSlug === undefined ? {} : { slug: organizationSlug }) },
    },
    { model: Venue, as: "venue", required: false, attributes: ["name", "address", "city", "country"] },
    { model: StoredFile, as: "coverFile", required: false, attributes: ["storage_provider", "storage_key"] },
  ];
}

/**
 * The public catalog: upcoming and live PUBLISHED + PUBLIC events of active organizations (now < ends_at, so an
 * event leaves the catalog at its exact end time). The filters and the total count share these rules. Ordered by
 * start time, then id, so pages are stable.
 */
async function listPublicCatalog(
  filters: { now: Date; category?: string | undefined; organizationSlug?: string | undefined; organizationId?: string | undefined; limit: number; offset: number },
  options: RepoOptions = {},
): Promise<{ rows: PublicEventRow[]; count: number }> {
  const { rows, count } = await AppEvent.findAndCountAll({
    where: {
      status: "PUBLISHED",
      visibility: "PUBLIC",
      ends_at: { [Op.gt]: filters.now },
      ...(filters.organizationId === undefined ? {} : { organization_id: filters.organizationId }),
      // Exact, case-insensitive category match (no wildcards).
      ...(filters.category === undefined
        ? {}
        : { [Op.and]: [sqlWhere(fn("lower", col("AppEvent.category")), filters.category.toLowerCase())] }),
    },
    include: publicIncludes(filters.organizationSlug),
    attributes: [...attributes, [...HAS_PUBLIC_TICKETS]],
    order: [
      ["starts_at", "ASC"],
      ["id", "ASC"],
    ],
    limit: filters.limit,
    offset: filters.offset,
    distinct: true,
    ...txOptions(options),
  });
  return { rows: toPlainList<PublicEventRow>(rows), count };
}

/**
 * One organizer's events for its own attendance figures: published or closed (any visibility, never drafts or
 * cancelled events) and ending after `endsAfter`. Latest first.
 */
async function listPublishedEndingAfter(
  organizationId: string,
  filters: { endsAfter: Date; limit: number; offset: number },
  options: RepoOptions = {},
): Promise<{ rows: EventRow[]; count: number }> {
  const { rows, count } = await AppEvent.findAndCountAll({
    where: { organization_id: organizationId, status: ["PUBLISHED", "CLOSED"], ends_at: { [Op.gt]: filters.endsAfter } },
    attributes: [...attributes],
    order: [
      ["starts_at", "DESC"],
      ["id", "ASC"],
    ],
    limit: filters.limit,
    offset: filters.offset,
    ...txOptions(options),
  });
  return { rows: toPlainList<EventRow>(rows), count };
}

/**
 * A direct link: both slugs, and the event must have been published at least once. So UNLISTED, ended, CLOSED and
 * CANCELLED-after-publication events resolve; drafts and never-published cancellations do not, nor do events of an
 * inactive organization.
 */
async function findPublishedBySlugs(organizationSlug: string, eventSlug: string, options: RepoOptions = {}): Promise<PublicEventRow | null> {
  const row = await AppEvent.findOne({
    where: { slug: eventSlug, published_at: { [Op.ne]: null } },
    include: publicIncludes(organizationSlug),
    attributes: [...attributes, [...HAS_PUBLIC_TICKETS]],
    ...txOptions(options),
  });
  return toPlain<PublicEventRow>(row);
}

export const eventRepository = {
  create,
  findByOrganizationAndId,
  findByOrganizationAndSlug,
  listSlugsWithPrefix,
  lockSlugsOfOrganization,
  listByOrganization,
  updateByOrganizationAndId,
  listPublicCatalog,
  listPublishedEndingAfter,
  findPublishedBySlugs,
};
