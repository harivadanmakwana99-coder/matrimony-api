import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { ageFromDob, type ModerationStatus, type PrivacySettingsDto } from '@/shared';
import type { PrivacyRepository } from '@/modules/misc/misc.types';
import { DEFAULT_PRIVACY } from '@/modules/misc/misc.types';
import type {
  DocumentPatch,
  DocumentRecord,
  DocumentRepository,
  PhotoPatch,
  PhotoRecord,
  PhotoRepository,
  ProfileRecord,
  ProfileRepository,
  ProfileSearchCriteria,
  ProfileSections,
  PublicProfileRow,
  SectionName,
} from '@/modules/profiles/profile.types';
import type { Page, PageRequest } from '@/modules/users/user.types';
import { COLLECTIONS, fromFs, getMany, pageQuery, toDate, toDateRequired } from './collections';

/**
 * Upper bound of candidate profiles scanned per search. Firestore can't combine
 * many range/inequality filters, so we narrow with equality filters in the
 * query (gender + searchable) and filter the rest in memory. Fine for tens of
 * thousands of profiles; the Postgres implementation will do this in SQL.
 */
const SEARCH_SCAN_LIMIT = 3000;

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export class FirestoreProfileRepository implements ProfileRepository {
  constructor(private readonly db: Firestore) {}

  private get details() {
    return this.db.collection(COLLECTIONS.profileDetails);
  }
  private get rows() {
    return this.db.collection(COLLECTIONS.profiles);
  }

  async get(userId: string): Promise<ProfileRecord | null> {
    const snap = await this.details.doc(userId).get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      userId,
      basic: d.basic ?? null,
      career: d.career ?? null,
      personal: d.personal ?? null,
      preferences: d.preferences ?? null,
      isVerified: d.isVerified ?? false,
      verifiedAt: toDate(d.verifiedAt),
      verifiedBy: d.verifiedBy ?? null,
      createdAt: toDateRequired(d.createdAt),
      updatedAt: toDateRequired(d.updatedAt),
    };
  }

  async saveSection<K extends SectionName>(userId: string, section: K, data: NonNullable<ProfileSections[K]>) {
    const ref = this.details.doc(userId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) {
        tx.update(ref, { [section]: data, updatedAt: FieldValue.serverTimestamp() });
      } else {
        tx.create(ref, {
          basic: null,
          career: null,
          personal: null,
          preferences: null,
          isVerified: false,
          [section]: data,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  }

  async setVerified(userId: string, verified: boolean, by: string, at: Date) {
    await this.details.doc(userId).update({
      isVerified: verified,
      verifiedBy: verified ? by : null,
      verifiedAt: verified ? at : null,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  async savePublicRow(userId: string, row: Omit<PublicProfileRow, 'createdAt' | 'updatedAt'> | null) {
    const ref = this.rows.doc(userId);
    if (!row) {
      await ref.delete();
      return;
    }
    const existing = await ref.get();
    await ref.set({
      ...row,
      // lowercase copies for case-insensitive equality matching
      cityKey: norm(row.city),
      stateKey: norm(row.state),
      communityKey: norm(row.community),
      createdAt: existing.exists ? existing.get('createdAt') : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  }

  async getPublicRow(userId: string) {
    const snap = await this.rows.doc(userId).get();
    return snap.exists ? mapRow(snap.id, snap.data()!) : null;
  }

  async getPublicRows(userIds: string[]) {
    const snaps = await getMany(this.db, [...new Set(userIds)].map((id) => this.rows.doc(id)));
    const out = new Map<string, PublicProfileRow>();
    for (const s of snaps) if (s.exists) out.set(s.id, mapRow(s.id, s.data()!));
    return out;
  }

  async search(c: ProfileSearchCriteria, page: PageRequest): Promise<Page<PublicProfileRow>> {
    const snap = await this.rows
      .where('gender', '==', c.gender)
      .where('isSearchable', '==', true)
      .orderBy('createdAt', 'desc')
      .limit(SEARCH_SCAN_LIMIT)
      .get();
    const rows = snap.docs.map((d) => mapRow(d.id, d.data()));
    return filterAndPage(rows, c, page);
  }

  async delete(userId: string) {
    await Promise.all([this.rows.doc(userId).delete(), this.details.doc(userId).delete()]);
  }
}

function mapRow(id: string, d: FirebaseFirestore.DocumentData): PublicProfileRow {
  const r = fromFs<PublicProfileRow & Record<string, unknown>>(d);
  return {
    userId: id,
    displayName: r.displayName,
    gender: r.gender,
    dateOfBirth: r.dateOfBirth,
    heightCm: r.heightCm,
    maritalStatus: r.maritalStatus,
    city: r.city,
    state: r.state,
    country: r.country,
    highestEducation: r.highestEducation ?? null,
    profession: r.profession ?? null,
    religion: r.religion ?? null,
    gol: r.gol ?? null,
    community: r.community ?? null,
    motherTongue: r.motherTongue ?? null,
    shortIntro: r.shortIntro ?? null,
    isVerified: r.isVerified ?? false,
    isSearchable: r.isSearchable ?? false,
    completionPercent: r.completionPercent ?? 0,
    primaryPhotoPath: r.primaryPhotoPath ?? null,
    photoVisibility: r.photoVisibility ?? 'ALL_MEMBERS',
    createdAt: r.createdAt ?? new Date(0),
    updatedAt: r.updatedAt ?? new Date(0),
  };
}

/** Shared by the Firestore and in-memory implementations so behaviour is identical. */
export function filterAndPage(all: PublicProfileRow[], c: ProfileSearchCriteria, page: PageRequest): Page<PublicProfileRow> {
  const exclude = new Set(c.excludeUserIds);
  const locations = c.locations?.map(norm);
  const filtered = all.filter((r) => {
    if (!r.isSearchable || r.gender !== c.gender || exclude.has(r.userId)) return false;
    const age = ageFromDob(r.dateOfBirth, c.now);
    if (c.ageMin !== undefined && age < c.ageMin) return false;
    if (c.ageMax !== undefined && age > c.ageMax) return false;
    if (c.heightMin !== undefined && r.heightCm < c.heightMin) return false;
    if (c.heightMax !== undefined && r.heightCm > c.heightMax) return false;
    if (c.city && norm(r.city) !== norm(c.city)) return false;
    if (c.state && norm(r.state) !== norm(c.state)) return false;
    if (c.community && norm(r.community) !== norm(c.community)) return false;
    if (c.motherTongue && r.motherTongue !== c.motherTongue) return false;
    if (c.educations && (!r.highestEducation || !c.educations.includes(r.highestEducation))) return false;
    if (c.professions && (!r.profession || !c.professions.includes(r.profession))) return false;
    if (c.maritalStatuses && !c.maritalStatuses.includes(r.maritalStatus)) return false;
    if (c.religions && (!r.religion || !c.religions.includes(r.religion))) return false;
    if (c.gol && r.gol !== c.gol) return false;
    if (locations && !locations.includes(norm(r.city)) && !locations.includes(norm(r.state))) return false;
    return true;
  });
  const sorted = filtered.sort((a, b) => {
    // later birth date = younger
    if (c.sort === 'ageAsc') return b.dateOfBirth.localeCompare(a.dateOfBirth);
    if (c.sort === 'ageDesc') return a.dateOfBirth.localeCompare(b.dateOfBirth);
    return b.createdAt.getTime() - a.createdAt.getTime();
  });
  return { items: sorted.slice(page.offset, page.offset + page.limit), total: sorted.length };
}

// ------------------------------------------------------------------ photos

export class FirestorePhotoRepository implements PhotoRepository {
  constructor(private readonly db: Firestore) {}
  private get col() {
    return this.db.collection(COLLECTIONS.photos);
  }

  async listByUser(userId: string) {
    const snap = await this.col.where('userId', '==', userId).get();
    return snap.docs.map((d) => mapPhoto(d.id, d.data())).sort((a, b) => a.sortOrder - b.sortOrder);
  }
  async get(id: string) {
    const s = await this.col.doc(id).get();
    return s.exists ? mapPhoto(s.id, s.data()!) : null;
  }
  async create(p: PhotoRecord) {
    const { id, ...rest } = p;
    await this.col.doc(id).create(rest);
  }
  async update(id: string, patch: PhotoPatch) {
    await this.col.doc(id).update({ ...patch });
  }
  async delete(id: string) {
    await this.col.doc(id).delete();
  }
  listByStatus(status: ModerationStatus, page: PageRequest) {
    return pageQuery(this.col.where('moderationStatus', '==', status).orderBy('createdAt', 'asc'), page, mapPhoto);
  }
}

const mapPhoto = (id: string, d: Record<string, unknown>): PhotoRecord => ({ ...fromFs<PhotoRecord>(d), id });

// ------------------------------------------------------------------ documents

export class FirestoreDocumentRepository implements DocumentRepository {
  constructor(private readonly db: Firestore) {}
  private get col() {
    return this.db.collection(COLLECTIONS.documents);
  }

  async getByUser(userId: string) {
    const snap = await this.col.where('userId', '==', userId).limit(1).get();
    const d = snap.docs[0];
    return d ? mapDoc(d.id, d.data()) : null;
  }
  async get(id: string) {
    const s = await this.col.doc(id).get();
    return s.exists ? mapDoc(s.id, s.data()!) : null;
  }
  async create(doc: DocumentRecord) {
    const { id, ...rest } = doc;
    await this.col.doc(id).create(rest);
  }
  async update(id: string, patch: DocumentPatch) {
    await this.col.doc(id).update({ ...patch });
  }
  async delete(id: string) {
    await this.col.doc(id).delete();
  }
  listByStatus(status: ModerationStatus, page: PageRequest) {
    return pageQuery(this.col.where('moderationStatus', '==', status).orderBy('createdAt', 'asc'), page, mapDoc);
  }
}

const mapDoc = (id: string, d: Record<string, unknown>): DocumentRecord => ({ ...fromFs<DocumentRecord>(d), id });

// ------------------------------------------------------------------ privacy

export class FirestorePrivacyRepository implements PrivacyRepository {
  constructor(private readonly db: Firestore) {}
  private get col() {
    return this.db.collection(COLLECTIONS.privacySettings);
  }

  async get(userId: string): Promise<PrivacySettingsDto> {
    const s = await this.col.doc(userId).get();
    return { ...DEFAULT_PRIVACY, ...(s.exists ? pick(s.data()!) : {}) };
  }
  async getMany(userIds: string[]) {
    const snaps = await getMany(this.db, [...new Set(userIds)].map((id) => this.col.doc(id)));
    const out = new Map<string, PrivacySettingsDto>();
    for (const s of snaps) out.set(s.id, { ...DEFAULT_PRIVACY, ...(s.exists ? pick(s.data()!) : {}) });
    return out;
  }
  async save(userId: string, settings: PrivacySettingsDto) {
    await this.col.doc(userId).set({ ...settings, updatedAt: FieldValue.serverTimestamp() });
  }
  async delete(userId: string) {
    await this.col.doc(userId).delete();
  }
}

function pick(d: FirebaseFirestore.DocumentData): Partial<PrivacySettingsDto> {
  const keys = Object.keys(DEFAULT_PRIVACY) as Array<keyof PrivacySettingsDto>;
  return Object.fromEntries(keys.filter((k) => d[k] !== undefined).map((k) => [k, d[k]]));
}
