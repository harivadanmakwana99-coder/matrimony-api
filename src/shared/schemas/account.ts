import { z } from 'zod';
import { CONTACT_VISIBILITY, PHOTO_VISIBILITY, PROFILE_VISIBILITY } from '../constants/enums';
import { languageSchema } from './auth';

export const privacySettingsSchema = z.object({
  profileVisibility: z.enum(PROFILE_VISIBILITY),
  photoVisibility: z.enum(PHOTO_VISIBILITY),
  /** Contact details are only ever shown to members you approved — and only if you opt in. */
  mobileVisibility: z.enum(CONTACT_VISIBILITY),
  emailVisibility: z.enum(CONTACT_VISIBILITY),
  allowAccessRequests: z.boolean(),
  emailNotifications: z.boolean(),
});
export type PrivacySettingsInput = z.infer<typeof privacySettingsSchema>;

export const updateAccountSchema = z.object({
  preferredLanguage: languageSchema,
});
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

/** Re-authentication for destructive actions. */
export const confirmPasswordSchema = z.object({
  password: z.string().min(1, 'validation.required').max(128),
});
export type ConfirmPasswordInput = z.infer<typeof confirmPasswordSchema>;
