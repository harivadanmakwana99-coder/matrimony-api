import { z } from 'zod';
import {
  EDUCATION_LEVELS,
  FAMILY_TYPES,
  GENDERS,
  GOLS,
  INCOME_RANGES,
  LANGUAGES_SPOKEN,
  MARITAL_STATUSES,
  PROFESSIONS,
  PROFILE_CREATED_BY,
  RELIGIONS,
} from '../constants/enums';
import { LIMITS } from '../constants/limits';
import { fullNameSchema } from './auth';
import { enumOf, optionalText, requiredText } from './common';

/** Age in whole years on `today` for an ISO date (YYYY-MM-DD). */
export function ageFromDob(dob: string, today: Date = new Date()): number {
  const [y, m, d] = dob.split('-').map(Number) as [number, number, number];
  let age = today.getUTCFullYear() - y;
  const beforeBirthday = today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

const isoDate = z
  .string({ required_error: 'validation.required' })
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'validation.dateInvalid')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'validation.dateInvalid');

const heightCm = z.coerce
  .number({ invalid_type_error: 'validation.required' })
  .int()
  .min(LIMITS.heightCm.min, 'validation.heightRange')
  .max(LIMITS.heightCm.max, 'validation.heightRange');

// ---------------------------------------------------------------- Step 1: basic
export const basicInfoSchema = z
  .object({
    fullName: fullNameSchema,
    /** Shown on public cards. Defaults to the first name. */
    displayName: optionalText(40),
    gender: enumOf(GENDERS),
    dateOfBirth: isoDate,
    heightCm,
    maritalStatus: enumOf(MARITAL_STATUSES),
    city: requiredText(80),
    state: requiredText(80),
    country: requiredText(80),
    profileCreatedBy: enumOf(PROFILE_CREATED_BY),
  })
  .superRefine((v, ctx) => {
    if (!v.gender || !/^\d{4}-\d{2}-\d{2}$/.test(v.dateOfBirth)) return;
    const age = ageFromDob(v.dateOfBirth);
    if (age < LIMITS.minAge[v.gender]) {
      ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: `validation.minAge${v.gender === 'MALE' ? 'Male' : 'Female'}` });
    } else if (age > LIMITS.maxAge) {
      ctx.addIssue({ code: 'custom', path: ['dateOfBirth'], message: 'validation.dateInvalid' });
    }
  });
export type BasicInfoInput = z.input<typeof basicInfoSchema>;

// ---------------------------------------------------------------- Step 2: education & career
export const careerSchema = z.object({
  highestEducation: enumOf(EDUCATION_LEVELS),
  educationDetails: optionalText(LIMITS.shortText.max),
  college: optionalText(LIMITS.shortText.max),
  profession: enumOf(PROFESSIONS),
  jobTitle: optionalText(LIMITS.shortText.max),
  company: optionalText(LIMITS.shortText.max),
  annualIncome: enumOf(INCOME_RANGES),
  workLocation: optionalText(LIMITS.shortText.max),
});
export type CareerInput = z.input<typeof careerSchema>;

// ---------------------------------------------------------------- Step 3: personal & family
export const personalSchema = z.object({
  religion: enumOf(RELIGIONS),
  gol: enumOf(GOLS),
  community: optionalText(80),
  motherTongue: enumOf(LANGUAGES_SPOKEN),
  languagesKnown: z.array(z.enum(LANGUAGES_SPOKEN)).max(LANGUAGES_SPOKEN.length).default([]),
  familyType: enumOf(FAMILY_TYPES),
  fatherOccupation: optionalText(LIMITS.shortText.max),
  motherOccupation: optionalText(LIMITS.shortText.max),
  siblings: optionalText(LIMITS.shortText.max),
  nativePlace: optionalText(80),
  familyDetails: optionalText(LIMITS.longText.max),
  aboutMe: z
    .string({ required_error: 'validation.required' })
    .trim()
    .min(30, 'validation.aboutMeMin')
    .max(LIMITS.aboutMe.max, 'validation.tooLong'),
});
export type PersonalInput = z.input<typeof personalSchema>;

// ---------------------------------------------------------------- Step 4: partner preferences & goals
const ageBound = z.coerce.number().int().min(18, 'validation.ageRange').max(LIMITS.maxAge, 'validation.ageRange');

export const preferencesSchema = z
  .object({
    ageMin: ageBound,
    ageMax: ageBound,
    heightMinCm: heightCm.nullish(),
    heightMaxCm: heightCm.nullish(),
    educations: z.array(z.enum(EDUCATION_LEVELS)).max(EDUCATION_LEVELS.length).default([]),
    professions: z.array(z.enum(PROFESSIONS)).max(PROFESSIONS.length).default([]),
    maritalStatuses: z.array(z.enum(MARITAL_STATUSES)).max(MARITAL_STATUSES.length).default([]),
    religions: z.array(z.enum(RELIGIONS)).max(RELIGIONS.length).default([]),
    locations: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
    partnerExpectations: optionalText(LIMITS.longText.max),
    lifeGoals: optionalText(LIMITS.longText.max),
    marriageExpectations: optionalText(LIMITS.longText.max),
    additionalPreferences: optionalText(LIMITS.longText.max),
  })
  .refine((v) => v.ageMin <= v.ageMax, { path: ['ageMax'], message: 'validation.rangeInvalid' })
  .refine((v) => v.heightMinCm == null || v.heightMaxCm == null || v.heightMinCm <= v.heightMaxCm, {
    path: ['heightMaxCm'],
    message: 'validation.rangeInvalid',
  });
export type PreferencesInput = z.input<typeof preferencesSchema>;

// ---------------------------------------------------------------- media
export const updatePhotoSchema = z.object({
  isPrimary: z.literal(true).optional(),
  sortOrder: z.coerce.number().int().min(0).max(100).optional(),
});
export type UpdatePhotoInput = z.infer<typeof updatePhotoSchema>;

export const signedUrlQuerySchema = z.object({
  disposition: z.enum(['inline', 'attachment']).default('inline'),
});
