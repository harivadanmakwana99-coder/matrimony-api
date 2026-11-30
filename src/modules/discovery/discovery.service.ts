import {
  ERROR_CODES,
  type Gender,
  type ProfileCardDto,
  type PublicProfileDto,
  type SearchProfilesQuery,
} from '@/shared';
import { AppError } from '@/lib/errors';
import { toPageRequest, type Paged } from '@/lib/pagination';
import type { AccessService } from '@/modules/access/access.service';
import type { AccessRepository } from '@/modules/access/access.types';
import type { CardBuilder } from '@/modules/profiles/cardBuilder';
import { visiblePhotos } from '@/modules/profiles/profile.service';
import type {
  DocumentRepository,
  PhotoRepository,
  ProfileRecord,
  ProfileRepository,
  ProfileSearchCriteria,
  PublicProfileRow,
} from '@/modules/profiles/profile.types';
import type { UserRepository } from '@/modules/users/user.repository';
import type { User } from '@/modules/users/user.types';

export interface DiscoveryServiceDeps {
  users: UserRepository;
  profiles: ProfileRepository;
  photos: PhotoRepository;
  documents: DocumentRepository;
  access: AccessRepository;
  accessService: AccessService;
  cards: CardBuilder;
  now: () => Date;
}

const opposite = (g: Gender): Gender => (g === 'MALE' ? 'FEMALE' : 'MALE');

export class DiscoveryService {
  constructor(private readonly d: DiscoveryServiceDeps) {}

  async search(viewerId: string, q: SearchProfilesQuery): Promise<Paged<ProfileCardDto>> {
    const viewer = await this.viewerProfile(viewerId);
    const criteria: ProfileSearchCriteria = {
      gender: opposite(viewer.basic!.gender),
      excludeUserIds: [viewerId],
      ageMin: q.ageMin,
      ageMax: q.ageMax,
      heightMin: q.heightMin,
      heightMax: q.heightMax,
      city: q.city,
      state: q.state,
      community: q.community,
      educations: q.education ? [q.education] : undefined,
      professions: q.profession ? [q.profession] : undefined,
      maritalStatuses: q.maritalStatus ? [q.maritalStatus] : undefined,
      religions: q.religion ? [q.religion] : undefined,
      motherTongue: q.motherTongue,
      gol: q.gol,
      sort: q.sort,
      now: this.d.now(),
    };
    const page = await this.d.profiles.search(criteria, toPageRequest(q));
    return {
      data: await this.d.cards.build(viewerId, page.items),
      meta: { page: q.page, pageSize: q.pageSize, total: page.total },
    };
  }

  /** Profiles matching the viewer's partner preferences; falls back to newest. */
  async suggested(viewerId: string, limit: number): Promise<ProfileCardDto[]> {
    const viewer = await this.viewerProfile(viewerId);
    const p = viewer.preferences;
    const base = { gender: opposite(viewer.basic!.gender), excludeUserIds: [viewerId], sort: 'newest' as const, now: this.d.now() };
    let page = p
      ? await this.d.profiles.search(
          {
            ...base,
            ageMin: p.ageMin,
            ageMax: p.ageMax,
            heightMin: p.heightMinCm ?? undefined,
            heightMax: p.heightMaxCm ?? undefined,
            educations: p.educations.length ? p.educations : undefined,
            professions: p.professions.length ? p.professions : undefined,
            maritalStatuses: p.maritalStatuses.length ? p.maritalStatuses : undefined,
            religions: p.religions.length ? p.religions : undefined,
            locations: p.locations.length ? p.locations : undefined,
          },
          { offset: 0, limit },
        )
      : null;
    if (!page || page.items.length === 0) page = await this.d.profiles.search(base, { offset: 0, limit });
    return this.d.cards.build(viewerId, page.items);
  }

  async recent(viewerId: string, limit: number): Promise<ProfileCardDto[]> {
    const viewer = await this.viewerProfile(viewerId);
    const page = await this.d.profiles.search(
      { gender: opposite(viewer.basic!.gender), excludeUserIds: [viewerId], sort: 'newest', now: this.d.now() },
      { offset: 0, limit },
    );
    return this.d.cards.build(viewerId, page.items);
  }

  /** Limited public profile. 404 for hidden/unavailable/same-gender profiles (no existence oracle). */
  async getPublic(viewerId: string, targetId: string): Promise<PublicProfileDto> {
    const viewer = await this.viewerProfile(viewerId);
    const [row, user] = await Promise.all([this.d.profiles.getPublicRow(targetId), this.d.users.findById(targetId)]);
    const isSelf = viewerId === targetId;
    const visible =
      row &&
      user &&
      (isSelf || (row.isSearchable && user.status === 'ACTIVE' && row.gender === opposite(viewer.basic!.gender)));
    if (!visible) throw AppError.notFound(ERROR_CODES.PROFILE_NOT_FOUND);
    const record = await this.d.profiles.get(targetId);
    return this.buildPublicProfile(viewerId, row, record!, user);
  }

  /** Assemble the public profile view. Callers must have authorized visibility already. */
  async buildPublicProfile(viewerId: string, row: PublicProfileRow, record: ProfileRecord, user: User): Promise<PublicProfileDto> {
    const isSelf = viewerId === row.userId;
    const [card] = await this.d.cards.build(viewerId, [row]);
    const [photos, doc, access, grant] = await Promise.all([
      this.d.photos.listByUser(row.userId),
      this.d.documents.getByUser(row.userId),
      this.d.accessService.viewerAccess(viewerId, row.userId),
      isSelf ? Promise.resolve(null) : this.d.access.getPermission(row.userId, viewerId),
    ]);
    const level = await this.d.cards.photoLevel(row, isSelf, !!grant && grant.revokedAt === null);
    const visible = visiblePhotos(photos);
    return {
      ...card!,
      aboutMe: record.personal?.aboutMe ?? null,
      religion: record.personal?.religion ?? null,
      community: record.personal?.community ?? null,
      motherTongue: record.personal?.motherTongue ?? null,
      // All photos only with approved access; otherwise just the card's main photo (or none).
      photos: level === 'ALL' ? await Promise.all(visible.map((p) => this.d.cards.signPhoto(p.storagePath))) : [],
      totalPhotos: visible.length,
      hasBiodata: !!doc && doc.moderationStatus !== 'REJECTED',
      joinedAt: user.createdAt.toISOString(),
      access,
    };
  }

  /** The viewer needs their own basic info (gender) before browsing. */
  private async viewerProfile(viewerId: string): Promise<ProfileRecord> {
    const record = await this.d.profiles.get(viewerId);
    if (!record?.basic) throw AppError.badRequest(ERROR_CODES.BASIC_INFO_REQUIRED);
    return record;
  }
}
