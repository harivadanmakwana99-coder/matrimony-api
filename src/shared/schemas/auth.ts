import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '../constants/enums';

/**
 * Validation messages are i18n keys (namespace `validation`), so the same
 * schema produces Gujarati or English messages on the client.
 */

export const emailSchema = z
  .string({ required_error: 'validation.required' })
  .trim()
  .toLowerCase()
  .min(1, 'validation.required')
  .max(254, 'validation.emailInvalid')
  .email('validation.emailInvalid');

/** E.164 format, e.g. +919876543210 */
export const mobileSchema = z
  .string({ required_error: 'validation.required' })
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, 'validation.mobileInvalid');

export const passwordSchema = z
  .string({ required_error: 'validation.required' })
  .min(1, 'validation.required')
  .min(8, 'validation.passwordMin')
  .max(128, 'validation.passwordMax')
  .regex(/[A-Za-z]/, 'validation.passwordLetter')
  .regex(/\d/, 'validation.passwordNumber');

export const fullNameSchema = z
  .string({ required_error: 'validation.required' })
  .trim()
  .min(1, 'validation.required')
  .min(2, 'validation.nameMin')
  .max(100, 'validation.nameMax')
  // letters (any script incl. Gujarati), combining marks, spaces, dot, apostrophe, hyphen
  .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, 'validation.nameInvalid');

export const languageSchema = z.enum(SUPPORTED_LANGUAGES);

const withPasswordConfirmation = <T extends z.ZodRawShape>(shape: T) =>
  z
    .object({ ...shape, password: passwordSchema, confirmPassword: z.string().min(1, 'validation.required') })
    .refine((v) => v.password === v.confirmPassword, {
      message: 'validation.passwordMismatch',
      path: ['confirmPassword'],
    });

export const registerSchema = withPasswordConfirmation({
  fullName: fullNameSchema,
  email: emailSchema,
  mobile: mobileSchema,
  preferredLanguage: languageSchema.default('gu'),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'validation.acceptTerms' }),
  }),
});
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // don't apply password policy on login — only presence/length
  password: z.string().min(1, 'validation.required').max(128, 'validation.passwordMax'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const forgotPasswordSchema = z.object({ email: emailSchema });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

export const tokenSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{32,128}$/, 'validation.tokenInvalid');

export const resetPasswordSchema = withPasswordConfirmation({ token: tokenSchema });
export type ResetPasswordInput = z.input<typeof resetPasswordSchema>;

export const changePasswordSchema = withPasswordConfirmation({
  currentPassword: z.string().min(1, 'validation.required').max(128),
});
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

export const verifyEmailSchema = z.object({ token: tokenSchema });
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const verifyMobileSchema = z.object({
  firebaseIdToken: z.string().min(20).max(4096),
});
export type VerifyMobileInput = z.infer<typeof verifyMobileSchema>;
