/**
 * In-memory implementations of every repository contract.
 * Used by the test suite and by the local demo server (`npm run dev:demo`).
 * Never wired into the production server.
 */
import { ACCESS_REQUEST_STATUSES, ERROR_CODES, type AccessRequestStatus, type ModerationStatus, type PrivacySettingsDto, type ReportStatus } from '@/shared';
import { slicePage } from '@/lib/pagination';
import { filterAndPage } from '@/infrastructure/firestore/FirestoreProfileRepositories';
import type { ImageProcessor } from '@/infrastructure/images/imageProcessor';
import type {
  AccessListFilter,
  AccessPairRecord,
  AccessPermissionRecord,
  AccessRepository,
  AccessRequestRecord,
  AccessTx,
} from '@/modules/access/access.types';
import {
  DEFAULT_PRIVACY,
  type KeyValueEntry,
  type KeyValueRepository,
  type NotificationRecord,
  type NotificationRepository,
  type PrivacyRepository,
  type ReportRecord,
  type ReportRepository,
  type StatsRepository,
} from '@/modules/misc/misc.types';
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
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/crypto';
import type { Infrastructure } from '@/container';
import type { PasswordHasher } from '@/lib/password';
import type { AuditEntry, AuditRepository } from '@/modules/audit/audit.repository';
import type {
  NewRefreshToken,
  NewVerificationToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
  VerificationTokenRepository,
  VerificationTokenType,
} from '@/modules/auth/auth.repositories';
import type { AuthEmailSender } from '@/modules/auth/auth.service';
import type { UserRepository } from '@/modules/users/user.repository';
import type { NewUser, Page, PageRequest, User, UserListFilter, UserPatch } from '@/modules/users/user.types';
import type { PhoneVerifier } from '@/infrastructure/phone/phoneVerifier';

/** In-memory implementations of the repository contracts — used by tests. */
export class InMemoryUserRepository implements UserRepository {
  readonly users = new Map<string, User>();
  private readonly verifiedMobiles = new Map<string, string>();

  async create(input: NewUser): Promise<User> {
    if ([...this.users.values()].some((u) => u.email === input.email)) {
      throw AppError.conflict(ERROR_CODES.EMAIL_TAKEN);
    }
    const now = new Date();
    const user: User = {
      ...input,
      id: newId(),
      roles: ['USER'],
      status: 'ACTIVE',
      emailVerifiedAt: null,
      mobileVerifiedAt: null,
      lastLoginAt: null,
      gender: null,
      profileVerified: false,
      createdAt: now,
      updatedAt: now,
    };
    this.users.set(user.id, user);
    return { ...user };
  }
  async findById(id: string) {
    const u = this.users.get(id);
    return u ? { ...u } : null;
  }
  async findByEmail(email: string) {
    const u = [...this.users.values()].find((x) => x.email === email);
    return u ? { ...u } : null;
  }
  async isMobileClaimed(mobile: string, exceptUserId?: string) {
    const owner = this.verifiedMobiles.get(mobile);
    return owner !== undefined && owner !== exceptUserId;
  }
  async markEmailVerified(id: string, at: Date) {
    this.patch(id, { emailVerifiedAt: at });
  }
  async markMobileVerified(id: string, mobile: string, at: Date) {
    const owner = this.verifiedMobiles.get(mobile);
    if (owner && owner !== id) throw AppError.conflict(ERROR_CODES.MOBILE_TAKEN);
    this.verifiedMobiles.set(mobile, id);
    this.patch(id, { mobile, mobileVerifiedAt: at });
  }
  async updatePassword(id: string, passwordHash: string) {
    this.patch(id, { passwordHash });
  }
  async recordLogin(id: string, at: Date) {
    this.patch(id, { lastLoginAt: at });
  }
  async update(id: string, patch: UserPatch) {
    this.patch(id, patch);
    return { ...this.users.get(id)! };
  }
  async findManyByIds(ids: string[]) {
    const out = new Map<string, User>();
    for (const id of ids) {
      const u = this.users.get(id);
      if (u) out.set(id, { ...u });
    }
    return out;
  }
  async list(filter: UserListFilter, page: PageRequest): Promise<Page<User>> {
    const all = [...this.users.values()]
      .filter((u) => (!filter.email || u.email === filter.email) && (!filter.status || u.status === filter.status))
      .filter((u) => (!filter.gender || u.gender === filter.gender) && (filter.profileVerified === undefined || u.profileVerified === filter.profileVerified))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return slicePage(all, page);
  }
  async purge(id: string, at: Date) {
    const u = this.users.get(id);
    if (!u) return;
    for (const [m, owner] of this.verifiedMobiles) if (owner === id) this.verifiedMobiles.delete(m);
    this.users.set(id, { ...u, fullName: 'Deleted user', email: `deleted+${id}@invalid.local`, mobile: '', passwordHash: '', status: 'DELETED', updatedAt: at });
  }
  patch(id: string, p: Partial<User>) {
    const u = this.users.get(id);
    if (u) this.users.set(id, { ...u, ...p, updatedAt: new Date() });
  }
}

