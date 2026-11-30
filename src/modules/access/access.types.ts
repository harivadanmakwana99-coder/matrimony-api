import type { AccessRequestStatus } from '@/shared';
import type { Page, PageRequest } from '@/modules/users/user.types';

export interface AccessRequestRecord {
  id: string;
  requesterId: string;
  ownerId: string;
  status: AccessRequestStatus;
  message: string | null;
  createdAt: Date;
  updatedAt: Date;
  respondedAt: Date | null;
  cancelledAt: Date | null;
  revokedAt: Date | null;
  /** Who performed the last transition (owner, requester, or system on account deletion). */
  actedBy: string | null;
}

/** Per (requester → owner) state used to enforce business rules atomically. */
export interface AccessPairRecord {
  requesterId: string;
  ownerId: string;
  attempts: number;
  pendingRequestId: string | null;
  lastRequestId: string | null;
  lastRejectedAt: Date | null;
  lastRevokedAt: Date | null;
}

/** The actual grant. At most one per (owner, grantee). */
export interface AccessPermissionRecord {
  ownerId: string;
  granteeId: string;
  requestId: string;
  grantedAt: Date;
  grantedBy: string;
  revokedAt: Date | null;
  revokedBy: string | null;
}

export const isActiveGrant = (p: AccessPermissionRecord | null): p is AccessPermissionRecord =>
  !!p && p.revokedAt === null;

/**
 * Unit of work. Implementations must guarantee serializable semantics for the
 * documents read inside it (Firestore transaction / Postgres SELECT … FOR UPDATE).
 * All reads should happen before writes.
 */
export interface AccessTx {
  getPair(requesterId: string, ownerId: string): Promise<AccessPairRecord | null>;
  getRequest(id: string): Promise<AccessRequestRecord | null>;
  getPermission(ownerId: string, granteeId: string): Promise<AccessPermissionRecord | null>;
  putPair(pair: AccessPairRecord): void;
  putRequest(req: AccessRequestRecord): void;
  putPermission(perm: AccessPermissionRecord): void;
}

export interface AccessListFilter {
  requesterId?: string;
  ownerId?: string;
  status?: AccessRequestStatus;
}

export interface AccessRepository {
  newId(): string;
  transaction<T>(fn: (tx: AccessTx) => Promise<T>): Promise<T>;
  getRequest(id: string): Promise<AccessRequestRecord | null>;
  getPair(requesterId: string, ownerId: string): Promise<AccessPairRecord | null>;
  getPermission(ownerId: string, granteeId: string): Promise<AccessPermissionRecord | null>;
  /** Owners who currently grant `granteeId` access, limited to `ownerIds`. */
  activeGrantOwners(granteeId: string, ownerIds: string[]): Promise<Set<string>>;
  list(filter: AccessListFilter, page: PageRequest): Promise<Page<AccessRequestRecord>>;
  count(filter: AccessListFilter): Promise<number>;
  countActiveGrants(by: { ownerId: string } | { granteeId: string }): Promise<number>;
  countSentSince(requesterId: string, since: Date): Promise<number>;
  countByStatus(): Promise<Record<AccessRequestStatus, number>>;
  /** Close everything involving a user (account deletion): cancel pending, revoke grants. */
  closeAllForUser(userId: string, actorId: string, at: Date): Promise<void>;
}
