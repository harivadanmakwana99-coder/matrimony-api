import { FieldValue, type DocumentSnapshot, type Firestore } from 'firebase-admin/firestore';
import { ERROR_CODES } from '@/shared';
import { AppError } from '@/lib/errors';
import { newId } from '@/lib/crypto';
import type { UserRepository } from '@/modules/users/user.repository';
import type { NewUser, Page, PageRequest, User, UserListFilter, UserPatch } from '@/modules/users/user.types';
import { COLLECTIONS, getMany, pageQuery, toDate, toDateRequired, uniqueKeyId } from './collections';

export class FirestoreUserRepository implements UserRepository {
  constructor(private readonly db: Firestore) {}

  private get users() {
    return this.db.collection(COLLECTIONS.users);
  }
  private get keys() {
    return this.db.collection(COLLECTIONS.uniqueKeys);
  }

  async create(input: NewUser): Promise<User> {
    const id = newId();
    const userRef = this.users.doc(id);
    const emailKeyRef = this.keys.doc(uniqueKeyId('email', input.email));

    await this.db.runTransaction(async (tx) => {
      const existing = await tx.get(emailKeyRef);
      if (existing.exists) throw AppError.conflict(ERROR_CODES.EMAIL_TAKEN);
      tx.create(emailKeyRef, { userId: id, kind: 'email', createdAt: FieldValue.serverTimestamp() });
      tx.create(userRef, {
        ...input,
        roles: ['USER'],
        status: 'ACTIVE',
        emailVerifiedAt: null,
        mobileVerifiedAt: null,
        lastLoginAt: null,
        gender: null,
        profileVerified: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    const created = await this.findById(id);
    if (!created) throw new Error('User vanished after create');
    return created;
  }

  async findById(id: string): Promise<User | null> {
    return this.map(await this.users.doc(id).get());
  }

  async findByEmail(email: string): Promise<User | null> {
    const key = await this.keys.doc(uniqueKeyId('email', email)).get();
    const userId = key.get('userId') as string | undefined;
    return userId ? this.findById(userId) : null;
  }

  async isMobileClaimed(mobile: string, exceptUserId?: string): Promise<boolean> {
    const key = await this.keys.doc(uniqueKeyId('mobile', mobile)).get();
    const owner = key.get('userId') as string | undefined;
    return owner !== undefined && owner !== exceptUserId;
  }

  async markEmailVerified(id: string, at: Date): Promise<void> {
    await this.users.doc(id).update({ emailVerifiedAt: at, updatedAt: FieldValue.serverTimestamp() });
  }

  async markMobileVerified(id: string, mobile: string, at: Date): Promise<void> {
    const keyRef = this.keys.doc(uniqueKeyId('mobile', mobile));
    await this.db.runTransaction(async (tx) => {
      const key = await tx.get(keyRef);
      const owner = key.get('userId') as string | undefined;
      if (owner && owner !== id) throw AppError.conflict(ERROR_CODES.MOBILE_TAKEN);
      if (!owner) tx.create(keyRef, { userId: id, kind: 'mobile', createdAt: FieldValue.serverTimestamp() });
      tx.update(this.users.doc(id), { mobile, mobileVerifiedAt: at, updatedAt: FieldValue.serverTimestamp() });
    });
  }

  async updatePassword(id: string, passwordHash: string): Promise<void> {
    await this.users.doc(id).update({ passwordHash, updatedAt: FieldValue.serverTimestamp() });
  }

  async recordLogin(id: string, at: Date): Promise<void> {
    await this.users.doc(id).update({ lastLoginAt: at });
  }

  async update(id: string, patch: UserPatch): Promise<User> {
    await this.users.doc(id).update({ ...patch, updatedAt: FieldValue.serverTimestamp() });
    const user = await this.findById(id);
    if (!user) throw AppError.notFound();
    return user;
  }

  async findManyByIds(ids: string[]): Promise<Map<string, User>> {
    const unique = [...new Set(ids)];
    const snaps = await getMany(this.db, unique.map((id) => this.users.doc(id)));
    const out = new Map<string, User>();
    for (const s of snaps) {
      const u = this.map(s);
      if (u) out.set(u.id, u);
    }
    return out;
  }

  async list(filter: UserListFilter, page: PageRequest): Promise<Page<User>> {
    if (filter.email) {
      const u = await this.findByEmail(filter.email);
      return { items: u ? [u] : [], total: u ? 1 : 0 };
    }
    let q: FirebaseFirestore.Query = this.users;
    const hasFilter = filter.status || filter.gender || filter.profileVerified !== undefined;
    if (filter.status) q = q.where('status', '==', filter.status);
    if (filter.gender) q = q.where('gender', '==', filter.gender);
    if (filter.profileVerified !== undefined) q = q.where('profileVerified', '==', filter.profileVerified);
    // Equality-only filters are served by index merging; ordering only when unfiltered
    // avoids a composite index per filter combination.
    if (!hasFilter) q = q.orderBy('createdAt', 'desc');
    return pageQuery(q, page, (id, data) => this.mapData(id, data));
  }

  async purge(id: string, at: Date): Promise<void> {
    const ref = this.users.doc(id);
    const snap = await ref.get();
    if (!snap.exists) return;
    const d = snap.data()!;
    const batch = this.db.batch();
    batch.delete(this.keys.doc(uniqueKeyId('email', d.email as string)));
    if (d.mobile) {
      const mk = this.keys.doc(uniqueKeyId('mobile', d.mobile as string));
      const owner = (await mk.get()).get('userId');
      if (owner === id) batch.delete(mk);
    }
    batch.update(ref, {
      fullName: 'Deleted user',
      email: `deleted+${id}@invalid.local`,
      mobile: '',
      passwordHash: '',
      roles: ['USER'],
      status: 'DELETED',
      gender: null,
      profileVerified: false,
      deletedAt: at,
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
  }

  private map(snap: DocumentSnapshot): User | null {
    if (!snap.exists) return null;
    return this.mapData(snap.id, snap.data()!);
  }

  private mapData(id: string, d: FirebaseFirestore.DocumentData): User {
    return {
      id,
      fullName: d.fullName,
      email: d.email,
      mobile: d.mobile,
      passwordHash: d.passwordHash,
      roles: d.roles ?? ['USER'],
      status: d.status,
      preferredLanguage: d.preferredLanguage ?? 'gu',
      emailVerifiedAt: toDate(d.emailVerifiedAt),
      mobileVerifiedAt: toDate(d.mobileVerifiedAt),
      lastLoginAt: toDate(d.lastLoginAt),
      gender: d.gender ?? null,
      profileVerified: d.profileVerified ?? false,
      createdAt: toDateRequired(d.createdAt),
      updatedAt: toDateRequired(d.updatedAt),
    };
  }
}