export class InMemoryRefreshTokenRepository implements RefreshTokenRepository {
  readonly tokens = new Map<string, RefreshTokenRecord>();
  async create(t: NewRefreshToken) {
    this.tokens.set(t.tokenHash, { ...t, revokedAt: null, replacedByHash: null, createdAt: new Date() });
  }
  async findByHash(h: string) {
    const t = this.tokens.get(h);
    return t ? { ...t } : null;
  }
  async rotate(oldHash: string, next: NewRefreshToken, now: Date) {
    const old = this.tokens.get(oldHash);
    if (!old || old.revokedAt) return false;
    this.tokens.set(oldHash, { ...old, revokedAt: now, replacedByHash: next.tokenHash });
    await this.create(next);
    return true;
  }
  async revoke(h: string, now: Date) {
    const t = this.tokens.get(h);
    if (t && !t.revokedAt) this.tokens.set(h, { ...t, revokedAt: now });
  }
  async revokeFamily(familyId: string, now: Date) {
    for (const [h, t] of this.tokens) if (t.familyId === familyId && !t.revokedAt) this.tokens.set(h, { ...t, revokedAt: now });
  }
  async revokeAllForUser(userId: string, now: Date) {
    for (const [h, t] of this.tokens) if (t.userId === userId && !t.revokedAt) this.tokens.set(h, { ...t, revokedAt: now });
  }
}

export class InMemoryVerificationTokenRepository implements VerificationTokenRepository {
  readonly tokens = new Map<string, NewVerificationToken & { usedAt: Date | null }>();
  async create(t: NewVerificationToken) {
    this.tokens.set(t.tokenHash, { ...t, usedAt: null });
  }
  async consume(h: string, type: VerificationTokenType, now: Date) {
    const t = this.tokens.get(h);
    if (!t || t.type !== type || t.usedAt || t.expiresAt <= now) return null;
    t.usedAt = now;
    return t.userId;
  }
  async invalidateAll(userId: string, type: VerificationTokenType, now: Date) {
    for (const t of this.tokens.values()) if (t.userId === userId && t.type === type && !t.usedAt) t.usedAt = now;
  }
}

export class InMemoryAuditRepository implements AuditRepository {
  readonly entries: AuditEntry[] = [];
  async record(e: AuditEntry) {
    this.entries.push(e);
  }
  async list(filter: { userId?: string }, page: PageRequest) {
    const all = this.entries
      .map((e, i) => ({
        id: String(i),
        action: e.action,
        actorId: e.actorId,
        targetUserId: e.targetUserId ?? null,
        entityType: e.entityType ?? null,
        entityId: e.entityId ?? null,
        metadata: e.metadata ?? {},
        ip: e.ip ?? null,
        userAgent: e.userAgent ?? null,
        createdAt: new Date(),
      }))
      .filter((e) => !filter.userId || e.targetUserId === filter.userId)
      .reverse();
    return slicePage(all, page);
  }
  has(action: string) {
    return this.entries.some((e) => e.action === action);
  }
}

