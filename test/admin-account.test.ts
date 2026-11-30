import { beforeEach, describe, expect, it } from 'vitest';
import { adminLogin, api, createMember, PDF, PNG, setup, XHR, type Ctx } from './support/harness';

describe('admin (Phase 5)', () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('separates admin sessions from member sessions and enforces staff roles', async () => {
    const member = await createMember(ctx);
    const nonStaff = await adminLogin(ctx, member);
    expect(nonStaff.res.status).toBe(403);
    expect(nonStaff.res.body.error.code).toBe('NOT_STAFF');

    // A member access token is useless on admin routes (different audience).
    expect((await api(ctx).get('/api/v1/admin/stats').set(member.auth)).status).toBe(401);

    const mod = await createMember(ctx, { roles: ['MODERATOR'] });
    const { res, auth } = await adminLogin(ctx, mod);
    expect(res.status).toBe(200);
    expect(([] as string[]).concat(res.headers['set-cookie'] ?? []).join()).toMatch(/mrg_art=.*Path=\/api\/v1\/admin\/auth/);
    // ...and an admin token is useless on member routes.
    expect((await api(ctx).get('/api/v1/profile/me').set(auth)).status).toBe(401);

    const stats = await api(ctx).get('/api/v1/admin/stats').set(auth);
    expect(stats.body.data.users.total).toBe(2);
    expect(stats.body.data.profiles.male).toBe(2);

    // Moderators cannot change account status or settings.
    expect((await api(ctx).patch(`/api/v1/admin/users/${member.id}/status`).set(auth).send({ status: 'SUSPENDED' })).status).toBe(403);
    expect((await api(ctx).get('/api/v1/admin/settings/access-requests').set(auth)).status).toBe(403);

    // Admin refresh uses its own cookie; the member refresh endpoint rejects it.
    const adminCookie = ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('mrg_art='))!;
    expect((await api(ctx).post('/api/v1/admin/auth/refresh').set(XHR).set('Cookie', adminCookie)).status).toBe(200);
    const swapped = adminCookie.replace('mrg_art=', 'mrg_rt=');
    expect((await api(ctx).post('/api/v1/auth/refresh').set(XHR).set('Cookie', swapped)).status).toBe(401);
  });

  it('suspension takes effect immediately and is audited + notified', async () => {
    const member = await createMember(ctx);
    const admin = await createMember(ctx, { roles: ['ADMIN'] });
    const { auth } = await adminLogin(ctx, admin);

    const res = await api(ctx).patch(`/api/v1/admin/users/${member.id}/status`).set(auth).send({ status: 'SUSPENDED', reason: 'fake profile' });
    expect(res.body.data.status).toBe('SUSPENDED');
    expect((await api(ctx).get('/api/v1/profile/me').set(member.auth)).body.error.code).toBe('ACCOUNT_INACTIVE');
    expect((await api(ctx).post('/api/v1/auth/refresh').set(XHR).set('Cookie', member.cookie)).status).toBe(401);
    expect(ctx.infra.audit.has('ADMIN_USER_STATUS_CHANGED')).toBe(true);
    expect(ctx.infra.notifications.forUser(member.id).map((n) => n.type)).toContain('ACCOUNT_SUSPENDED');

    // cannot modify yourself; only SUPER_ADMIN may change roles
    expect((await api(ctx).patch(`/api/v1/admin/users/${admin.id}/status`).set(auth).send({ status: 'SUSPENDED' })).body.error.code).toBe('CANNOT_MODIFY_SELF');
    expect((await api(ctx).put(`/api/v1/admin/users/${member.id}/roles`).set(auth).send({ roles: ['ADMIN'] })).status).toBe(403);
  });

  it('moderation: rejected photo disappears from cards; verify badge; reports', async () => {
    const female = await createMember(ctx, { gender: 'FEMALE' });
    const viewer = await createMember(ctx, { gender: 'MALE' });
    const admin = await createMember(ctx, { roles: ['ADMIN'] });
    const { auth } = await adminLogin(ctx, admin);
    await api(ctx).post('/api/v1/profile/me/photos').set(female.auth).attach('file', PNG, 'x.png').expect(201);
    await api(ctx).put('/api/v1/profile/me/biodata').set(female.auth).attach('file', PDF, 'b.pdf').expect(200);

    const pending = await api(ctx).get('/api/v1/admin/moderation/photos').set(auth);
    expect(pending.body.meta.total).toBe(1);
    await api(ctx).patch(`/api/v1/admin/moderation/photos/${pending.body.data[0].id}`).set(auth).send({ status: 'REJECTED', reason: 'not a face' }).expect(200);
    const cards = await api(ctx).get('/api/v1/profiles').set(viewer.auth);
    expect(cards.body.data[0].photoUrl).toBeNull();
    expect(ctx.infra.notifications.forUser(female.id).map((n) => n.type)).toContain('PHOTO_REJECTED');

    const docs = await api(ctx).get('/api/v1/admin/moderation/documents').set(auth);
    const docUrl = await api(ctx).get(`/api/v1/admin/moderation/documents/${docs.body.data[0].id}/url`).set(auth);
    expect(docUrl.body.data.url).toMatch(/biodata/);
    expect(ctx.infra.audit.has('ADMIN_DOCUMENT_ACCESSED')).toBe(true);

    await api(ctx).post(`/api/v1/admin/users/${female.id}/verify`).set(auth).send({ verified: true }).expect(200);
    expect((await api(ctx).get('/api/v1/profiles').set(viewer.auth)).body.data[0].isVerified).toBe(true);

    await api(ctx).post('/api/v1/reports').set(viewer.auth).send({ reportedUserId: female.id, reason: 'FAKE_PROFILE' }).expect(201);
    expect((await api(ctx).post('/api/v1/reports').set(viewer.auth).send({ reportedUserId: female.id, reason: 'SCAM' })).body.error.code).toBe('ALREADY_REPORTED');
    const reports = await api(ctx).get('/api/v1/admin/reports').set(auth);
    expect(reports.body.data[0]).toMatchObject({ reason: 'FAKE_PROFILE', reported: { id: female.id } });
    await api(ctx).patch(`/api/v1/admin/reports/${reports.body.data[0].id}`).set(auth).send({ status: 'RESOLVED', resolutionNote: 'warned' }).expect(200);
    expect((await api(ctx).get('/api/v1/admin/reports').set(auth)).body.meta.total).toBe(0);

    const detail = await api(ctx).get(`/api/v1/admin/users/${female.id}`).set(auth);
    expect(detail.body.data.stats.reportsAgainst).toBe(1);
    expect(detail.body.data.profile.biodata.id).toBe(docs.body.data[0].id);
  });

  it('settings, CMS content and translation overrides', async () => {
    const admin = await createMember(ctx, { roles: ['ADMIN'] });
    const { auth } = await adminLogin(ctx, admin);

    const s = await api(ctx)
      .put('/api/v1/admin/settings/access-requests')
      .set(auth)
      .send({ cooldownDaysAfterRejection: 7, cooldownDaysAfterRevoke: 14, maxAttemptsPerTarget: 5, dailySendLimit: 50, photosBeforeApproval: 'NONE' });
    expect(s.body.data).toMatchObject({ cooldownDaysAfterRejection: 7, photosBeforeApproval: 'NONE' });

    await api(ctx).put('/api/v1/admin/content/about').set(auth).send({ title: { gu: 'અમારા વિશે', en: 'About us' }, body: { gu: 'લખાણ', en: 'Text <script>' } }).expect(200);
    const page = await api(ctx).get('/api/v1/content/about');
    expect(page.body.data.title.gu).toBe('અમારા વિશે');

    expect((await api(ctx).put('/api/v1/admin/translations/gu').set(auth).send({ overrides: { 'bad key!': 'x' } })).status).toBe(400);
    await api(ctx).put('/api/v1/admin/translations/gu').set(auth).send({ overrides: { 'landing.heroTitle': 'નવું શીર્ષક' } }).expect(200);
    expect((await api(ctx).get('/api/v1/i18n/gu')).body.data.overrides).toEqual({ 'landing.heroTitle': 'નવું શીર્ષક' });

    const logs = await api(ctx).get('/api/v1/admin/audit-logs').set(auth);
    expect(logs.body.data.map((l: { action: string }) => l.action)).toEqual(
      expect.arrayContaining(['ADMIN_SETTINGS_UPDATED', 'ADMIN_CONTENT_UPDATED', 'ADMIN_TRANSLATIONS_UPDATED']),
    );
  });
});

