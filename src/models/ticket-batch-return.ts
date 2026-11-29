import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";

/**
 * One unsold printed ticket given back: who returned it and when. Unique per registration, so a code is returned
 * once. The batch's "returned" count reads these rows (not cancelled tickets, which an event cancellation also makes).
 */
export class TicketBatchReturn extends Model<InferAttributes<TicketBatchReturn>, InferCreationAttributes<TicketBatchReturn>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  declare event_id: string;
  declare batch_id: string;
  declare registration_id: string;
  declare returned_by: string | null;
  declare returned_at: CreationOptional<Date>;
  declare created_at: CreationOptional<Date>;
}

export type TicketBatchReturnRow = InferAttributes<TicketBatchReturn>;

TicketBatchReturn.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    event_id: { type: DataTypes.UUID, allowNull: false },
    batch_id: { type: DataTypes.UUID, allowNull: false },
    registration_id: { type: DataTypes.UUID, allowNull: false },
    returned_by: { type: DataTypes.UUID, allowNull: true },
    returned_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    created_at: DataTypes.DATE,
  },
  { sequelize, modelName: "TicketBatchReturn", tableName: "ticket_batch_return", updatedAt: false },
);
