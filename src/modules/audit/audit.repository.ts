export type AuditAction =
  | 'AUTH_REGISTER'
  | 'AUTH_LOGIN'
  | 'AUTH_LOGIN_FAILED'
  | 'AUTH_LOGOUT_ALL'
  | 'AUTH_REFRESH_REUSE_DETECTED'
  | 'AUTH_EMAIL_VERIFIED'
  | 'AUTH_MOBILE_VERIFIED'
  | 'AUTH_PASSWORD_RESET_REQUESTED'
  | 'AUTH_PASSWORD_RESET'
  | 'AUTH_PASSWORD_CHANGED'
  | 'ACCOUNT_DEACTIVATED'
  | 'ACCOUNT_REACTIVATED'
  | 'ACCOUNT_DELETED'
  | 'PRIVACY_UPDATED'
  | 'PHOTO_UPLOADED'
  | 'PHOTO_DELETED'
  | 'BIODATA_UPLOADED'
  | 'BIODATA_DELETED'
  | 'ACCESS_REQUESTED'
  | 'ACCESS_REQUEST_CANCELLED'
  | 'ACCESS_GRANTED'
  | 'ACCESS_REJECTED'
  | 'ACCESS_REVOKED'
  | 'BIODATA_VIEWED'
  | 'BIODATA_DOCUMENT_ACCESSED'
  | 'PROFILE_REPORTED'
  | 'ADMIN_LOGIN'
  | 'ADMIN_USER_STATUS_CHANGED'
  | 'ADMIN_PROFILE_VERIFIED'
  | 'ADMIN_ROLES_CHANGED'
  | 'ADMIN_PHOTO_MODERATED'
  | 'ADMIN_DOCUMENT_MODERATED'
  | 'ADMIN_DOCUMENT_ACCESSED'
  | 'ADMIN_REPORT_RESOLVED'
  | 'ADMIN_SETTINGS_UPDATED'
  | 'ADMIN_CONTENT_UPDATED'
  | 'ADMIN_TRANSLATIONS_UPDATED';

export interface AuditEntry {
  action: AuditAction;
  actorId: string | null;
  targetUserId?: string | null;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

export interface AuditRecord {
  id: string;
  action: string;
  actorId: string | null;
  targetUserId: string | null;
  entityType: string | null;
  entityId: string | null;
  metadata: Record<string, unknown>;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
}

export interface AuditRepository {
  record(entry: AuditEntry): Promise<void>;
  /** Newest first; optionally only entries where the user is actor or target. */
  list(filter: { userId?: string }, page: { offset: number; limit: number }): Promise<{ items: AuditRecord[]; total: number }>;
}
