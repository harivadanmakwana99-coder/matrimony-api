import type { RequestHandler } from 'express';
import rateLimit, { type Options } from 'express-rate-limit';
import { ERROR_CODES } from '@/shared';

/**
 * NOTE: the default MemoryStore is per-process. When running more than one API
 * instance, plug in a shared store (e.g. rate-limit-redis) via `store`.
 */
const base = (opts: Partial<Options>) =>
  rateLimit({
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res, _next, options) => {
      res.status(options.statusCode).json({
        error: { code: ERROR_CODES.RATE_LIMITED, message: 'Too many requests, please try again later.' },
      });
    },
    ...opts,
  });

const emailKey = (req: { ip?: string; body?: { email?: unknown } }) =>
  `${req.ip}:${typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : ''}`;

export type RateLimiters = Record<
  'global' | 'login' | 'register' | 'sensitive' | 'tokenRedeem' | 'refresh' | 'upload' | 'accessRequest' | 'documentUrl',
  RequestHandler
>;

/** Factory so each app instance (and each test) gets isolated counters. */
export function createRateLimiters(enabled = true): RateLimiters {
  if (!enabled) {
    const pass: RequestHandler = (_req, _res, next) => next();
    return {
      global: pass,
      login: pass,
      register: pass,
      sensitive: pass,
      tokenRedeem: pass,
      refresh: pass,
      upload: pass,
      accessRequest: pass,
      documentUrl: pass,
    };
  }
  return {
    global: base({ windowMs: 15 * 60_000, limit: 300 }),
    /** 10 failed attempts / 15 min per IP+email — slows credential stuffing. */
    login: base({ windowMs: 15 * 60_000, limit: 10, keyGenerator: emailKey, skipSuccessfulRequests: true }),
    register: base({ windowMs: 60 * 60_000, limit: 10 }),
    /** forgot-password, resend verification, verify-mobile */
    sensitive: base({ windowMs: 60 * 60_000, limit: 5, keyGenerator: emailKey }),
    tokenRedeem: base({ windowMs: 15 * 60_000, limit: 20 }),
    refresh: base({ windowMs: 15 * 60_000, limit: 60 }),
    upload: base({ windowMs: 60 * 60_000, limit: 30 }),
    /** burst protection on top of the per-day business limit */
    accessRequest: base({ windowMs: 15 * 60_000, limit: 20 }),
    /** signed biodata URLs — slows bulk scraping by an approved grantee */
    documentUrl: base({ windowMs: 15 * 60_000, limit: 30 }),
  };
}
