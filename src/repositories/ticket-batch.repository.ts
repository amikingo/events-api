import { col, fn, type CreationAttributes } from "sequelize";
import { Registration, TicketAdmission, TicketBatch, TicketBatchReturn, TicketType } from "../models/index.js";
import type { TicketBatchRow } from "../models/ticket-batch.js";
import type { TicketBatchReturnRow } from "../models/ticket-batch-return.js";
import type { TicketTypeRow } from "../models/ticket-type.js";
import { toPlain, toPlainList } from "../utils/sequelize.js";
import { lockOptions, txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

/** Explicit projection: never `SELECT *`. */
const attributes = [
  "id",
  "organization_id",
  "event_id",
  "ticket_type_id",
  "number",
  "quantity",
  "price_amount",
  "currency",
  "issued_by",
  "issued_at",
  "idempotency_key",
  "request_hash",
  "created_at",
  "updated_at",
] as const satisfies readonly (keyof TicketBatchRow)[];

const TICKET_TYPE_SUMMARY = ["id", "code", "name"] as const satisfies readonly (keyof TicketTypeRow)[];

/** A batch with the ticket type it prints. */
export type TicketBatchWithType = TicketBatchRow & { ticketType: Pick<TicketTypeRow, (typeof TICKET_TYPE_SUMMARY)[number]> };

const withType = [{ model: TicketType, as: "ticketType", required: true, attributes: [...TICKET_TYPE_SUMMARY] }];

async function create(values: CreationAttributes<TicketBatch>, options: WriteOptions = {}): Promise<TicketBatchRow> {
  const row = await TicketBatch.create(values, txOptions(options));
  return row.get({ plain: true });
}

// Every read is keyed by organization_id (+ event_id). An id alone is never a tenant boundary.
async function findByEventAndId(organizationId: string, eventId: string, batchId: string, options: RepoOptions = {}): Promise<TicketBatchWithType | null> {
  const row = await TicketBatch.findOne({
    where: { organization_id: organizationId, event_id: eventId, id: batchId },
    attributes: [...attributes],
    include: withType,
    ...txOptions(options),
    ...lockOptions(options),
  });
  return toPlain<TicketBatchWithType>(row);
}

/** The batch an issue request made, by its retry key (tenant-keyed). */
async function findByKey(organizationId: string, idempotencyKey: string, options: RepoOptions = {}): Promise<TicketBatchRow | null> {
  const row = await TicketBatch.findOne({ where: { organization_id: organizationId, idempotency_key: idempotencyKey }, attributes: [...attributes], ...txOptions(options) });
  return toPlain<TicketBatchRow>(row);
}

/** The event's highest batch number so far (0 without batches); read under the event lock. */
async function maxNumberByEvent(organizationId: string, eventId: string, options: RepoOptions = {}): Promise<number> {
  const highest = await TicketBatch.max<number | null, TicketBatch>("number", { where: { organization_id: organizationId, event_id: eventId }, ...txOptions(options) });
  return highest ?? 0;
}

/** The event's batches, newest first. */
async function listByEvent(
  organizationId: string,
  eventId: string,
  page: { limit: number; offset: number },
  options: RepoOptions = {},
): Promise<{ rows: TicketBatchWithType[]; count: number }> {
  const { rows, count } = await TicketBatch.findAndCountAll({
    where: { organization_id: organizationId, event_id: eventId },
    attributes: [...attributes],
    include: withType,
    order: [["number", "DESC"]],
    limit: page.limit,
    offset: page.offset,
    distinct: true,
    ...txOptions(options),
  });
  return { rows: toPlainList<TicketBatchWithType>(rows), count };
}

/** Records one unsold ticket given back (unique per ticket). */
async function createReturn(values: CreationAttributes<TicketBatchReturn>, options: WriteOptions = {}): Promise<TicketBatchReturnRow> {
  const row = await TicketBatchReturn.create(values, txOptions(options));
  return row.get({ plain: true });
}

/** A ticket's return, if it was given back unsold (tenant-keyed). */
async function findReturnByRegistration(organizationId: string, registrationId: string, options: RepoOptions = {}): Promise<TicketBatchReturnRow | null> {
  const row = await TicketBatchReturn.findOne({
    where: { organization_id: organizationId, registration_id: registrationId },
    attributes: ["id", "organization_id", "event_id", "batch_id", "registration_id", "returned_by", "returned_at", "created_at"],
    ...txOptions(options),
  });
  return toPlain<TicketBatchReturnRow>(row);
}

/** Accepted returns per batch (batches without any are absent). */
async function countReturnsByBatches(organizationId: string, batchIds: readonly string[], options: RepoOptions = {}): Promise<Map<string, number>> {
  if (batchIds.length === 0) return new Map();
  const rows = (await TicketBatchReturn.findAll({
    where: { organization_id: organizationId, batch_id: [...batchIds] },
    attributes: ["batch_id", [fn("COUNT", col("id")), "returned"]],
    group: ["batch_id"],
    raw: true,
    ...txOptions(options),
  })) as unknown as Array<{ batch_id: string; returned: string | number }>;
  return new Map(rows.map((row) => [row.batch_id, Number(row.returned)]));
}

/** First admissions per batch: tickets of the batch admitted at the door (batches without any are absent). */
async function countAdmissionsByBatches(organizationId: string, batchIds: readonly string[], options: RepoOptions = {}): Promise<Map<string, number>> {
  if (batchIds.length === 0) return new Map();
  const rows = (await TicketAdmission.findAll({
    where: { organization_id: organizationId },
    attributes: [[col("registration.batch_id"), "batch_id"], [fn("COUNT", col("TicketAdmission.id")), "scanned"]],
    include: [{ model: Registration, as: "registration", required: true, attributes: [], where: { organization_id: organizationId, batch_id: [...batchIds] } }],
    group: [col("registration.batch_id")],
    raw: true,
    ...txOptions(options),
  })) as unknown as Array<{ batch_id: string; scanned: string | number }>;
  return new Map(rows.map((row) => [row.batch_id, Number(row.scanned)]));
}

export const ticketBatchRepository = {
  create,
  findByEventAndId,
  findByKey,
  maxNumberByEvent,
  listByEvent,
  createReturn,
  findReturnByRegistration,
  countReturnsByBatches,
  countAdmissionsByBatches,
};
