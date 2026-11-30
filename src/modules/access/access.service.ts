import {
  ERROR_CODES,
  type AccessRequestDto,
  type AccessRequestStatus,
  type ViewerAccessDto,
} from '@/shared';
import { AppError } from '@/lib/errors';
import { toPageRequest, type Paged } from '@/lib/pagination';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { PrivacyRepository } from '@/modules/misc/misc.types';
import type { NotificationService } from '@/modules/notifications/notification.service';
import type { CardBuilder } from '@/modules/profiles/cardBuilder';
import type { ProfileRepository } from '@/modules/profiles/profile.types';
import type { SettingsService } from '@/modules/settings/settings.service';
import type { UserRepository } from '@/modules/users/user.repository';
import { isFullyVerified, type User } from '@/modules/users/user.types';
import { evaluateRequestRules } from './access.rules';
import type { AccessPairRecord, AccessRepository, AccessRequestRecord } from './access.types';

export interface AccessServiceDeps {
  access: AccessRepository;
  users: UserRepository;
  profiles: ProfileRepository;
  privacy: PrivacyRepository;
  settings: SettingsService;
  notifications: NotificationService;
  cards: CardBuilder;
  audit: AuditLogger;
  now: () => Date;
}

const emptyPair = (requesterId: string, ownerId: string): AccessPairRecord => ({
  requesterId,
  ownerId,
  attempts: 0,
  pendingRequestId: null,
  lastRequestId: null,
  lastRejectedAt: null,
  lastRevokedAt: null,
});

/**
 * Biodata access request workflow. All state transitions run inside a
 * repository transaction that re-reads the request, pair and permission, so
 * concurrent clicks can never double-approve, double-request or resurrect
 * a terminal request.
 */
export class AccessService {
  constructor(private readonly d: AccessServiceDeps) {}

  // ------------------------------------------------------------------ create

  async create(requesterId: string, ownerId: string, message: string | null, ctx: RequestContext): Promise<AccessRequestDto> {
    if (requesterId === ownerId) throw AppError.badRequest(ERROR_CODES.CANNOT_REQUEST_SELF);

    const [requester, owner, ownerRow, requesterRow] = await Promise.all([
      this.d.users.findById(requesterId),
      this.d.users.findById(ownerId),
      this.d.profiles.getPublicRow(ownerId),
      this.d.profiles.getPublicRow(requesterId),
    ]);
    if (!requester) throw AppError.unauthorized();
    if (!requesterRow) throw AppError.badRequest(ERROR_CODES.BASIC_INFO_REQUIRED);
    // The target must be someone the requester can legitimately discover.
    if (!owner || owner.status !== 'ACTIVE' || !isFullyVerified(owner) || !ownerRow?.isSearchable || ownerRow.gender === requesterRow.gender) {
      throw AppError.notFound(ERROR_CODES.TARGET_UNAVAILABLE);
    }

    const [settings, ownerPrivacy] = await Promise.all([this.d.settings.getAccessRequestSettings(), this.d.privacy.get(ownerId)]);
    const now = this.d.now();
    const sentToday = await this.d.access.countSentSince(requesterId, new Date(now.getTime() - 86_400_000));
    if (sentToday >= settings.dailySendLimit) throw new AppError(429, ERROR_CODES.DAILY_LIMIT_REACHED);

    const request = await this.d.access.transaction(async (tx) => {
      const pair = (await tx.getPair(requesterId, ownerId)) ?? emptyPair(requesterId, ownerId);
      const permission = await tx.getPermission(ownerId, requesterId);
      const { blockedReason } = evaluateRequestRules({
        pair,
        permission,
        ownerAllowsRequests: ownerPrivacy.allowAccessRequests,
        settings,
        now,
      });
      if (blockedReason) throw AppError.conflict(blockedReason);

      const req: AccessRequestRecord = {
        id: this.d.access.newId(),
        requesterId,
        ownerId,
        status: 'PENDING',
        message: message?.trim() || null,
        createdAt: now,
        updatedAt: now,
        respondedAt: null,
        cancelledAt: null,
        revokedAt: null,
        actedBy: requesterId,
      };
      tx.putRequest(req);
      tx.putPair({ ...pair, attempts: pair.attempts + 1, pendingRequestId: req.id, lastRequestId: req.id });
      return req;
    });

    await this.d.audit.log({ action: 'ACCESS_REQUESTED', actorId: requesterId, targetUserId: ownerId, entityType: 'ACCESS_REQUEST', entityId: request.id, ...ctx });
    await this.d.notifications.notify(ownerId, 'ACCESS_REQUEST_RECEIVED', {
      actorId: requesterId,
      actorName: requesterRow.displayName,
      entityType: 'ACCESS_REQUEST',
      entityId: request.id,
    });
    return this.toDto(request, requesterId);
  }

