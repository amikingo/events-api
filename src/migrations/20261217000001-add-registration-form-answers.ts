import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * A ticket holder's answers to the event's custom questions (2 December 2026), saved with the ticket in the same
 * transaction. Each answer keeps the question's wording and the chosen option's label as they were when the guest
 * answered, so editing the form later never changes an answer. Null when nothing was answered.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("registration", "form_answers", { type: DataTypes.JSONB, allowNull: true }, { transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn("registration", "form_answers", { transaction });
  });
};
