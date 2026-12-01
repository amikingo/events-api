import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Organizer onboarding: a person with a Cheche account asks to become an organizer, and platform staff approve or
 * reject. It exists before any organization, so it is not tenant-owned; approving it creates the organization.
 * - one waiting application per person, enforced by a partial unique index even if two submissions race;
 * - a decision always records when it was made, an approval its organization, and a rejection its reason.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    const text = (length: number, allowNull = true) => ({ type: DataTypes.STRING(length), allowNull });
    await queryInterface.createTable(
      "organizer_application",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        user_id: { type: DataTypes.UUID, allowNull: false },
        mobile: text(32, false),
        full_name: text(255, false),
        email: text(254),
        organization_name: text(255, false),
        organizer_type: text(20, false),
        description: { type: DataTypes.TEXT, allowNull: true },
        social_links: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
        trade_license_number: text(80),
        tin: text(40),
        city: text(120, false),
        address: text(255),
        events_run: text(20, false),
        typical_attendance: text(20, false),
        experience: { type: DataTypes.TEXT, allowNull: true },
        categories: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
        bank_name: text(120),
        bank_account_name: text(150),
        bank_account_number: text(40),
        terms_version: text(20, false),
        terms_accepted_at: { type: DataTypes.DATE, allowNull: false },
        status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "PENDING" },
        review_note: { type: DataTypes.TEXT, allowNull: true },
        reviewed_by: { type: DataTypes.UUID, allowNull: true },
        reviewed_at: { type: DataTypes.DATE, allowNull: true },
        organization_id: {
          type: DataTypes.UUID,
          allowNull: true,
          references: { model: "organization", key: "id" },
          onUpdate: "CASCADE",
          onDelete: "RESTRICT",
        },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
        updated_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "organizer_application"
         ADD CONSTRAINT "ck_organizer_application_type" CHECK ("organizer_type" IN ('INDIVIDUAL', 'EVENT_COMPANY', 'NGO', 'UNIVERSITY_CLUB', 'OTHER')),
         ADD CONSTRAINT "ck_organizer_application_events_run" CHECK ("events_run" IN ('NONE', 'FROM_1_TO_5', 'FROM_6_TO_20', 'OVER_20')),
         ADD CONSTRAINT "ck_organizer_application_attendance" CHECK ("typical_attendance" IN ('UNDER_100', 'FROM_100_TO_500', 'FROM_500_TO_2000', 'OVER_2000')),
         ADD CONSTRAINT "ck_organizer_application_status" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED')),
         ADD CONSTRAINT "ck_organizer_application_bank" CHECK (num_nonnulls("bank_name", "bank_account_name", "bank_account_number") IN (0, 3)),
         ADD CONSTRAINT "ck_organizer_application_reviewed" CHECK (("status" = 'PENDING') = ("reviewed_at" IS NULL)),
         ADD CONSTRAINT "ck_organizer_application_organization" CHECK (("status" = 'APPROVED') = ("organization_id" IS NOT NULL)),
         ADD CONSTRAINT "ck_organizer_application_reason" CHECK ("status" <> 'REJECTED' OR "review_note" IS NOT NULL)`,
      { transaction },
    );
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "uq_organizer_application_pending_user" ON "organizer_application" ("user_id") WHERE "status" = 'PENDING'`,
      { transaction },
    );
    await queryInterface.addIndex("organizer_application", ["user_id", "created_at"], { name: "idx_organizer_application_user", transaction });
    await queryInterface.addIndex("organizer_application", ["status", "created_at"], { name: "idx_organizer_application_status", transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("organizer_application", { transaction });
  });
};
