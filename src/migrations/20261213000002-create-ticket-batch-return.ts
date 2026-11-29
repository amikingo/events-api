import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * An unsold printed ticket given back: who returned it and when. The ticket becomes CANCELLED (its code no longer
 * admits anyone and its place is free again); this row is what the batch's "returned" count reads, so tickets voided
 * by an event cancellation are never counted as returned.
 * - registration_id is unique: a code is returned once, enforced by Postgres even if two returns race.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      "ticket_batch_return",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        organization_id: { type: DataTypes.UUID, allowNull: false },
        event_id: { type: DataTypes.UUID, allowNull: false },
        batch_id: { type: DataTypes.UUID, allowNull: false },
        registration_id: { type: DataTypes.UUID, allowNull: false },
        returned_by: { type: DataTypes.UUID, allowNull: true },
        returned_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "ticket_batch_return"
         ADD CONSTRAINT "fk_ticket_batch_return_organization_event_batch" FOREIGN KEY ("organization_id", "event_id", "batch_id")
           REFERENCES "ticket_batch" ("organization_id", "event_id", "id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD CONSTRAINT "fk_ticket_batch_return_organization_registration" FOREIGN KEY ("organization_id", "registration_id")
           REFERENCES "registration" ("organization_id", "id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD CONSTRAINT "uq_ticket_batch_return_registration" UNIQUE ("registration_id")`,
      { transaction },
    );
    await queryInterface.addIndex("ticket_batch_return", ["organization_id", "batch_id"], { name: "idx_ticket_batch_return_batch", transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("ticket_batch_return", { transaction });
  });
};
