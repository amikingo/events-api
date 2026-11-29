import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Printed ticket batches: staff set aside a number of an event's places as paper tickets of one ticket type, at one
 * face value, to print and hand out anywhere. The tickets themselves are `registration` rows pointing here (next
 * migration); this row records the batch.
 * - number: 1, 2, 3… per event, for people ("Batch 3"); taken under the event lock.
 * - quantity: the tickets issued (the "issued" count; it never changes).
 * - price_amount and currency: the face value printed on every ticket of the batch, fixed at issue. Free is "0.00".
 * - idempotency_key (unique per organization) and request_hash: a retried issue returns this batch instead of
 *   issuing another one.
 * No buyer, seller or sales location is recorded (pilot rule).
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.createTable(
      "ticket_batch",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        organization_id: { type: DataTypes.UUID, allowNull: false },
        event_id: { type: DataTypes.UUID, allowNull: false },
        ticket_type_id: { type: DataTypes.UUID, allowNull: false },
        number: { type: DataTypes.INTEGER, allowNull: false },
        quantity: { type: DataTypes.INTEGER, allowNull: false },
        price_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false },
        currency: { type: DataTypes.STRING(3), allowNull: false },
        issued_by: { type: DataTypes.UUID, allowNull: false },
        issued_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        idempotency_key: { type: DataTypes.STRING(128), allowNull: false },
        request_hash: { type: DataTypes.STRING(64), allowNull: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "ticket_batch"
         ADD CONSTRAINT "uq_ticket_batch_organization_id_id" UNIQUE ("organization_id", "id"),
         ADD CONSTRAINT "uq_ticket_batch_organization_event_id" UNIQUE ("organization_id", "event_id", "id"),
         ADD CONSTRAINT "uq_ticket_batch_event_number" UNIQUE ("event_id", "number"),
         ADD CONSTRAINT "uq_ticket_batch_organization_key" UNIQUE ("organization_id", "idempotency_key"),
         ADD CONSTRAINT "fk_ticket_batch_organization_event" FOREIGN KEY ("organization_id", "event_id")
           REFERENCES "event" ("organization_id", "id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD CONSTRAINT "fk_ticket_batch_organization_event_ticket_type" FOREIGN KEY ("organization_id", "event_id", "ticket_type_id")
           REFERENCES "ticket_type" ("organization_id", "event_id", "id") ON UPDATE CASCADE ON DELETE RESTRICT,
         ADD CONSTRAINT "ck_ticket_batch_number_positive" CHECK ("number" > 0),
         ADD CONSTRAINT "ck_ticket_batch_quantity_range" CHECK ("quantity" BETWEEN 1 AND 500),
         ADD CONSTRAINT "ck_ticket_batch_price_non_negative" CHECK ("price_amount" >= 0),
         ADD CONSTRAINT "ck_ticket_batch_currency_format" CHECK ("currency" ~ '^[A-Z]{3}$')`,
      { transaction },
    );
    await queryInterface.addIndex("ticket_batch", ["organization_id", "event_id"], { name: "idx_ticket_batch_organization_event", transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("ticket_batch", { transaction });
  });
};
