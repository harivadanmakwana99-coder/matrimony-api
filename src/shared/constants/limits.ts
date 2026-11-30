export const LIMITS = {
  /** Legal minimum marriage age in India (Prohibition of Child Marriage Act). */
  minAge: { MALE: 21, FEMALE: 18 },
  maxAge: 80,
  heightCm: { min: 120, max: 230 },
  photos: { maxCount: 3, maxBytes: 5 * 1024 * 1024, mimeTypes: ['image/jpeg', 'image/png', 'image/webp'] },
  biodata: { maxBytes: 10 * 1024 * 1024, mimeTypes: ['application/pdf'] },
  aboutMe: { max: 2000 },
  longText: { max: 2000 },
  shortText: { max: 120 },
  requestMessage: { max: 500 },
  pageSize: { default: 12, max: 50 },
  /** Signed URL lifetimes (seconds). */
  signedUrl: { photo: 60 * 60, biodata: 5 * 60 },
} as const;

/** Defaults for admin-configurable access request rules (`appSettings/accessRequests`). */
export const DEFAULT_ACCESS_REQUEST_SETTINGS = {
  cooldownDaysAfterRejection: 30,
  cooldownDaysAfterRevoke: 30,
  maxAttemptsPerTarget: 3,
  dailySendLimit: 20,
  /** Before approval: only the main photo. Switch to 'NONE' to hide all photos until approval. */
  photosBeforeApproval: 'PRIMARY_ONLY',
} as const;
