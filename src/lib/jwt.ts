import jwt from 'jsonwebtoken';
import { ERROR_CODES } from '@/shared';
import { AppError } from './errors';

export type TokenAudience = 'member' | 'admin';

export interface AccessTokenPayload {
  sub: string;
  aud: TokenAudience;
}

export class AccessTokenService {
  constructor(
    private readonly secret: string,
    private readonly issuer: string,
    private readonly ttlSeconds: number,
  ) {}

  sign(userId: string, audience: TokenAudience = 'member'): { token: string; expiresAt: Date } {
    const token = jwt.sign({}, this.secret, {
      algorithm: 'HS256',
      subject: userId,
      audience,
      issuer: this.issuer,
      expiresIn: this.ttlSeconds,
    });
    return { token, expiresAt: new Date(Date.now() + this.ttlSeconds * 1000) };
  }

  verify(token: string, audience: TokenAudience = 'member'): AccessTokenPayload {
    try {
      const payload = jwt.verify(token, this.secret, {
        algorithms: ['HS256'],
        audience,
        issuer: this.issuer,
      });
      if (typeof payload === 'string' || !payload.sub) throw AppError.unauthorized();
      return { sub: payload.sub, aud: audience };
    } catch (err) {
      if (err instanceof jwt.TokenExpiredError) throw AppError.unauthorized(ERROR_CODES.TOKEN_EXPIRED);
      throw AppError.unauthorized();
    }
  }
}
