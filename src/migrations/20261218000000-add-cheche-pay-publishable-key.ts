import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * The organizer's Cheche Pay publishable key (pk_test_… / pk_live_…), which the mobile app's payment sheet needs. It is
 * public by design, so it is stored in plain text; null means buyers pay on the hosted checkout page.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.addColumn("organization_cheche_pay_credential", "publishable_key", { type: DataTypes.STRING(250), allowNull: true });
};

export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.removeColumn("organization_cheche_pay_credential", "publishable_key");
};
