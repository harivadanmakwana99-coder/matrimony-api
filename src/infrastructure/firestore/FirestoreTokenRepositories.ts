import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type {
  NewRefreshToken,
  NewVerificationToken,
  RefreshTokenRecord,
  RefreshTokenRepository,
  VerificationTokenRepository,
  VerificationTokenType,
} from '@/modules/auth/auth.repositories';
import { BATCH_LIMIT, COLLECTIONS, toDate, toDateRequired } from './collections';

/**
 * Tokens are keyed by their SHA-256 hash (doc id), so lookup is O(1) and the raw
 * token never touches the database. Configure a Firestore TTL policy on `expiresAt`
 * for both collections to purge expired tokens automatically.
 */
export class FirestoreRefreshTokenRepository implements RefreshTokenRepository {
  constructor(private readonly db: Firestore) {}

  private get col() {
    return this.db.collection(COLLECTIONS.refreshTokens);
  }

  async create(t: NewRefreshToken): Promise<void> {
    await this.col.doc(t.tokenHash).create(this.toDoc(t));
  }

  async findByHash(tokenHash: string): Promise<RefreshTokenRecord | null> {
    const snap = await this.col.doc(tokenHash).get();
    if (!snap.exists) return null;
    const d = snap.data()!;
    return {
      tokenHash: snap.id,
      userId: d.userId,
      audience: d.audience ?? 'member',
      familyId: d.familyId,
      expiresAt: toDateRequired(d.expiresAt),
      revokedAt: toDate(d.revokedAt),
      replacedByHash: d.replacedByHash ?? null,
      userAgent: d.userAgent ?? null,
      ip: d.ip ?? null,
      createdAt: toDateRequired(d.createdAt),
    };
  }

  async rotate(oldHash: string, next: NewRefreshToken, now: Date): Promise<boolean> {
    const oldRef = this.col.doc(oldHash);
    return this.db.runTransaction(async (tx) => {
      const old = await tx.get(oldRef);
      if (!old.exists || old.get('revokedAt')) return false;
      tx.update(oldRef, { revokedAt: now, replacedByHash: next.tokenHash });
      tx.create(this.col.doc(next.tokenHash), this.toDoc(next));
      return true;
    });
  }

  async revoke(tokenHash: string, now: Date): Promise<void> {
    const ref = this.col.doc(tokenHash);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && !snap.get('revokedAt')) tx.update(ref, { revokedAt: now });
    });
  }

  revokeFamily(familyId: string, now: Date): Promise<void> {
    return this.revokeWhere('familyId', familyId, now);
  }

  revokeAllForUser(userId: string, now: Date): Promise<void> {
    return this.revokeWhere('userId', userId, now);
  }

  private async revokeWhere(field: 'familyId' | 'userId', value: string, now: Date): Promise<void> {
    const snaps = await this.col.where(field, '==', value).where('revokedAt', '==', null).get();
    for (let i = 0; i < snaps.docs.length; i += BATCH_LIMIT) {
      const batch = this.db.batch();
      snaps.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.update(d.ref, { revokedAt: now }));
      await batch.commit();
    }
  }

  private toDoc(t: NewRefreshToken) {
    return {
      userId: t.userId,
      audience: t.audience,
      familyId: t.familyId,
      expiresAt: t.expiresAt,
      revokedAt: null,
      replacedByHash: null,
      userAgent: t.userAgent,
      ip: t.ip,
      createdAt: FieldValue.serverTimestamp(),
    };
  }
}

export class FirestoreVerificationTokenRepository implements VerificationTokenRepository {
  constructor(private readonly db: Firestore) {}

  private get col() {
    return this.db.collection(COLLECTIONS.verificationTokens);
  }

  async create(t: NewVerificationToken): Promise<void> {
    await this.col.doc(t.tokenHash).create({
      userId: t.userId,
      type: t.type,
      expiresAt: t.expiresAt,
      usedAt: null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  async consume(tokenHash: string, type: VerificationTokenType, now: Date): Promise<string | null> {
    const ref = this.col.doc(tokenHash);
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return null;
      const d = snap.data()!;
      const expiresAt = toDate(d.expiresAt);
      if (d.type !== type || d.usedAt || !expiresAt || expiresAt <= now) return null;
      tx.update(ref, { usedAt: now });
      return d.userId as string;
    });
  }

  async invalidateAll(userId: string, type: VerificationTokenType, now: Date): Promise<void> {
    const snaps = await this.col
      .where('userId', '==', userId)
      .where('type', '==', type)
      .where('usedAt', '==', null)
      .get();
    for (let i = 0; i < snaps.docs.length; i += BATCH_LIMIT) {
      const batch = this.db.batch();
      snaps.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.update(d.ref, { usedAt: now }));
      await batch.commit();
    }
  }
}
