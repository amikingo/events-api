import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * A printed ticket is an ordinary registration of a batch, not of an order: issuing a batch records no buyer and no
 * payment, so receipts, SMS, payments and refund cases (which all start from orders) never see it.
 * - batch_id: the batch it was printed in. Tenant-safe composite foreign key, also tying it to the same event.
 * - order_id becomes optional, and exactly one of order_id and batch_id is set.
 * Every count of places taken reads registration rows by status, so a printed ticket takes its place exactly like
 * an online one.
 * down() fails (and rolls back) while printed tickets exist: they have no order to fall back on.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("registration", "batch_id", { type: DataTypes.UUID, allowNull: true }, { transaction });
    await queryInterface.changeColumn("registration", "order_id", { type: DataTypes.UUID, allowNull: true }, { transaction });
    await queryInterface.sequelize.query(
      `ALTER TABLE "registration"
         ADD CONSTRAINT "fk_registration_organization_event_batch" FOREIGN KEY ("organization_id", "event_id", "batch_id")
           REFERENCES "ticket_batch" ("organization_id", "event_id", "id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD CONSTRAINT "ck_registration_order_or_batch" CHECK (("order_id" IS NULL) <> ("batch_id" IS NULL))`,
      { transaction },
    );
    await queryInterface.addIndex("registration", ["organization_id", "batch_id"], { name: "idx_registration_batch", transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const [rows] = (await queryInterface.sequelize.query(`SELECT COUNT(*)::int AS "count" FROM "registration" WHERE "batch_id" IS NOT NULL`, { transaction })) as [Array<{ count: number }>, unknown];
    if ((rows[0]?.count ?? 0) > 0) throw new Error("Printed tickets exist: they have no order, so registration.order_id can't become required again");
    await queryInterface.removeIndex("registration", "idx_registration_batch", { transaction });
    await queryInterface.sequelize.query(
      `ALTER TABLE "registration"
         DROP CONSTRAINT "ck_registration_order_or_batch",
         DROP CONSTRAINT "fk_registration_organization_event_batch"`,
      { transaction },
    );
    await queryInterface.changeColumn("registration", "order_id", { type: DataTypes.UUID, allowNull: false }, { transaction });
    await queryInterface.removeColumn("registration", "batch_id", { transaction });
  });
};
