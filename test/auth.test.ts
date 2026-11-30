import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadEnv } from '@/config/env';
import { createLogger } from '@/lib/logger';
import { createApp } from '@/app';
import { buildContainer } from '@/container';
import { createInMemoryInfra } from './support/inMemoryInfra';

const env = loadEnv({
  NODE_ENV: 'test',
  WEB_APP_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123',
  FIREBASE_PROJECT_ID: 'test',
  FIREBASE_STORAGE_BUCKET: 'test.appspot.com',
});
const logger = createLogger('silent' as 'fatal', false);

const XHR = { 'X-Requested-With': 'XMLHttpRequest' };
const valid = {
  fullName: 'Rahul Patel',
  email: 'Rahul@Example.com',
  mobile: '+919876543210',
  password: 'secret123',
  confirmPassword: 'secret123',
  preferredLanguage: 'gu',
  acceptTerms: true,
};

function setup() {
  const infra = createInMemoryInfra();
  const app = createApp(buildContainer(env, logger, infra, { rateLimit: false }), {
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: 0,
    logger,
    httpLogging: false,
  });
  return { app, infra };
}

const refreshCookie = (res: request.Response) =>
  ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('mrg_rt='))!;

describe('auth', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  const register = (overrides: Record<string, unknown> = {}) =>
    request(ctx.app).post('/api/v1/auth/register').send({ ...valid, ...overrides });

  it('registers, normalizes email, sets a hardened refresh cookie and sends verification email', async () => {
    const res = await register();
    expect(res.status).toBe(201);
    expect(res.body.data.user).toMatchObject({ email: 'rahul@example.com', emailVerified: false, mobileVerified: false });
    expect(res.body.data.user).not.toHaveProperty('passwordHash');
    expect(res.body.data.accessToken).toBeTypeOf('string');

    const cookie = refreshCookie(res);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
    expect(ctx.infra.emails.last('verify', 'rahul@example.com')?.token).toBeTruthy();
  });

  it('rejects invalid input with field-level i18n error keys', async () => {
    const res = await register({ email: 'nope', confirmPassword: 'different1', mobile: '98765' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const paths = res.body.error.details.map((d: { path: string }) => d.path);
    expect(paths).toEqual(expect.arrayContaining(['email', 'mobile', 'confirmPassword']));
    expect(res.body.error.details[0].message).toMatch(/^validation\./);
  });

  it('rejects duplicate email', async () => {
    await register();
    const res = await register({ email: 'rahul@example.com', mobile: '+919999999999' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_TAKEN');
  });

  it('logs in with correct credentials and gives identical errors otherwise', async () => {
    await register();
    const ok = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'rahul@example.com', password: 'secret123' });
    expect(ok.status).toBe(200);

    const wrongPw = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'rahul@example.com', password: 'nope1234' });
    const noUser = await request(ctx.app).post('/api/v1/auth/login').send({ email: 'ghost@example.com', password: 'nope1234' });
    expect(wrongPw.status).toBe(401);
    expect(noUser.status).toBe(401);
    expect(wrongPw.body).toEqual(noUser.body);
  });

  it('protects /users/me and blocks suspended accounts immediately', async () => {
    expect((await request(ctx.app).get('/api/v1/users/me')).status).toBe(401);

    const reg = await register();
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    const me = await request(ctx.app).get('/api/v1/users/me').set(auth);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe('rahul@example.com');

    ctx.infra.users.patch(reg.body.data.user.id, { status: 'SUSPENDED' });
    const blocked = await request(ctx.app).get('/api/v1/users/me').set(auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const reg = await register();
    const c1 = refreshCookie(reg);

    expect((await request(ctx.app).post('/api/v1/auth/refresh').set('Cookie', c1)).status).toBe(403); // CSRF header missing

    const r1 = await request(ctx.app).post('/api/v1/auth/refresh').set(XHR).set('Cookie', c1);
    expect(r1.status).toBe(200);
    const c2 = refreshCookie(r1);
    expect(c2).not.toEqual(c1);

    // Simulate an attacker replaying c1 well after rotation (outside the grace window).
    for (const t of ctx.infra.refreshTokens.tokens.values()) {
      if (t.revokedAt) t.revokedAt = new Date(Date.now() - 60_000);
    }
    const replay = await request(ctx.app).post('/api/v1/auth/refresh').set(XHR).set('Cookie', c1);
    expect(replay.status).toBe(401);
    // ...which also kills the legitimate descendant token.
    const after = await request(ctx.app).post('/api/v1/auth/refresh').set(XHR).set('Cookie', c2);
    expect(after.status).toBe(401);
    expect(ctx.infra.audit.entries.some((e) => e.action === 'AUTH_REFRESH_REUSE_DETECTED')).toBe(true);
  });

  it('logout revokes the refresh token', async () => {
    const reg = await register();
    const c1 = refreshCookie(reg);
    expect((await request(ctx.app).post('/api/v1/auth/logout').set(XHR).set('Cookie', c1)).status).toBe(204);
    expect((await request(ctx.app).post('/api/v1/auth/refresh').set(XHR).set('Cookie', c1)).status).toBe(401);
  });

  it('verifies email with a single-use token', async () => {
    await register();
    const token = ctx.infra.emails.last('verify', 'rahul@example.com')!.token!;
    expect((await request(ctx.app).post('/api/v1/auth/verify-email').send({ token })).status).toBe(200);
    const again = await request(ctx.app).post('/api/v1/auth/verify-email').send({ token });
    expect(again.status).toBe(400);
    expect(again.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('verifies mobile only when the OTP-proven number matches, and enforces uniqueness', async () => {
    const a = await register();
    const authA = { Authorization: `Bearer ${a.body.data.accessToken}` };

    const mismatch = await request(ctx.app)
      .post('/api/v1/auth/verify-mobile')
      .set(authA)
      .send({ firebaseIdToken: 'otp-proof:+911111111111' });
    expect(mismatch.body.error.code).toBe('MOBILE_MISMATCH');

    const ok = await request(ctx.app)
      .post('/api/v1/auth/verify-mobile')
      .set(authA)
      .send({ firebaseIdToken: 'otp-proof:+919876543210' });
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.mobileVerified).toBe(true);

    // a second account cannot register with an already-verified number
    const b = await register({ email: 'other@example.com' });
    expect(b.status).toBe(409);
    expect(b.body.error.code).toBe('MOBILE_TAKEN');
  });

  it('forgot/reset password: no enumeration, single use, signs out all sessions', async () => {
    const reg = await register();
    const c1 = refreshCookie(reg);

    const ghost = await request(ctx.app).post('/api/v1/auth/forgot-password').send({ email: 'ghost@example.com' });
    const real = await request(ctx.app).post('/api/v1/auth/forgot-password').send({ email: 'rahul@example.com' });
    expect(ghost.status).toBe(202);
    expect(real.status).toBe(202);
    expect(ghost.body).toEqual(real.body);

    const token = ctx.infra.emails.last('reset', 'rahul@example.com')!.token!;
    const reset = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ token, password: 'newpass123', confirmPassword: 'newpass123' });
    expect(reset.status).toBe(200);

    expect((await request(ctx.app).post('/api/v1/auth/refresh').set(XHR).set('Cookie', c1)).status).toBe(401);
    expect(
      (await request(ctx.app).post('/api/v1/auth/login').send({ email: 'rahul@example.com', password: 'newpass123' })).status,
    ).toBe(200);
    expect(
      (await request(ctx.app).post('/api/v1/auth/reset-password').send({ token, password: 'x1234567', confirmPassword: 'x1234567' }))
        .status,
    ).toBe(400);
  });

  it('change password requires the current password', async () => {
    const reg = await register();
    const auth = { Authorization: `Bearer ${reg.body.data.accessToken}` };
    const bad = await request(ctx.app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: 'wrong', password: 'brandnew1', confirmPassword: 'brandnew1' });
    expect(bad.body.error.code).toBe('WRONG_CURRENT_PASSWORD');
    const good = await request(ctx.app)
      .post('/api/v1/auth/change-password')
      .set(auth)
      .send({ currentPassword: 'secret123', password: 'brandnew1', confirmPassword: 'brandnew1' });
    expect(good.status).toBe(200);
  });
});
