import { ageFromDob, LIMITS, type PhotosBeforeApproval, type PhotoVisibility, type ProfileCardDto } from '@/shared';
import type { AccessRepository } from '@/modules/access/access.types';
import type { SettingsService } from '@/modules/settings/settings.service';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';
import type { PublicProfileRow } from './profile.types';

/** How much of a member's photos a viewer may see. */
export type PhotoLevel = 'ALL' | 'PRIMARY' | 'NONE';

/**
 * Single source of truth for photo visibility:
 *  - the owner always sees everything;
 *  - the member's own choice wins (HIDDEN → nobody else; APPROVED_ONLY → approved members only);
 *  - approved members (active grant) see ALL photos;
 *  - everyone else sees just the main photo, or nothing when the admin setting
 *    `photosBeforeApproval` is NONE.
 */
export function photoLevel(
  visibility: PhotoVisibility,
  policy: PhotosBeforeApproval,
  isOwner: boolean,
  hasGrant: boolean,
): PhotoLevel {
  if (isOwner) return 'ALL';
  if (visibility === 'HIDDEN') return 'NONE';
  if (hasGrant) return 'ALL';
  if (visibility === 'APPROVED_ONLY' || policy === 'NONE') return 'NONE';
  return 'PRIMARY';
}

/**
 * Builds the public card — the ONLY profile shape used in listings.
 * Photos are short-lived signed URLs, included only when `photoLevel` allows.
 */
export class CardBuilder {
  constructor(
    private readonly storage: FileStorage,
    private readonly access: AccessRepository,
    private readonly settings: SettingsService,
    private readonly now: () => Date,
  ) {}

  async photoLevel(row: Pick<PublicProfileRow, 'photoVisibility'>, isOwner: boolean, hasGrant: boolean): Promise<PhotoLevel> {
    const { photosBeforeApproval } = await this.settings.getAccessRequestSettings();
    return photoLevel(row.photoVisibility, photosBeforeApproval, isOwner, hasGrant);
  }

  async build(viewerId: string, rows: PublicProfileRow[]): Promise<ProfileCardDto[]> {
    const { photosBeforeApproval } = await this.settings.getAccessRequestSettings();
    const withPhoto = rows.filter((r) => r.primaryPhotoPath && r.userId !== viewerId);
    const grants = withPhoto.length
      ? await this.access.activeGrantOwners(viewerId, withPhoto.map((r) => r.userId))
      : new Set<string>();

    return Promise.all(
      rows.map(async (r) => {
        const level = photoLevel(r.photoVisibility, photosBeforeApproval, r.userId === viewerId, grants.has(r.userId));
        return {
          userId: r.userId,
          displayName: r.displayName,
          age: ageFromDob(r.dateOfBirth, this.now()),
          heightCm: r.heightCm,
          city: r.city,
          state: r.state,
          maritalStatus: r.maritalStatus,
          gol: r.gol ?? null,
          highestEducation: r.highestEducation,
          profession: r.profession,
          shortIntro: r.shortIntro,
          photoUrl: r.primaryPhotoPath && level !== 'NONE' ? await this.signPhoto(r.primaryPhotoPath) : null,
          isVerified: r.isVerified,
        };
      }),
    );
  }

  async signPhoto(path: string): Promise<string> {
    const { url } = await this.storage.getSignedReadUrl(path, {
      expiresInSeconds: LIMITS.signedUrl.photo,
      disposition: 'inline',
    });
    return url;
  }
}
