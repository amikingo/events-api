import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Attendee registration forms (2 December 2026): the event's own copy of its form (the built-in details and custom
 * questions, in order, each hidden, optional or required). Null for events saved before forms existed: they keep their
 * registration_mode and holder_fields behaviour. Saving a form also keeps those two columns in step with it.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("event", "registration_form", { type: DataTypes.JSONB, allowNull: true }, { transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn("event", "registration_form", { transaction });
  });
};
