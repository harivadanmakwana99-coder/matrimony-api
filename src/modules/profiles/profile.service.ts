import { createHash } from 'node:crypto';
import {
  ageFromDob,
  ERROR_CODES,
  LIMITS,
  type BiodataDocumentDto,
  type MyProfileDto,
  type PhotoDto,
  type PrivacySettingsDto,
  type ProfileCompletionDto,
  type SignedUrlDto,
} from '@/shared';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/crypto';
import { sanitizeFileName, sniffFileType } from '@/lib/fileType';
import type { Logger } from '@/lib/logger';
import type { AuditLogger } from '@/modules/audit/audit.service';
import type { RequestContext } from '@/modules/auth/auth.service';
import type { PrivacyRepository } from '@/modules/misc/misc.types';
import type { UserRepository } from '@/modules/users/user.repository';
import { isFullyVerified, type User } from '@/modules/users/user.types';
import type { ImageProcessor } from '@/infrastructure/images/imageProcessor';
import type { FileStorage } from '@/infrastructure/storage/fileStorage';
import type {
  BasicSection,
  CareerSection,
  DocumentRecord,
  DocumentRepository,
  PersonalSection,
  PhotoRecord,
  PhotoRepository,
  PreferencesSection,
  ProfileRecord,
  ProfileRepository,
  PublicProfileRow,
} from './profile.types';

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

export interface ProfileServiceDeps {
  users: UserRepository;
  profiles: ProfileRepository;
  photos: PhotoRepository;
  documents: DocumentRepository;
  privacy: PrivacyRepository;
  storage: FileStorage;
  images: ImageProcessor;
  audit: AuditLogger;
  logger: Logger;
  now: () => Date;
}

/** Weights sum to 100. */
const WEIGHTS = { basic: 25, career: 20, personal: 20, preferences: 15, photo: 10, biodata: 10 } as const;

/** '' → null for optional text; keeps everything else as-is. */
function nullifyEmpty<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = v === undefined || (typeof v === 'string' && v.trim() === '') ? null : v;
  }
  return out as T;
}

const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0] ?? fullName;

export const visiblePhotos = (photos: PhotoRecord[]) =>
  photos.filter((p) => p.moderationStatus !== 'REJECTED').sort((a, b) => a.sortOrder - b.sortOrder);

export class ProfileService {
  constructor(private readonly d: ProfileServiceDeps) {}

  // ------------------------------------------------------------------ read

  /** Older records may predate the ગોળ field. */
  private normalize(record: ProfileRecord | null): ProfileRecord | null {
    if (record?.personal && record.personal.gol === undefined) record.personal = { ...record.personal, gol: null };
    return record;
  }

  async getMine(userId: string): Promise<MyProfileDto> {
    const user = await this.requireUser(userId);
    const [record, photos, doc, privacy] = await Promise.all([
      this.d.profiles.get(userId).then((r) => this.normalize(r)),
      this.d.photos.listByUser(userId),
      this.d.documents.getByUser(userId),
      this.d.privacy.get(userId),
    ]);
    return this.toMyProfileDto(user, record, photos, doc, privacy);
  }

  async toMyProfileDto(
    user: User,
    record: ProfileRecord | null,
    photos: PhotoRecord[],
    doc: DocumentRecord | null,
    privacy: PrivacySettingsDto,
  ): Promise<MyProfileDto> {
    const now = this.d.now();
    const sorted = [...photos].sort((a, b) => a.sortOrder - b.sortOrder);
    return {
      userId: user.id,
      account: { email: user.email, mobile: user.mobile },
      basic: record?.basic ? { ...record.basic, fullName: user.fullName, age: ageFromDob(record.basic.dateOfBirth, now) } : null,
      career: record?.career ?? null,
      personal: record?.personal ?? null,
      preferences: record?.preferences ?? null,
      photos: await Promise.all(sorted.map((p) => this.photoDto(p))),
      biodata: doc ? documentDto(doc) : null,
      completion: computeCompletion(user, record, photos, doc, privacy),
      isVerified: record?.isVerified ?? false,
    };
  }

  // ------------------------------------------------------------------ wizard steps

