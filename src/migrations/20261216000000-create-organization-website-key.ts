import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Website keys: an organizer's website reads that organizer's events (and totals, when shared) with its own key. Only
 * the SHA-256 of a key is stored. At most one key per organizer is in use (partial unique index on rows that aren't
 * revoked); cancelled keys are kept.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      "organization_website_key",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        organization_id: { type: DataTypes.UUID, allowNull: false },
        key_hash: { type: DataTypes.STRING(64), allowNull: false },
        key_last4: { type: DataTypes.STRING(4), allowNull: false },
        share_events: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        share_registration_totals: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        share_check_in_totals: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        last_read_at: { type: DataTypes.DATE, allowNull: true },
        revoked_at: { type: DataTypes.DATE, allowNull: true },
        revoked_by: { type: DataTypes.UUID, allowNull: true },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        created_by: { type: DataTypes.UUID, allowNull: true },
        updated_by: { type: DataTypes.UUID, allowNull: true },
      },
      { transaction },
    );
    await queryInterface.addConstraint("organization_website_key", {
      fields: ["organization_id"],
      type: "foreign key",
      name: "fk_organization_website_key_organization_id",
      references: { table: "organization", field: "id" },
      onUpdate: "CASCADE",
      onDelete: "RESTRICT",
      transaction,
    });
    await queryInterface.addConstraint("organization_website_key", {
      fields: ["organization_id", "id"],
      type: "unique",
      name: "uq_organization_website_key_organization_id_id",
      transaction,
    });
    await queryInterface.addConstraint("organization_website_key", {
      fields: ["key_hash"],
      type: "unique",
      name: "uq_organization_website_key_key_hash",
      transaction,
    });
    await queryInterface.sequelize.query(
      `ALTER TABLE "organization_website_key"
         ADD CONSTRAINT "ck_organization_website_key_key_hash" CHECK (char_length("key_hash") = 64),
         ADD CONSTRAINT "ck_organization_website_key_last4" CHECK (char_length("key_last4") = 4)`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "uq_organization_website_key_in_use"
         ON "organization_website_key" ("organization_id") WHERE "revoked_at" IS NULL`,
      { transaction },
    );
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("organization_website_key", { transaction });
  });
};
