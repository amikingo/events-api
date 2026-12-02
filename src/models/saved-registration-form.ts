import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";
import type { RegistrationForm } from "../utils/registration-form.js";

/**
 * One of an organizer's saved registration forms (table `registration_form`, 2 December 2026), reusable across their
 * events. Applying it gives the event its own copy: editing or deleting the saved form never changes an event.
 */
export class SavedRegistrationForm extends Model<InferAttributes<SavedRegistrationForm>, InferCreationAttributes<SavedRegistrationForm>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  declare name: string;
  declare form: RegistrationForm;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
  declare created_by: string | null;
  declare updated_by: string | null;
}

export type SavedRegistrationFormRow = InferAttributes<SavedRegistrationForm>;

SavedRegistrationForm.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    name: { type: DataTypes.STRING(120), allowNull: false },
    form: { type: DataTypes.JSONB, allowNull: false },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
    created_by: { type: DataTypes.UUID, allowNull: true },
    updated_by: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, modelName: "SavedRegistrationForm", tableName: "registration_form" },
);