export interface SentEmail {
  kind: 'verify' | 'reset' | 'changed';
  to: string;
  token?: string;
}

export class CapturingEmails implements AuthEmailSender {
  readonly sent: SentEmail[] = [];
  async sendVerifyEmail(to: { email: string }, token: string) {
    this.sent.push({ kind: 'verify', to: to.email, token });
  }
  async sendResetPassword(to: { email: string }, token: string) {
    this.sent.push({ kind: 'reset', to: to.email, token });
  }
  async sendPasswordChanged(to: { email: string }) {
    this.sent.push({ kind: 'changed', to: to.email });
  }
  last(kind: SentEmail['kind'], to: string) {
    return [...this.sent].reverse().find((e) => e.kind === kind && e.to === to);
  }
}

/** Accepts proof tokens of the form "otp-proof:+919876543210". */
export class FakePhoneVerifier implements PhoneVerifier {
  async verify(token: string) {
    if (!token.startsWith('otp-proof:')) throw AppError.badRequest(ERROR_CODES.PHONE_VERIFICATION_FAILED);
    return { phoneNumber: token.slice('otp-proof:'.length), providerUid: 'fake' };
  }
}

/** Fast, deterministic hasher so tests don't spend time in Argon2. */
export class FakeHasher implements PasswordHasher {
  async hash(p: string) {
    return `hashed:${p}`;
  }
  async verify(h: string, p: string) {
    return h === `hashed:${p}`;
  }
  async dummyVerify() {}
}


// ------------------------------------------------------------------ profiles & media

export class InMemoryProfileRepository implements ProfileRepository {
  readonly records = new Map<string, ProfileRecord>();
  readonly rows = new Map<string, PublicProfileRow>();
  async get(userId: string) {
    const r = this.records.get(userId);
    return r ? structuredClone(r) : null;
  }
  async saveSection<K extends SectionName>(userId: string, section: K, data: NonNullable<ProfileSections[K]>) {
    const now = new Date();
    const r =
      this.records.get(userId) ??
      ({ userId, basic: null, career: null, personal: null, preferences: null, isVerified: false, verifiedAt: null, verifiedBy: null, createdAt: now, updatedAt: now } as ProfileRecord);
    this.records.set(userId, { ...r, [section]: structuredClone(data), updatedAt: now });
  }
  async setVerified(userId: string, verified: boolean, by: string, at: Date) {
    const r = this.records.get(userId);
    if (r) this.records.set(userId, { ...r, isVerified: verified, verifiedBy: verified ? by : null, verifiedAt: verified ? at : null });
  }
  async savePublicRow(userId: string, row: Omit<PublicProfileRow, 'createdAt' | 'updatedAt'> | null) {
    if (!row) {
      this.rows.delete(userId);
      return;
    }
    const createdAt = this.rows.get(userId)?.createdAt ?? new Date(Date.now() + this.rows.size); // stable, distinct
    this.rows.set(userId, { ...row, createdAt, updatedAt: new Date() });
  }
  async getPublicRow(userId: string) {
    const r = this.rows.get(userId);
    return r ? { ...r } : null;
  }
  async getPublicRows(ids: string[]) {
    const out = new Map<string, PublicProfileRow>();
    for (const id of ids) if (this.rows.has(id)) out.set(id, { ...this.rows.get(id)! });
    return out;
  }
  async search(c: ProfileSearchCriteria, page: PageRequest) {
    return filterAndPage([...this.rows.values()], c, page);
  }
  async delete(userId: string) {
    this.rows.delete(userId);
    this.records.delete(userId);
  }
}

