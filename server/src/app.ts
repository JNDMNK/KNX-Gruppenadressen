import Fastify, {
  type FastifyError,
  type FastifyInstance,
  type FastifyServerOptions,
} from 'fastify';
import compress from '@fastify/compress';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { constants as zlibConstants } from 'node:zlib';
import type { ApiError } from '@ga-planer/shared';
import type { AppContext } from './context.js';
import { AppError } from './lib/errors.js';
import { WEB_BUILD_DIR } from './lib/paths.js';
import authPlugin from './plugins/auth.js';
import adminRoutes from './routes/admin.js';
import adminSystemRoutes from './routes/admin-system.js';
import authRoutes from './routes/auth.js';
import companyRoutes from './routes/company.js';
import licenseRoutes from './routes/license.js';
import supportRoutes from './routes/support.js';
import projectRoutes from './routes/projects.js';
import projectEtsRoutes from './routes/project-ets.js';
import projectVersionRoutes from './routes/project-versions.js';
import projectShareRoutes from './routes/project-shares.js';
import catalogRoutes from './routes/catalog.js';
import profileRoutes from './routes/profile.js';
import publicRoutes from './routes/public.js';
import securityRoutes from './routes/security.js';
import setupRoutes from './routes/setup.js';
import systemRoutes from './routes/system.js';
import templateRoutes from './routes/templates.js';

declare module 'fastify' {
  interface FastifyInstance {
    ctx: AppContext;
  }
}

export interface BuildAppOptions {
  logger?: FastifyServerOptions['logger'];
  /** Verzeichnis des gebauten Frontends; `null` = nicht ausliefern. */
  webDir?: string | null;
}

export async function buildApp(
  ctx: AppContext,
  opts: BuildAppOptions = {},
): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger ?? false,
    trustProxy: ctx.config.trustProxy,
    bodyLimit: 10 * 1024 * 1024,
  });

  app.decorate('ctx', ctx);

  await app.register(helmet, {
    // Die CSP setzt das Frontend selbst (SvelteKit erzeugt Hashes für Inline-Skripte)
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
  });
  // Komprimierung: ein großes Projekt (20.000 Adressen) sind ~4 MB JSON, gzip/brotli ~10 %
  await app.register(compress, {
    threshold: 2048,
    encodings: ['br', 'gzip'],
    // schnelle Stufe: bei großen Antworten zählt die Zeit, nicht das letzte Prozent
    brotliOptions: { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } },
    zlibOptions: { level: 5 },
  });
  await app.register(cookie, { secret: ctx.config.appSecret });
  await app.register(rateLimit, {
    global: false,
    errorResponseBuilder: (_req, context) =>
      new AppError(
        429,
        'rate_limited',
        `Zu viele Anfragen. Bitte in ${Math.ceil(context.ttl / 1000)} s erneut versuchen.`,
      ),
  });
  await app.register(authPlugin);

  app.setErrorHandler((err: FastifyError | AppError, req, reply) => {
    if (err instanceof AppError) {
      const body: ApiError = { error: err.message, code: err.code, details: err.details };
      return reply.code(err.statusCode).send(body);
    }
    const status = typeof err.statusCode === 'number' ? err.statusCode : 500;
    if (status >= 500) {
      req.log.error({ err }, 'Unbehandelter Fehler');
      return reply
        .code(500)
        .send({ error: 'Interner Serverfehler', code: 'internal_error' } satisfies ApiError);
    }
    const code = err.validation ? 'validation_error' : (err.code?.toLowerCase() ?? 'bad_request');
    return reply.code(status).send({ error: err.message, code } satisfies ApiError);
  });

  await app.register(systemRoutes);
  await app.register(setupRoutes);
  await app.register(authRoutes);
  await app.register(profileRoutes);
  await app.register(securityRoutes);
  await app.register(publicRoutes);
  await app.register(companyRoutes);
  await app.register(licenseRoutes);
  await app.register(supportRoutes);
  await app.register(adminRoutes);
  await app.register(adminSystemRoutes);
  await app.register(templateRoutes);
  await app.register(projectRoutes);
  await app.register(projectVersionRoutes);
  await app.register(projectEtsRoutes);
  await app.register(projectShareRoutes);
  await app.register(catalogRoutes);

  const webDir = opts.webDir === undefined ? WEB_BUILD_DIR : opts.webDir;
  if (webDir && existsSync(join(webDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: webDir,
      wildcard: false,
      index: ['index.html'],
      setHeaders: (res, path) => {
        if (path.includes(`${join('_app', 'immutable')}`)) {
          res.header('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.header('Cache-Control', 'no-cache');
        }
      },
    });
    // SPA-Fallback: alle unbekannten GET-Pfade außerhalb von /api liefern index.html
    app.setNotFoundHandler((req, reply) => {
      if ((req.method === 'GET' || req.method === 'HEAD') && !req.url.startsWith('/api/')) {
        return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
      }
      return reply
        .code(404)
        .send({ error: 'Nicht gefunden', code: 'not_found' } satisfies ApiError);
    });
  } else {
    app.setNotFoundHandler((_req, reply) =>
      reply.code(404).send({ error: 'Nicht gefunden', code: 'not_found' } satisfies ApiError),
    );
  }

  return app;
}
