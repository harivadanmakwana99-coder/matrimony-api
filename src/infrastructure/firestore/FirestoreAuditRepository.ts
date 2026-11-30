import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import type { AuditEntry, AuditRecord, AuditRepository } from '@/modules/audit/audit.repository';
import { COLLECTIONS, pageQuery, toDateRequired } from './collections';

/** Append-only. No update/delete methods are exposed by design. */
export class FirestoreAuditRepository implements AuditRepository {
  constructor(private readonly db: Firestore) {}

  async record(entry: AuditEntry): Promise<void> {
    await this.db.collection(COLLECTIONS.auditLogs).add({
      action: entry.action,
      actorId: entry.actorId,
      targetUserId: entry.targetUserId ?? null,
      entityType: entry.entityType ?? null,
      entityId: entry.entityId ?? null,
      metadata: entry.metadata ?? {},
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
      createdAt: FieldValue.serverTimestamp(),
    });
  }

  /**
   * Firestore has no OR across fields without composite index juggling, so a
   * user filter matches entries where the user is the TARGET (the common case:
   * "what happened to this account"); actions by the user are covered because
   * self-actions record targetUserId = actorId.
   */
  async list(filter: { userId?: string }, page: { offset: number; limit: number }) {
    let q: FirebaseFirestore.Query = this.db.collection(COLLECTIONS.auditLogs);
    if (filter.userId) q = q.where('targetUserId', '==', filter.userId);
    q = q.orderBy('createdAt', 'desc');
    return pageQuery<AuditRecord>(q, page, (id, d) => ({
      id,
      action: d.action as string,
      actorId: (d.actorId as string | null) ?? null,
      targetUserId: (d.targetUserId as string | null) ?? null,
      entityType: (d.entityType as string | null) ?? null,
      entityId: (d.entityId as string | null) ?? null,
      metadata: (d.metadata as Record<string, unknown>) ?? {},
      ip: (d.ip as string | null) ?? null,
      userAgent: (d.userAgent as string | null) ?? null,
      createdAt: toDateRequired(d.createdAt),
    }));
  }
}
