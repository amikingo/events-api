import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";

/** A private file of an organizer application: the business licence (table `organizer_document`). */
export class OrganizerDocument extends Model<InferAttributes<OrganizerDocument>, InferCreationAttributes<OrganizerDocument>> {
  declare id: CreationOptional<string>;
  declare user_id: string;
  /** null until the application it was uploaded for is sent. */
  declare application_id: CreationOptional<string | null>;
  declare file_name: string;
  declare content_type: string;
  declare size_bytes: number;
  declare content: Buffer;
  declare created_at: CreationOptional<Date>;
}

export type OrganizerDocumentRow = InferAttributes<OrganizerDocument>;

OrganizerDocument.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    user_id: { type: DataTypes.UUID, allowNull: false },
    application_id: { type: DataTypes.UUID, allowNull: true },
    file_name: { type: DataTypes.STRING(255), allowNull: false },
    content_type: { type: DataTypes.STRING(40), allowNull: false },
    size_bytes: { type: DataTypes.INTEGER, allowNull: false },
    content: { type: DataTypes.BLOB, allowNull: false },
    created_at: DataTypes.DATE,
  },
  { sequelize, modelName: "OrganizerDocument", tableName: "organizer_document", updatedAt: false },
);
