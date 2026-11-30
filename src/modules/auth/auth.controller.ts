import type { CookieOptions, Request, Response } from 'express';
import type { z } from 'zod';
import {
  ERROR_CODES,
  type AuthResponseDto,
  type ChangePasswordInput,
  type ForgotPasswordInput,
  type LoginInput,
  type registerSchema,
  type ResetPasswordInput,
  type VerifyEmailInput,
  type VerifyMobileInput,
} from '@/shared';
import { AppError } from '@/lib/errors';
import { currentUser } from '@/middleware/authenticate';
import { toCurrentUserDto } from '@/modules/users/user.types';
import type { AuthResult, AuthService } from './auth.service';

import { ctxOf } from '@/lib/http';
import type { TokenAudience } from '@/lib/jwt';

/** Cookies are only ever sent to their own auth endpoints, not to every API call. */
export const SESSION_COOKIES: Record<TokenAudience, { name: string; path: string }> = {
  member: { name: 'mrg_rt', path: '/api/v1/auth' },
  admin: { name: 'mrg_art', path: '/api/v1/admin/auth' },
};
export const REFRESH_COOKIE = SESSION_COOKIES.member.name;

export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly cookieSecure: boolean,
  ) {}

  register = async (req: Request, res: Response) => {
    const body = req.body as z.output<typeof registerSchema>;
    const result = await this.auth.register(
      {
        fullName: body.fullName,
        email: body.email,
        mobile: body.mobile,
        password: body.password,
        preferredLanguage: body.preferredLanguage,
      },
      ctxOf(req),
    );
    this.sendSession(res, result, 201);
  };

  login = async (req: Request, res: Response) => {
    const { email, password } = req.body as LoginInput;
    this.sendSession(res, await this.auth.login(email, password, ctxOf(req)));
  };

  refresh = (req: Request, res: Response) => this.doRefresh(req, res, 'member');
  logout = (req: Request, res: Response) => this.doLogout(req, res, 'member');

  // ---------------------------------------------------------------- admin app session
  adminLogin = async (req: Request, res: Response) => {
    const { email, password } = req.body as LoginInput;
    this.sendSession(res, await this.auth.login(email, password, ctxOf(req), 'admin'), 200, 'admin');
  };
  adminRefresh = (req: Request, res: Response) => this.doRefresh(req, res, 'admin');
  adminLogout = (req: Request, res: Response) => this.doLogout(req, res, 'admin');

  private async doRefresh(req: Request, res: Response, audience: TokenAudience) {
    const raw = req.cookies?.[SESSION_COOKIES[audience].name] as string | undefined;
    try {
      if (!raw) throw AppError.unauthorized(ERROR_CODES.REFRESH_TOKEN_INVALID);
      this.sendSession(res, await this.auth.refresh(raw, ctxOf(req), audience), 200, audience);
    } catch (err) {
      // Any refresh failure ends the browser session.
      this.clearCookie(res, audience);
      throw err;
    }
  }

  private async doLogout(req: Request, res: Response, audience: TokenAudience) {
    await this.auth.logout(req.cookies?.[SESSION_COOKIES[audience].name] as string | undefined);
    this.clearCookie(res, audience);
    res.status(204).end();
  }

  logoutAll = async (req: Request, res: Response) => {
    await this.auth.logoutAll(currentUser(req).id, ctxOf(req));
    this.clearCookie(res);
    res.status(204).end();
  };

  verifyEmail = async (req: Request, res: Response) => {
    await this.auth.verifyEmail((req.body as VerifyEmailInput).token, ctxOf(req));
    res.json({ data: { verified: true } });
  };

  resendVerificationEmail = async (req: Request, res: Response) => {
    await this.auth.resendEmailVerification(currentUser(req).id);
    res.status(202).json({ data: { sent: true } });
  };

  verifyMobile = async (req: Request, res: Response) => {
    const { firebaseIdToken } = req.body as VerifyMobileInput;
    const user = await this.auth.verifyMobile(currentUser(req).id, firebaseIdToken, ctxOf(req));
    res.json({ data: { user: toCurrentUserDto(user) } });
  };

  forgotPassword = async (req: Request, res: Response) => {
    await this.auth.forgotPassword((req.body as ForgotPasswordInput).email, ctxOf(req));
    // Identical response whether or not the account exists.
    res.status(202).json({ data: { sent: true } });
  };

  resetPassword = async (req: Request, res: Response) => {
    const { token, password } = req.body as ResetPasswordInput;
    await this.auth.resetPassword(token, password, ctxOf(req));
    this.clearCookie(res);
    res.json({ data: { reset: true } });
  };

  changePassword = async (req: Request, res: Response) => {
    const { currentPassword, password } = req.body as ChangePasswordInput;
    const result = await this.auth.changePassword(currentUser(req).id, currentPassword, password, ctxOf(req));
    this.sendSession(res, result);
  };

  // ------------------------------------------------------------------ cookies

  private cookieOptions(audience: TokenAudience): CookieOptions {
    return { httpOnly: true, secure: this.cookieSecure, sameSite: 'strict', path: SESSION_COOKIES[audience].path };
  }

  private sendSession(res: Response, result: AuthResult, status = 200, audience: TokenAudience = 'member') {
    res.cookie(SESSION_COOKIES[audience].name, result.refreshToken, {
      ...this.cookieOptions(audience),
      expires: result.refreshTokenExpiresAt,
    });
    res.set('Cache-Control', 'no-store');
    const data: AuthResponseDto = {
      user: toCurrentUserDto(result.user),
      accessToken: result.accessToken,
      accessTokenExpiresAt: result.accessTokenExpiresAt.toISOString(),
    };
    res.status(status).json({ data });
  }

  private clearCookie(res: Response, audience: TokenAudience = 'member') {
    res.clearCookie(SESSION_COOKIES[audience].name, this.cookieOptions(audience));
  }
}
