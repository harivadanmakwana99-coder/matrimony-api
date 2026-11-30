/**
 * Domain enums shared by api, web and admin.
 * Values are stable codes persisted in the database — never rename an existing value.
 * Human-readable labels come from i18n: `enums.<EnumName>.<VALUE>`
 * (e.g. `enums.Religion.HINDU`).
 */

export const SUPPORTED_LANGUAGES = ['gu', 'en'] as const;
export type Language = (typeof SUPPORTED_LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'gu';

export const ROLES = ['USER', 'MODERATOR', 'ADMIN', 'SUPER_ADMIN'] as const;
export type Role = (typeof ROLES)[number];
/** Roles allowed into the admin panel. */
export const STAFF_ROLES = ['MODERATOR', 'ADMIN', 'SUPER_ADMIN'] as const satisfies readonly Role[];

export const ACCOUNT_STATUSES = ['ACTIVE', 'DEACTIVATED', 'SUSPENDED', 'DELETED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const GENDERS = ['MALE', 'FEMALE'] as const;
export type Gender = (typeof GENDERS)[number];

export const MARITAL_STATUSES = ['NEVER_MARRIED', 'DIVORCED', 'WIDOWED', 'AWAITING_DIVORCE', 'ANNULLED'] as const;
export type MaritalStatus = (typeof MARITAL_STATUSES)[number];

export const PROFILE_CREATED_BY = ['SELF', 'PARENT', 'SIBLING', 'RELATIVE', 'FRIEND'] as const;
export type ProfileCreatedBy = (typeof PROFILE_CREATED_BY)[number];

export const EDUCATION_LEVELS = [
  'BELOW_SSC',
  'SSC',
  'HSC',
  'DIPLOMA',
  'BACHELORS',
  'MASTERS',
  'DOCTORATE',
  'PROFESSIONAL', // CA, CS, CFA, etc.
  'OTHER',
] as const;
export type EducationLevel = (typeof EDUCATION_LEVELS)[number];

export const PROFESSIONS = [
  'PRIVATE_JOB',
  'GOVERNMENT_JOB',
  'BUSINESS',
  'SELF_EMPLOYED',
  'DOCTOR',
  'ENGINEER',
  'CHARTERED_ACCOUNTANT',
  'LAWYER',
  'TEACHER',
  'DEFENCE',
  'FARMING',
  'STUDENT',
  'NOT_WORKING',
  'OTHER',
] as const;
export type Profession = (typeof PROFESSIONS)[number];

export const INCOME_RANGES = [
  'NOT_DISCLOSED',
  'INR_0_3L',
  'INR_3_5L',
  'INR_5_10L',
  'INR_10_20L',
  'INR_20_50L',
  'INR_50L_PLUS',
] as const;
export type IncomeRange = (typeof INCOME_RANGES)[number];

export const RELIGIONS = ['HINDU', 'JAIN', 'MUSLIM', 'CHRISTIAN', 'SIKH', 'BUDDHIST', 'PARSI', 'NO_RELIGION', 'OTHER'] as const;
export type Religion = (typeof RELIGIONS)[number];

export const LANGUAGES_SPOKEN = [
  'GUJARATI',
  'HINDI',
  'ENGLISH',
  'KUTCHI',
  'MARATHI',
  'MARWARI',
  'SINDHI',
  'PUNJABI',
  'URDU',
  'OTHER',
] as const;
export type SpokenLanguage = (typeof LANGUAGES_SPOKEN)[number];

/** Samaj sub-group (ગોળ). Labels: enums.Gol.<VALUE> */
export const GOLS = ['GOL_27', 'GOL_42', 'GOL_100', 'GOL_282', 'PATANWADA_500'] as const;
export type Gol = (typeof GOLS)[number];

/** What a viewer WITHOUT approved access sees of a member's photos (admin setting). */
export const PHOTOS_BEFORE_APPROVAL = ['PRIMARY_ONLY', 'NONE'] as const;
export type PhotosBeforeApproval = (typeof PHOTOS_BEFORE_APPROVAL)[number];

export const FAMILY_TYPES = ['NUCLEAR', 'JOINT', 'OTHER'] as const;
export type FamilyType = (typeof FAMILY_TYPES)[number];

export const ACCESS_REQUEST_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'REVOKED'] as const;
export type AccessRequestStatus = (typeof ACCESS_REQUEST_STATUSES)[number];

export const PROFILE_VISIBILITY = ['ALL_MEMBERS', 'HIDDEN'] as const;
export type ProfileVisibility = (typeof PROFILE_VISIBILITY)[number];

export const PHOTO_VISIBILITY = ['ALL_MEMBERS', 'APPROVED_ONLY', 'HIDDEN'] as const;
export type PhotoVisibility = (typeof PHOTO_VISIBILITY)[number];

export const CONTACT_VISIBILITY = ['HIDDEN', 'APPROVED_ONLY'] as const;
export type ContactVisibility = (typeof CONTACT_VISIBILITY)[number];

export const MODERATION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ModerationStatus = (typeof MODERATION_STATUSES)[number];

export const NOTIFICATION_TYPES = [
  'ACCESS_REQUEST_RECEIVED',
  'ACCESS_REQUEST_APPROVED',
  'ACCESS_REQUEST_REJECTED',
  'ACCESS_REQUEST_CANCELLED',
  'ACCESS_REVOKED',
  'PROFILE_VERIFIED',
  'PHOTO_REJECTED',
  'BIODATA_REJECTED',
  'ACCOUNT_SUSPENDED',
  'ACCOUNT_REINSTATED',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const REPORT_REASONS = ['FAKE_PROFILE', 'INAPPROPRIATE_CONTENT', 'HARASSMENT', 'ALREADY_MARRIED', 'SCAM', 'OTHER'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED', 'DISMISSED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const PROFILE_SORTS = ['newest', 'ageAsc', 'ageDesc'] as const;
export type ProfileSort = (typeof PROFILE_SORTS)[number];

export const PROFILE_STEPS = ['basic', 'career', 'personal', 'preferences', 'media'] as const;
export type ProfileStep = (typeof PROFILE_STEPS)[number];

export const CONTENT_SLUGS = ['about', 'terms', 'privacy', 'contact', 'safety'] as const;
export type ContentSlug = (typeof CONTENT_SLUGS)[number];
