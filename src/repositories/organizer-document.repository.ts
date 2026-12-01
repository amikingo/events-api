import type { CreationAttributes } from "sequelize";
import { OrganizerDocument } from "../models/index.js";
import type { OrganizerDocumentRow } from "../models/organizer-document.js";
import { toPlain } from "../utils/sequelize.js";
import { txOptions, type RepoOptions, type WriteOptions } from "./helpers.js";

/** Everything but the bytes, which only a download reads. */
const attributes = ["id", "user_id", "application_id", "file_name", "content_type", "size_bytes", "created_at"] as const satisfies readonly (keyof OrganizerDocumentRow)[];

export type OrganizerDocumentMeta = Pick<OrganizerDocumentRow, (typeof attributes)[number]>;

/** Replaces the person's file that isn't attached yet. */
async function replaceUnattached(values: CreationAttributes<OrganizerDocument> & { user_id: string }, options: WriteOptions = {}): Promise<OrganizerDocumentMeta> {
  await OrganizerDocument.destroy({ where: { user_id: values.user_id, application_id: null }, ...txOptions(options) });
  const row = (await OrganizerDocument.create(values, txOptions(options))).get({ plain: true });
  const { id, user_id, application_id = null, file_name, content_type, size_bytes, created_at } = row;
  return { id, user_id, application_id, file_name, content_type, size_bytes, created_at };
}

/** Attaches the person's own, not yet attached file; false when there is no such file. */
async function attach(id: string, userId: string, applicationId: string, options: WriteOptions = {}): Promise<boolean> {
  const [count] = await OrganizerDocument.update({ application_id: applicationId }, { where: { id, user_id: userId, application_id: null }, ...txOptions(options) });
  return count === 1;
}

async function findByApplication(applicationId: string, options: RepoOptions = {}): Promise<OrganizerDocumentMeta | null> {
  const row = await OrganizerDocument.findOne({ where: { application_id: applicationId }, attributes: [...attributes], ...txOptions(options) });
  return toPlain<OrganizerDocumentMeta>(row);
}

async function findContentByApplication(applicationId: string, options: RepoOptions = {}): Promise<OrganizerDocumentRow | null> {
  const row = await OrganizerDocument.findOne({ where: { application_id: applicationId }, attributes: [...attributes, "content"], ...txOptions(options) });
  return toPlain<OrganizerDocumentRow>(row);
}

export const organizerDocumentRepository = { replaceUnattached, attach, findByApplication, findContentByApplication };
