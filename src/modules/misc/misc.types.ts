import type {
  NotificationDto,
  NotificationType,
  PrivacySettingsDto,
  ReportReason,
  ReportStatus,
} from '@/shared';
import type { Page, PageRequest } from '@/modules/users/user.types';

// ------------------------------------------------------------------ privacy

export const DEFAULT_PRIVACY: PrivacySettingsDto = {
  profileVisibility: 'ALL_MEMBERS',
  photoVisibility: 'ALL_MEMBERS',
  mobileVisibility: 'HIDDEN',
  emailVisibility: 'HIDDEN',
  allowAccessRequests: true,
  emailNotifications: true,
};

export interface PrivacyRepository {
  /** Returns defaults when the user never saved settings. */
  get(userId: string): Promise<PrivacySettingsDto>;
  getMany(userIds: string[]): Promise<Map<string, PrivacySettingsDto>>;
  save(userId: string, settings: PrivacySettingsDto): Promise<void>;
  delete(userId: string): Promise<void>;
}

// ------------------------------------------------------------------ notifications

export interface NotificationRecord {
  id: string;
  userId: string;
  type: NotificationType;
  actorId: string | null;
  actorName: string | null;
  entityType: NotificationDto['entityType'];
  entityId: string | null;
  data: NotificationDto['data'];
  readAt: Date | null;
  createdAt: Date;
}

export interface NotificationRepository {
  create(n: NotificationRecord): Promise<void>;
  list(userId: string, unreadOnly: boolean, page: PageRequest): Promise<Page<NotificationRecord>>;
  unreadCount(userId: string): Promise<number>;
  markRead(userId: string, id: string, at: Date): Promise<void>;
  markAllRead(userId: string, at: Date): Promise<void>;
  deleteAll(userId: string): Promise<void>;
}

// ------------------------------------------------------------------ reports

export interface ReportRecord {
  id: string;
  reporterId: string;
  reportedUserId: string;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  resolutionNote: string | null;
  createdAt: Date;
}

export interface ReportRepository {
  create(r: ReportRecord): Promise<void>;
  get(id: string): Promise<ReportRecord | null>;
  findOpen(reporterId: string, reportedUserId: string): Promise<ReportRecord | null>;
  list(status: ReportStatus, page: PageRequest): Promise<Page<ReportRecord>>;
  update(id: string, patch: Pick<ReportRecord, 'status' | 'reviewedBy' | 'reviewedAt' | 'resolutionNote'>): Promise<void>;
  countOpen(): Promise<number>;
  countAgainst(userId: string): Promise<number>;
}

// ------------------------------------------------------------------ key/value (settings, CMS, translations)

export interface KeyValueEntry<T> {
  value: T;
  updatedAt: Date;
  updatedBy: string | null;
}

export interface KeyValueRepository {
  get<T>(key: string): Promise<KeyValueEntry<T> | null>;
  set<T>(key: string, value: T, updatedBy: string | null): Promise<KeyValueEntry<T>>;
}

// ------------------------------------------------------------------ admin stats

export interface StatsRepository {
  userCountsByStatus(): Promise<{ total: number; ACTIVE: number; DEACTIVATED: number; SUSPENDED: number; DELETED: number }>;
  registrationsSince(since: Date): Promise<number>;
  profileCounts(): Promise<{ male: number; female: number; searchable: number; verified: number }>;
  pendingModeration(): Promise<{ photos: number; documents: number }>;
}
