import {
  ERROR_CODES,
  LIMITS,
  type AdminDocumentItemDto,
  type AdminPhotoItemDto,
  type AdminReportDto,
  type AdminStatsDto,
  type AdminUserDetailDto,
  type AdminUserListItemDto,
  type AuditLogDto,
  type ModerationStatus,
  type ReportStatus,
  type Role,
  type SignedUrlDto,
} from '@/shared';
import { AppError } from '@/lib/errors';
import { toPageRequest, type Paged } from '@/lib/pagination';
import type { AccessRepository } from '@/modules/access/access.types';
import type { AuditRepository } from '@/modules/audit/audit.repository';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RefreshTokenRepository } from '@/modules/auth/auth.repositories';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { PrivacyRepository, ReportRecord, ReportRepository, StatsRepository } from '@/modules/misc/misc.types';
import type { NotificationService } from '@/modules/notifications/notification.service';
import type { ProfileService } from '@/modules/profiles/profile.service';
import type { DocumentRepository, PhotoRepository, ProfileRepository } from '@/modules/profiles/profile.types';
import type { UserRepository } from '@/modules/users/user.repository';
import type { User, UserListFilter } from '@/modules/users/user.types';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';

export interface AdminServiceDeps {
  users: UserRepository;
  profiles: ProfileRepository;
  profileService: ProfileService;
  photos: PhotoRepository;
  documents: DocumentRepository;
  privacy: PrivacyRepository;
  access: AccessRepository;
  reports: ReportRepository;
  stats: StatsRepository;
  auditRepo: AuditRepository;
  audit: AuditLogger;
  refreshTokens: RefreshTokenRepository;
  notifications: NotificationService;
  storage: FileStorage;
  now: () => Date;
}

type Pg = { page: number; pageSize: number };

export class AdminService {
  constructor(private readonly d: AdminServiceDeps) {}

  // ------------------------------------------------------------------ dashboard

  async stats(): Promise<AdminStatsDto> {
    const now = this.d.now().getTime();
    const [users, profiles, last7, last30, moderation, openReports, accessRequests] = await Promise.all([
      this.d.stats.userCountsByStatus(),
      this.d.stats.profileCounts(),
      this.d.stats.registrationsSince(new Date(now - 7 * 86_400_000)),
      this.d.stats.registrationsSince(new Date(now - 30 * 86_400_000)),
      this.d.stats.pendingModeration(),
      this.d.reports.countOpen(),
      this.d.access.countByStatus(),
    ]);
    return {
      users: {
        total: users.total,
        active: users.ACTIVE,
        deactivated: users.DEACTIVATED,
        suspended: users.SUSPENDED,
        deleted: users.DELETED,
      },
      profiles,
      registrations: { last7Days: last7, last30Days: last30 },
      moderation: { pendingPhotos: moderation.photos, pendingDocuments: moderation.documents },
      reports: { open: openReports },
      accessRequests,
    };
  }

  // ------------------------------------------------------------------ users

