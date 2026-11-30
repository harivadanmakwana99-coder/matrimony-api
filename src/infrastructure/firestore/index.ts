import type { Env } from '@/config/env';
import type { Infrastructure } from '@/container';
import type { Logger } from '@/lib/logger';
import { initFirebase } from '@/infrastructure/firebase/firebaseAdmin';
import { SharpImageProcessor } from '@/infrastructure/images/imageProcessor';
import { AuthEmails } from '@/infrastructure/mail/authEmails';
import { ConsoleMailer, SmtpMailer, type Mailer } from '@/infrastructure/mail/mailer';
import { NotificationEmails } from '@/infrastructure/mail/notificationEmails';
import { FirebasePhoneVerifier } from '@/infrastructure/phone/phoneVerifier';
import { FirebaseFileStorage } from '@/infrastructure/storage/fileStorage';
import { FirestoreAccessRepository } from './FirestoreAccessRepository';
import { FirestoreAuditRepository } from './FirestoreAuditRepository';
import {
  FirestoreKeyValueRepository,
  FirestoreNotificationRepository,
  FirestoreReportRepository,
  FirestoreStatsRepository,
} from './FirestoreMiscRepositories';
import {
  FirestoreDocumentRepository,
  FirestorePhotoRepository,
  FirestorePrivacyRepository,
  FirestoreProfileRepository,
} from './FirestoreProfileRepositories';
import { FirestoreRefreshTokenRepository, FirestoreVerificationTokenRepository } from './FirestoreTokenRepositories';
import { FirestoreUserRepository } from './FirestoreUserRepository';

export function createMailer(env: Env, logger: Logger): Mailer {
  return env.MAIL_TRANSPORT === 'smtp'
    ? new SmtpMailer(
        { host: env.SMTP_HOST!, port: env.SMTP_PORT, secure: env.SMTP_SECURE, user: env.SMTP_USER, pass: env.SMTP_PASS },
        env.MAIL_FROM,
      )
    : new ConsoleMailer(logger);
}

/**
 * Firebase-backed infrastructure. To move to PostgreSQL later, add a
 * `createPostgresInfrastructure` with the same shape and switch in server.ts.
 */
export function createFirebaseInfrastructure(env: Env, logger: Logger): Infrastructure {
  const fb = initFirebase(env);
  const db = fb.firestore;
  const mailer = createMailer(env, logger);

  return {
    users: new FirestoreUserRepository(db),
    refreshTokens: new FirestoreRefreshTokenRepository(db),
    verificationTokens: new FirestoreVerificationTokenRepository(db),
    audit: new FirestoreAuditRepository(db),
    profiles: new FirestoreProfileRepository(db),
    photos: new FirestorePhotoRepository(db),
    documents: new FirestoreDocumentRepository(db),
    privacy: new FirestorePrivacyRepository(db),
    access: new FirestoreAccessRepository(db),
    notifications: new FirestoreNotificationRepository(db),
    reports: new FirestoreReportRepository(db),
    keyValue: new FirestoreKeyValueRepository(db),
    stats: new FirestoreStatsRepository(db),
    phoneVerifier: new FirebasePhoneVerifier(fb.auth),
    emails: new AuthEmails(mailer, env.APP_NAME, env.WEB_APP_URL),
    notificationEmails: env.EMAIL_NOTIFICATIONS ? new NotificationEmails(mailer, env.APP_NAME, env.WEB_APP_URL) : null,
    storage: new FirebaseFileStorage(fb.bucket),
    images: new SharpImageProcessor(),
  };
}
