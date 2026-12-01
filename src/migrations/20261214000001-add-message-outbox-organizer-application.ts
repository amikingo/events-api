import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * A message may now report a decision on an organizer application (kinds ORGANIZER_APPROVED and ORGANIZER_REJECTED).
 * A rejected applicant has no organization, so organization_id becomes nullable, for these messages only. Exactly one
 * of registration_id, order_id and organizer_application_id is set.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn(
      "message_outbox",
      "organizer_application_id",
      { type: DataTypes.UUID, allowNull: true, references: { model: "organizer_application", key: "id" }, onUpdate: "CASCADE", onDelete: "RESTRICT" },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "message_outbox"
         ALTER COLUMN "organization_id" DROP NOT NULL,
         DROP CONSTRAINT "ck_message_outbox_one_subject",
         ADD CONSTRAINT "ck_message_outbox_one_subject" CHECK (num_nonnulls("registration_id", "order_id", "organizer_application_id") = 1),
         ADD CONSTRAINT "ck_message_outbox_organization" CHECK ("organization_id" IS NOT NULL OR "organizer_application_id" IS NOT NULL),
         DROP CONSTRAINT "ck_message_outbox_kind",
         ADD CONSTRAINT "ck_message_outbox_kind" CHECK ("kind" IN ('REGISTRATION_CONFIRMATION', 'ORDER_CONFIRMATION', 'EVENT_CANCELLED', 'EVENT_RESCHEDULED', 'ORGANIZER_APPROVED', 'ORGANIZER_REJECTED'))`,
      { transaction },
    );
  });
};

/** Only safe while no organizer messages exist. */
export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "message_outbox"
         DROP CONSTRAINT "ck_message_outbox_kind",
         ADD CONSTRAINT "ck_message_outbox_kind" CHECK ("kind" IN ('REGISTRATION_CONFIRMATION', 'ORDER_CONFIRMATION', 'EVENT_CANCELLED', 'EVENT_RESCHEDULED')),
         DROP CONSTRAINT "ck_message_outbox_organization",
         DROP CONSTRAINT "ck_message_outbox_one_subject",
         ADD CONSTRAINT "ck_message_outbox_one_subject" CHECK (("registration_id" IS NULL) <> ("order_id" IS NULL)),
         ALTER COLUMN "organization_id" SET NOT NULL`,
      { transaction },
    );
    await queryInterface.removeColumn("message_outbox", "organizer_application_id", { transaction });
  });
};
