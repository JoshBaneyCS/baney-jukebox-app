import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Fastify from 'fastify';
import helmet from '@fastify/helmet';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';

// Load .env for local/standalone runs (no-op if absent or in k8s).
loadDotenv();

import { getConfig } from './config';
import { registerSession } from './session';
import { registerContext } from './middleware/context';
import { runMigrations } from './db/migrate';
import { closePool } from './db/pool';
import { healthRoutes } from './routes/health';
import { publicRoutes } from './routes/public';
import { adminRoutes } from './routes/admin';
import { authRoutes } from './routes/auth';

function loadDotenv(): void {
  try {
    if (!existsSync('.env')) return;
    for (const line of readFileSync('.env', 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch {
    /* ignore */
  }
}

async function migrateWithRetry(log: (m: string) => void): Promise<void> {
  const maxAttempts = 10;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await runMigrations(log);
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt === maxAttempts) throw err;
      log(`migration attempt ${attempt} failed (${msg}); retrying in 3s`);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

async function main(): Promise<void> {
  const cfg = getConfig();

  const app = Fastify({
    logger: {
      level: cfg.logLevel,
      // Never log cookies / auth headers.
      redact: ['req.headers.authorization', 'req.headers.cookie'],
    },
    trustProxy: cfg.net.trustedProxySubnets,
    disableRequestLogging: false,
  });

  // Security headers + a CSP that allows the SPA and Spotify album art.
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'https://i.scdn.co', 'https://*.scdn.co'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        // The guest host http://music.baney is intentionally HTTP-only (no cert
        // for a fake TLD). Helmet adds `upgrade-insecure-requests` by default,
        // which would force the browser to fetch our same-origin assets over
        // HTTPS on music.baney and fail (blank page). Remove it — all content is
        // same-origin so there's no mixed-content risk.
        upgradeInsecureRequests: null,
      },
    },
    crossOriginEmbedderPolicy: false,
  });

  await app.register(cookie);
  await registerSession(app);

  // Per-request network context (client IP, host role, subnet flags). Register
  // BEFORE rate-limit so the limiter keys on the real client IP.
  registerContext(app);

  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: (req) => req.ctx?.clientIp ?? req.ip,
    allowList: ['127.0.0.1', '::1'],
  });

  // API + auth routes.
  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(adminRoutes);

  // Serve the built SPA (production / when web/dist exists) with SPA fallback.
  const webDist = join(__dirname, '..', 'web', 'dist');
  const haveSpa = existsSync(join(webDist, 'index.html'));
  if (haveSpa) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api') && !req.url.startsWith('/auth')) {
        return reply.type('text/html').send(readFileSync(join(webDist, 'index.html')));
      }
      reply.code(404).send({ error: 'not_found', message: 'Not found.' });
    });
  } else {
    app.log.warn(`SPA bundle not found at ${webDist} (dev mode — use the Vite dev server)`);
  }

  // Generic error handler — never leak internals/secrets to clients.
  app.setErrorHandler((err, req, reply) => {
    const status = err.statusCode && err.statusCode >= 400 ? err.statusCode : 500;
    if (status >= 500) req.log.error({ err: err.message }, 'unhandled error');
    reply.code(status).send({
      error: status >= 500 ? 'server_error' : 'error',
      message: status >= 500 ? 'Something went wrong. Please try again.' : err.message,
    });
  });

  await migrateWithRetry((m) => app.log.info(`[migrate] ${m}`));

  await app.listen({ host: '0.0.0.0', port: cfg.port });
  app.log.info(`Baney Family Jukebox listening on :${cfg.port} (${cfg.event.fullName})`);

  const shutdown = async (signal: string) => {
    app.log.info(`received ${signal}, shutting down`);
    try {
      await app.close();
      await closePool();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('fatal startup error:', err);
  process.exit(1);
});
