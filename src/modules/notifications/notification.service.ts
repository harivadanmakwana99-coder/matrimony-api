import type { NotificationDto, NotificationType } from '@/shared';
import { newId } from '@/lib/crypto';
import type { Logger } from '@/lib/logger';
import { toPageRequest, type Paged } from '@/lib/pagination';
import type { NotificationRecord, NotificationRepository, PrivacyRepository } from '@/modules/misc/misc.types';
import type { UserRepository } from '@/modules/users/user.repository';
import type { NotificationEmails } from '@/infrastructure/mail/notificationEmails';

export interface NotifyOptions {
  actorId?: string | null;
  actorName?: string | null;
  entityType?: NotificationDto['entityType'];
  entityId?: string | null;
  data?: NotificationDto['data'];
}

export type NotificationEmailSender = Pick<NotificationEmails, 'send'>;

export class NotificationService {
  constructor(
    private readonly d: {
      repo: NotificationRepository;
      users: UserRepository;
      privacy: PrivacyRepository;
      emails: NotificationEmailSender | null;
      logger: Logger;
      now: () => Date;
    },
  ) {}

  /** Best effort: a failed notification never fails the business operation. */
  async notify(userId: string, type: NotificationType, opts: NotifyOptions = {}): Promise<void> {
    try {
      await this.d.repo.create({
        id: newId(),
        userId,
        type,
        actorId: opts.actorId ?? null,
        actorName: opts.actorName ?? null,
        entityType: opts.entityType ?? null,
        entityId: opts.entityId ?? null,
        data: opts.data ?? {},
        readAt: null,
        createdAt: this.d.now(),
      });
    } catch (err) {
      this.d.logger.error({ err, type }, 'Failed to create notification');
    }

    if (!this.d.emails) return;
    try {
      const [prefs, user] = await Promise.all([this.d.privacy.get(userId), this.d.users.findById(userId)]);
      if (!prefs.emailNotifications || !user || user.status !== 'ACTIVE' || !user.emailVerifiedAt) return;
      await this.d.emails.send(
        { email: user.email, name: user.fullName, lang: user.preferredLanguage },
        type,
        opts.actorName ?? '',
      );
    } catch (err) {
      this.d.logger.error({ err, type }, 'Failed to send notification email');
    }
  }

  async list(userId: string, q: { page: number; pageSize: number; unreadOnly: boolean }): Promise<Paged<NotificationDto>> {
    const page = await this.d.repo.list(userId, q.unreadOnly, toPageRequest(q));
    return { data: page.items.map(toDto), meta: { page: q.page, pageSize: q.pageSize, total: page.total } };
  }

  unreadCount(userId: string) {
    return this.d.repo.unreadCount(userId);
  }

  markRead(userId: string, id: string) {
    return this.d.repo.markRead(userId, id, this.d.now());
  }

  markAllRead(userId: string) {
    return this.d.repo.markAllRead(userId, this.d.now());
  }
}

function toDto(n: NotificationRecord): NotificationDto {
  return {
    id: n.id,
    type: n.type,
    actor: n.actorId ? { userId: n.actorId, displayName: n.actorName ?? '' } : null,
    entityType: n.entityType,
    entityId: n.entityId,
    data: n.data,
    readAt: n.readAt?.toISOString() ?? null,
    createdAt: n.createdAt.toISOString(),
  };
}
