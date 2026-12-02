import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
  type NonAttribute,
} from "sequelize";
import { sequelize } from "../db.js";
import type { Person } from "./person.js";
import type { TicketType } from "./ticket-type.js";
import type { FormAnswer } from "../utils/registration-form.js";

/** Phase 7 step 3: HELD (a place held while its order is paid; no code yet) and RELEASED (the hold ended unpaid). */
export const REGISTRATION_STATUSES = ["CONFIRMED", "CANCELLED", "HELD", "RELEASED"] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

export const REGISTRATION_SOURCES = ["STAFF", "PUBLIC"] as const;
export type RegistrationSource = (typeof REGISTRATION_SOURCES)[number];

/**
 * One ticket: a place at one event (spec §8). One row per (organization, event, person) when the holder is known:
 * cancelling frees the place and registering the same person again reactivates the row (same code). Only CONFIRMED
 * rows consume capacity. `registered_by` is the staff member for STAFF entries and empty for PUBLIC ones.
 * Since Phase 7 an online or staff ticket belongs to an order (`order_id`) and keeps its price at checkout; a QUICK
 * ticket has no holder profile (`person_id` null). A printed ticket belongs to a batch instead (`batch_id`, no order,
 * no person): exactly one of the two is set (ck_registration_order_or_batch).
 */
export class Registration extends Model<InferAttributes<Registration>, InferCreationAttributes<Registration>> {
  declare id: CreationOptional<string>;
  declare organization_id: string;
  declare event_id: string;
  declare person_id: string | null;
  /** null for a printed ticket (it belongs to a batch instead). */
  declare order_id: string | null;
  /** The printed batch this ticket came from; null for a ticket of an order. */
  declare batch_id: CreationOptional<string | null>;
  declare ticket_type_id: string;
  declare status: RegistrationStatus;
  declare source: RegistrationSource;
  declare registered_by: string | null;
  declare registered_at: Date;
  declare cancelled_at: Date | null;
  /** Issued with the ticket; null while HELD (Phase 7 step 3) and for a RELEASED hold. */
  declare code: string | null;
  declare privacy_notice_version: string | null;
  declare privacy_notice_shown_at: Date | null;
  declare consent_purpose: string | null;
  declare consent_version: string | null;
  declare consented_at: Date | null;
  /** NUMERIC(12,2) as a string: the ticket's price at checkout. */
  declare price_amount: CreationOptional<string>;
  declare currency: string;
  /** Answers to the event's custom questions, with the wording then (2 December 2026); null when none. */
  declare form_answers: CreationOptional<FormAnswer[] | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
  declare created_by: string | null;
  declare updated_by: string | null;

  declare person?: NonAttribute<Person>;
  declare ticketType?: NonAttribute<TicketType>;
}

export type RegistrationRow = InferAttributes<Registration>;

Registration.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    organization_id: { type: DataTypes.UUID, allowNull: false },
    event_id: { type: DataTypes.UUID, allowNull: false },
    person_id: { type: DataTypes.UUID, allowNull: true },
    order_id: { type: DataTypes.UUID, allowNull: true },
    batch_id: { type: DataTypes.UUID, allowNull: true },
    ticket_type_id: { type: DataTypes.UUID, allowNull: false },
    status: { type: DataTypes.STRING(20), allowNull: false },
    source: { type: DataTypes.STRING(20), allowNull: false },
    registered_by: { type: DataTypes.UUID, allowNull: true },
    registered_at: { type: DataTypes.DATE, allowNull: false },
    cancelled_at: { type: DataTypes.DATE, allowNull: true },
    code: { type: DataTypes.STRING(8), allowNull: true },
    privacy_notice_version: { type: DataTypes.STRING(40), allowNull: true },
    privacy_notice_shown_at: { type: DataTypes.DATE, allowNull: true },
    consent_purpose: { type: DataTypes.STRING(80), allowNull: true },
    consent_version: { type: DataTypes.STRING(40), allowNull: true },
    consented_at: { type: DataTypes.DATE, allowNull: true },
    price_amount: { type: DataTypes.DECIMAL(12, 2), allowNull: false, defaultValue: "0.00" },
    currency: { type: DataTypes.STRING(3), allowNull: false },
    form_answers: { type: DataTypes.JSONB, allowNull: true },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
    created_by: { type: DataTypes.UUID, allowNull: true },
    updated_by: { type: DataTypes.UUID, allowNull: true },
  },
  { sequelize, modelName: "Registration", tableName: "registration" },
);
