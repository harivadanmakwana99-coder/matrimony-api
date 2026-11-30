import type { RequestHandler } from 'express';
import { ERROR_CODES } from '@/shared';
import { AppError } from '@/lib/errors';

/**
 * Defence-in-depth for cookie-authenticated endpoints (refresh/logout).
 * Browsers can't send custom headers cross-origin without a CORS preflight,
 * which our CORS allow-list rejects. Combined with SameSite=Strict cookies.
 */
export const requireCsrfHeader: RequestHandler = (req, _res, next) => {
  if (req.get('x-requested-with') !== 'XMLHttpRequest') {
    throw AppError.forbidden(ERROR_CODES.CSRF_HEADER_MISSING);
  }
  next();
};
