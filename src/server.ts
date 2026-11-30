import { loadEnv } from '@/config/env';
import { createLogger } from '@/lib/logger';
import { createApp } from './app';
import { buildContainer } from './container';
import { createFirebaseInfrastructure } from './infrastructure/firestore';

function main() {
  const env = loadEnv();
  const logger = createLogger(env.LOG_LEVEL, env.NODE_ENV === 'development');

  const infra = createFirebaseInfrastructure(env, logger);
  const container = buildContainer(env, logger, infra);
  const app = createApp(container, { corsOrigins: env.CORS_ORIGINS, trustProxy: env.TRUST_PROXY, logger });

  const server = app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));
}

try {
  main();
} catch (err) {
  // eslint-disable-next-line no-console
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
