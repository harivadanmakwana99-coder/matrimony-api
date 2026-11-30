import type { DocumentReference, Firestore, Transaction } from 'firebase-admin/firestore';
import { ACCESS_REQUEST_STATUSES, type AccessRequestStatus } from '@/shared';
import { newId } from '@/lib/crypto';
import type {
  AccessListFilter,
  AccessPairRecord,
  AccessPermissionRecord,
  AccessRepository,
  AccessRequestRecord,
  AccessTx,
} from '@/modules/access/access.types';
import type { PageRequest } from '@/modules/users/user.types';
import { BATCH_LIMIT, COLLECTIONS, countQuery, fromFs, getMany, pageQuery } from './collections';

const pairId = (requesterId: string, ownerId: string) => `${requesterId}_${ownerId}`;
const permId = (ownerId: string, granteeId: string) => `${ownerId}_${granteeId}`;

/**
 * Firestore requires all transaction reads before any write. The service is
 * written read-then-write, and this adapter additionally buffers writes and
 * flushes them after the callback, so the contract holds by construction.
 */
class FirestoreAccessTx implements AccessTx {
  private readonly writes: Array<() => void> = [];

  constructor(
    private readonly tx: Transaction,
    private readonly repo: FirestoreAccessRepository,
  ) {}

  async getPair(requesterId: string, ownerId: string) {
    const s = await this.tx.get(this.repo.pairRef(requesterId, ownerId));
    return s.exists ? fromFs<AccessPairRecord>(s.data()!) : null;
  }
  async getRequest(id: string) {
    const s = await this.tx.get(this.repo.requestRef(id));
    return s.exists ? mapRequest(s.id, s.data()!) : null;
  }
  async getPermission(ownerId: string, granteeId: string) {
    const s = await this.tx.get(this.repo.permRef(ownerId, granteeId));
    return s.exists ? fromFs<AccessPermissionRecord>(s.data()!) : null;
  }
  putPair(pair: AccessPairRecord) {
    this.writes.push(() => this.tx.set(this.repo.pairRef(pair.requesterId, pair.ownerId), pair));
  }
  putRequest(req: AccessRequestRecord) {
    const { id, ...rest } = req;
    this.writes.push(() => this.tx.set(this.repo.requestRef(id), rest));
  }
  putPermission(perm: AccessPermissionRecord) {
    this.writes.push(() => this.tx.set(this.repo.permRef(perm.ownerId, perm.granteeId), perm));
  }
  flush() {
    this.writes.forEach((w) => w());
  }
}

export class FirestoreAccessRepository implements AccessRepository {
  constructor(private readonly db: Firestore) {}

  private get requests() {
    return this.db.collection(COLLECTIONS.accessRequests);
  }
  requestRef(id: string): DocumentReference {
    return this.requests.doc(id);
  }
  pairRef(requesterId: string, ownerId: string): DocumentReference {
    return this.db.collection(COLLECTIONS.accessPairs).doc(pairId(requesterId, ownerId));
  }
  permRef(ownerId: string, granteeId: string): DocumentReference {
    return this.db.collection(COLLECTIONS.accessPermissions).doc(permId(ownerId, granteeId));
  }

  newId() {
    return newId();
  }

  transaction<T>(fn: (tx: AccessTx) => Promise<T>): Promise<T> {
    return this.db.runTransaction(async (t) => {
      const tx = new FirestoreAccessTx(t, this);
      const result = await fn(tx);
      tx.flush();
      return result;
    });
  }

  async getRequest(id: string) {
    const s = await this.requestRef(id).get();
    return s.exists ? mapRequest(s.id, s.data()!) : null;
  }
  async getPair(requesterId: string, ownerId: string) {
    const s = await this.pairRef(requesterId, ownerId).get();
    return s.exists ? fromFs<AccessPairRecord>(s.data()!) : null;
  }
  async getPermission(ownerId: string, granteeId: string) {
    const s = await this.permRef(ownerId, granteeId).get();
    return s.exists ? fromFs<AccessPermissionRecord>(s.data()!) : null;
  }

  async activeGrantOwners(granteeId: string, ownerIds: string[]) {
    const snaps = await getMany(this.db, [...new Set(ownerIds)].map((o) => this.permRef(o, granteeId)));
    return new Set(snaps.filter((s) => s.exists && !s.get('revokedAt')).map((s) => s.get('ownerId') as string));
  }

  private query(filter: AccessListFilter) {
    let q: FirebaseFirestore.Query = this.requests;
    if (filter.requesterId) q = q.where('requesterId', '==', filter.requesterId);
    if (filter.ownerId) q = q.where('ownerId', '==', filter.ownerId);
    if (filter.status) q = q.where('status', '==', filter.status);
    return q;
  }

  list(filter: AccessListFilter, page: PageRequest) {
    return pageQuery(this.query(filter).orderBy('createdAt', 'desc'), page, mapRequest);
  }

  count(filter: AccessListFilter) {
    return countQuery(this.query(filter));
  }

  countActiveGrants(by: { ownerId: string } | { granteeId: string }) {
    const [field, value] = 'ownerId' in by ? ['ownerId', by.ownerId] : ['granteeId', by.granteeId];
    return countQuery(this.db.collection(COLLECTIONS.accessPermissions).where(field, '==', value).where('revokedAt', '==', null));
  }

  countSentSince(requesterId: string, since: Date) {
    return countQuery(this.requests.where('requesterId', '==', requesterId).where('createdAt', '>=', since));
  }

  async countByStatus() {
    const counts = await Promise.all(ACCESS_REQUEST_STATUSES.map((s) => countQuery(this.requests.where('status', '==', s))));
    return Object.fromEntries(ACCESS_REQUEST_STATUSES.map((s, i) => [s, counts[i]!])) as Record<AccessRequestStatus, number>;
  }

  async closeAllForUser(userId: string, actorId: string, at: Date) {
    const [sent, received] = await Promise.all([
      this.requests.where('requesterId', '==', userId).where('status', 'in', ['PENDING', 'APPROVED']).get(),
      this.requests.where('ownerId', '==', userId).where('status', 'in', ['PENDING', 'APPROVED']).get(),
    ]);
    const docs = [...sent.docs, ...received.docs];
    for (let i = 0; i < docs.length; i += BATCH_LIMIT / 3) {
      const batch = this.db.batch();
      for (const d of docs.slice(i, i + BATCH_LIMIT / 3)) {
        const r = mapRequest(d.id, d.data());
        const approved = r.status === 'APPROVED';
        batch.update(d.ref, {
          status: approved ? 'REVOKED' : 'CANCELLED',
          ...(approved ? { revokedAt: at } : { cancelledAt: at }),
          actedBy: actorId,
          updatedAt: at,
        });
        batch.set(this.pairRef(r.requesterId, r.ownerId), { pendingRequestId: null }, { merge: true });
        if (approved) {
          batch.set(this.permRef(r.ownerId, r.requesterId), { revokedAt: at, revokedBy: actorId }, { merge: true });
        }
      }
      await batch.commit();
    }
  }
}

function mapRequest(id: string, d: Record<string, unknown>): AccessRequestRecord {
  const r = fromFs<Omit<AccessRequestRecord, 'id'>>(d);
  return {
    id,
    requesterId: r.requesterId,
    ownerId: r.ownerId,
    status: r.status,
    message: r.message ?? null,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    respondedAt: r.respondedAt ?? null,
    cancelledAt: r.cancelledAt ?? null,
    revokedAt: r.revokedAt ?? null,
    actedBy: r.actedBy ?? null,
  };
}
