import type { DashboardSummaryDto } from '@/shared';
import type { AccessRepository } from '@/modules/access/access.types';
import type { DiscoveryService } from '@/modules/discovery/discovery.service';
import type { NotificationRepository } from '@/modules/misc/misc.types';
import type { ProfileService } from '@/modules/profiles/profile.service';
import type { UserRepository } from '@/modules/users/user.repository';
import { isFullyVerified } from '@/modules/users/user.types';

export class DashboardService {
  constructor(
    private readonly d: {
      users: UserRepository;
      access: AccessRepository;
      notifications: NotificationRepository;
      profileService: ProfileService;
      discovery: DiscoveryService;
    },
  ) {}

  async summary(userId: string): Promise<DashboardSummaryDto> {
    const [user, profile] = await Promise.all([this.d.users.findById(userId), this.d.profileService.getMine(userId)]);
    const canDiscover = !!user && isFullyVerified(user) && user.status === 'ACTIVE' && !!profile.basic;

    const [receivedPending, sentPending, grantedByMe, grantedToMe, unreadNotifications, suggested, recent] = await Promise.all([
      this.d.access.count({ ownerId: userId, status: 'PENDING' }),
      this.d.access.count({ requesterId: userId, status: 'PENDING' }),
      this.d.access.countActiveGrants({ ownerId: userId }),
      this.d.access.countActiveGrants({ granteeId: userId }),
      this.d.notifications.unreadCount(userId),
      canDiscover ? this.d.discovery.suggested(userId, 8) : Promise.resolve([]),
      canDiscover ? this.d.discovery.recent(userId, 8) : Promise.resolve([]),
    ]);

    return {
      completion: profile.completion,
      counts: { receivedPending, sentPending, grantedByMe, grantedToMe, unreadNotifications },
      suggested,
      recent,
    };
  }
}