  async saveBasic(userId: string, input: BasicSection & { fullName: string }): Promise<MyProfileDto> {
    await this.requireUser(userId);
    const { fullName, ...rest } = input;
    const section = nullifyEmpty({ ...rest }) as BasicSection;
    await this.d.profiles.saveSection(userId, 'basic', section);
    await this.d.users.update(userId, { fullName, gender: section.gender });
    return this.afterChange(userId);
  }

  async saveCareer(userId: string, input: CareerSection) {
    await this.requireBasic(userId);
    await this.d.profiles.saveSection(userId, 'career', nullifyEmpty({ ...input }));
    return this.afterChange(userId);
  }

  async savePersonal(userId: string, input: PersonalSection) {
    await this.requireBasic(userId);
    const section = nullifyEmpty({ ...input });
    section.languagesKnown = [...new Set(input.languagesKnown ?? [])];
    await this.d.profiles.saveSection(userId, 'personal', section);
    return this.afterChange(userId);
  }

  async savePreferences(userId: string, input: PreferencesSection) {
    await this.requireBasic(userId);
    const section = nullifyEmpty({ ...input });
    section.locations = [...new Set((input.locations ?? []).map((l) => l.trim()).filter(Boolean))];
    await this.d.profiles.saveSection(userId, 'preferences', section);
    return this.afterChange(userId);
  }

  // ------------------------------------------------------------------ photos

  async addPhoto(userId: string, file: UploadedFile | undefined, ctx: RequestContext): Promise<MyProfileDto> {
    await this.requireUser(userId);
    if (!file) throw AppError.badRequest(ERROR_CODES.FILE_REQUIRED);
    if (file.size > LIMITS.photos.maxBytes) throw new AppError(413, ERROR_CODES.FILE_TOO_LARGE);
    const type = sniffFileType(file.buffer);
    if (!type || !(LIMITS.photos.mimeTypes as readonly string[]).includes(type)) {
      throw AppError.badRequest(ERROR_CODES.FILE_TYPE_NOT_ALLOWED);
    }

    const existing = await this.d.photos.listByUser(userId);
    if (existing.length >= LIMITS.photos.maxCount) throw AppError.badRequest(ERROR_CODES.PHOTO_LIMIT_REACHED);

    let processed;
    try {
      processed = await this.d.images.normalize(file.buffer);
    } catch {
      throw AppError.badRequest(ERROR_CODES.FILE_TYPE_NOT_ALLOWED);
    }

    const id = newId();
    const storagePath = `users/${userId}/photos/${id}.webp`;
    await this.d.storage.upload(storagePath, processed.data, processed.contentType, { ownerId: userId });
    await this.d.photos.create({
      id,
      userId,
      storagePath,
      contentType: processed.contentType,
      sizeBytes: processed.data.length,
      isPrimary: !existing.some((p) => p.isPrimary && p.moderationStatus !== 'REJECTED'),
      sortOrder: existing.reduce((m, p) => Math.max(m, p.sortOrder), -1) + 1,
      moderationStatus: 'PENDING',
      moderatedBy: null,
      moderatedAt: null,
      rejectionReason: null,
      createdAt: this.d.now(),
    });
    if (!existing.some((p) => p.isPrimary)) await this.ensureSinglePrimary(userId, id);

    await this.d.audit.log({ action: 'PHOTO_UPLOADED', actorId: userId, targetUserId: userId, entityType: 'PHOTO', entityId: id, ...ctx });
    return this.afterChange(userId);
  }

  async updatePhoto(userId: string, photoId: string, patch: { isPrimary?: true; sortOrder?: number }) {
    const photo = await this.requireOwnPhoto(userId, photoId);
    if (patch.isPrimary) {
      if (photo.moderationStatus === 'REJECTED') throw AppError.badRequest(ERROR_CODES.VALIDATION_ERROR);
      await this.ensureSinglePrimary(userId, photoId);
    }
    if (patch.sortOrder !== undefined) await this.d.photos.update(photoId, { sortOrder: patch.sortOrder });
    return this.afterChange(userId);
  }

  async deletePhoto(userId: string, photoId: string, ctx: RequestContext) {
    const photo = await this.requireOwnPhoto(userId, photoId);
    await this.d.photos.delete(photoId);
    await this.safeDeleteFile(photo.storagePath);
    if (photo.isPrimary) {
      const next = visiblePhotos(await this.d.photos.listByUser(userId))[0];
      if (next) await this.ensureSinglePrimary(userId, next.id);
    }
    await this.d.audit.log({ action: 'PHOTO_DELETED', actorId: userId, targetUserId: userId, entityType: 'PHOTO', entityId: photoId, ...ctx });
    return this.afterChange(userId);
  }

