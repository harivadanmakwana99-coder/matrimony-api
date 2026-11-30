import { ERROR_CODES, type Language } from '@/shared';
import { AppError } from '@/lib/errors';
import { newId, randomToken, sha256 } from '@/lib/crypto';
import type { AccessTokenService, TokenAudience } from '@/lib/jwt';
import type { PasswordHasher } from '@/lib/password';
import type { Logger } from '@/lib/logger';
import type { AuditAction, AuditRepository } from '@/modules/audit/audit.repository';
import type { UserRepository } from '@/modules/users/user.repository';
import { isStaff, type User } from '@/modules/users/user.types';
import type { PhoneVerifier } from '@/infrastructure/phone/phoneVerifier';
import type { AuthEmails } from '@/infrastructure/mail/authEmails';
import type { RefreshTokenRepository, VerificationTokenRepository } from './auth.repositories';

export interface RequestContext {
  ip: string | null;
  userAgent: string | null;
}

export interface AuthResult {
  user: User;
  accessToken: string;
  accessTokenExpiresAt: Date;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
}

export type AuthEmailSender = Pick<AuthEmails, 'sendVerifyEmail' | 'sendResetPassword' | 'sendPasswordChanged'>;

export interface AuthServiceDeps {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  verificationTokens: VerificationTokenRepository;
  audit: AuditRepository;
  hasher: PasswordHasher;
  accessTokens: AccessTokenService;
  phoneVerifier: PhoneVerifier;
  emails: AuthEmailSender;
  logger: Logger;
  config: {
    refreshTokenTtlDays: number;
    emailVerificationTtlHours: number;
    passwordResetTtlMinutes: number;
  };
  now?: () => Date;
  /** Called after changes that affect profile visibility (e.g. verification). */
  onAccountChanged?: (userId: string) => Promise<void>;
}

export interface RegisterParams {
  fullName: string;
  email: string;
  mobile: string;
  password: string;
  preferredLanguage: Language;
}

export class AuthService {
  private readonly now: () => Date;

  constructor(private readonly d: AuthServiceDeps) {
    this.now = d.now ?? (() => new Date());
  }

  // ---------------------------------------------------------------- register / login

  async register(input: RegisterParams, ctx: RequestContext): Promise<AuthResult> {
    // Mobile uniqueness is enforced on *verification* (prevents number squatting),
    // but reject early if someone has already verified this number.
    if (await this.d.users.isMobileClaimed(input.mobile)) {
      throw AppError.conflict(ERROR_CODES.MOBILE_TAKEN);
    }

    const user = await this.d.users.create({
      fullName: input.fullName,
      email: input.email,
      mobile: input.mobile,
      passwordHash: await this.d.hasher.hash(input.password),
      preferredLanguage: input.preferredLanguage,
    });

    await this.audit('AUTH_REGISTER', user.id, ctx);
    await this.issueEmailVerification(user);
    return this.startSession(user, ctx);
  }

  async login(email: string, password: string, ctx: RequestContext, audience: TokenAudience = 'member'): Promise<AuthResult> {
    const user = await this.d.users.findByEmail(email);
    if (!user) {
      await this.d.hasher.dummyVerify(password);
      throw AppError.unauthorized(ERROR_CODES.INVALID_CREDENTIALS);
    }

    const ok = await this.d.hasher.verify(user.passwordHash, password);
    if (!ok) {
      await this.audit('AUTH_LOGIN_FAILED', user.id, ctx);
      throw AppError.unauthorized(ERROR_CODES.INVALID_CREDENTIALS);
    }
    // DEACTIVATED users may still log in (to reactivate in Phase 2); others may not.
    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw AppError.forbidden(ERROR_CODES.ACCOUNT_INACTIVE);
    }

    if (audience === 'admin' && !isStaff(user)) {
      await this.audit('AUTH_LOGIN_FAILED', user.id, ctx, { reason: 'not_staff' });
      throw AppError.forbidden(ERROR_CODES.NOT_STAFF);
    }

