import type { RequestHandler } from 'express';
import type { Env } from '@/config/env';
import { AccessTokenService } from '@/lib/jwt';
import type { Logger } from '@/lib/logger';
import { Argon2PasswordHasher, type PasswordHasher } from '@/lib/password';
import { createAuthenticate } from '@/middleware/authenticate';
import { createRateLimiters, type RateLimiters } from '@/middleware/rateLimiters';
import { AccessService } from '@/modules/access/access.service';
import type { AccessRepository } from '@/modules/access/access.types';
import { BiodataService } from '@/modules/access/biodata.service';
import { AccountService } from '@/modules/account/account.service';
import { AdminService } from '@/modules/admin/admin.service';
import type { AuditRepository } from '@/modules/audit/audit.repository';
import { AuditLogger } from '@/modules/audit/audit.service';
import { AuthController } from '@/modules/auth/auth.controller';
import type { RefreshTokenRepository, VerificationTokenRepository } from '@/modules/auth/auth.repositories';
import { AuthService, type AuthEmailSender } from '@/modules/auth/auth.service';
import { DashboardService } from '@/modules/dashboard/dashboard.service';
import { DiscoveryService } from '@/modules/discovery/discovery.service';
import type { MemberServices } from '@/modules/member.routes';
import type {
  KeyValueRepository,
  NotificationRepository,
  PrivacyRepository,
  ReportRepository,
  StatsRepository,
} from '@/modules/misc/misc.types';
import { NotificationService, type NotificationEmailSender } from '@/modules/notifications/notification.service';
import { CardBuilder } from '@/modules/profiles/cardBuilder';
import { ProfileService } from '@/modules/profiles/profile.service';
import type { DocumentRepository, PhotoRepository, ProfileRepository } from '@/modules/profiles/profile.types';
import { ReportService } from '@/modules/reports/report.service';
import { SettingsService } from '@/modules/settings/settings.service';
import type { UserRepository } from '@/modules/users/user.repository';
import type { ImageProcessor } from '@/infrastructure/images/imageProcessor';
import type { PhoneVerifier } from '@/infrastructure/phone/phoneVerifier';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';

/**
 * Everything that touches the outside world. Swap these to change the
 * database (Firestore → Postgres) or providers; nothing else changes.
 */
export interface Infrastructure {
  users: UserRepository;
  refreshTokens: RefreshTokenRepository;
  verificationTokens: VerificationTokenRepository;
  audit: AuditRepository;
  profiles: ProfileRepository;
  photos: PhotoRepository;
  documents: DocumentRepository;
  privacy: PrivacyRepository;
  access: AccessRepository;
  notifications: NotificationRepository;
  reports: ReportRepository;
  keyValue: KeyValueRepository;
  stats: StatsRepository;
  phoneVerifier: PhoneVerifier;
  emails: AuthEmailSender;
  notificationEmails: NotificationEmailSender | null;
  storage: FileStorage;
  images: ImageProcessor;
  hasher?: PasswordHasher;
}

export interface Container {
  infra: Infrastructure;
  authService: AuthService;
  authController: AuthController;
  authenticate: RequestHandler;
  authenticateAdmin: RequestHandler;
  rateLimiters: RateLimiters;
  member: MemberServices;
  admin: AdminService;
}

export function buildContainer(
  env: Env,
  logger: Logger,
  infra: Infrastructure,
  opts: { rateLimit?: boolean; now?: () => Date } = {},
): Container {
  const now = opts.now ?? (() => new Date());
  const hasher = infra.hasher ?? new Argon2PasswordHasher();
  const accessTokens = new AccessTokenService(env.JWT_ACCESS_SECRET, env.JWT_ISSUER, env.ACCESS_TOKEN_TTL_SECONDS);
  const audit = new AuditLogger(infra.audit, logger);

  const settings = new SettingsService(infra.keyValue);
  const notifications = new NotificationService({
    repo: infra.notifications,
    users: infra.users,
    privacy: infra.privacy,
    emails: infra.notificationEmails,
    logger,
    now,
  });
  const profiles = new ProfileService({
    users: infra.users,
    profiles: infra.profiles,
    photos: infra.photos,
    documents: infra.documents,
    privacy: infra.privacy,
    storage: infra.storage,
    images: infra.images,
    audit,
    logger,
    now,
  });
  const cards = new CardBuilder(infra.storage, infra.access, settings, now);
  const access = new AccessService({
    access: infra.access,
    users: infra.users,
    profiles: infra.profiles,
    privacy: infra.privacy,
    settings,
    notifications,
    cards,
    audit,
    now,
  });
  const discovery = new DiscoveryService({
    users: infra.users,
    profiles: infra.profiles,
    photos: infra.photos,
    documents: infra.documents,
    access: infra.access,
    accessService: access,
    cards,
    now,
  });
  const biodata = new BiodataService({
    access: infra.access,
    users: infra.users,
    profiles: infra.profiles,
    documents: infra.documents,
    privacy: infra.privacy,
    storage: infra.storage,
    discovery,
    audit,
    now,
  });

  const authService = new AuthService({
    users: infra.users,
    refreshTokens: infra.refreshTokens,
    verificationTokens: infra.verificationTokens,
    audit: infra.audit,
    phoneVerifier: infra.phoneVerifier,
    emails: infra.emails,
    hasher,
    accessTokens,
    logger,
    config: {
      refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
      emailVerificationTtlHours: env.EMAIL_VERIFICATION_TTL_HOURS,
      passwordResetTtlMinutes: env.PASSWORD_RESET_TTL_MINUTES,
    },
    now,
    // verification state affects whether a profile is searchable
    onAccountChanged: (userId) => profiles.refresh(userId),
  });

  const member: MemberServices = {
    profiles,
    discovery,
    access,
    biodata,
    notifications,
    settings,
    dashboard: new DashboardService({ users: infra.users, access: infra.access, notifications: infra.notifications, profileService: profiles, discovery }),
    account: new AccountService({
      users: infra.users,
      hasher,
      privacy: infra.privacy,
      profiles: infra.profiles,
      profileService: profiles,
      photos: infra.photos,
      documents: infra.documents,
      access: infra.access,
      notifications: infra.notifications,
      refreshTokens: infra.refreshTokens,
      storage: infra.storage,
      audit,
      logger,
      now,
    }),
    reports: new ReportService({ reports: infra.reports, users: infra.users, audit, now }),
  };

  const admin = new AdminService({
    users: infra.users,
    profiles: infra.profiles,
    profileService: profiles,
    photos: infra.photos,
    documents: infra.documents,
    privacy: infra.privacy,
    access: infra.access,
    reports: infra.reports,
    stats: infra.stats,
    auditRepo: infra.audit,
    audit,
    refreshTokens: infra.refreshTokens,
    notifications,
    storage: infra.storage,
    now,
  });

  const cookieSecure = env.COOKIE_SECURE ?? env.NODE_ENV === 'production';

  return {
    infra,
    authService,
    authController: new AuthController(authService, cookieSecure),
    authenticate: createAuthenticate(accessTokens, infra.users, 'member'),
    authenticateAdmin: createAuthenticate(accessTokens, infra.users, 'admin'),
    rateLimiters: createRateLimiters(opts.rateLimit ?? true),
    member,
    admin,
  };
}
