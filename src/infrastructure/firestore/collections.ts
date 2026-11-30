import { Timestamp, type DocumentReference, type Firestore, type Query } from 'firebase-admin/firestore';
import { sha256 } from '@/lib/crypto';
import type { Page, PageRequest } from '@/modules/users/user.types';

export const COLLECTIONS = {
  users: 'users',
  uniqueKeys: 'uniqueKeys',
  refreshTokens: 'refreshTokens',
  verificationTokens: 'verificationTokens',
  auditLogs: 'auditLogs',
  profiles: 'profiles', // public projection (search/cards)
  profileDetails: 'profileDetails', // private full profile
  privacySettings: 'privacySettings',
  photos: 'photos',
  documents: 'documents',
  accessRequests: 'accessRequests',
  accessPairs: 'accessPairs',
  accessPermissions: 'accessPermissions',
  notifications: 'notifications', // subcollection of users/{id}
  reports: 'reports',
  appSettings: 'appSettings',
} as const;

/** Deterministic doc id used to emulate a UNIQUE constraint. */
export const uniqueKeyId = (kind: 'email' | 'mobile', value: string): string =>
  `${kind}:${sha256(value.toLowerCase())}`;

export const toDate = (v: unknown): Date | null => (v instanceof Timestamp ? v.toDate() : v instanceof Date ? v : null);

export const toDateRequired = (v: unknown): Date => {
  const d = toDate(v);
  if (!d) throw new Error('Expected Firestore Timestamp');
  return d;
};

/** Shallow-convert Timestamp fields to Date. */
export function fromFs<T>(data: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) out[k] = v instanceof Timestamp ? v.toDate() : v;
  return out as T;
}

/** Offset pagination with an exact total (count aggregation). */
export async function pageQuery<T>(q: Query, page: PageRequest, map: (id: string, data: Record<string, unknown>) => T): Promise<Page<T>> {
  const [countSnap, snap] = await Promise.all([q.count().get(), q.offset(page.offset).limit(page.limit).get()]);
  return { items: snap.docs.map((d) => map(d.id, d.data())), total: countSnap.data().count };
}

export async function countQuery(q: Query): Promise<number> {
  return (await q.count().get()).data().count;
}

/** Batched getAll (Firestore accepts many refs, but keep requests bounded). */
export async function getMany(db: Firestore, refs: DocumentReference[]) {
  const out = [];
  for (let i = 0; i < refs.length; i += 300) {
    if (refs.length === 0) break;
    out.push(...(await db.getAll(...refs.slice(i, i + 300))));
  }
  return out;
}

export const BATCH_LIMIT = 450;
