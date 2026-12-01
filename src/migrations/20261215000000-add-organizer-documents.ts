import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Organizer applications: the contact person's role, and a business licence file. The file is private, so its bytes
 * are kept in the database, never in the uploads folder (which is served to everyone).
 * - a person has at most one uploaded file not yet attached to an application; uploading again replaces it;
 * - an application has at most one file.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("organizer_application", "contact_role", { type: DataTypes.STRING(80), allowNull: true }, { transaction });
    await queryInterface.createTable(
      "organizer_document",
      {
        id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: queryInterface.sequelize.fn("gen_random_uuid") },
        user_id: { type: DataTypes.UUID, allowNull: false },
        application_id: {
          type: DataTypes.UUID,
          allowNull: true,
          references: { model: "organizer_application", key: "id" },
          onUpdate: "CASCADE",
          onDelete: "CASCADE",
        },
        file_name: { type: DataTypes.STRING(255), allowNull: false },
        content_type: { type: DataTypes.STRING(40), allowNull: false },
        size_bytes: { type: DataTypes.INTEGER, allowNull: false },
        content: { type: DataTypes.BLOB, allowNull: false },
        created_at: { type: DataTypes.DATE, allowNull: false, defaultValue: queryInterface.sequelize.fn("now") },
      },
      { transaction },
    );
    await queryInterface.sequelize.query(
      `ALTER TABLE "organizer_document"
         ADD CONSTRAINT "ck_organizer_document_type" CHECK ("content_type" IN ('application/pdf', 'image/jpeg', 'image/png')),
         ADD CONSTRAINT "ck_organizer_document_size" CHECK ("size_bytes" BETWEEN 1 AND 5242880);
       CREATE UNIQUE INDEX "uq_organizer_document_unattached_user" ON "organizer_document" ("user_id") WHERE "application_id" IS NULL;
       CREATE UNIQUE INDEX "uq_organizer_document_application" ON "organizer_document" ("application_id") WHERE "application_id" IS NOT NULL;`,
      { transaction },
    );
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.dropTable("organizer_document", { transaction });
    await queryInterface.removeColumn("organizer_application", "contact_role", { transaction });
  });
};
