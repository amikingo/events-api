import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * An organizer's saved registration forms (2 December 2026), reusable across their events. Applying one gives the
 * event its own copy, so editing or deleting a saved form never changes an event. Names are unique per organizer
 * (case-insensitive). (organization_id, id) is unique for tenant-safe links (the category defaults point here).
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      "registration_form",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        organization_id: { type: DataTypes.UUID, allowNull: false },
        name: { type: DataTypes.STRING(120), allowNull: false },
        form: { type: DataTypes.JSONB, allowNull: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        created_by: { type: DataTypes.UUID, allowNull: true },
        updated_by: { type: DataTypes.UUID, allowNull: true },
      },
      { transaction },
    );
    await queryInterface.addConstraint("registration_form", {
      fields: ["organization_id"],
      type: "foreign key",
      name: "fk_registration_form_organization_id",
      references: { table: "organization", field: "id" },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
      transaction,
    });
    await queryInterface.addConstraint("registration_form", {
      fields: ["organization_id", "id"],
      type: "unique",
      name: "uq_registration_form_organization_id_id",
      transaction,
    });
    await queryInterface.sequelize.query(
      `ALTER TABLE "registration_form" ADD CONSTRAINT "ck_registration_form_name" CHECK (char_length(btrim("name")) > 0)`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "uq_registration_form_organization_name" ON "registration_form" ("organization_id", lower("name"))`,
      { transaction },
    );
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("registration_form", { transaction });
  });
};