  // ------------------------------------------------------------------ transitions

  cancel(requesterId: string, requestId: string, ctx: RequestContext) {
    return this.transition(requestId, requesterId, 'requester', 'PENDING', 'CANCELLED', ctx);
  }

  approve(ownerId: string, requestId: string, ctx: RequestContext) {
    return this.transition(requestId, ownerId, 'owner', 'PENDING', 'APPROVED', ctx);
  }

  reject(ownerId: string, requestId: string, ctx: RequestContext) {
    return this.transition(requestId, ownerId, 'owner', 'PENDING', 'REJECTED', ctx);
  }

  revoke(ownerId: string, requestId: string, ctx: RequestContext) {
    return this.transition(requestId, ownerId, 'owner', 'APPROVED', 'REVOKED', ctx);
  }

  private async transition(
    requestId: string,
    actorId: string,
    role: 'owner' | 'requester',
    from: AccessRequestStatus,
    to: AccessRequestStatus,
    ctx: RequestContext,
  ): Promise<AccessRequestDto> {
    const now = this.d.now();

    if (to === 'APPROVED') {
      // Don't grant access to an account that has since been suspended/deleted.
      const req = await this.d.access.getRequest(requestId);
      if (req && req.ownerId === actorId) {
        const requester = await this.d.users.findById(req.requesterId);
        if (!requester || requester.status !== 'ACTIVE') throw AppError.conflict(ERROR_CODES.TARGET_UNAVAILABLE);
      }
    }

    const updated = await this.d.access.transaction(async (tx) => {
      const req = await tx.getRequest(requestId);
      const party = req && (role === 'owner' ? req.ownerId : req.requesterId);
      // Same error for "doesn't exist" and "not yours" — no IDOR oracle.
      if (!req || party !== actorId) throw AppError.notFound(ERROR_CODES.REQUEST_NOT_FOUND);
      if (req.status !== from) throw AppError.conflict(ERROR_CODES.INVALID_REQUEST_STATE);

      const pair = (await tx.getPair(req.requesterId, req.ownerId)) ?? emptyPair(req.requesterId, req.ownerId);
      const permission = await tx.getPermission(req.ownerId, req.requesterId);

      const next: AccessRequestRecord = { ...req, status: to, updatedAt: now, actedBy: actorId };
      const nextPair: AccessPairRecord = { ...pair };

      switch (to) {
        case 'CANCELLED':
          next.cancelledAt = now;
          nextPair.pendingRequestId = null;
          break;
        case 'REJECTED':
          next.respondedAt = now;
          nextPair.pendingRequestId = null;
          nextPair.lastRejectedAt = now;
          break;
        case 'APPROVED':
          next.respondedAt = now;
          nextPair.pendingRequestId = null;
          tx.putPermission({
            ownerId: req.ownerId,
            granteeId: req.requesterId,
            requestId: req.id,
            grantedAt: now,
            grantedBy: actorId,
            revokedAt: null,
            revokedBy: null,
          });
          break;
        case 'REVOKED':
          next.revokedAt = now;
          nextPair.lastRevokedAt = now;
          if (permission && permission.revokedAt === null) {
            tx.putPermission({ ...permission, revokedAt: now, revokedBy: actorId });
          }
          break;
        default:
          throw new Error(`Unsupported transition to ${to}`);
      }
      tx.putRequest(next);
      tx.putPair(nextPair);
      return next;
    });

    await this.afterTransition(updated, actorId, ctx);
    return this.toDto(updated, actorId);
  }

