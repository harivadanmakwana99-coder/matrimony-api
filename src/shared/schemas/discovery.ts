import { z } from 'zod';
import {
  ACCESS_REQUEST_STATUSES,
  EDUCATION_LEVELS,
  GOLS,
  LANGUAGES_SPOKEN,
  MARITAL_STATUSES,
  PROFESSIONS,
  PROFILE_SORTS,
  RELIGIONS,
  REPORT_REASONS,
} from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { optionalText, paginationSchema } from './common';

const optNum = (min: number, max: number) => z.coerce.number().int().min(min).max(max).optional();
const optStr = z
  .string()
  .trim()
  .max(80)
  .optional()
  .transform((v) => (v ? v : undefined));

/**
 * GET /profiles query. Gender is not a filter: members always see profiles of
 * the opposite gender (server-enforced).
 */
export const searchProfilesSchema = paginationSchema.extend({
  ageMin: optNum(18, LIMITS.maxAge),
  ageMax: optNum(18, LIMITS.maxAge),
  heightMin: optNum(LIMITS.heightCm.min, LIMITS.heightCm.max),
  heightMax: optNum(LIMITS.heightCm.min, LIMITS.heightCm.max),
  city: optStr,
  state: optStr,
  education: z.enum(EDUCATION_LEVELS).optional(),
  profession: z.enum(PROFESSIONS).optional(),
  maritalStatus: z.enum(MARITAL_STATUSES).optional(),
  motherTongue: z.enum(LANGUAGES_SPOKEN).optional(),
  religion: z.enum(RELIGIONS).optional(),
  gol: z.enum(GOLS).optional(),
  community: optStr,
  sort: z.enum(PROFILE_SORTS).default('newest'),
});
export type SearchProfilesInput = z.input<typeof searchProfilesSchema>;
export type SearchProfilesQuery = z.output<typeof searchProfilesSchema>;

// ---------------------------------------------------------------- access requests
export const createAccessRequestSchema = z.object({
  ownerId: z.string().min(1).max(128),
  message: optionalText(LIMITS.requestMessage.max),
});
export type CreateAccessRequestInput = z.input<typeof createAccessRequestSchema>;

export const listAccessRequestsSchema = paginationSchema.extend({
  status: z.enum(ACCESS_REQUEST_STATUSES).optional(),
});
export type ListAccessRequestsInput = z.input<typeof listAccessRequestsSchema>;

// ---------------------------------------------------------------- notifications
export const listNotificationsSchema = paginationSchema.extend({
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type ListNotificationsInput = z.input<typeof listNotificationsSchema>;

// ---------------------------------------------------------------- reports
export const createReportSchema = z.object({
  reportedUserId: z.string().min(1).max(128),
  reason: z.enum(REPORT_REASONS, { errorMap: () => ({ message: 'validation.required' }) }),
  details: optionalText(1000),
});
export type CreateReportInput = z.input<typeof createReportSchema>;
