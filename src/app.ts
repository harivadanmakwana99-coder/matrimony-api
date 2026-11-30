import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { Router, type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { newId } from '@/lib/crypto';
import type { Logger } from '@/lib/logger';
import { createErrorHandler, notFoundHandler } from '@/middleware/errorHandler';
import type { Container } from './container';
import { adminRoutes } from './modules/admin/admin.routes';
import { authRoutes } from './modules/auth/auth.routes';
import {
  accessRoutes,
  accountRoutes,
  biodataRoutes,
  dashboardRoutes,
  discoveryRoutes,
  notificationRoutes,
  profileRoutes,
  publicContentRoutes,
  reportRoutes,
} from './modules/member.routes';
import { usersRoutes } from './modules/users/users.routes';

export interface AppOptions {
  corsOrigins: string[];
  trustProxy: number;
  logger: Logger;
  httpLogging?: boolean;
}

export function createApp(container: Container, opts: AppOptions): Express {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', opts.trustProxy);

  if (opts.httpLogging !== false) {
    app.use(
      pinoHttp({
        logger: opts.logger,
        genReqId: (req, res) => {
          const id = (req.headers['x-request-id'] as string | undefined)?.slice(0, 64) ?? newId();
          res.setHeader('x-request-id', id);
          return id;
        },
        autoLogging: { ignore: (req) => req.url === '/health' },
      }),
    );
  }

  // JSON-only API: lock the CSP down completely.
  app.use(
    helmet({
      contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || opts.corsOrigins.includes(origin)),
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Request-Id'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  const { rateLimiters: limit, authenticate, member } = container;
  const v1 = Router();
  v1.use(limit.global);
  v1.use('/auth', authRoutes(container.authController, authenticate, limit));
  v1.use('/users', usersRoutes(authenticate));
  v1.use('/profile/me', profileRoutes(member, authenticate, limit));
  v1.use('/profiles', discoveryRoutes(member, authenticate));
  v1.use('/access-requests', accessRoutes(member, authenticate, limit));
  v1.use('/biodata', biodataRoutes(member, authenticate, limit));
  v1.use('/notifications', notificationRoutes(member, authenticate));
  v1.use('/dashboard', dashboardRoutes(member, authenticate));
  v1.use('/reports', reportRoutes(member, authenticate, limit));
  v1.use(
    '/admin',
    adminRoutes({
      admin: container.admin,
      settings: member.settings,
      authController: container.authController,
      authenticateAdmin: container.authenticateAdmin,
      limit,
    }),
  );
  v1.use(publicContentRoutes(member));
  // mounted last: it applies `authenticate` to /account and /privacy
  v1.use(accountRoutes(member, authenticate, limit));
  app.use('/api/v1', v1);

  app.use(notFoundHandler);
  app.use(createErrorHandler(opts.logger));
  return app;
}