    await this.d.users.recordLogin(user.id, this.now());
    await this.audit(audience === 'admin' ? 'ADMIN_LOGIN' : 'AUTH_LOGIN', user.id, ctx);
    return this.startSession(user, ctx, audience);
  }

  // ---------------------------------------------------------------- sessions

  async refresh(rawToken: string, ctx: RequestContext, audience: TokenAudience = 'member'): Promise<AuthResult> {
    const now = this.now();
    const record = await this.d.refreshTokens.findByHash(sha256(rawToken));
    if (!record || record.audience !== audience) throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);

    if (record.revokedAt) {
      // A rotated token presented again shortly after rotation is most likely a
      // benign race (two tabs). Outside that grace window it signals theft:
      // revoke the whole family so the attacker's copy dies too.
      const graceMs = 30_000;
      const benign = record.replacedByHash && now.getTime() - record.revokedAt.getTime() < graceMs;
      if (!benign) {
        await this.d.refreshTokens.revokeFamily(record.familyId, now);
        await this.audit('AUTH_REFRESH_REUSE_DETECTED', record.userId, ctx, { familyId: record.familyId });
      }
      throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);
    }
    if (record.expiresAt <= now) throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);

    const user = await this.d.users.findById(record.userId);
    if (!user || user.status === 'SUSPENDED' || user.status === 'DELETED' || (audience === 'admin' && !isStaff(user))) {
      await this.d.refreshTokens.revokeFamily(record.familyId, now);
      throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);
    }

    const next = this.newRefreshToken(user.id, record.familyId, ctx, audience);
    const rotated = await this.d.refreshTokens.rotate(record.tokenHash, next.record, now);
    if (!rotated) throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);

    return this.buildResult(user, next.raw, next.record.expiresAt, audience);
  }

  async logout(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    await this.d.refreshTokens.revoke(sha256(rawToken), this.now());
  }

  async logoutAll(userId: string, ctx: RequestContext): Promise<void> {
    await this.d.refreshTokens.revokeAllForUser(userId, this.now());
    await this.audit('AUTH_LOGOUT_ALL', userId, ctx);
  }

  // ---------------------------------------------------------------- email verification

  async verifyEmail(rawToken: string, ctx: RequestContext): Promise<void> {
    const now = this.now();
    const userId = await this.d.verificationTokens.consume(sha256(rawToken), 'EMAIL_VERIFICATION', now);
    if (!userId) throw AppError.badRequest(ERROR_CODES.INVALID_OR_EXPIRED_TOKEN);
    await this.d.users.markEmailVerified(userId, now);
    await this.audit('AUTH_EMAIL_VERIFIED', userId, ctx);
    await this.d.onAccountChanged?.(userId);
  }

  async resendEmailVerification(userId: string): Promise<void> {
    const user = await this.requireUser(userId);
    if (user.emailVerifiedAt) throw AppError.badRequest(ERROR_CODES.EMAIL_ALREADY_VERIFIED);
    await this.issueEmailVerification(user);
  }

  // ---------------------------------------------------------------- mobile verification

  async verifyMobile(userId: string, proofToken: string, ctx: RequestContext): Promise<User> {
    const user = await this.requireUser(userId);
    const { phoneNumber } = await this.d.phoneVerifier.verify(proofToken);
    if (phoneNumber !== user.mobile) throw AppError.badRequest(ERROR_CODES.MOBILE_MISMATCH);

    await this.d.users.markMobileVerified(user.id, phoneNumber, this.now());
    await this.audit('AUTH_MOBILE_VERIFIED', user.id, ctx);
    await this.d.onAccountChanged?.(user.id);
    return this.requireUser(userId);
  }

  // ---------------------------------------------------------------- passwords

  /** Always resolves without revealing whether the email exists. */
  async forgotPassword(email: string, ctx: RequestContext): Promise<void> {
    const user = await this.d.users.findByEmail(email);
    if (!user || user.status === 'DELETED' || user.status === 'SUSPENDED') return;

    const now = this.now();
    await this.d.verificationTokens.invalidateAll(user.id, 'PASSWORD_RESET', now);
    const raw = randomToken();
    await this.d.verificationTokens.create({
      tokenHash: sha256(raw),
      userId: user.id,
      type: 'PASSWORD_RESET',
      expiresAt: new Date(now.getTime() + this.d.config.passwordResetTtlMinutes * 60_000),
    });
    await this.audit('AUTH_PASSWORD_RESET_REQUESTED', user.id, ctx);
    await this.safeSend(() =>
      this.d.emails.sendResetPassword(this.recipient(user), raw, this.d.config.passwordResetTtlMinutes),
    );
  }

  async resetPassword(rawToken: string, newPassword: string, ctx: RequestContext): Promise<void> {
    const now = this.now();
    const userId = await this.d.verificationTokens.consume(sha256(rawToken), 'PASSWORD_RESET', now);
    if (!userId) throw AppError.badRequest(ERROR_CODES.INVALID_OR_EXPIRED_TOKEN);

    const user = await this.requireUser(userId);
    await this.d.users.updatePassword(user.id, await this.d.hasher.hash(newPassword));
    // A completed reset also proves control of the inbox.
    if (!user.emailVerifiedAt) {
      await this.d.users.markEmailVerified(user.id, now);
      await this.d.onAccountChanged?.(user.id);
    }
    await this.d.refreshTokens.revokeAllForUser(user.id, now);
    await this.audit('AUTH_PASSWORD_RESET', user.id, ctx);
    await this.safeSend(() => this.d.emails.sendPasswordChanged(this.recipient(user)));
  }

  async changePassword(userId: string, current: string, next: string, ctx: RequestContext): Promise<AuthResult> {
    const user = await this.requireUser(userId);
    if (!(await this.d.hasher.verify(user.passwordHash, current))) {
      throw AppError.badRequest(ERROR_CODES.WRONG_CURRENT_PASSWORD);
    }
    await this.d.users.updatePassword(user.id, await this.d.hasher.hash(next));
    await this.d.refreshTokens.revokeAllForUser(user.id, this.now());
    await this.audit('AUTH_PASSWORD_CHANGED', user.id, ctx);
    await this.safeSend(() => this.d.emails.sendPasswordChanged(this.recipient(user)));
    // Other devices are signed out; keep the current one signed in with a fresh session.
    return this.startSession(user, ctx);
  }

  // ---------------------------------------------------------------- helpers

  private async startSession(user: User, ctx: RequestContext, audience: TokenAudience = 'member'): Promise<AuthResult> {
    const { raw, record } = this.newRefreshToken(user.id, newId(), ctx, audience);
    await this.d.refreshTokens.create(record);
    return this.buildResult(user, raw, record.expiresAt, audience);
  }

  private newRefreshToken(userId: string, familyId: string, ctx: RequestContext, audience: TokenAudience) {
    const raw = randomToken();
    const expiresAt = new Date(this.now().getTime() + this.d.config.refreshTokenTtlDays * 86_400_000);
    return {
      raw,
      record: { tokenHash: sha256(raw), userId, familyId, audience, expiresAt, userAgent: ctx.userAgent, ip: ctx.ip },
    };
  }

  private buildResult(user: User, refreshToken: string, refreshTokenExpiresAt: Date, audience: TokenAudience = 'member'): AuthResult {
    const access = this.d.accessTokens.sign(user.id, audience);
    return {
      user,
      accessToken: access.token,
      accessTokenExpiresAt: access.expiresAt,
      refreshToken,
      refreshTokenExpiresAt,
    };
  }

  private async issueEmailVerification(user: User): Promise<void> {
    const now = this.now();
    await this.d.verificationTokens.invalidateAll(user.id, 'EMAIL_VERIFICATION', now);
    const raw = randomToken();
    await this.d.verificationTokens.create({
      tokenHash: sha256(raw),
      userId: user.id,
      type: 'EMAIL_VERIFICATION',
      expiresAt: new Date(now.getTime() + this.d.config.emailVerificationTtlHours * 3_600_000),
    });
    await this.safeSend(() =>
      this.d.emails.sendVerifyEmail(this.recipient(user), raw, this.d.config.emailVerificationTtlHours),
    );
  }

  private async requireUser(id: string): Promise<User> {
    const user = await this.d.users.findById(id);
    if (!user) throw AppError.unauthorized();
    return user;
  }

  private recipient(user: User) {
    return { email: user.email, name: user.fullName, lang: user.preferredLanguage };
  }

  /** Email delivery failures must not break the auth flow; users can request a resend. */
  private async safeSend(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.d.logger.error({ err }, 'Failed to send email');
    }
  }

  private async audit(action: AuditAction, userId: string, ctx: RequestContext, metadata?: Record<string, unknown>) {
    try {
      await this.d.audit.record({ action, actorId: userId, targetUserId: userId, ip: ctx.ip, userAgent: ctx.userAgent, metadata });
    } catch (err) {
      this.d.logger.error({ err, action }, 'Failed to write audit log');
    }
  }
}
