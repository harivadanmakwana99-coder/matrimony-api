import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import {
  basicInfoSchema,
  careerSchema,
  confirmPasswordSchema,
  contentSlugSchema,
  createAccessRequestSchema,
  createReportSchema,
  listAccessRequestsSchema,
  listNotificationsSchema,
  localeParamSchema,
  personalSchema,
  preferencesSchema,
  privacySettingsSchema,
  searchProfilesSchema,
  signedUrlQuerySchema,
  updateAccountSchema,
  updatePhotoSchema,
} from '@/shared';
import { ctxOf, param, parseQuery } from '@/lib/http';
import { currentUser, requireVerifiedAccount } from '@/middleware/authenticate';
import type { RateLimiters } from '@/middleware/rateLimiters';
import { uploadBiodata, uploadPhoto } from '@/middleware/upload';
import { validateBody } from '@/middleware/validate';
import type { AccessService } from '@/modules/access/access.service';
import type { BiodataService } from '@/modules/access/biodata.service';
import type { AccountService } from '@/modules/account/account.service';
import type { DashboardService } from '@/modules/dashboard/dashboard.service';
import type { DiscoveryService } from '@/modules/discovery/discovery.service';
import type { NotificationService } from '@/modules/notifications/notification.service';
import type { ProfileService } from '@/modules/profiles/profile.service';
import type { ReportService } from '@/modules/reports/report.service';
import type { SettingsService } from '@/modules/settings/settings.service';
import { SESSION_COOKIES } from '@/modules/auth/auth.controller';
import { toCurrentUserDto } from '@/modules/users/user.types';

export interface MemberServices {
  profiles: ProfileService;
  discovery: DiscoveryService;
  access: AccessService;
  biodata: BiodataService;
  notifications: NotificationService;
  dashboard: DashboardService;
  account: AccountService;
  reports: ReportService;
  settings: SettingsService;
}

const limitQuery = z.object({ limit: z.coerce.number().int().min(1).max(20).default(8) });

/** Private data must never be cached by browsers or proxies. */
const noStore: RequestHandler = (_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
};

// ------------------------------------------------------------------ account & privacy

export function accountRoutes(s: MemberServices, auth: RequestHandler, limit: RateLimiters): Router {
  const r = Router();
  // Mounted at the API root, so guard each route explicitly (a router-level
  // `use` would turn every unknown path into a 401 instead of a 404).
  const g = [auth, noStore];

  r.patch('/account', ...g, validateBody(updateAccountSchema), async (req, res) => {
    const user = await s.account.setLanguage(currentUser(req).id, req.body.preferredLanguage);
    res.json({ data: { user: toCurrentUserDto(user) } });
  });
  r.get('/privacy', ...g, async (req, res) => {
    res.json({ data: await s.account.getPrivacy(currentUser(req).id) });
  });
  r.put('/privacy', ...g, validateBody(privacySettingsSchema), async (req, res) => {
    res.json({ data: await s.account.setPrivacy(currentUser(req).id, req.body, ctxOf(req)) });
  });
  r.post('/account/deactivate', ...g, limit.sensitive, validateBody(confirmPasswordSchema), async (req, res) => {
    const user = await s.account.deactivate(currentUser(req).id, req.body.password, ctxOf(req));
    res.json({ data: { user: toCurrentUserDto(user) } });
  });
  r.post('/account/reactivate', ...g, async (req, res) => {
    const user = await s.account.reactivate(currentUser(req).id, ctxOf(req));
    res.json({ data: { user: toCurrentUserDto(user) } });
  });
  r.delete('/account', ...g, limit.sensitive, validateBody(confirmPasswordSchema), async (req, res) => {
    await s.account.delete(currentUser(req).id, req.body.password, ctxOf(req));
    res.clearCookie(SESSION_COOKIES.member.name, { path: SESSION_COOKIES.member.path });
    res.status(204).end();
  });
  return r;
}

// ------------------------------------------------------------------ own profile (Phase 2)

export function profileRoutes(s: MemberServices, auth: RequestHandler, limit: RateLimiters): Router {
  const r = Router();
  r.use(auth, noStore);
  const me = (req: Parameters<RequestHandler>[0]) => currentUser(req).id;

  r.get('/', async (req, res) => {
    res.json({ data: await s.profiles.getMine(me(req)) });
  });
  r.put('/basic', validateBody(basicInfoSchema), async (req, res) => {
    res.json({ data: await s.profiles.saveBasic(me(req), req.body) });
  });
  r.put('/career', validateBody(careerSchema), async (req, res) => {
    res.json({ data: await s.profiles.saveCareer(me(req), req.body) });
  });
  r.put('/personal', validateBody(personalSchema), async (req, res) => {
    res.json({ data: await s.profiles.savePersonal(me(req), req.body) });
  });
  r.put('/preferences', validateBody(preferencesSchema), async (req, res) => {
    res.json({ data: await s.profiles.savePreferences(me(req), req.body) });
  });

  r.post('/photos', limit.upload, uploadPhoto, async (req, res) => {
    res.status(201).json({ data: await s.profiles.addPhoto(me(req), req.file, ctxOf(req)) });
  });
  r.patch('/photos/:id', validateBody(updatePhotoSchema), async (req, res) => {
    res.json({ data: await s.profiles.updatePhoto(me(req), param(req, 'id'), req.body) });
  });
  r.delete('/photos/:id', async (req, res) => {
    res.json({ data: await s.profiles.deletePhoto(me(req), param(req, 'id'), ctxOf(req)) });
  });

  r.put('/biodata', limit.upload, uploadBiodata, async (req, res) => {
    res.json({ data: await s.profiles.uploadBiodata(me(req), req.file, ctxOf(req)) });
  });
  r.delete('/biodata', async (req, res) => {
    res.json({ data: await s.profiles.deleteBiodata(me(req), ctxOf(req)) });
  });
  r.get('/biodata/url', async (req, res) => {
    const { disposition } = parseQuery(req, signedUrlQuerySchema);
    res.json({ data: await s.profiles.ownBiodataUrl(me(req), disposition) });
  });
  return r;
}