export class InMemoryPhotoRepository implements PhotoRepository {
  readonly items = new Map<string, PhotoRecord>();
  async listByUser(userId: string) {
    return [...this.items.values()].filter((p) => p.userId === userId).sort((a, b) => a.sortOrder - b.sortOrder).map((p) => ({ ...p }));
  }
  async get(id: string) {
    const p = this.items.get(id);
    return p ? { ...p } : null;
  }
  async create(p: PhotoRecord) {
    this.items.set(p.id, { ...p });
  }
  async update(id: string, patch: PhotoPatch) {
    const p = this.items.get(id);
    if (p) this.items.set(id, { ...p, ...patch });
  }
  async delete(id: string) {
    this.items.delete(id);
  }
  async listByStatus(status: ModerationStatus, page: PageRequest) {
    return slicePage([...this.items.values()].filter((p) => p.moderationStatus === status), page);
  }
}

export class InMemoryDocumentRepository implements DocumentRepository {
  readonly items = new Map<string, DocumentRecord>();
  async getByUser(userId: string) {
    const d = [...this.items.values()].find((x) => x.userId === userId);
    return d ? { ...d } : null;
  }
  async get(id: string) {
    const d = this.items.get(id);
    return d ? { ...d } : null;
  }
  async create(d: DocumentRecord) {
    this.items.set(d.id, { ...d });
  }
  async update(id: string, patch: DocumentPatch) {
    const d = this.items.get(id);
    if (d) this.items.set(id, { ...d, ...patch });
  }
  async delete(id: string) {
    this.items.delete(id);
  }
  async listByStatus(status: ModerationStatus, page: PageRequest) {
    return slicePage([...this.items.values()].filter((d) => d.moderationStatus === status), page);
  }
}

export class InMemoryPrivacyRepository implements PrivacyRepository {
  readonly items = new Map<string, PrivacySettingsDto>();
  async get(userId: string) {
    return { ...DEFAULT_PRIVACY, ...this.items.get(userId) };
  }
  async getMany(ids: string[]) {
    return new Map(await Promise.all(ids.map(async (id) => [id, await this.get(id)] as const)));
  }
  async save(userId: string, s: PrivacySettingsDto) {
    this.items.set(userId, { ...s });
  }
  async delete(userId: string) {
    this.items.delete(userId);
  }
}

// ------------------------------------------------------------------ access

export class InMemoryAccessRepository implements AccessRepository {
  readonly requests = new Map<string, AccessRequestRecord>();
  readonly pairs = new Map<string, AccessPairRecord>();
  readonly perms = new Map<string, AccessPermissionRecord>();
  private seq = 0;