  private async ensureSinglePrimary(userId: string, primaryId: string) {
    const photos = await this.d.photos.listByUser(userId);
    await Promise.all(
      photos
        .filter((p) => p.isPrimary !== (p.id === primaryId))
        .map((p) => this.d.photos.update(p.id, { isPrimary: p.id === primaryId })),
    );
  }

  // ------------------------------------------------------------------ biodata document

  async uploadBiodata(userId: string, file: UploadedFile | undefined, ctx: RequestContext): Promise<MyProfileDto> {
    await this.requireUser(userId);
    if (!file) throw AppError.badRequest(ERROR_CODES.FILE_REQUIRED);
    if (file.size > LIMITS.biodata.maxBytes) throw new AppError(413, ERROR_CODES.FILE_TOO_LARGE);
    if (sniffFileType(file.buffer) !== 'application/pdf') throw AppError.badRequest(ERROR_CODES.FILE_TYPE_NOT_ALLOWED);

    const previous = await this.d.documents.getByUser(userId);
    const id = newId();
    const storagePath = `users/${userId}/biodata/${id}.pdf`;
    await this.d.storage.upload(storagePath, file.buffer, 'application/pdf', { ownerId: userId });
    await this.d.documents.create({
      id,
      userId,
      storagePath,
      fileName: sanitizeFileName(file.originalname, 'biodata.pdf'),
      contentType: 'application/pdf',
      sizeBytes: file.size,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      moderationStatus: 'PENDING',
      moderatedBy: null,
      moderatedAt: null,
      rejectionReason: null,
      createdAt: this.d.now(),
    });
    if (previous) {
      await this.d.documents.delete(previous.id);
      await this.safeDeleteFile(previous.storagePath);
    }
    await this.d.audit.log({ action: 'BIODATA_UPLOADED', actorId: userId, targetUserId: userId, entityType: 'DOCUMENT', entityId: id, ...ctx });
    return this.afterChange(userId);
  }

  async deleteBiodata(userId: string, ctx: RequestContext) {
    const doc = await this.d.documents.getByUser(userId);
    if (!doc) throw AppError.notFound(ERROR_CODES.NO_BIODATA);
    await this.d.documents.delete(doc.id);
    await this.safeDeleteFile(doc.storagePath);
    await this.d.audit.log({ action: 'BIODATA_DELETED', actorId: userId, targetUserId: userId, entityType: 'DOCUMENT', entityId: doc.id, ...ctx });
    return this.afterChange(userId);
  }

  async ownBiodataUrl(userId: string, disposition: 'inline' | 'attachment'): Promise<SignedUrlDto> {
    const doc = await this.d.documents.getByUser(userId);
    if (!doc) throw AppError.notFound(ERROR_CODES.NO_BIODATA);
    const signed = await this.d.storage.getSignedReadUrl(doc.storagePath, {
      expiresInSeconds: LIMITS.signedUrl.biodata,
      disposition,
      downloadFileName: doc.fileName,
    });
    return { url: signed.url, expiresAt: signed.expiresAt.toISOString() };
  }

  // ------------------------------------------------------------------ derived state