  private async afterTransition(req: AccessRequestRecord, actorId: string, ctx: RequestContext) {
    const audit = { actorId, entityType: 'ACCESS_REQUEST', entityId: req.id, ...ctx };
    const actorRow = await this.d.profiles.getPublicRow(actorId);
    const notify = { actorId, actorName: actorRow?.displayName ?? null, entityType: 'ACCESS_REQUEST' as const, entityId: req.id };

    switch (req.status) {
      case 'CANCELLED':
        await this.d.audit.log({ action: 'ACCESS_REQUEST_CANCELLED', targetUserId: req.ownerId, ...audit });
        await this.d.notifications.notify(req.ownerId, 'ACCESS_REQUEST_CANCELLED', notify);
        break;
      case 'APPROVED':
        await this.d.audit.log({ action: 'ACCESS_GRANTED', targetUserId: req.requesterId, ...audit });
        await this.d.notifications.notify(req.requesterId, 'ACCESS_REQUEST_APPROVED', notify);
        break;
      case 'REJECTED':
        await this.d.audit.log({ action: 'ACCESS_REJECTED', targetUserId: req.requesterId, ...audit });
        await this.d.notifications.notify(req.requesterId, 'ACCESS_REQUEST_REJECTED', notify);
        break;
      case 'REVOKED':
        await this.d.audit.log({ action: 'ACCESS_REVOKED', targetUserId: req.requesterId, ...audit });
        await this.d.notifications.notify(req.requesterId, 'ACCESS_REVOKED', notify);
        break;
    }
  }

  // ------------------------------------------------------------------ reads

  async listSent(userId: string, q: { page: number; pageSize: number; status?: AccessRequestStatus }): Promise<Paged<AccessRequestDto>> {
    return this.list({ requesterId: userId, status: q.status }, userId, q);
  }

  async listReceived(userId: string, q: { page: number; pageSize: number; status?: AccessRequestStatus }): Promise<Paged<AccessRequestDto>> {
    return this.list({ ownerId: userId, status: q.status }, userId, q);
  }

  private async list(
    filter: { requesterId?: string; ownerId?: string; status?: AccessRequestStatus },
    viewerId: string,
    q: { page: number; pageSize: number },
  ): Promise<Paged<AccessRequestDto>> {
    const page = await this.d.access.list(filter, toPageRequest(q));
    const counterpartIds = page.items.map((r) => (r.ownerId === viewerId ? r.requesterId : r.ownerId));
    const [rows, users] = await Promise.all([
      this.d.profiles.getPublicRows(counterpartIds),
      this.d.users.findManyByIds(counterpartIds),
    ]);
    const available = [...rows.values()].filter((r) => isAvailable(users.get(r.userId)));
    const cards = new Map((await this.d.cards.build(viewerId, available)).map((c) => [c.userId, c]));
    return {
      data: page.items.map((r) => toRequestDto(r, cards.get(r.ownerId === viewerId ? r.requesterId : r.ownerId) ?? null)),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  /** What the viewer may do regarding the target's biodata (drives the profile page CTA). */
  async viewerAccess(viewerId: string, ownerId: string): Promise<ViewerAccessDto> {
    if (viewerId === ownerId) {
      return { status: null, requestId: null, canRequest: false, blockedReason: ERROR_CODES.CANNOT_REQUEST_SELF, retryAfter: null };
    }
    const [pair, permission, privacy, settings] = await Promise.all([
      this.d.access.getPair(viewerId, ownerId),
      this.d.access.getPermission(ownerId, viewerId),
      this.d.privacy.get(ownerId),
      this.d.settings.getAccessRequestSettings(),
    ]);
    const last = pair?.lastRequestId ? await this.d.access.getRequest(pair.lastRequestId) : null;
    const { blockedReason, retryAfter } = evaluateRequestRules({
      pair,
      permission,
      ownerAllowsRequests: privacy.allowAccessRequests,
      settings,
      now: this.d.now(),
    });
    return {
      status: last?.status ?? null,
      requestId: last?.id ?? null,
      canRequest: blockedReason === null,
      blockedReason,
      retryAfter: retryAfter?.toISOString() ?? null,
    };
  }

  private async toDto(req: AccessRequestRecord, viewerId: string): Promise<AccessRequestDto> {
    const otherId = req.ownerId === viewerId ? req.requesterId : req.ownerId;
    const [row, user] = await Promise.all([this.d.profiles.getPublicRow(otherId), this.d.users.findById(otherId)]);
    const card = row && isAvailable(user ?? undefined) ? (await this.d.cards.build(viewerId, [row]))[0]! : null;
    return toRequestDto(req, card);
  }
}

const isAvailable = (u: User | undefined) => !!u && u.status !== 'DELETED' && u.status !== 'SUSPENDED';

function toRequestDto(r: AccessRequestRecord, counterpart: AccessRequestDto['counterpart']): AccessRequestDto {
  return {
    id: r.id,
    status: r.status,
    message: r.message,
    createdAt: r.createdAt.toISOString(),
    respondedAt: r.respondedAt?.toISOString() ?? null,
    cancelledAt: r.cancelledAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    counterpart,
  };
}