  newId() {
    return `req_${++this.seq}`;
  }
  async transaction<T>(fn: (tx: AccessTx) => Promise<T>): Promise<T> {
    const writes: Array<() => void> = [];
    const tx: AccessTx = {
      getPair: async (r, o) => this.clone(this.pairs.get(`${r}_${o}`)),
      getRequest: async (id) => this.clone(this.requests.get(id)),
      getPermission: async (o, g) => this.clone(this.perms.get(`${o}_${g}`)),
      putPair: (p) => writes.push(() => this.pairs.set(`${p.requesterId}_${p.ownerId}`, { ...p })),
      putRequest: (r) => writes.push(() => this.requests.set(r.id, { ...r })),
      putPermission: (p) => writes.push(() => this.perms.set(`${p.ownerId}_${p.granteeId}`, { ...p })),
    };
    const result = await fn(tx); // throws ⇒ nothing is written (atomic)
    writes.forEach((w) => w());
    return result;
  }
  private clone<T>(v: T | undefined): T | null {
    return v ? { ...v } : null;
  }
  async getRequest(id: string) {
    return this.clone(this.requests.get(id));
  }
  async getPair(r: string, o: string) {
    return this.clone(this.pairs.get(`${r}_${o}`));
  }
  async getPermission(o: string, g: string) {
    return this.clone(this.perms.get(`${o}_${g}`));
  }
  async activeGrantOwners(granteeId: string, ownerIds: string[]) {
    return new Set(ownerIds.filter((o) => { const p = this.perms.get(`${o}_${granteeId}`); return !!p && !p.revokedAt; }));
  }
  private filtered(f: AccessListFilter) {
    return [...this.requests.values()]
      .filter((r) => (!f.requesterId || r.requesterId === f.requesterId) && (!f.ownerId || r.ownerId === f.ownerId) && (!f.status || r.status === f.status))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
  async list(f: AccessListFilter, page: PageRequest) {
    return slicePage(this.filtered(f), page);
  }
  async count(f: AccessListFilter) {
    return this.filtered(f).length;
  }
  async countActiveGrants(by: { ownerId: string } | { granteeId: string }) {
    return [...this.perms.values()].filter((p) => !p.revokedAt && ('ownerId' in by ? p.ownerId === by.ownerId : p.granteeId === by.granteeId)).length;
  }
  async countSentSince(requesterId: string, since: Date) {
    return [...this.requests.values()].filter((r) => r.requesterId === requesterId && r.createdAt >= since).length;
  }
  async countByStatus() {
    const out = Object.fromEntries(ACCESS_REQUEST_STATUSES.map((s) => [s, 0])) as Record<AccessRequestStatus, number>;
    for (const r of this.requests.values()) out[r.status] += 1;
    return out;
  }
  async closeAllForUser(userId: string, actorId: string, at: Date) {
    for (const r of this.requests.values()) {
      if ((r.requesterId !== userId && r.ownerId !== userId) || (r.status !== 'PENDING' && r.status !== 'APPROVED')) continue;
      const approved = r.status === 'APPROVED';
      this.requests.set(r.id, { ...r, status: approved ? 'REVOKED' : 'CANCELLED', ...(approved ? { revokedAt: at } : { cancelledAt: at }), actedBy: actorId });
      const pk = `${r.requesterId}_${r.ownerId}`;
      const pair = this.pairs.get(pk);
      if (pair) this.pairs.set(pk, { ...pair, pendingRequestId: null });
      const perm = this.perms.get(`${r.ownerId}_${r.requesterId}`);
      if (approved && perm) this.perms.set(`${r.ownerId}_${r.requesterId}`, { ...perm, revokedAt: at, revokedBy: actorId });
    }
  }
}

// ------------------------------------------------------------------ misc

export class InMemoryNotificationRepository implements NotificationRepository {
  readonly items: NotificationRecord[] = [];
  async create(n: NotificationRecord) {
    this.items.push({ ...n });
  }
  async list(userId: string, unreadOnly: boolean, page: PageRequest) {
    return slicePage(this.items.filter((n) => n.userId === userId && (!unreadOnly || !n.readAt)).reverse(), page);
  }
  async unreadCount(userId: string) {
    return this.items.filter((n) => n.userId === userId && !n.readAt).length;
  }
  async markRead(userId: string, id: string, at: Date) {
    const n = this.items.find((x) => x.id === id && x.userId === userId);
    if (n && !n.readAt) n.readAt = at;
  }
  async markAllRead(userId: string, at: Date) {
    this.items.filter((n) => n.userId === userId && !n.readAt).forEach((n) => (n.readAt = at));
  }
  async deleteAll(userId: string) {
    for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i]!.userId === userId) this.items.splice(i, 1);
  }
  forUser(userId: string) {
    return this.items.filter((n) => n.userId === userId);
  }
}

export class InMemoryReportRepository implements ReportRepository {
  readonly items = new Map<string, ReportRecord>();
  async create(r: ReportRecord) {
    this.items.set(r.id, { ...r });
  }
  async get(id: string) {
    const r = this.items.get(id);
    return r ? { ...r } : null;
  }
  async findOpen(reporterId: string, reportedUserId: string) {
    return [...this.items.values()].find((r) => r.reporterId === reporterId && r.reportedUserId === reportedUserId && r.status === 'OPEN') ?? null;
  }
  async list(status: ReportStatus, page: PageRequest) {
    return slicePage([...this.items.values()].filter((r) => r.status === status), page);
  }
  async update(id: string, patch: Pick<ReportRecord, 'status' | 'reviewedBy' | 'reviewedAt' | 'resolutionNote'>) {
    const r = this.items.get(id);
    if (r) this.items.set(id, { ...r, ...patch });
  }
  async countOpen() {
    return [...this.items.values()].filter((r) => r.status === 'OPEN').length;
  }
  async countAgainst(userId: string) {
    return [...this.items.values()].filter((r) => r.reportedUserId === userId).length;
  }
}

