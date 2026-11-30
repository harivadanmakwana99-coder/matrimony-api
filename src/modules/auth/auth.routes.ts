import { Router, type RequestHandler } from 'express';
import {
  changePasswordSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailSchema,
  verifyMobileSchema,
} from '@/shared';
import { requireCsrfHeader } from '@/middleware/csrf';
import type { RateLimiters } from '@/middleware/rateLimiters';
import { validateBody } from '@/middleware/validate';
import type { AuthController } from './auth.controller';

export function authRoutes(c: AuthController, authenticate: RequestHandler, limit: RateLimiters): Router {
  const r = Router();

  r.post('/register', limit.register, validateBody(registerSchema), c.register);
  r.post('/login', limit.login, validateBody(loginSchema), c.login);

  // cookie-authenticated
  r.post('/refresh', limit.refresh, requireCsrfHeader, c.refresh);
  r.post('/logout', requireCsrfHeader, c.logout);

  r.post('/verify-email', limit.tokenRedeem, validateBody(verifyEmailSchema), c.verifyEmail);
  r.post('/forgot-password', limit.sensitive, validateBody(forgotPasswordSchema), c.forgotPassword);
  r.post('/reset-password', limit.tokenRedeem, validateBody(resetPasswordSchema), c.resetPassword);

  // bearer-authenticated
  r.post('/logout-all', authenticate, c.logoutAll);
  r.post('/resend-verification-email', authenticate, limit.sensitive, c.resendVerificationEmail);
  r.post('/verify-mobile', authenticate, limit.sensitive, validateBody(verifyMobileSchema), c.verifyMobile);
  r.post('/change-password', authenticate, limit.sensitive, validateBody(changePasswordSchema), c.changePassword);

  return r;
}