describe('account & notifications', () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('notifications: list, unread count, mark read, mark all read', async () => {
    const a = await createMember(ctx, { gender: 'MALE' });
    const b = await createMember(ctx, { gender: 'FEMALE' });
    await api(ctx).post('/api/v1/access-requests').set(a.auth).send({ ownerId: b.id }).expect(201);
    await api(ctx).post('/api/v1/access-requests').set(a.auth).send({ ownerId: b.id }); // duplicate, no notification

    expect((await api(ctx).get('/api/v1/notifications/unread-count').set(b.auth)).body.data.count).toBe(1);
    const list = await api(ctx).get('/api/v1/notifications').set(b.auth);
    expect(list.body.data[0]).toMatchObject({ type: 'ACCESS_REQUEST_RECEIVED', actor: { userId: a.id }, readAt: null });

    // a cannot mark b's notification as read
    await api(ctx).post(`/api/v1/notifications/${list.body.data[0].id}/read`).set(a.auth).expect(204);
    expect((await api(ctx).get('/api/v1/notifications/unread-count').set(b.auth)).body.data.count).toBe(1);

    await api(ctx).post('/api/v1/notifications/read-all').set(b.auth).expect(204);
    expect((await api(ctx).get('/api/v1/notifications?unreadOnly=true').set(b.auth)).body.meta.total).toBe(0);
  });

  it('delete account: purges data, closes access, frees the email', async () => {
    const a = await createMember(ctx, { gender: 'MALE' });
    const b = await createMember(ctx, { gender: 'FEMALE' });
    await api(ctx).post('/api/v1/profile/me/photos').set(b.auth).attach('file', PNG, 'x.png').expect(201);
    await api(ctx).put('/api/v1/profile/me/biodata').set(b.auth).attach('file', PDF, 'b.pdf').expect(200);
    const id = (await api(ctx).post('/api/v1/access-requests').set(a.auth).send({ ownerId: b.id })).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);

    expect((await api(ctx).delete('/api/v1/account').set(b.auth).send({ password: 'wrong' })).body.error.code).toBe('WRONG_CURRENT_PASSWORD');
    await api(ctx).delete('/api/v1/account').set(b.auth).send({ password: b.password }).expect(204);

    expect(ctx.infra.storage.files.size).toBe(0);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);
    expect((await api(ctx).get('/api/v1/access-requests/sent').set(a.auth)).body.data[0]).toMatchObject({ status: 'REVOKED', counterpart: null });
    expect((await api(ctx).post('/api/v1/auth/login').send({ email: b.email, password: b.password })).status).toBe(401);
    expect((await api(ctx).post('/api/v1/auth/refresh').set(XHR).set('Cookie', b.cookie)).status).toBe(401);
    // the same email can register again
    const again = await api(ctx)
      .post('/api/v1/auth/register')
      .send({ fullName: 'New Person', email: b.email, mobile: '+919000000001', password: 'secret123', confirmPassword: 'secret123', preferredLanguage: 'en', acceptTerms: true });
    expect(again.status).toBe(201);
  });

  it('language preference and unknown routes', async () => {
    const a = await createMember(ctx);
    expect((await api(ctx).patch('/api/v1/account').set(a.auth).send({ preferredLanguage: 'en' })).body.data.user.preferredLanguage).toBe('en');
    // unknown paths are 404 (not swallowed by an auth guard)
    expect((await api(ctx).get('/api/v1/does-not-exist')).status).toBe(404);
  });
});