  async listUsers(filter: UserListFilter, q: Pg): Promise<Paged<AdminUserListItemDto>> {
    const page = await this.d.users.list(filter, toPageRequest(q));
    const rows = await this.d.profiles.getPublicRows(page.items.map((u) => u.id));
    return {
      data: page.items.map((u) => this.userItem(u, rows.get(u.id))),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  async getUser(userId: string): Promise<AdminUserDetailDto> {
    const user = await this.requireUser(userId);
    const [record, photos, doc, privacy, row, sent, received, reportsAgainst] = await Promise.all([
      this.d.profiles.get(userId),
      this.d.photos.listByUser(userId),
      this.d.documents.getByUser(userId),
      this.d.privacy.get(userId),
      this.d.profiles.getPublicRow(userId),
      this.d.access.count({ requesterId: userId }),
      this.d.access.count({ ownerId: userId }),
      this.d.reports.countAgainst(userId),
    ]);
    return {
      user: this.userItem(user, row ?? undefined),
      profile: record ? await this.d.profileService.toMyProfileDto(user, record, photos, doc, privacy) : null,
      privacy,
      stats: { sentRequests: sent, receivedRequests: received, reportsAgainst },
    };
  }

  async setStatus(adminId: string, userId: string, status: 'ACTIVE' | 'SUSPENDED', reason: string | null, ctx: RequestContext) {
    if (adminId === userId) throw AppError.forbidden(ERROR_CODES.CANNOT_MODIFY_SELF);
    const user = await this.requireUser(userId);
    if (user.status === 'DELETED') throw AppError.conflict(ERROR_CODES.ACCOUNT_INACTIVE);
    await this.assertCanManage(adminId, user);

    const updated = await this.d.users.update(userId, { status });
    if (status === 'SUSPENDED') await this.d.refreshTokens.revokeAllForUser(userId, this.d.now());
    await this.d.profileService.refresh(userId);
    await this.d.audit.log({
      action: 'ADMIN_USER_STATUS_CHANGED',
      actorId: adminId,
      targetUserId: userId,
      metadata: { from: user.status, to: status, reason },
      ...ctx,
    });
    if (user.status !== status) {
      await this.d.notifications.notify(userId, status === 'SUSPENDED' ? 'ACCOUNT_SUSPENDED' : 'ACCOUNT_REINSTATED', {
        entityType: 'ACCOUNT',
        data: { reason },
      });
    }
    return this.userItem(updated, (await this.d.profiles.getPublicRow(userId)) ?? undefined);
  }

  async setVerified(adminId: string, userId: string, verified: boolean, ctx: RequestContext) {
    const user = await this.requireUser(userId);
    const record = await this.d.profiles.get(userId);
    if (!record?.basic) throw AppError.badRequest(ERROR_CODES.PROFILE_INCOMPLETE);
    await this.d.profiles.setVerified(userId, verified, adminId, this.d.now());
    const updated = await this.d.users.update(userId, { profileVerified: verified });
    await this.d.profileService.refresh(userId);
    await this.d.audit.log({ action: 'ADMIN_PROFILE_VERIFIED', actorId: adminId, targetUserId: userId, metadata: { verified }, ...ctx });
    if (verified && !user.profileVerified) {
      await this.d.notifications.notify(userId, 'PROFILE_VERIFIED', { entityType: 'PROFILE', entityId: userId });
    }
    return this.userItem(updated, (await this.d.profiles.getPublicRow(userId)) ?? undefined);
  }

  async setRoles(adminId: string, userId: string, roles: Role[], ctx: RequestContext) {
    if (adminId === userId) throw AppError.forbidden(ERROR_CODES.CANNOT_MODIFY_SELF);
    const user = await this.requireUser(userId);
    const next = [...new Set<Role>(['USER', ...roles])];
    const updated = await this.d.users.update(userId, { roles: next });
    // Force re-login so new/removed privileges take effect everywhere.
    await this.d.refreshTokens.revokeAllForUser(userId, this.d.now());
    await this.d.audit.log({ action: 'ADMIN_ROLES_CHANGED', actorId: adminId, targetUserId: userId, metadata: { from: user.roles, to: next }, ...ctx });
    return this.userItem(updated, (await this.d.profiles.getPublicRow(userId)) ?? undefined);
  }

  // ------------------------------------------------------------------ moderation

  async listPhotos(status: ModerationStatus, q: Pg): Promise<Paged<AdminPhotoItemDto>> {
    const page = await this.d.photos.listByStatus(status, toPageRequest(q));
    const users = await this.d.users.findManyByIds(page.items.map((p) => p.userId));
    const data = await Promise.all(
      page.items.map(async (p) => ({
        id: p.id,
        userId: p.userId,
        userName: users.get(p.userId)?.fullName ?? '',
        url: (await this.d.storage.getSignedReadUrl(p.storagePath, { expiresInSeconds: LIMITS.signedUrl.photo, disposition: 'inline' })).url,
        status: p.moderationStatus,
        createdAt: p.createdAt.toISOString(),
      })),
    );
    return { data, meta: { page: q.page, pageSize: q.pageSize, total: page.total } };
  }

  async moderatePhoto(adminId: string, photoId: string, status: 'APPROVED' | 'REJECTED', reason: string | null, ctx: RequestContext) {
    const photo = await this.d.photos.get(photoId);
    if (!photo) throw AppError.notFound(ERROR_CODES.PHOTO_NOT_FOUND);
    const now = this.d.now();
    await this.d.photos.update(photoId, { moderationStatus: status, moderatedBy: adminId, moderatedAt: now, rejectionReason: reason });
    if (status === 'REJECTED' && photo.isPrimary) {
      await this.d.photos.update(photoId, { isPrimary: false });
      const next = (await this.d.photos.listByUser(photo.userId)).find((p) => p.id !== photoId && p.moderationStatus !== 'REJECTED');
      if (next) await this.d.photos.update(next.id, { isPrimary: true });
    }
    await this.d.profileService.refresh(photo.userId);
    await this.d.audit.log({ action: 'ADMIN_PHOTO_MODERATED', actorId: adminId, targetUserId: photo.userId, entityType: 'PHOTO', entityId: photoId, metadata: { status, reason }, ...ctx });
    if (status === 'REJECTED') {
      await this.d.notifications.notify(photo.userId, 'PHOTO_REJECTED', { entityType: 'PHOTO', entityId: photoId, data: { reason } });
    }
    const user = await this.d.users.findById(photo.userId);
    const signed = await this.d.storage.getSignedReadUrl(photo.storagePath, { expiresInSeconds: LIMITS.signedUrl.photo, disposition: 'inline' });
    return { id: photo.id, userId: photo.userId, userName: user?.fullName ?? '', url: signed.url, status, createdAt: photo.createdAt.toISOString() };
  }

  async listDocuments(status: ModerationStatus, q: Pg): Promise<Paged<AdminDocumentItemDto>> {
    const page = await this.d.documents.listByStatus(status, toPageRequest(q));
    const users = await this.d.users.findManyByIds(page.items.map((doc) => doc.userId));
    return {
      data: page.items.map((doc) => ({
        id: doc.id,
        userId: doc.userId,
        userName: users.get(doc.userId)?.fullName ?? '',
        fileName: doc.fileName,
        sizeBytes: doc.sizeBytes,
        status: doc.moderationStatus,
        createdAt: doc.createdAt.toISOString(),
      })),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  async documentUrl(adminId: string, docId: string, ctx: RequestContext): Promise<SignedUrlDto> {
    const doc = await this.d.documents.get(docId);
    if (!doc) throw AppError.notFound(ERROR_CODES.NO_BIODATA);
    const signed = await this.d.storage.getSignedReadUrl(doc.storagePath, {
      expiresInSeconds: LIMITS.signedUrl.biodata,
      disposition: 'inline',
      downloadFileName: doc.fileName,
    });
    await this.d.audit.log({ action: 'ADMIN_DOCUMENT_ACCESSED', actorId: adminId, targetUserId: doc.userId, entityType: 'DOCUMENT', entityId: docId, ...ctx });
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
  }

  async moderateDocument(adminId: string, docId: string, status: 'APPROVED' | 'REJECTED', reason: string | null, ctx: RequestContext) {
    const doc = await this.d.documents.get(docId);
    if (!doc) throw AppError.notFound(ERROR_CODES.NO_BIODATA);
    await this.d.documents.update(docId, { moderationStatus: status, moderatedBy: adminId, moderatedAt: this.d.now(), rejectionReason: reason });
    await this.d.profileService.refresh(doc.userId);
    await this.d.audit.log({ action: 'ADMIN_DOCUMENT_MODERATED', actorId: adminId, targetUserId: doc.userId, entityType: 'DOCUMENT', entityId: docId, metadata: { status, reason }, ...ctx });
    if (status === 'REJECTED') {
      await this.d.notifications.notify(doc.userId, 'BIODATA_REJECTED', { entityType: 'DOCUMENT', entityId: docId, data: { reason } });
    }
    const user = await this.d.users.findById(doc.userId);
    return {
      id: doc.id,
      userId: doc.userId,
      userName: user?.fullName ?? '',
      fileName: doc.fileName,
      sizeBytes: doc.sizeBytes,
      status,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------------ reports

  async listReports(status: ReportStatus, q: Pg): Promise<Paged<AdminReportDto>> {
    const page = await this.d.reports.list(status, toPageRequest(q));
    const users = await this.d.users.findManyByIds(page.items.flatMap((r) => [r.reporterId, r.reportedUserId]));
    return {
      data: page.items.map((r) => reportDto(r, users)),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  async resolveReport(adminId: string, id: string, status: 'RESOLVED' | 'DISMISSED', note: string | null, ctx: RequestContext) {
    const report = await this.d.reports.get(id);
    if (!report) throw AppError.notFound();
    const patch = { status, reviewedBy: adminId, reviewedAt: this.d.now(), resolutionNote: note };
    await this.d.reports.update(id, patch);
    await this.d.audit.log({ action: 'ADMIN_REPORT_RESOLVED', actorId: adminId, targetUserId: report.reportedUserId, entityType: 'REPORT', entityId: id, metadata: { status }, ...ctx });
    const users = await this.d.users.findManyByIds([report.reporterId, report.reportedUserId]);
    return reportDto({ ...report, ...patch }, users);
  }

  // ------------------------------------------------------------------ audit

  async auditLogs(userId: string | undefined, q: Pg): Promise<Paged<AuditLogDto>> {
    const page = await this.d.auditRepo.list({ userId }, toPageRequest(q));
    return {
      data: page.items.map((a) => ({
        id: a.id,
        action: a.action,
        actorId: a.actorId,
        targetUserId: a.targetUserId,
        entityType: a.entityType,
        entityId: a.entityId,
        metadata: a.metadata,
        ip: a.ip,
        createdAt: a.createdAt.toISOString(),
      })),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  async logSettingsChange(
    adminId: string,
    action: 'ADMIN_SETTINGS_UPDATED' | 'ADMIN_CONTENT_UPDATED' | 'ADMIN_TRANSLATIONS_UPDATED',
    metadata: Record<string, unknown>,
    ctx: RequestContext,
  ) {
    await this.d.audit.log({ action, actorId: adminId, targetUserId: null, metadata, ...ctx });
  }

  // ------------------------------------------------------------------ helpers

  private userItem(u: User, row?: { city: string; completionPercent: number; isVerified: boolean }): AdminUserListItemDto {
    return {
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      mobile: u.mobile,
      status: u.status,
      roles: u.roles,
      emailVerified: u.emailVerifiedAt !== null,
      mobileVerified: u.mobileVerifiedAt !== null,
      gender: u.gender,
      city: row?.city ?? null,
      isVerified: u.profileVerified,
      completionPercent: row?.completionPercent ?? 0,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null,
    };
  }

  private async requireUser(id: string): Promise<User> {
    const user = await this.d.users.findById(id);
    if (!user) throw AppError.notFound();
    return user;
  }

  /** Only a SUPER_ADMIN may suspend another staff member. */
  private async assertCanManage(adminId: string, target: User) {
    if (!target.roles.some((r) => r !== 'USER')) return;
    const admin = await this.requireUser(adminId);
    if (!admin.roles.includes('SUPER_ADMIN')) throw AppError.forbidden();
  }
}

function reportDto(r: ReportRecord, users: Map<string, User>): AdminReportDto {
  const reporter = users.get(r.reporterId);
  const reported = users.get(r.reportedUserId);
  return {
    id: r.id,
    reason: r.reason,
    details: r.details,
    status: r.status,
    createdAt: r.createdAt.toISOString(),
    reviewedAt: r.reviewedAt?.toISOString() ?? null,
    resolutionNote: r.resolutionNote,
    reporter: reporter ? { id: reporter.id, fullName: reporter.fullName, email: reporter.email } : null,
    reported: reported ? { id: reported.id, fullName: reported.fullName, email: reported.email, status: reported.status } : null,
  };
}
