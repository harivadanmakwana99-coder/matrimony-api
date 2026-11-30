import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  CONTENT_SLUGS,
  GENDERS,
  MODERATION_STATUSES,
  PHOTOS_BEFORE_APPROVAL,
  REPORT_STATUSES,
  ROLES,
  SUPPORTED_LANGUAGES,
} from '../constants/enums';
import { optionalText, paginationSchema } from './common';

export const adminListUsersSchema = paginationSchema.extend({
  /** exact email match */
  email: z.string().trim().toLowerCase().max(254).optional().transform((v) => v || undefined),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  gender: z.enum(GENDERS).optional(),
  verified: z.enum(['true', 'false']).optional().transform((v) => (v === undefined ? undefined : v === 'true')),
});
export type AdminListUsersInput = z.input<typeof adminListUsersSchema>;

export const adminSetStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED']),
  reason: optionalText(500),
});
export type AdminSetStatusInput = z.input<typeof adminSetStatusSchema>;

export const adminVerifyProfileSchema = z.object({ verified: z.boolean() });
export type AdminVerifyProfileInput = z.infer<typeof adminVerifyProfileSchema>;

export const adminSetRolesSchema = z.object({
  roles: z.array(z.enum(ROLES)).min(1).max(ROLES.length),
});
export type AdminSetRolesInput = z.infer<typeof adminSetRolesSchema>;

export const adminListModerationSchema = paginationSchema.extend({
  status: z.enum(MODERATION_STATUSES).default('PENDING'),
});
export type AdminListModerationInput = z.input<typeof adminListModerationSchema>;

export const adminModerateSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED']),
  reason: optionalText(500),
});
export type AdminModerateInput = z.input<typeof adminModerateSchema>;

export const adminListReportsSchema = paginationSchema.extend({
  status: z.enum(REPORT_STATUSES).default('OPEN'),
});
export type AdminListReportsInput = z.input<typeof adminListReportsSchema>;

export const adminResolveReportSchema = z.object({
  status: z.enum(['RESOLVED', 'DISMISSED']),
  resolutionNote: optionalText(1000),
});
export type AdminResolveReportInput = z.input<typeof adminResolveReportSchema>;

export const accessRequestSettingsSchema = z.object({
  cooldownDaysAfterRejection: z.coerce.number().int().min(0).max(365),
  cooldownDaysAfterRevoke: z.coerce.number().int().min(0).max(365),
  maxAttemptsPerTarget: z.coerce.number().int().min(1).max(50),
  dailySendLimit: z.coerce.number().int().min(1).max(500),
  photosBeforeApproval: z.enum(PHOTOS_BEFORE_APPROVAL),
});
export type AccessRequestSettings = z.infer<typeof accessRequestSettingsSchema>;

const localized = (max: number) => z.object({ gu: z.string().trim().max(max), en: z.string().trim().max(max) });

export const contentPageSchema = z.object({
  title: localized(200),
  /** Plain text / light Markdown (rendered as text, never as HTML). */
  body: localized(50_000),
});
export type ContentPageInput = z.infer<typeof contentPageSchema>;
export const contentSlugSchema = z.object({ slug: z.enum(CONTENT_SLUGS) });

/** Flat map of dotted i18n keys → override text, e.g. { "landing.heroTitle": "..." }. */
export const translationOverridesSchema = z.object({
  overrides: z
    .record(
      z.string().regex(/^[A-Za-z0-9_.]{1,200}$/, 'validation.keyInvalid'),
      z.string().max(5000),
    )
    .refine((o) => Object.keys(o).length <= 2000, 'validation.tooMany'),
});
export type TranslationOverridesInput = z.infer<typeof translationOverridesSchema>;
export const localeParamSchema = z.object({ locale: z.enum(SUPPORTED_LANGUAGES) });

export const adminAuditQuerySchema = paginationSchema.extend({
  userId: z.string().max(128).optional(),
});
