import { DataTypes, Model, type CreationOptional, type InferAttributes, type InferCreationAttributes } from "sequelize";
import { sequelize } from "../db.js";
import type { ApplicationStatus, EventsRun, OrganizerType, SocialLinks, TypicalAttendance } from "../utils/organizer-application.js";

/** A request to become an organizer (table `organizer_application`). Approving it creates an organization. */
export class OrganizerApplication extends Model<InferAttributes<OrganizerApplication>, InferCreationAttributes<OrganizerApplication>> {
  declare id: CreationOptional<string>;
  /** The applicant's Cheche account. */
  declare user_id: string;
  declare mobile: string;
  declare full_name: string;
  declare email: string | null;
  declare organization_name: string;
  declare organizer_type: OrganizerType;
  declare description: string | null;
  declare social_links: SocialLinks;
  declare trade_license_number: string | null;
  declare tin: string | null;
  declare city: string;
  declare address: string | null;
  /** The contact person's role, e.g. Founder. */
  declare contact_role: CreationOptional<string | null>;
  declare events_run: EventsRun;
  declare typical_attendance: TypicalAttendance;
  declare experience: string | null;
  declare categories: string[];
  /** All three, or none. */
  declare bank_name: string | null;
  declare bank_account_name: string | null;
  declare bank_account_number: string | null;
  declare terms_version: string;
  declare terms_accepted_at: Date;
  declare status: CreationOptional<ApplicationStatus>;
  /** The reason, when rejected. */
  declare review_note: CreationOptional<string | null>;
  declare reviewed_by: CreationOptional<string | null>;
  declare reviewed_at: CreationOptional<Date | null>;
  /** Set when approved. */
  declare organization_id: CreationOptional<string | null>;
  declare created_at: CreationOptional<Date>;
  declare updated_at: CreationOptional<Date>;
}

export type OrganizerApplicationRow = InferAttributes<OrganizerApplication>;

OrganizerApplication.init(
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true, allowNull: false },
    user_id: { type: DataTypes.UUID, allowNull: false },
    mobile: { type: DataTypes.STRING(32), allowNull: false },
    full_name: { type: DataTypes.STRING(255), allowNull: false },
    email: { type: DataTypes.STRING(254), allowNull: true },
    organization_name: { type: DataTypes.STRING(255), allowNull: false },
    organizer_type: { type: DataTypes.STRING(20), allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    social_links: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    trade_license_number: { type: DataTypes.STRING(80), allowNull: true },
    tin: { type: DataTypes.STRING(40), allowNull: true },
    city: { type: DataTypes.STRING(120), allowNull: false },
    address: { type: DataTypes.STRING(255), allowNull: true },
    contact_role: { type: DataTypes.STRING(80), allowNull: true },
    events_run: { type: DataTypes.STRING(20), allowNull: false },
    typical_attendance: { type: DataTypes.STRING(20), allowNull: false },
    experience: { type: DataTypes.TEXT, allowNull: true },
    categories: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
    bank_name: { type: DataTypes.STRING(120), allowNull: true },
    bank_account_name: { type: DataTypes.STRING(150), allowNull: true },
    bank_account_number: { type: DataTypes.STRING(40), allowNull: true },
    terms_version: { type: DataTypes.STRING(20), allowNull: false },
    terms_accepted_at: { type: DataTypes.DATE, allowNull: false },
    status: { type: DataTypes.STRING(20), allowNull: false, defaultValue: "PENDING" },
    review_note: { type: DataTypes.TEXT, allowNull: true },
    reviewed_by: { type: DataTypes.UUID, allowNull: true },
    reviewed_at: { type: DataTypes.DATE, allowNull: true },
    organization_id: { type: DataTypes.UUID, allowNull: true },
    created_at: DataTypes.DATE,
    updated_at: DataTypes.DATE,
  },
  { sequelize, modelName: "OrganizerApplication", tableName: "organizer_application" },
);
