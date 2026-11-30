import { Router, type RequestHandler } from 'express';
import {
  accessRequestSettingsSchema,
  adminAuditQuerySchema,
  adminListModerationSchema,
  adminListReportsSchema,
  adminListUsersSchema,
  adminModerateSchema,
  adminResolveReportSchema,
  adminSetRolesSchema,
  adminSetStatusSchema,
  adminVerifyProfileSchema,
  contentPageSchema,
  contentSlugSchema,
  localeParamSchema,
  loginSchema,
  translationOverridesSchema,
} from '@/shared';
import { ctxOf, param, parseQuery } from '@/lib/http';
import { currentUser, staff } from '@/middleware/authenticate';
import { requireCsrfHeader } from '@/middleware/csrf';
import type { RateLimiters } from '@/middleware/rateLimiters';
import { validateBody } from '@/middleware/validate';
import type { AuthController } from '@/modules/auth/auth.controller';
import type { SettingsService } from '@/modules/settings/settings.service';
import { toCurrentUserDto } from '@/modules/users/user.types';
import type { AdminService } from './admin.service';

/**
 * Admin API. Separate token audience ('admin'), separate refresh cookie, and
 * role checks on every route (MODERATOR < ADMIN < SUPER_ADMIN).
 */
export function adminRoutes(deps: {
  admin: AdminService;
  settings: SettingsService;
  authController: AuthController;
  authenticateAdmin: RequestHandler;
  limit: RateLimiters;
}): Router {
  const { admin, settings, authController: c, authenticateAdmin: auth, limit } = deps;
  const r = Router();
  r.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // ---------------------------------------------------------------- auth
  r.post('/auth/login', limit.login, validateBody(loginSchema), c.adminLogin);
  r.post('/auth/refresh', limit.refresh, requireCsrfHeader, c.adminRefresh);
  r.post('/auth/logout', requireCsrfHeader, c.adminLogout);
  r.get('/auth/me', auth, staff.moderator, (req, res) => {
    res.json({ data: { user: toCurrentUserDto(currentUser(req)) } });
  });

  r.use(auth, staff.moderator);
  const adminId = (req: Parameters<RequestHandler>[0]) => currentUser(req).id;

  // ---------------------------------------------------------------- dashboard
  r.get('/stats', async (_req, res) => {
    res.json({ data: await admin.stats() });
  });

  // ---------------------------------------------------------------- users
  r.get('/users', async (req, res) => {
    const q = parseQuery(req, adminListUsersSchema);
    res.json(
      await admin.listUsers({ email: q.email, status: q.status, gender: q.gender, profileVerified: q.verified }, q),
    );
  });
  r.get('/users/:id', async (req, res) => {
    res.json({ data: await admin.getUser(param(req, 'id')) });
  });
  r.patch('/users/:id/status', staff.admin, validateBody(adminSetStatusSchema), async (req, res) => {
    res.json({ data: await admin.setStatus(adminId(req), param(req, 'id'), req.body.status, req.body.reason ?? null, ctxOf(req)) });
  });
  r.post('/users/:id/verify', staff.admin, validateBody(adminVerifyProfileSchema), async (req, res) => {
    res.json({ data: await admin.setVerified(adminId(req), param(req, 'id'), req.body.verified, ctxOf(req)) });
  });
  r.put('/users/:id/roles', staff.superAdmin, validateBody(adminSetRolesSchema), async (req, res) => {
    res.json({ data: await admin.setRoles(adminId(req), param(req, 'id'), req.body.roles, ctxOf(req)) });
  });

  // ---------------------------------------------------------------- moderation
  r.get('/moderation/photos', async (req, res) => {
    const q = parseQuery(req, adminListModerationSchema);
    res.json(await admin.listPhotos(q.status, q));
  });
  r.patch('/moderation/photos/:id', validateBody(adminModerateSchema), async (req, res) => {
    res.json({ data: await admin.moderatePhoto(adminId(req), param(req, 'id'), req.body.status, req.body.reason ?? null, ctxOf(req)) });
  });
  r.get('/moderation/documents', async (req, res) => {
    const q = parseQuery(req, adminListModerationSchema);
    res.json(await admin.listDocuments(q.status, q));
  });
  r.get('/moderation/documents/:id/url', async (req, res) => {
    res.json({ data: await admin.documentUrl(adminId(req), param(req, 'id'), ctxOf(req)) });
  });
  r.patch('/moderation/documents/:id', validateBody(adminModerateSchema), async (req, res) => {
    res.json({ data: await admin.moderateDocument(adminId(req), param(req, 'id'), req.body.status, req.body.reason ?? null, ctxOf(req)) });
  });

  // ---------------------------------------------------------------- reports
  r.get('/reports', async (req, res) => {
    const q = parseQuery(req, adminListReportsSchema);
    res.json(await admin.listReports(q.status, q));
  });
  r.patch('/reports/:id', validateBody(adminResolveReportSchema), async (req, res) => {
    res.json({ data: await admin.resolveReport(adminId(req), param(req, 'id'), req.body.status, req.body.resolutionNote ?? null, ctxOf(req)) });
  });

  // ---------------------------------------------------------------- settings, content, translations (ADMIN+)
  r.get('/settings/access-requests', staff.admin, async (_req, res) => {
    res.json({ data: await settings.getAccessRequestSettings() });
  });
  r.put('/settings/access-requests', staff.admin, validateBody(accessRequestSettingsSchema), async (req, res) => {
    const data = await settings.setAccessRequestSettings(req.body, adminId(req));
    await admin.logSettingsChange(adminId(req), 'ADMIN_SETTINGS_UPDATED', { key: 'accessRequests', ...req.body }, ctxOf(req));
    res.json({ data });
  });
  r.get('/content/:slug', staff.admin, async (req, res) => {
    res.json({ data: await settings.getContent(contentSlugSchema.parse(req.params).slug) });
  });
  r.put('/content/:slug', staff.admin, validateBody(contentPageSchema), async (req, res) => {
    const { slug } = contentSlugSchema.parse(req.params);
    const data = await settings.setContent(slug, req.body, adminId(req));
    await admin.logSettingsChange(adminId(req), 'ADMIN_CONTENT_UPDATED', { slug }, ctxOf(req));
    res.json({ data });
  });
  r.get('/translations/:locale', staff.admin, async (req, res) => {
    res.json({ data: await settings.getTranslations(localeParamSchema.parse(req.params).locale) });
  });
  r.put('/translations/:locale', staff.admin, validateBody(translationOverridesSchema), async (req, res) => {
    const { locale } = localeParamSchema.parse(req.params);
    const data = await settings.setTranslations(locale, req.body.overrides, adminId(req));
    await admin.logSettingsChange(adminId(req), 'ADMIN_TRANSLATIONS_UPDATED', { locale, keys: Object.keys(req.body.overrides).length }, ctxOf(req));
    res.json({ data });
  });

  // ---------------------------------------------------------------- audit
  r.get('/audit-logs', staff.admin, async (req, res) => {
    const q = parseQuery(req, adminAuditQuerySchema);
    res.json(await admin.auditLogs(q.userId, q));
  });

  return r;
}
