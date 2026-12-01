/** The fixed answers of an organizer application: the same lists the validator, the model and the database check. */
export const ORGANIZER_TYPES = ["INDIVIDUAL", "EVENT_COMPANY", "NGO", "UNIVERSITY_CLUB", "OTHER"] as const;
export const EVENTS_RUN = ["NONE", "FROM_1_TO_5", "FROM_6_TO_20", "OVER_20"] as const;
export const TYPICAL_ATTENDANCE = ["UNDER_100", "FROM_100_TO_500", "FROM_500_TO_2000", "OVER_2000"] as const;
export const APPLICATION_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export const SOCIAL_LINKS = ["website", "facebook", "instagram", "telegram", "tiktok"] as const;

/** The business licence: at most 5 MB, the limit the web server in front of the API allows too. */
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;

export type OrganizerType = (typeof ORGANIZER_TYPES)[number];
export type EventsRun = (typeof EVENTS_RUN)[number];
export type TypicalAttendance = (typeof TYPICAL_ATTENDANCE)[number];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export type SocialLinks = Partial<Record<(typeof SOCIAL_LINKS)[number], string>>;