export class InMemoryKeyValueRepository implements KeyValueRepository {
  readonly items = new Map<string, KeyValueEntry<unknown>>();
  async get<T>(key: string) {
    return (this.items.get(key) as KeyValueEntry<T> | undefined) ?? null;
  }
  async set<T>(key: string, value: T, updatedBy: string | null) {
    const e = { value, updatedBy, updatedAt: new Date() };
    this.items.set(key, e);
    return e;
  }
}

/** Fake storage: remembers uploads and returns recognizable fake signed URLs. */
export class InMemoryStorage {
  readonly files = new Map<string, { data: Buffer; contentType: string }>();
  readonly signed: string[] = [];
  async upload(path: string, data: Buffer, contentType: string) {
    this.files.set(path, { data, contentType });
  }
  async delete(path: string) {
    this.files.delete(path);
  }
  async exists(path: string) {
    return this.files.has(path);
  }
  async getSignedReadUrl(path: string, opts: { expiresInSeconds: number; disposition: string }) {
    this.signed.push(path);
    return { url: `https://signed.test/${path}?exp=${opts.expiresInSeconds}&d=${opts.disposition}`, expiresAt: new Date(Date.now() + opts.expiresInSeconds * 1000) };
  }
}

/** Skip sharp in tests: accept any sniffed image and return it as-is. */
export const passthroughImages: ImageProcessor = {
  normalize: async (input: Buffer) => ({ data: input, contentType: 'image/webp', width: 1, height: 1 }),
};

export function createInMemoryInfra() {
  const users = new InMemoryUserRepository();
  const profiles = new InMemoryProfileRepository();
  const photos = new InMemoryPhotoRepository();
  const documents = new InMemoryDocumentRepository();
  const reports = new InMemoryReportRepository();
  const stats: StatsRepository = {
    userCountsByStatus: async () => {
      const all = [...users.users.values()];
      const c = (s: string) => all.filter((u) => u.status === s).length;
      return { total: all.length, ACTIVE: c('ACTIVE'), DEACTIVATED: c('DEACTIVATED'), SUSPENDED: c('SUSPENDED'), DELETED: c('DELETED') };
    },
    registrationsSince: async (since) => [...users.users.values()].filter((u) => u.createdAt >= since).length,
    profileCounts: async () => {
      const rows = [...profiles.rows.values()];
      return {
        male: rows.filter((r) => r.gender === 'MALE').length,
        female: rows.filter((r) => r.gender === 'FEMALE').length,
        searchable: rows.filter((r) => r.isSearchable).length,
        verified: rows.filter((r) => r.isVerified).length,
      };
    },
    pendingModeration: async () => ({
      photos: [...photos.items.values()].filter((p) => p.moderationStatus === 'PENDING').length,
      documents: [...documents.items.values()].filter((d) => d.moderationStatus === 'PENDING').length,
    }),
  };
  return {
    users,
    refreshTokens: new InMemoryRefreshTokenRepository(),
    verificationTokens: new InMemoryVerificationTokenRepository(),
    audit: new InMemoryAuditRepository(),
    profiles,
    photos,
    documents,
    privacy: new InMemoryPrivacyRepository(),
    access: new InMemoryAccessRepository(),
    notifications: new InMemoryNotificationRepository(),
    reports,
    keyValue: new InMemoryKeyValueRepository(),
    stats,
    phoneVerifier: new FakePhoneVerifier(),
    emails: new CapturingEmails(),
    notificationEmails: null,
    storage: new InMemoryStorage(),
    images: passthroughImages,
    hasher: new FakeHasher(),
  } satisfies Infrastructure;
}
