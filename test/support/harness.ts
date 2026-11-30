import request from 'supertest';
import type { Express } from 'express';
import { loadEnv } from '@/config/env';
import { createLogger } from '@/lib/logger';
import { createApp } from '@/app';
import { buildContainer } from '@/container';
import type { Role } from '@/shared';
import { createInMemoryInfra } from './inMemoryInfra';

export const env = loadEnv({
  NODE_ENV: 'test',
  WEB_APP_URL: 'http://localhost:5173',
  CORS_ORIGINS: 'http://localhost:5173',
  JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123',
  FIREBASE_PROJECT_ID: 'test',
  FIREBASE_STORAGE_BUCKET: 'test.appspot.com',
});
const logger = createLogger('silent' as 'fatal', false);

export const XHR = { 'X-Requested-With': 'XMLHttpRequest' };
export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
export const PDF = Buffer.from('%PDF-1.4\n%fake test document\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

/** A controllable clock so cooldown rules can be tested. */
export class Clock {
  private offsetMs = 0;
  now = () => new Date(Date.now() + this.offsetMs);
  advanceDays(days: number) {
    this.offsetMs += days * 86_400_000;
  }
}

export function setup() {
  const infra = createInMemoryInfra();
  const clock = new Clock();
  const container = buildContainer(env, logger, infra, { rateLimit: false, now: clock.now });
  const app = createApp(container, { corsOrigins: env.CORS_ORIGINS, trustProxy: 0, logger, httpLogging: false });
  return { app, infra, clock, container };
}
export type Ctx = ReturnType<typeof setup>;

let seq = 0;

export interface Member {
  id: string;
  email: string;
  password: string;
  token: string;
  auth: { Authorization: string };
  cookie: string;
}

interface MemberOptions {
  gender?: 'MALE' | 'FEMALE';
  name?: string;
  dob?: string;
  city?: string;
  verified?: boolean;
  /** save basic + career + personal (makes the profile searchable) */
  profile?: boolean;
  roles?: Role[];
}

/** Register a member through the real API, optionally verify and fill the profile. */
export async function createMember(ctx: Ctx, opts: MemberOptions = {}): Promise<Member> {
  const n = ++seq;
  const email = `member${n}@example.com`;
  const password = 'secret123';
  const mobile = `+9198${String(n).padStart(8, '0')}`;
  const reg = await request(ctx.app)
    .post('/api/v1/auth/register')
    .send({ fullName: opts.name ?? "Test Member", email, mobile, password, confirmPassword: password, preferredLanguage: 'gu', acceptTerms: true });
  if (reg.status !== 201) throw new Error(`register failed: ${JSON.stringify(reg.body)}`);
  const id = reg.body.data.user.id as string;
  let token = reg.body.data.accessToken as string;
  const cookie = ([] as string[]).concat(reg.headers['set-cookie'] ?? []).find((c) => c.startsWith('mrg_rt='))!;
  const auth = () => ({ Authorization: `Bearer ${token}` });

  if (opts.verified !== false) {
    const verifyToken = ctx.infra.emails.last('verify', email)!.token!;
    await request(ctx.app).post('/api/v1/auth/verify-email').send({ token: verifyToken }).expect(200);
    await request(ctx.app).post('/api/v1/auth/verify-mobile').set(auth()).send({ firebaseIdToken: `otp-proof:${mobile}` }).expect(200);
  }

  if (opts.profile !== false) {
    await request(ctx.app)
      .put('/api/v1/profile/me/basic')
      .set(auth())
      .send({
        fullName: opts.name ?? "Test Member",
        gender: opts.gender ?? 'MALE',
        dateOfBirth: opts.dob ?? '1995-06-15',
        heightCm: 170,
        maritalStatus: 'NEVER_MARRIED',
        city: opts.city ?? 'Ahmedabad',
        state: 'Gujarat',
        country: 'India',
        profileCreatedBy: 'SELF',
      })
      .expect(200);
    await request(ctx.app)
      .put('/api/v1/profile/me/career')
      .set(auth())
      .send({ highestEducation: 'BACHELORS', profession: 'PRIVATE_JOB', annualIncome: 'INR_5_10L', company: 'Secret Corp' })
      .expect(200);
    await request(ctx.app)
      .put('/api/v1/profile/me/personal')
      .set(auth())
      .send({
        religion: 'HINDU',
        gol: 'GOL_100',
        motherTongue: 'GUJARATI',
        languagesKnown: ['GUJARATI', 'ENGLISH'],
        familyType: 'NUCLEAR',
        familyDetails: 'Private family details',
        aboutMe: 'I am a friendly person who loves music, travel and family time.',
      })
      .expect(200);
  }

  if (opts.roles) {
    await ctx.infra.users.update(id, { roles: ['USER', ...opts.roles] });
  }

  return { id, email, password, token, auth: auth(), cookie };
}

export async function adminLogin(ctx: Ctx, m: Member) {
  const res = await request(ctx.app).post('/api/v1/admin/auth/login').send({ email: m.email, password: m.password });
  return { res, auth: { Authorization: `Bearer ${res.body.data?.accessToken}` } };
}

export const api = (ctx: Ctx) => request(ctx.app);
