import { ageFromDob, ERROR_CODES, LIMITS, type BiodataViewDto, type SignedUrlDto } from '@/shared';
import { AppError } from '@/lib/errors';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { DiscoveryService } from '@/modules/discovery/discovery.service';
import type { PrivacyRepository } from '@/modules/misc/misc.types';
import type { DocumentRepository, ProfileRepository } from '@/modules/profiles/profile.types';
import type { UserRepository } from '@/modules/users/user.repository';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';
import { isActiveGrant, type AccessPermissionRecord, type AccessRepository } from './access.types';

export interface BiodataServiceDeps {
  access: AccessRepository;
  users: UserRepository;
  profiles: ProfileRepository;
  documents: DocumentRepository;
  privacy: PrivacyRepository;
  storage: FileStorage;
  discovery: DiscoveryService;
  audit: AuditLogger;
  now: () => Date;
}

/**
 * Protected biodata. Authorization is evaluated on EVERY call against the
 * current permission and account state — never cached, never trusted from
 * the client. Document bytes are only reachable via 5-minute signed URLs.
 */
export class BiodataService {
  constructor(private readonly d: BiodataServiceDeps) {}

  private async authorize(viewerId: string, ownerId: string): Promise<AccessPermissionRecord | null> {
    const isOwner = viewerId === ownerId;
    const [owner, permission] = await Promise.all([
      this.d.users.findById(ownerId),
      isOwner ? Promise.resolve(null) : this.d.access.getPermission(ownerId, viewerId),
    ]);
    if (!owner || owner.status === 'DELETED') throw AppError.forbidden(ERROR_CODES.ACCESS_DENIED);
    if (isOwner) return null;
    // Owner deactivation/suspension pauses all access immediately.
    if (owner.status !== 'ACTIVE' || !isActiveGrant(permission)) throw AppError.forbidden(ERROR_CODES.ACCESS_DENIED);
    return permission;
  }

  async view(viewerId: string, ownerId: string, ctx: RequestContext): Promise<BiodataViewDto> {
    const permission = await this.authorize(viewerId, ownerId);
    const [owner, record, row, doc, privacy] = await Promise.all([
      this.d.users.findById(ownerId),
      this.d.profiles.get(ownerId),
      this.d.profiles.getPublicRow(ownerId),
      this.d.documents.getByUser(ownerId),
      this.d.privacy.get(ownerId),
    ]);
    if (!owner || !record?.basic || !row) throw AppError.forbidden(ERROR_CODES.ACCESS_DENIED);

    const profile = await this.d.discovery.buildPublicProfile(viewerId, row, record, owner);
    const isOwner = viewerId === ownerId;

    if (!isOwner) {
      await this.d.audit.log({ action: 'BIODATA_VIEWED', actorId: viewerId, targetUserId: ownerId, entityType: 'PROFILE', entityId: ownerId, ...ctx });
    }

    return {
      profile,
      basic: { ...record.basic, fullName: owner.fullName, age: ageFromDob(record.basic.dateOfBirth, this.d.now()) },
      career: record.career,
      personal: record.personal,
      preferences: record.preferences,
      // Contact details require explicit opt-in by the owner, even for approved members.
      contact: {
        mobile: isOwner || privacy.mobileVisibility === 'APPROVED_ONLY' ? owner.mobile : null,
        email: isOwner || privacy.emailVisibility === 'APPROVED_ONLY' ? owner.email : null,
      },
      hasDocument: !!doc && doc.moderationStatus !== 'REJECTED',
      grantedAt: permission?.grantedAt.toISOString() ?? null,
    };
  }

  async documentUrl(viewerId: string, ownerId: string, disposition: 'inline' | 'attachment', ctx: RequestContext): Promise<SignedUrlDto> {
    await this.authorize(viewerId, ownerId);
    const doc = await this.d.documents.getByUser(ownerId);
    if (!doc || doc.moderationStatus === 'REJECTED') throw AppError.notFound(ERROR_CODES.NO_BIODATA);

    const signed = await this.d.storage.getSignedReadUrl(doc.storagePath, {
      expiresInSeconds: LIMITS.signedUrl.biodata,
      disposition,
      downloadFileName: doc.fileName,
    });
    await this.d.audit.log({
      action: 'BIODATA_DOCUMENT_ACCESSED',
      actorId: viewerId,
      targetUserId: ownerId,
      entityType: 'DOCUMENT',
      entityId: doc.id,
      metadata: { disposition },
      ...ctx,
    });
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
  }
}