  /**
   * Recompute completion and the public search projection. Call after ANY change
   * that affects visibility: profile edits, photos, privacy, verification, status.
   */
  async refresh(userId: string): Promise<void> {
    const user = await this.d.users.findById(userId);
    const record = await this.d.profiles.get(userId);
    if (!user || user.status === 'DELETED' || !record?.basic) {
      await this.d.profiles.savePublicRow(userId, null);
      return;
    }
    const [photos, doc, privacy] = await Promise.all([
      this.d.photos.listByUser(userId),
      this.d.documents.getByUser(userId),
      this.d.privacy.get(userId),
    ]);
    const completion = computeCompletion(user, record, photos, doc, privacy);
    const visible = visiblePhotos(photos);
    const primary = visible.find((p) => p.isPrimary) ?? visible[0] ?? null;
    const b = record.basic;

    const row: Omit<PublicProfileRow, 'createdAt' | 'updatedAt'> = {
      userId,
      displayName: b.displayName || firstName(user.fullName),
      gender: b.gender,
      dateOfBirth: b.dateOfBirth,
      heightCm: b.heightCm,
      maritalStatus: b.maritalStatus,
      city: b.city,
      state: b.state,
      country: b.country,
      highestEducation: record.career?.highestEducation ?? null,
      profession: record.career?.profession ?? null,
      religion: record.personal?.religion ?? null,
      gol: record.personal?.gol ?? null,
      community: record.personal?.community ?? null,
      motherTongue: record.personal?.motherTongue ?? null,
      shortIntro: record.personal?.aboutMe ? truncate(record.personal.aboutMe, 200) : null,
      isVerified: record.isVerified,
      isSearchable: completion.isSearchable,
      completionPercent: completion.percent,
      primaryPhotoPath: primary?.storagePath ?? null,
      photoVisibility: privacy.photoVisibility,
    };
    await this.d.profiles.savePublicRow(userId, row);
  }

  private async afterChange(userId: string): Promise<MyProfileDto> {
    await this.refresh(userId);
    return this.getMine(userId);
  }

  async photoDto(p: PhotoRecord): Promise<PhotoDto> {
    const signed = await this.d.storage.getSignedReadUrl(p.storagePath, {
      expiresInSeconds: LIMITS.signedUrl.photo,
      disposition: 'inline',
    });
    return {
      id: p.id,
      url: signed.url,
      isPrimary: p.isPrimary,
      sortOrder: p.sortOrder,
      moderationStatus: p.moderationStatus,
      createdAt: p.createdAt.toISOString(),
    };
  }

  // ------------------------------------------------------------------ helpers

  private async requireUser(userId: string): Promise<User> {
    const user = await this.d.users.findById(userId);
    if (!user) throw AppError.unauthorized();
    return user;
  }

  private async requireBasic(userId: string): Promise<void> {
    const record = await this.d.profiles.get(userId);
    if (!record?.basic) throw AppError.badRequest(ERROR_CODES.BASIC_INFO_REQUIRED);
  }

  private async requireOwnPhoto(userId: string, photoId: string): Promise<PhotoRecord> {
    const photo = await this.d.photos.get(photoId);
    // Same error whether it doesn't exist or belongs to someone else (no IDOR oracle).
    if (!photo || photo.userId !== userId) throw AppError.notFound(ERROR_CODES.PHOTO_NOT_FOUND);
    return photo;
  }

  private async safeDeleteFile(path: string) {
    try {
      await this.d.storage.delete(path);
    } catch (err) {
      this.d.logger.error({ err, path }, 'Failed to delete stored file');
    }
  }
}

export function documentDto(doc: DocumentRecord): BiodataDocumentDto {
  return {
    id: doc.id,
    fileName: doc.fileName,
    sizeBytes: doc.sizeBytes,
    contentType: doc.contentType,
    moderationStatus: doc.moderationStatus,
    uploadedAt: doc.createdAt.toISOString(),
  };
}

export function computeCompletion(
  user: User,
  record: ProfileRecord | null,
  photos: PhotoRecord[],
  doc: DocumentRecord | null,
  privacy: PrivacySettingsDto,
): ProfileCompletionDto {
  const hasPhoto = visiblePhotos(photos).length > 0;
  const hasDoc = !!doc && doc.moderationStatus !== 'REJECTED';
  const steps = {
    basic: !!record?.basic,
    career: !!record?.career,
    personal: !!record?.personal,
    preferences: !!record?.preferences,
    media: hasPhoto && hasDoc,
  };
  const percent =
    (steps.basic ? WEIGHTS.basic : 0) +
    (steps.career ? WEIGHTS.career : 0) +
    (steps.personal ? WEIGHTS.personal : 0) +
    (steps.preferences ? WEIGHTS.preferences : 0) +
    (hasPhoto ? WEIGHTS.photo : 0) +
    (hasDoc ? WEIGHTS.biodata : 0);
  const isSearchable =
    steps.basic &&
    steps.career &&
    steps.personal &&
    isFullyVerified(user) &&
    user.status === 'ACTIVE' &&
    privacy.profileVisibility === 'ALL_MEMBERS';
  return { percent, steps, isSearchable };
}

const truncate = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
