import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * An organizer's default registration form per event category (2 December 2026): at most one per category key (the
 * category in lower case, letters and digits joined by "-", e.g. "conference"); one form may be the default for
 * several categories. The tenant-safe composite foreign key keeps the form in the same organization, and deleting the
 * form removes its defaults. Events never point here: they keep their own copy.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      "registration_form_default",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        organization_id: { type: DataTypes.UUID, allowNull: false },
        category_key: { type: DataTypes.STRING(80), allowNull: false },
        form_id: { type: DataTypes.UUID, allowNull: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        created_by: { type: DataTypes.UUID, allowNull: true },
        updated_by: { type: DataTypes.UUID, allowNull: true },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "registration_form_default"
         ADD CONSTRAINT "fk_registration_form_default_organization_form" FOREIGN KEY ("organization_id", "form_id")
           REFERENCES "registration_form" ("organization_id", "id") ON UPDATE CASCADE ON DELETE CASCADE,
         ADD CONSTRAINT "uq_registration_form_default_organization_category" UNIQUE ("organization_id", "category_key"),
         ADD CONSTRAINT "ck_registration_form_default_category_key" CHECK ("category_key" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')`,
      { transaction },
    );
    await queryInterface.addIndex("registration_form_default", ["organization_id", "form_id"], { name: "idx_registration_form_default_form", transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("registration_form_default", { transaction });
  });
};
