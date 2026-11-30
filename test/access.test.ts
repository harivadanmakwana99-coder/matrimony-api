import { beforeEach, describe, expect, it } from 'vitest';
import { api, createMember, PDF, PNG, setup, type Ctx, type Member } from './support/harness';

/**
 * The core feature: biodata access request → approve/reject → grant → revoke.
 * Every assertion here is a security property, not just a happy path.
 */
describe('biodata access workflow', () => {
  let ctx: Ctx;
  let a: Member; // requester (male)
  let b: Member; // owner (female)
  let c: Member; // unrelated third party (male)

  beforeEach(async () => {
    ctx = setup();
    a = await createMember(ctx, { gender: 'MALE', name: 'Amit Shah' });
    b = await createMember(ctx, { gender: 'FEMALE', name: 'Bhavna Patel', dob: '1997-01-20' });
    c = await createMember(ctx, { gender: 'MALE', name: 'Chirag Mehta' });
    await api(ctx).put('/api/v1/profile/me/biodata').set(b.auth).attach('file', PDF, 'bhavna-biodata.pdf').expect(200);
  });

  const request = (from: Member, ownerId: string, message?: string) =>
    api(ctx).post('/api/v1/access-requests').set(from.auth).send({ ownerId, message });

  it('full lifecycle: request → approve → view/download → revoke', async () => {
    // Before any request: no biodata, no document URL.
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}/document-url`).set(a.auth)).body.error.code).toBe('ACCESS_DENIED');

    const created = await request(a, b.id, 'Namaste, would love to connect.');
    expect(created.status).toBe(201);
    expect(created.body.data.status).toBe('PENDING');
    const reqId = created.body.data.id as string;

    // Owner is notified and sees the requester's LIMITED card only.
    expect(ctx.infra.notifications.forUser(b.id).map((n) => n.type)).toContain('ACCESS_REQUEST_RECEIVED');
    const received = await api(ctx).get('/api/v1/access-requests/received').set(b.auth);
    expect(received.body.meta.total).toBe(1);
    const card = received.body.data[0].counterpart;
    expect(card.displayName).toBe('Amit');
    expect(JSON.stringify(card)).not.toMatch(/example\.com|\+9198|Secret Corp|Private family/);

    // Duplicate pending request is refused.
    expect((await request(a, b.id)).body.error.code).toBe('REQUEST_ALREADY_PENDING');

    // Still no access while pending.
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);

    // Approve.
    const approved = await api(ctx).post(`/api/v1/access-requests/${reqId}/approve`).set(b.auth);
    expect(approved.status).toBe(200);
    expect(approved.body.data.status).toBe('APPROVED');
    expect(ctx.infra.notifications.forUser(a.id).map((n) => n.type)).toContain('ACCESS_REQUEST_APPROVED');

    // Requester can now view the full biodata...
    const view = await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth);
    expect(view.status).toBe(200);
    expect(view.body.data.personal.familyDetails).toBe('Private family details');
    expect(view.body.data.hasDocument).toBe(true);
    // ...but contact details stay hidden unless the owner opted in.
    expect(view.body.data.contact).toEqual({ mobile: null, email: null });

    // ...and get a short-lived signed URL, which is audited.
    const url = await api(ctx).get(`/api/v1/biodata/${b.id}/document-url?disposition=attachment`).set(a.auth);
    expect(url.status).toBe(200);
    expect(url.body.data.url).toMatch(/^https:\/\/signed\.test\/users\/.+\/biodata\/.+\.pdf\?exp=300&d=attachment$/);
    expect(ctx.infra.audit.has('BIODATA_DOCUMENT_ACCESSED')).toBe(true);
    expect(ctx.infra.audit.has('ACCESS_GRANTED')).toBe(true);

    // Access is specific to the requester — a third party still has none.
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(c.auth)).status).toBe(403);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}/document-url`).set(c.auth)).status).toBe(403);

    // A new request while access is active is refused.
    expect((await request(a, b.id)).body.error.code).toBe('ACCESS_ALREADY_GRANTED');

    // Revoke → access disappears immediately.
    const revoked = await api(ctx).post(`/api/v1/access-requests/${reqId}/revoke`).set(b.auth);
    expect(revoked.body.data.status).toBe('REVOKED');
    expect(ctx.infra.notifications.forUser(a.id).map((n) => n.type)).toContain('ACCESS_REVOKED');
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}/document-url`).set(a.auth)).status).toBe(403);

    // Who granted/revoked is tracked on the permission.
    const perm = await ctx.infra.access.getPermission(b.id, a.id);
    expect(perm).toMatchObject({ grantedBy: b.id, revokedBy: b.id, requestId: reqId });
    expect(perm!.revokedAt).toBeInstanceOf(Date);
  });

  it('owner can opt in to sharing contact details with approved members only', async () => {
    await api(ctx)
      .put('/api/v1/privacy')
      .set(b.auth)
      .send({ profileVisibility: 'ALL_MEMBERS', photoVisibility: 'ALL_MEMBERS', mobileVisibility: 'APPROVED_ONLY', emailVisibility: 'HIDDEN', allowAccessRequests: true, emailNotifications: true })
      .expect(200);
    const id = (await request(a, b.id)).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);
    const view = await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth);
    expect(view.body.data.contact.mobile).toMatch(/^\+9198/);
    expect(view.body.data.contact.email).toBeNull();
  });

  it('reject: no access, notification, and a cooldown before asking again', async () => {
    const id = (await request(a, b.id)).body.data.id;
    const rejected = await api(ctx).post(`/api/v1/access-requests/${id}/reject`).set(b.auth);
    expect(rejected.body.data.status).toBe('REJECTED');
    expect(ctx.infra.notifications.forUser(a.id).map((n) => n.type)).toContain('ACCESS_REQUEST_REJECTED');
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);

    // Terminal: cannot approve a rejected request later.
    expect((await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth)).body.error.code).toBe('INVALID_REQUEST_STATE');

    const again = await request(a, b.id);
    expect(again.body.error.code).toBe('REQUEST_COOLDOWN');

    // The profile page reflects the same rule with a retry date.
    const profile = await api(ctx).get(`/api/v1/profiles/${b.id}`).set(a.auth);
    expect(profile.body.data.access).toMatchObject({ status: 'REJECTED', canRequest: false, blockedReason: 'REQUEST_COOLDOWN' });
    expect(profile.body.data.access.retryAfter).toBeTruthy();

    ctx.clock.advanceDays(31);
    expect((await request(a, b.id)).status).toBe(201);
  });

  it('cancel allows an immediate new request; attempts are capped', async () => {
    for (let i = 0; i < 3; i++) {
      const id = (await request(a, b.id)).body.data.id;
      expect((await api(ctx).post(`/api/v1/access-requests/${id}/cancel`).set(a.auth)).body.data.status).toBe('CANCELLED');
    }
    expect((await request(a, b.id)).body.error.code).toBe('REQUEST_LIMIT_REACHED');
  });

  it('admin-configured rules are enforced', async () => {
    await ctx.infra.keyValue.set('accessRequests', { cooldownDaysAfterRejection: 0, cooldownDaysAfterRevoke: 0, maxAttemptsPerTarget: 10, dailySendLimit: 1 }, null);
    expect((await request(a, b.id)).status).toBe(201);
    const d = await createMember(ctx, { gender: 'FEMALE' });
    expect((await request(a, d.id)).body.error.code).toBe('DAILY_LIMIT_REACHED');
  });

  it('only the right party can act on a request (no IDOR)', async () => {
    const id = (await request(a, b.id)).body.data.id;
    // third party cannot approve/reject/cancel
    for (const action of ['approve', 'reject', 'revoke', 'cancel']) {
      const res = await api(ctx).post(`/api/v1/access-requests/${id}/${action}`).set(c.auth);
      expect(res.status).toBe(404);
      expect(res.body.error.code).toBe('REQUEST_NOT_FOUND');
    }
    // requester cannot approve their own request; owner cannot "cancel" it
    expect((await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(a.auth)).status).toBe(404);
    expect((await api(ctx).post(`/api/v1/access-requests/${id}/cancel`).set(b.auth)).status).toBe(404);
    // third party sees nothing in their lists
    expect((await api(ctx).get('/api/v1/access-requests/received').set(c.auth)).body.meta.total).toBe(0);
  });

  it('refuses self-requests, same-gender targets, and owners who disabled requests', async () => {
    expect((await request(a, a.id)).body.error.code).toBe('CANNOT_REQUEST_SELF');
    expect((await request(a, c.id)).body.error.code).toBe('TARGET_UNAVAILABLE');
    await api(ctx)
      .put('/api/v1/privacy')
      .set(b.auth)
      .send({ profileVisibility: 'ALL_MEMBERS', photoVisibility: 'ALL_MEMBERS', mobileVisibility: 'HIDDEN', emailVisibility: 'HIDDEN', allowAccessRequests: false, emailNotifications: true })
      .expect(200);
    expect((await request(a, b.id)).body.error.code).toBe('REQUESTS_DISABLED');
  });

  it('owner deactivation pauses an existing grant; reactivation restores it', async () => {
    const id = (await request(a, b.id)).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);
    await api(ctx).post('/api/v1/account/deactivate').set(b.auth).send({ password: b.password }).expect(200);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(403);
    await api(ctx).post('/api/v1/account/reactivate').set(b.auth).expect(200);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).status).toBe(200);
  });

  it('photos with APPROVED_ONLY visibility appear only after access is granted', async () => {
    await api(ctx).post('/api/v1/profile/me/photos').set(b.auth).attach('file', PNG, 'me.png').expect(201);
    await api(ctx)
      .put('/api/v1/privacy')
      .set(b.auth)
      .send({ profileVisibility: 'ALL_MEMBERS', photoVisibility: 'APPROVED_ONLY', mobileVisibility: 'HIDDEN', emailVisibility: 'HIDDEN', allowAccessRequests: true, emailNotifications: true })
      .expect(200);

    const before = await api(ctx).get('/api/v1/profiles').set(a.auth);
    expect(before.body.data.find((p: { userId: string }) => p.userId === b.id).photoUrl).toBeNull();

    const id = (await request(a, b.id)).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);
    const after = await api(ctx).get('/api/v1/profiles').set(a.auth);
    expect(after.body.data.find((p: { userId: string }) => p.userId === b.id).photoUrl).toMatch(/^https:\/\/signed\.test\//);
    // third party still sees no photo
    const third = await api(ctx).get('/api/v1/profiles').set(c.auth);
    expect(third.body.data.find((p: { userId: string }) => p.userId === b.id).photoUrl).toBeNull();
  });

  it('unverified members cannot use discovery or requests', async () => {
    const u = await createMember(ctx, { verified: false, profile: false });
    expect((await request(u, b.id)).body.error.code).toBe('EMAIL_NOT_VERIFIED');
    expect((await api(ctx).get('/api/v1/profiles').set(u.auth)).status).toBe(403);
  });

  it('photos: before approval only the main photo; after approval all photos', async () => {
    for (let i = 0; i < 3; i++) await api(ctx).post('/api/v1/profile/me/photos').set(b.auth).attach('file', PNG, `p${i}.png`).expect(201);

    const before = await api(ctx).get(`/api/v1/profiles/${b.id}`).set(a.auth);
    expect(before.body.data.photoUrl).toMatch(/^https:\/\/signed\.test\//);
    expect(before.body.data.photos).toEqual([]);
    expect(before.body.data.totalPhotos).toBe(3);

    const id = (await request(a, b.id)).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);
    const after = await api(ctx).get(`/api/v1/profiles/${b.id}`).set(a.auth);
    expect(after.body.data.photos).toHaveLength(3);
    expect((await api(ctx).get(`/api/v1/biodata/${b.id}`).set(a.auth)).body.data.profile.photos).toHaveLength(3);
    // a third party still sees only the main photo
    const third = await api(ctx).get(`/api/v1/profiles/${b.id}`).set(c.auth);
    expect(third.body.data.photos).toEqual([]);
    expect(third.body.data.photoUrl).toBeTruthy();
  });

  it('admin setting photosBeforeApproval=NONE hides every photo until approval', async () => {
    await api(ctx).post('/api/v1/profile/me/photos').set(b.auth).attach('file', PNG, 'p.png').expect(201);
    await ctx.infra.keyValue.set('accessRequests', { photosBeforeApproval: 'NONE' }, null);
    await new Promise((r) => setTimeout(r, 0));
    ctx.container.member.settings['cache'] = null; // drop the 30s settings cache in-test

    const card = (await api(ctx).get('/api/v1/profiles').set(a.auth)).body.data.find((p: { userId: string }) => p.userId === b.id);
    expect(card.photoUrl).toBeNull();
    expect((await api(ctx).get(`/api/v1/profiles/${b.id}`).set(a.auth)).body.data.photoUrl).toBeNull();

    const id = (await request(a, b.id)).body.data.id;
    await api(ctx).post(`/api/v1/access-requests/${id}/approve`).set(b.auth).expect(200);
    const after = await api(ctx).get(`/api/v1/profiles/${b.id}`).set(a.auth);
    expect(after.body.data.photoUrl).toBeTruthy();
    expect(after.body.data.photos).toHaveLength(1);
  });

  it('search can filter by ગોળ', async () => {
    const d = await createMember(ctx, { gender: 'FEMALE' });
    await api(ctx)
      .put('/api/v1/profile/me/personal')
      .set(d.auth)
      .send({ religion: 'HINDU', gol: 'PATANWADA_500', motherTongue: 'GUJARATI', familyType: 'JOINT', aboutMe: 'A sincere person who values family and tradition deeply.' })
      .expect(200);
    const res = await api(ctx).get('/api/v1/profiles?gol=PATANWADA_500').set(a.auth);
    expect(res.body.data.map((p: { userId: string; gol: string }) => [p.userId, p.gol])).toEqual([[d.id, 'PATANWADA_500']]);
    // ગોળ is required in the personal step
    const missing = await api(ctx).put('/api/v1/profile/me/personal').set(d.auth).send({ religion: 'HINDU', motherTongue: 'GUJARATI', familyType: 'JOINT', aboutMe: 'A sincere person who values family and tradition deeply.' });
    expect(missing.body.error.details.map((x: { path: string }) => x.path)).toContain('gol');
  });
});

