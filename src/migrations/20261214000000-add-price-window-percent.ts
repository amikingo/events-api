import { DataTypes, type QueryInterface } from "sequelize";
import type { MigrationFn } from "umzug";

/**
 * Price windows as a percentage of the regular price (decided 1 December 2026). A window now has either an exact
 * `price` (as before) or a `percent` (−100 to +500, one decimal): its price is the ticket type's regular price at the
 * moment of each new order × (100 + percent)%, rounded to the nearest whole birr, so it follows later changes of the
 * regular price. Orders keep the prices they were made at. Existing windows keep their exact prices.
 */
export const up: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.addColumn("ticket_type_price_window", "percent", { type: DataTypes.DECIMAL(5, 1), allowNull: true }, { transaction });
    await queryInterface.changeColumn("ticket_type_price_window", "price", { type: DataTypes.DECIMAL(12, 2), allowNull: true }, { transaction });
    await queryInterface.sequelize.query(
      `ALTER TABLE "ticket_type_price_window"
         ADD CONSTRAINT "ck_ticket_type_price_window_percent" CHECK ("percent" IS NULL OR ("percent" >= -100 AND "percent" <= 500)),
         ADD CONSTRAINT "ck_ticket_type_price_window_price_or_percent" CHECK (("price" IS NULL) <> ("percent" IS NULL))`,
      { transaction },
    );
  });
};

/** Down: only while every window still has an exact price (a percentage window has nothing to fall back to). */
export const down: MigrationFn<QueryInterface> = async ({ context: queryInterface }) => {
  await queryInterface.sequelize.transaction(async (transaction) => {
    await queryInterface.sequelize.query(
      `ALTER TABLE "ticket_type_price_window"
         DROP CONSTRAINT "ck_ticket_type_price_window_price_or_percent",
         DROP CONSTRAINT "ck_ticket_type_price_window_percent"`,
      { transaction },
    );
    await queryInterface.changeColumn("ticket_type_price_window", "price", { type: DataTypes.DECIMAL(12, 2), allowNull: false }, { transaction });
    await queryInterface.removeColumn("ticket_type_price_window", "percent", { transaction });
  });
};
