import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ERROR_CODES, type Role } from '@/shared';
import { AppError } from '@/lib/errors';
import type { AccessTokenService, TokenAudience } from '@/lib/jwt';
import type { UserRepository } from '@/modules/users/user.repository';
import type { User } from '@/modules/users/user.types';

/**
 * Verifies the Bearer access token and loads the user from the DB on every request,
 * so suspension/deletion takes effect immediately rather than at token expiry.
 */
export function createAuthenticate(
  accessTokens: AccessTokenService,
  users: UserRepository,
  audience: TokenAudience = 'member',
): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw AppError.unauthorized();

    const { sub } = accessTokens.verify(header.slice(7).trim(), audience);
    const user = await users.findById(sub);
    if (!user) throw AppError.unauthorized();
    if (user.status === 'SUSPENDED' || user.status === 'DELETED') {
      throw AppError.forbidden(ERROR_CODES.ACCOUNT_INACTIVE);
    }
    // Staff privileges are re-checked on every admin request (roles may have been removed).
    if (audience === 'admin' && !user.roles.some((r) => r !== 'USER')) {
      throw AppError.forbidden(ERROR_CODES.NOT_STAFF);
    }
    req.user = user;
    next();
  };
}

/** Narrow `req.user` after `authenticate`. */
export function currentUser(req: Request): User {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}

export const requireRoles =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    const user = currentUser(req);
    if (!user.roles.some((r) => roles.includes(r))) throw AppError.forbidden();
    next();
  };

/** Role hierarchy helpers for the admin API. */
export const staff = {
  moderator: requireRoles('MODERATOR', 'ADMIN', 'SUPER_ADMIN'),
  admin: requireRoles('ADMIN', 'SUPER_ADMIN'),
  superAdmin: requireRoles('SUPER_ADMIN'),
};

/** Gate features that need a verified email and mobile (e.g. sending access requests). */
export const requireVerifiedAccount: RequestHandler = (req, _res, next) => {
  const user = currentUser(req);
  if (!user.emailVerifiedAt) throw AppError.forbidden(ERROR_CODES.EMAIL_NOT_VERIFIED);
  if (!user.mobileVerifiedAt) throw AppError.forbidden(ERROR_CODES.MOBILE_NOT_VERIFIED);
  if (user.status === 'DEACTIVATED') throw AppError.forbidden(ERROR_CODES.ACCOUNT_DEACTIVATED);
  if (user.status !== 'ACTIVE') throw AppError.forbidden(ERROR_CODES.ACCOUNT_INACTIVE);
  next();
};
