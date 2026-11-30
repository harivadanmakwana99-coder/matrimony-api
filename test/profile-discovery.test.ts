import { beforeEach, describe, expect, it } from 'vitest';
import { api, createMember, PDF, PNG, setup, type Ctx } from './support/harness';

describe('profile wizard (Phase 2)', () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('requires the basic step first and enforces the legal minimum age', async () => {
    const m = await createMember(ctx, { profile: false });
    const career = await api(ctx)
      .put('/api/v1/profile/me/career')
      .set(m.auth)
      .send({ highestEducation: 'MASTERS', profession: 'ENGINEER', annualIncome: 'INR_10_20L' });
    expect(career.body.error.code).toBe('BASIC_INFO_REQUIRED');

    const young = new Date();
    young.setUTCFullYear(young.getUTCFullYear() - 20);
    const basic = await api(ctx)
      .put('/api/v1/profile/me/basic')
      .set(m.auth)
      .send({ fullName: 'Raj Desai', gender: 'MALE', dateOfBirth: young.toISOString().slice(0, 10), heightCm: 175, maritalStatus: 'NEVER_MARRIED', city: 'Surat', state: 'Gujarat', country: 'India', profileCreatedBy: 'PARENT' });
    expect(basic.status).toBe(400);
    expect(basic.body.error.details[0]).toEqual({ path: 'dateOfBirth', message: 'validation.minAgeMale' });
  });

  it('tracks completion and becomes searchable after basic+career+personal', async () => {
    const m = await createMember(ctx, { profile: true });
    const me = await api(ctx).get('/api/v1/profile/me').set(m.auth);
    expect(me.body.data.completion).toMatchObject({ percent: 65, isSearchable: true, steps: { basic: true, career: true, personal: true, preferences: false, media: false } });
    expect(me.body.data.basic.age).toBeGreaterThanOrEqual(21);

    await api(ctx)
      .put('/api/v1/profile/me/preferences')
      .set(m.auth)
      .send({ ageMin: 22, ageMax: 30, educations: ['BACHELORS'], locations: ['Ahmedabad', 'Ahmedabad '], lifeGoals: '' })
      .expect(200);
    await api(ctx).post('/api/v1/profile/me/photos').set(m.auth).attach('file', PNG, 'a.png').expect(201);
    const done = await api(ctx).put('/api/v1/profile/me/biodata').set(m.auth).attach('file', PDF, 'bio.pdf');
    expect(done.body.data.completion.percent).toBe(100);
    expect(done.body.data.preferences.locations).toEqual(['Ahmedabad']);
    expect(done.body.data.preferences.lifeGoals).toBeNull();
  });

  it('validates uploads by content, not by name or declared type', async () => {
    const m = await createMember(ctx);
    const fakeImage = await api(ctx).post('/api/v1/profile/me/photos').set(m.auth).attach('file', PDF, { filename: 'x.png', contentType: 'image/png' });
    expect(fakeImage.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const fakePdf = await api(ctx).put('/api/v1/profile/me/biodata').set(m.auth).attach('file', PNG, { filename: 'x.pdf', contentType: 'application/pdf' });
    expect(fakePdf.body.error.code).toBe('FILE_TYPE_NOT_ALLOWED');
    const none = await api(ctx).post('/api/v1/profile/me/photos').set(m.auth);
    expect(none.body.error.code).toBe('FILE_REQUIRED');
    const big = await api(ctx).put('/api/v1/profile/me/biodata').set(m.auth).attach('file', Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]), 'big.pdf');
    expect(big.status).toBe(413);
  });

  it('manages photos: first is primary, max 3, set primary, delete promotes next', async () => {
    const m = await createMember(ctx);
    let last;
    for (let i = 0; i < 3; i++) last = await api(ctx).post('/api/v1/profile/me/photos').set(m.auth).attach('file', PNG, `p${i}.png`);
    const photos = last!.body.data.photos as Array<{ id: string; isPrimary: boolean; url: string }>;
    expect(photos).toHaveLength(3);
    expect(photos.filter((p) => p.isPrimary)).toHaveLength(1);
    expect(photos[0]!.isPrimary).toBe(true);
    expect(photos[0]!.url).toMatch(/^https:\/\/signed\.test\//);
    expect((await api(ctx).post('/api/v1/profile/me/photos').set(m.auth).attach('file', PNG, 'p4.png')).body.error.code).toBe('PHOTO_LIMIT_REACHED');

    const set = await api(ctx).patch(`/api/v1/profile/me/photos/${photos[2]!.id}`).set(m.auth).send({ isPrimary: true });
    expect(set.body.data.photos.find((p: { isPrimary: boolean }) => p.isPrimary).id).toBe(photos[2]!.id);

    const del = await api(ctx).delete(`/api/v1/profile/me/photos/${photos[2]!.id}`).set(m.auth);
    expect(del.body.data.photos).toHaveLength(2);
    expect(del.body.data.photos.filter((p: { isPrimary: boolean }) => p.isPrimary)).toHaveLength(1);
    expect(ctx.infra.storage.files.size).toBe(2);

    // Another member can't touch these photos.
    const other = await createMember(ctx);
    expect((await api(ctx).delete(`/api/v1/profile/me/photos/${photos[0]!.id}`).set(other.auth)).body.error.code).toBe('PHOTO_NOT_FOUND');
  });

  it('replacing the biodata deletes the previous file', async () => {
    const m = await createMember(ctx);
    await api(ctx).put('/api/v1/profile/me/biodata').set(m.auth).attach('file', PDF, 'v1.pdf').expect(200);
    const v2 = await api(ctx).put('/api/v1/profile/me/biodata').set(m.auth).attach('file', PDF, '../../evil"name.pdf');
    // path segments and quotes never survive into the stored display name
    expect(v2.body.data.biodata.fileName).toMatch(/^evil.*name\.pdf$/);
    expect(v2.body.data.biodata.fileName).not.toMatch(/["/\\]/);
    expect([...ctx.infra.storage.files.keys()].filter((k) => k.includes('/biodata/'))).toHaveLength(1);
    const url = await api(ctx).get('/api/v1/profile/me/biodata/url').set(m.auth);
    expect(url.body.data.url).toMatch(/exp=300/);
    await api(ctx).delete('/api/v1/profile/me/biodata').set(m.auth).expect(200);
    expect((await api(ctx).get('/api/v1/profile/me/biodata/url').set(m.auth)).body.error.code).toBe('NO_BIODATA');
  });
});

describe('discovery (Phase 3)', () => {
  let ctx: Ctx;
  beforeEach(() => {
    ctx = setup();
  });

  it('lists only opposite-gender, searchable profiles with limited public fields', async () => {
    const viewer = await createMember(ctx, { gender: 'MALE' });
    const f1 = await createMember(ctx, { gender: 'FEMALE', name: 'Komal Joshi', dob: '1996-03-01', city: 'Surat' });
    await createMember(ctx, { gender: 'FEMALE', name: 'Nisha Rana', dob: '1990-03-01', city: 'Rajkot' });
    await createMember(ctx, { gender: 'MALE' }); // same gender: excluded
    await createMember(ctx, { gender: 'FEMALE', verified: false }); // unverified: not searchable

    const res = await api(ctx).get('/api/v1/profiles').set(viewer.auth);
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ page: 1, pageSize: 12, total: 2 });
    const card = res.body.data.find((p: { userId: string }) => p.userId === f1.id);
    expect(Object.keys(card).sort()).toEqual(
      ['age', 'city', 'displayName', 'gol', 'heightCm', 'highestEducation', 'isVerified', 'maritalStatus', 'photoUrl', 'profession', 'shortIntro', 'state', 'userId'].sort(),
    );
    expect(card.displayName).toBe('Komal');
    expect(JSON.stringify(res.body)).not.toMatch(/example\.com|\+9198|Secret Corp|Private family|1996-03-01/);

    const filtered = await api(ctx).get('/api/v1/profiles?ageMax=30&city=surat').set(viewer.auth);
    expect(filtered.body.data.map((p: { userId: string }) => p.userId)).toEqual([f1.id]);

    const sorted = await api(ctx).get('/api/v1/profiles?sort=ageAsc').set(viewer.auth);
    expect(sorted.body.data[0].userId).toBe(f1.id);

    const paged = await api(ctx).get('/api/v1/profiles?page=2&pageSize=1').set(viewer.auth);
    expect(paged.body.data).toHaveLength(1);
    expect(paged.body.meta.total).toBe(2);
  });

  it('public profile: 404 for hidden, same-gender and unknown profiles', async () => {
    const viewer = await createMember(ctx, { gender: 'MALE' });
    const f = await createMember(ctx, { gender: 'FEMALE' });
    const m2 = await createMember(ctx, { gender: 'MALE' });

    const ok = await api(ctx).get(`/api/v1/profiles/${f.id}`).set(viewer.auth);
    expect(ok.body.data).toMatchObject({ userId: f.id, religion: 'HINDU', hasBiodata: false, access: { canRequest: true, status: null } });
    expect(ok.body.data).not.toHaveProperty('familyDetails');

    expect((await api(ctx).get(`/api/v1/profiles/${m2.id}`).set(viewer.auth)).status).toBe(404);
    expect((await api(ctx).get('/api/v1/profiles/nope').set(viewer.auth)).status).toBe(404);

    await api(ctx)
      .put('/api/v1/privacy')
      .set(f.auth)
      .send({ profileVisibility: 'HIDDEN', photoVisibility: 'ALL_MEMBERS', mobileVisibility: 'HIDDEN', emailVisibility: 'HIDDEN', allowAccessRequests: true, emailNotifications: true })
      .expect(200);
    expect((await api(ctx).get(`/api/v1/profiles/${f.id}`).set(viewer.auth)).body.error.code).toBe('PROFILE_NOT_FOUND');
    expect((await api(ctx).get('/api/v1/profiles').set(viewer.auth)).body.meta.total).toBe(0);
  });

  it('suggests profiles matching partner preferences; dashboard aggregates', async () => {
    const viewer = await createMember(ctx, { gender: 'MALE' });
    const match = await createMember(ctx, { gender: 'FEMALE', city: 'Vadodara', dob: '1998-01-01' });
    await createMember(ctx, { gender: 'FEMALE', city: 'Mumbai', dob: '1985-01-01' });
    await api(ctx).put('/api/v1/profile/me/preferences').set(viewer.auth).send({ ageMin: 22, ageMax: 32, locations: ['vadodara'] }).expect(200);

    const s = await api(ctx).get('/api/v1/profiles/suggested').set(viewer.auth);
    expect(s.body.data.map((p: { userId: string }) => p.userId)).toEqual([match.id]);

    const dash = await api(ctx).get('/api/v1/dashboard').set(viewer.auth);
    expect(dash.body.data.suggested).toHaveLength(1);
    expect(dash.body.data.recent).toHaveLength(2);
    expect(dash.body.data.counts).toEqual({ receivedPending: 0, sentPending: 0, grantedByMe: 0, grantedToMe: 0, unreadNotifications: 0 });
  });

  it('requires the viewer to have saved basic info', async () => {
    const viewer = await createMember(ctx, { profile: false });
    expect((await api(ctx).get('/api/v1/profiles').set(viewer.auth)).body.error.code).toBe('BASIC_INFO_REQUIRED');
  });
});
