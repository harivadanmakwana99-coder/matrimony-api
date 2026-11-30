import type { TokenAudience } from '@/lib/jwt';

export interface RefreshTokenRecord {
  tokenHash: string;
  userId: string;
  /** member app or admin app session — never interchangeable */
  audience: TokenAudience;
  /** All tokens descending from one login share a family; reuse revokes the family. */
  familyId: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByHash: string | null;
  userAgent: string | null;
  ip: string | null;
  createdAt: Date;
}

export type NewRefreshToken = Omit<RefreshTokenRecord, 'revokedAt' | 'replacedByHash' | 'createdAt'>;

export interface RefreshTokenRepository {
  create(token: NewRefreshToken): Promise<void>;
  findByHash(tokenHash: string): Promise<RefreshTokenRecord | null>;
  /**
   * Atomically revoke `oldHash` (only if still active) and insert `next`.
   * Returns false if the old token was already revoked (concurrent use).
   */
  rotate(oldHash: string, next: NewRefreshToken, now: Date): Promise<boolean>;
  revoke(tokenHash: string, now: Date): Promise<void>;
  revokeFamily(familyId: string, now: Date): Promise<void>;
  revokeAllForUser(userId: string, now: Date): Promise<void>;
}

export type VerificationTokenType = 'EMAIL_VERIFICATION' | 'PASSWORD_RESET';

export interface NewVerificationToken {
  tokenHash: string;
  userId: string;
  type: VerificationTokenType;
  expiresAt: Date;
}

export interface VerificationTokenRepository {
  create(token: NewVerificationToken): Promise<void>;
  /**
   * Atomically mark the token used. Returns the owning userId, or null if the
   * token is unknown, of a different type, expired or already used.
   */
  consume(tokenHash: string, type: VerificationTokenType, now: Date): Promise<string | null>;
  /** Invalidate outstanding tokens of a type (e.g. after a new one is issued). */
  invalidateAll(userId: string, type: VerificationTokenType, now: Date): Promise<void>;
}
