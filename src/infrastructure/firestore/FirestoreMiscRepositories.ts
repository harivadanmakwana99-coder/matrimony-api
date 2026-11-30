import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { ReportStatus } from '@/shared';
import type {
  KeyValueEntry,
  KeyValueRepository,
  NotificationRecord,
  NotificationRepository,
  ReportRecord,
  ReportRepository,
  StatsRepository,
} from '@/modules/misc/misc.types';
import type { PageRequest } from '@/modules/users/user.types';
import { BATCH_LIMIT, COLLECTIONS, countQuery, fromFs, pageQuery, toDateRequired } from './collections';

// ------------------------------------------------------------------ notifications (users/{id}/notifications)

export class FirestoreNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Firestore) {}
  private col(userId: string) {
    return this.db.collection(COLLECTIONS.users).doc(userId).collection(COLLECTIONS.notifications);
  }

  async create(n: NotificationRecord) {
    const { id, ...rest } = n;
    await this.col(n.userId).doc(id).create(rest);
  }
  list(userId: string, unreadOnly: boolean, page: PageRequest) {
    let q: FirebaseFirestore.Query = this.col(userId);
    if (unreadOnly) q = q.where('readAt', '==', null);
    return pageQuery(q.orderBy('createdAt', 'desc'), page, (id, d) => ({ ...fromFs<NotificationRecord>(d), id }));
  }
  unreadCount(userId: string) {
    return countQuery(this.col(userId).where('readAt', '==', null));
  }
  async markRead(userId: string, id: string, at: Date) {
    const ref = this.col(userId).doc(id);
    // Scoped to the user's own subcollection: another user's id simply doesn't exist here.
    const snap = await ref.get();
    if (snap.exists && !snap.get('readAt')) await ref.update({ readAt: at });
  }
  async markAllRead(userId: string, at: Date) {
    const snap = await this.col(userId).where('readAt', '==', null).get();
    for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
      const batch = this.db.batch();
      snap.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.update(d.ref, { readAt: at }));
      await batch.commit();
    }
  }
  async deleteAll(userId: string) {
    const snap = await this.col(userId).get();
    for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
      const batch = this.db.batch();
      snap.docs.slice(i, i + BATCH_LIMIT).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
}

// ------------------------------------------------------------------ reports

export class FirestoreReportRepository implements ReportRepository {
  constructor(private readonly db: Firestore) {}
  private get col() {
    return this.db.collection(COLLECTIONS.reports);
  }

  async create(r: ReportRecord) {
    const { id, ...rest } = r;
    await this.col.doc(id).create(rest);
  }
  async get(id: string) {
    const s = await this.col.doc(id).get();
    return s.exists ? { ...fromFs<ReportRecord>(s.data()!), id: s.id } : null;
  }
  async findOpen(reporterId: string, reportedUserId: string) {
    const snap = await this.col
      .where('reporterId', '==', reporterId)
      .where('reportedUserId', '==', reportedUserId)
      .where('status', '==', 'OPEN')
      .limit(1)
      .get();
    const d = snap.docs[0];
    return d ? { ...fromFs<ReportRecord>(d.data()), id: d.id } : null;
  }
  list(status: ReportStatus, page: PageRequest) {
    return pageQuery(this.col.where('status', '==', status).orderBy('createdAt', 'desc'), page, (id, d) => ({
      ...fromFs<ReportRecord>(d),
      id,
    }));
  }
  async update(id: string, patch: Pick<ReportRecord, 'status' | 'reviewedBy' | 'reviewedAt' | 'resolutionNote'>) {
    await this.col.doc(id).update({ ...patch });
  }
  countOpen() {
    return countQuery(this.col.where('status', '==', 'OPEN'));
  }
  countAgainst(userId: string) {
    return countQuery(this.col.where('reportedUserId', '==', userId));
  }
}

// ------------------------------------------------------------------ key/value

export class FirestoreKeyValueRepository implements KeyValueRepository {
  constructor(private readonly db: Firestore) {}
  private get col() {
    return this.db.collection(COLLECTIONS.appSettings);
  }

  async get<T>(key: string): Promise<KeyValueEntry<T> | null> {
    const s = await this.col.doc(key).get();
    if (!s.exists) return null;
    return { value: s.get('value') as T, updatedAt: toDateRequired(s.get('updatedAt')), updatedBy: s.get('updatedBy') ?? null };
  }
  async set<T>(key: string, value: T, updatedBy: string | null): Promise<KeyValueEntry<T>> {
    await this.col.doc(key).set({ value, updatedBy, updatedAt: FieldValue.serverTimestamp() });
    return (await this.get<T>(key))!;
  }
}

// ------------------------------------------------------------------ admin stats (count aggregations)

export class FirestoreStatsRepository implements StatsRepository {
  constructor(private readonly db: Firestore) {}

  async userCountsByStatus() {
    const users = this.db.collection(COLLECTIONS.users);
    const [total, ACTIVE, DEACTIVATED, SUSPENDED, DELETED] = await Promise.all([
      countQuery(users),
      ...(['ACTIVE', 'DEACTIVATED', 'SUSPENDED', 'DELETED'] as const).map((s) => countQuery(users.where('status', '==', s))),
    ]);
    return { total: total!, ACTIVE: ACTIVE!, DEACTIVATED: DEACTIVATED!, SUSPENDED: SUSPENDED!, DELETED: DELETED! };
  }
  registrationsSince(since: Date) {
    return countQuery(this.db.collection(COLLECTIONS.users).where('createdAt', '>=', since));
  }
  async profileCounts() {
    const rows = this.db.collection(COLLECTIONS.profiles);
    const [male, female, searchable, verified] = await Promise.all([
      countQuery(rows.where('gender', '==', 'MALE')),
      countQuery(rows.where('gender', '==', 'FEMALE')),
      countQuery(rows.where('isSearchable', '==', true)),
      countQuery(rows.where('isVerified', '==', true)),
    ]);
    return { male, female, searchable, verified };
  }
  async pendingModeration() {
    const [photos, documents] = await Promise.all([
      countQuery(this.db.collection(COLLECTIONS.photos).where('moderationStatus', '==', 'PENDING')),
      countQuery(this.db.collection(COLLECTIONS.documents).where('moderationStatus', '==', 'PENDING')),
    ]);
    return { photos, documents };
  }
}
