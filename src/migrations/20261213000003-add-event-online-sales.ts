import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Paper-only events: online_sales false closes new public checkout (409 online_sales_closed) while the public page
 * keeps its normal visibility rules. Staff orders and printed batches are unaffected. Existing events keep selling
 * online (default true).
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("event", "online_sales", { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true }, { transaction });
  });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.removeColumn("event", "online_sales", { transaction });
  });
};
