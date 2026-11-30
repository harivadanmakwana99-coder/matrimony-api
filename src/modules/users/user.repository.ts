import type { NewUser, Page, PageRequest, User, UserListFilter, UserPatch } from './user.types';

/**
 * Persistence contract for user accounts. Implementations: Firestore (now), Postgres (later).
 * Implementations must enforce uniqueness atomically and throw:
 *  - AppError.conflict(EMAIL_TAKEN) from `create`
 *  - AppError.conflict(MOBILE_TAKEN) from `markMobileVerified`
 */
export interface UserRepository {
  create(input: NewUser): Promise<User>;
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;
  /** True if another account has already verified this mobile number. */
  isMobileClaimed(mobile: string, exceptUserId?: string): Promise<boolean>;
  markEmailVerified(id: string, at: Date): Promise<void>;
  /** Atomically reserves the mobile number for this user and marks it verified. */
  markMobileVerified(id: string, mobile: string, at: Date): Promise<void>;
  updatePassword(id: string, passwordHash: string): Promise<void>;
  recordLogin(id: string, at: Date): Promise<void>;
  update(id: string, patch: UserPatch): Promise<User>;
  findManyByIds(ids: string[]): Promise<Map<string, User>>;
  /** Admin listing, newest first. */
  list(filter: UserListFilter, page: PageRequest): Promise<Page<User>>;
  /**
   * Irreversibly anonymize the account (GDPR-style deletion): wipe PII and
   * credentials, set status DELETED and release the email/mobile unique keys.
   */
  purge(id: string, at: Date): Promise<void>;
}
