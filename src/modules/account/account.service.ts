import { ERROR_CODES, type Language, type PrivacySettingsDto } from '@/shared';
import { AppError } from '@/lib/errors';
import type { Logger } from '@/lib/logger';
import type { PasswordHasher } from '@/lib/password';
import type { AccessRepository } from '@/modules/access/access.types';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RefreshTokenRepository } from '@/modules/auth/auth.repositories';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { NotificationRepository, PrivacyRepository } from '@/modules/misc/misc.types';
import type { ProfileService } from '@/modules/profiles/profile.service';
import type { DocumentRepository, PhotoRepository, ProfileRepository } from '@/modules/profiles/profile.types';
import type { UserRepository } from '@/modules/users/user.repository';
import type { User } from '@/modules/users/user.types';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';

export interface AccountServiceDeps {
  users: UserRepository;
  hasher: PasswordHasher;
  privacy: PrivacyRepository;
  profiles: ProfileRepository;
  profileService: ProfileService;
  photos: PhotoRepository;
  documents: DocumentRepository;
  access: AccessRepository;
  notifications: NotificationRepository;
  refreshTokens: RefreshTokenRepository;
  storage: FileStorage;
  audit: AuditLogger;
  logger: Logger;
  now: () => Date;
}

export class AccountService {
  constructor(private readonly d: AccountServiceDeps) {}

  async setLanguage(userId: string, preferredLanguage: Language): Promise<User> {
    return this.d.users.update(userId, { preferredLanguage });
  }

  getPrivacy(userId: string): Promise<PrivacySettingsDto> {
    return this.d.privacy.get(userId);
  }

  async setPrivacy(userId: string, settings: PrivacySettingsDto, ctx: RequestContext): Promise<PrivacySettingsDto> {
    await this.d.privacy.save(userId, settings);
    await this.d.profileService.refresh(userId); // visibility / photo visibility affect search
    await this.d.audit.log({ action: 'PRIVACY_UPDATED', actorId: userId, targetUserId: userId, metadata: { ...settings }, ...ctx });
    return settings;
  }

  /** Hide from search and pause all biodata access granted by this user. Reversible. */
  async deactivate(userId: string, password: string, ctx: RequestContext): Promise<User> {
    const user = await this.reauth(userId, password);
    if (user.status !== 'ACTIVE') throw AppError.conflict(ERROR_CODES.ACCOUNT_INACTIVE);
    const updated = await this.d.users.update(userId, { status: 'DEACTIVATED' });
    await this.d.profileService.refresh(userId);
    await this.d.audit.log({ action: 'ACCOUNT_DEACTIVATED', actorId: userId, targetUserId: userId, ...ctx });
    return updated;
  }

  async reactivate(userId: string, ctx: RequestContext): Promise<User> {
    const user = await this.requireUser(userId);
    if (user.status !== 'DEACTIVATED') throw AppError.conflict(ERROR_CODES.ACCOUNT_INACTIVE);
    const updated = await this.d.users.update(userId, { status: 'ACTIVE' });
    await this.d.profileService.refresh(userId);
    await this.d.audit.log({ action: 'ACCOUNT_REACTIVATED', actorId: userId, targetUserId: userId, ...ctx });
    return updated;
  }

  /**
   * Permanent deletion: close all access relationships, delete files and profile
   * data, revoke sessions, and anonymize the account record. Audit logs are kept
   * (they reference the id only).
   */
  async delete(userId: string, password: string, ctx: RequestContext): Promise<void> {
    await this.reauth(userId, password);
    const now = this.d.now();

    await this.d.access.closeAllForUser(userId, userId, now);

    const [photos, doc] = await Promise.all([this.d.photos.listByUser(userId), this.d.documents.getByUser(userId)]);
    for (const p of photos) {
      await this.d.photos.delete(p.id);
      await this.safeDeleteFile(p.storagePath);
    }
    if (doc) {
      await this.d.documents.delete(doc.id);
      await this.safeDeleteFile(doc.storagePath);
    }

    await this.d.profiles.delete(userId);
    await this.d.privacy.delete(userId);
    await this.d.notifications.deleteAll(userId);
    await this.d.refreshTokens.revokeAllForUser(userId, now);
    await this.d.users.purge(userId, now);
    await this.d.audit.log({ action: 'ACCOUNT_DELETED', actorId: userId, targetUserId: userId, ...ctx });
  }

  private async reauth(userId: string, password: string): Promise<User> {
    const user = await this.requireUser(userId);
    if (!(await this.d.hasher.verify(user.passwordHash, password))) {
      throw AppError.badRequest(ERROR_CODES.WRONG_CURRENT_PASSWORD);
    }
    return user;
  }

  private async requireUser(userId: string): Promise<User> {
    const user = await this.d.users.findById(userId);
    if (!user) throw AppError.unauthorized();
    return user;
  }

  private async safeDeleteFile(path: string) {
    try {
      await this.d.storage.delete(path);
    } catch (err) {
      this.d.logger.error({ err, path }, 'Failed to delete stored file');
    }
  }
}
