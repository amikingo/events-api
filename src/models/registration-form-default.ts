import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";

/**
 * An organizer's default registration form for one event category (table `registration_form_default`, 2 December
 * 2026). At most one per category key; one form may be the default for several. Deleting the form removes it.
 */
export class RegistrationFormDefault extends Model<InferAttributes<RegistrationFormDefault>, InferCreationAttributes<RegistrationFormDefault>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  /** The category in lower case, letters and digits joined by "-" (e.g. "conference"). */
  declare category_key: string;
  declare form_id: string;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
  declare created_by: string | null;
  declare updated_by: string | null;
}

export type RegistrationFormDefaultRow = InferAttributes<RegistrationFormDefault>;

RegistrationFormDefault.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    category_key: { type: DataTypes.STRING(80), allowNull: false },
    form_id: { type: DataTypes.UUID, allowNull: false },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
    created_by: { type: DataTypes.UUID, allowNull: true },
    updated_by: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, modelName: "RegistrationFormDefault", tableName: "registration_form_default" },
);
