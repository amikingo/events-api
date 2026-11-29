import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";

/**
 * A printed ticket batch: `quantity` paper tickets of one ticket type at one event, at one face value, issued at once
 * by a staff member. Its tickets are registration rows with this `batch_id` (and no order). No buyer, seller or sales
 * location is recorded. `idempotency_key` + `request_hash` make a retried issue return this batch.
 */
export class TicketBatch extends Model<InferAttributes<TicketBatch>, InferCreationAttributes<TicketBatch>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  declare event_id: string;
  declare ticket_type_id: string;
  /** 1, 2, 3… per event. */
  declare number: number;
  declare quantity: number;
  /** NUMERIC(12,2) as a string: the face value printed on each ticket. */
  declare price_amount: string;
  declare currency: string;
  declare issued_by: string;
  declare issued_at: CreationOptional<Date>;
  declare idempotency_key: string;
  declare request_hash: string;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export type TicketBatchRow = InferAttributes<TicketBatch>;

TicketBatch.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    event_id: { type: DataTypes.UUID, allowNull: false },
    ticket_type_id: { type: DataTypes.UUID, allowNull: false },
    number: { type: DataTypes.INTEGER, allowNull: false },
    quantity: { type: DataTypes.INTEGER, allowNull: false },
    price_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
    currency: { type: DataTypes.STRING(3), allowNull: false },
    issued_by: { type: DataTypes.UUID, allowNull: false },
    issued_at: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
    idempotency_key: { type: DataTypes.STRING(128), allowNull: false },
    request_hash: { type: DataTypes.STRING(64), allowNull: false },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
  },
  { sequelize, modelName: "TicketBatch", tableName: "ticket_batch" },
);
