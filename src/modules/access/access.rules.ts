import { ERROR_CODES, type AccessRequestSettings, type ErrorCode } from '@/shared';
import { isActiveGrant, type AccessPairRecord, type AccessPermissionRecord } from './access.types';

export interface RuleInput {
  pair: AccessPairRecord | null;
  permission: AccessPermissionRecord | null;
  ownerAllowsRequests: boolean;
  settings: AccessRequestSettings;
  now: Date;
}

export interface RuleResult {
  blockedReason: ErrorCode | null;
  retryAfter: Date | null;
}

const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);

/**
 * Single source of truth for "may requester ask owner for access right now?".
 * Used both to render the UI state and — inside a transaction — to enforce it.
 * Order matters: the most specific / actionable reason wins.
 */
export function evaluateRequestRules({ pair, permission, ownerAllowsRequests, settings, now }: RuleInput): RuleResult {
  if (isActiveGrant(permission)) return { blockedReason: ERROR_CODES.ACCESS_ALREADY_GRANTED, retryAfter: null };
  if (pair?.pendingRequestId) return { blockedReason: ERROR_CODES.REQUEST_ALREADY_PENDING, retryAfter: null };
  if (!ownerAllowsRequests) return { blockedReason: ERROR_CODES.REQUESTS_DISABLED, retryAfter: null };
  if (pair && pair.attempts >= settings.maxAttemptsPerTarget) {
    return { blockedReason: ERROR_CODES.REQUEST_LIMIT_REACHED, retryAfter: null };
  }

  const cooldowns: Date[] = [];
  if (pair?.lastRejectedAt) cooldowns.push(addDays(pair.lastRejectedAt, settings.cooldownDaysAfterRejection));
  if (pair?.lastRevokedAt) cooldowns.push(addDays(pair.lastRevokedAt, settings.cooldownDaysAfterRevoke));
  const until = cooldowns.filter((d) => d > now).sort((a, b) => b.getTime() - a.getTime())[0];
  if (until) return { blockedReason: ERROR_CODES.REQUEST_COOLDOWN, retryAfter: until };

  return { blockedReason: null, retryAfter: null };
}