// ------------------------------------------------------------------ discovery (Phase 3)

export function discoveryRoutes(s: MemberServices, auth: RequestHandler): Router {
  const r = Router();
  r.use(auth, requireVerifiedAccount, noStore);

  r.get('/', async (req, res) => {
    const q = parseQuery(req, searchProfilesSchema);
    res.json(await s.discovery.search(currentUser(req).id, q));
  });
  r.get('/suggested', async (req, res) => {
    res.json({ data: await s.discovery.suggested(currentUser(req).id, parseQuery(req, limitQuery).limit) });
  });
  r.get('/recent', async (req, res) => {
    res.json({ data: await s.discovery.recent(currentUser(req).id, parseQuery(req, limitQuery).limit) });
  });
  r.get('/:userId', async (req, res) => {
    res.json({ data: await s.discovery.getPublic(currentUser(req).id, param(req, 'userId')) });
  });
  return r;
}

// ------------------------------------------------------------------ biodata access (Phase 4)

export function accessRoutes(s: MemberServices, auth: RequestHandler, limit: RateLimiters): Router {
  const r = Router();
  r.use(auth, requireVerifiedAccount, noStore);

  r.post('/', limit.accessRequest, validateBody(createAccessRequestSchema), async (req, res) => {
    const dto = await s.access.create(currentUser(req).id, req.body.ownerId, req.body.message ?? null, ctxOf(req));
    res.status(201).json({ data: dto });
  });
  r.get('/sent', async (req, res) => {
    res.json(await s.access.listSent(currentUser(req).id, parseQuery(req, listAccessRequestsSchema)));
  });
  r.get('/received', async (req, res) => {
    res.json(await s.access.listReceived(currentUser(req).id, parseQuery(req, listAccessRequestsSchema)));
  });
  r.post('/:id/cancel', async (req, res) => {
    res.json({ data: await s.access.cancel(currentUser(req).id, param(req, 'id'), ctxOf(req)) });
  });
  r.post('/:id/approve', async (req, res) => {
    res.json({ data: await s.access.approve(currentUser(req).id, param(req, 'id'), ctxOf(req)) });
  });
  r.post('/:id/reject', async (req, res) => {
    res.json({ data: await s.access.reject(currentUser(req).id, param(req, 'id'), ctxOf(req)) });
  });
  r.post('/:id/revoke', async (req, res) => {
    res.json({ data: await s.access.revoke(currentUser(req).id, param(req, 'id'), ctxOf(req)) });
  });
  return r;
}

export function biodataRoutes(s: MemberServices, auth: RequestHandler, limit: RateLimiters): Router {
  const r = Router();
  r.use(auth, requireVerifiedAccount, noStore);

  r.get('/:ownerId', async (req, res) => {
    res.json({ data: await s.biodata.view(currentUser(req).id, param(req, 'ownerId'), ctxOf(req)) });
  });
  r.get('/:ownerId/document-url', limit.documentUrl, async (req, res) => {
    const { disposition } = parseQuery(req, signedUrlQuerySchema);
    res.json({ data: await s.biodata.documentUrl(currentUser(req).id, param(req, 'ownerId'), disposition, ctxOf(req)) });
  });
  return r;
}

// ------------------------------------------------------------------ notifications, dashboard, reports

export function notificationRoutes(s: MemberServices, auth: RequestHandler): Router {
  const r = Router();
  r.use(auth, noStore);

  r.get('/', async (req, res) => {
    res.json(await s.notifications.list(currentUser(req).id, parseQuery(req, listNotificationsSchema)));
  });
  r.get('/unread-count', async (req, res) => {
    res.json({ data: { count: await s.notifications.unreadCount(currentUser(req).id) } });
  });
  r.post('/read-all', async (req, res) => {
    await s.notifications.markAllRead(currentUser(req).id);
    res.status(204).end();
  });
  r.post('/:id/read', async (req, res) => {
    await s.notifications.markRead(currentUser(req).id, param(req, 'id'));
    res.status(204).end();
  });
  return r;
}

export function dashboardRoutes(s: MemberServices, auth: RequestHandler): Router {
  const r = Router();
  r.get('/', auth, noStore, async (req, res) => {
    res.json({ data: await s.dashboard.summary(currentUser(req).id) });
  });
  return r;
}

export function reportRoutes(s: MemberServices, auth: RequestHandler, limit: RateLimiters): Router {
  const r = Router();
  r.post('/', auth, requireVerifiedAccount, limit.sensitive, validateBody(createReportSchema), async (req, res) => {
    res.status(201).json({ data: await s.reports.create(currentUser(req).id, req.body, ctxOf(req)) });
  });
  return r;
}

// ------------------------------------------------------------------ public content

export function publicContentRoutes(s: MemberServices): Router {
  const r = Router();
  r.get('/content/:slug', async (req, res) => {
    const { slug } = contentSlugSchema.parse(req.params);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data: await s.settings.getContent(slug) });
  });
  r.get('/i18n/:locale', async (req, res) => {
    const { locale } = localeParamSchema.parse(req.params);
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ data: await s.settings.getTranslations(locale) });
  });
  return r;
}
