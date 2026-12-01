import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";

/**
 * A key an organizer gives their website so it can read this organizer's events and, when shared, its totals. Only the
 * key's hash and last 4 characters are stored. One key per organizer is in use at a time; a cancelled key keeps its row
 * (revoked_at) and never works again.
 */
export class OrganizationWebsiteKey extends Model<InferAttributes<OrganizationWebsiteKey>, InferCreationAttributes<OrganizationWebsiteKey>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  declare key_hash: string;
  declare key_last4: string;
  declare share_events: CreationOptional<boolean>;
  declare share_registration_totals: CreationOptional<boolean>;
  declare share_check_in_totals: CreationOptional<boolean>;
  declare last_read_at: CreationOptional<Date | null>;
  declare revoked_at: CreationOptional<Date | null>;
  declare revoked_by: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
  declare created_by: string | null;
  declare updated_by: string | null;
}

export type OrganizationWebsiteKeyRow = InferAttributes<OrganizationWebsiteKey>;

OrganizationWebsiteKey.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    key_hash: { type: DataTypes.STRING(64), allowNull: false },
    key_last4: { type: DataTypes.STRING(4), allowNull: false },
    share_events: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    share_registration_totals: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    share_check_in_totals: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    last_read_at: { type: DataTypes.DATE, allowNull: true },
    revoked_at: { type: DataTypes.DATE, allowNull: true },
    revoked_by: { type: DataTypes.UUID, allowNull: true },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
    created_by: { type: DataTypes.UUID, allowNull: true },
    updated_by: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, modelName: "OrganizationWebsiteKey", tableName: "organization_website_key" },
);
