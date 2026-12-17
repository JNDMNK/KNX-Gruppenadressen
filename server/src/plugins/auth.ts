import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import fp from 'fastify-plugin';
import type { SessionUser } from '@ga-planer/shared';
import { CSRF_COOKIE, SESSION_COOKIE } from '../auth/session.js';
import type { User } from '../db/schema.js';
import { randomToken, safeEqual } from '../lib/crypto.js';
import { AppError, forbidden, unauthorized } from '../lib/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: SessionUser | null;
    userRecord: User | null;
    sessionId: string | null;
    csrfToken: string;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Erreichbar, solange eine vorgeschriebene 2FA noch nicht eingerichtet ist */
const MFA_SETUP_ALLOWED = ['/api/auth/', '/api/profile', '/api/status', '/api/health'];
/** Bei abgelaufener Lizenz weiter möglich: Anmeldung, Profil, Firma (Mitglieder, Lizenzanfrage) */
const LICENSE_EXPIRED_ALLOWED = [
  '/api/auth/',
  '/api/profile',
  '/api/company',
  '/api/support',
  '/api/push',
];

export function cookieOptions(maxAgeSeconds?: number) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    // 'auto': Secure, wenn die Anfrage per HTTPS kam (inkl. X-Forwarded-Proto bei TRUST_PROXY)
    secure: 'auto' as const,
    ...(maxAgeSeconds !== undefined ? { maxAge: maxAgeSeconds } : {}),
  };
}

/**
 * Lädt Session und Nutzer, stellt das CSRF-Token bereit (Double-Submit:
 * httpOnly-Cookie + Header `x-csrf-token`, das Token kommt über /api/auth/me)
 * und prüft es bei allen schreibenden API-Anfragen.
 */
export default fp(async function authPlugin(app: FastifyInstance) {
  app.decorateRequest('user', null);
  app.decorateRequest('userRecord', null);
  app.decorateRequest('sessionId', null);
  app.decorateRequest('csrfToken', '');

  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/')) return;

    let csrf = req.cookies[CSRF_COOKIE];
    if (!csrf || csrf.length < 20) {
      csrf = randomToken(24);
      reply.setCookie(CSRF_COOKIE, csrf, cookieOptions(60 * 60 * 24 * 365));
    }
    req.csrfToken = csrf;

    const token = req.cookies[SESSION_COOKIE];
    if (token) {
      const loaded = app.ctx.sessions.load(token);
      if (loaded) {
        req.user = loaded.sessionUser;
        req.userRecord = loaded.user;
        req.sessionId = loaded.sessionId;
      } else {
        reply.clearCookie(SESSION_COOKIE, { path: '/' });
      }
    }

    if (req.user?.mfaSetupRequired && !MFA_SETUP_ALLOWED.some((p) => req.url.startsWith(p))) {
      throw new AppError(403, 'mfa_setup_required');
    }

    // Abgelaufene Lizenz: nur noch lesen
    if (
      req.user?.license.expired &&
      !SAFE_METHODS.has(req.method) &&
      !LICENSE_EXPIRED_ALLOWED.some((p) => req.url.startsWith(p))
    ) {
      throw new AppError(403, 'license_expired');
    }

    if (!SAFE_METHODS.has(req.method)) {
      const header = req.headers['x-csrf-token'];
      const sent = Array.isArray(header) ? header[0] : header;
      if (!sent || !req.cookies[CSRF_COOKIE] || !safeEqual(sent, req.cookies[CSRF_COOKIE])) {
        throw new AppError(403, 'csrf_invalid', 'CSRF-Token fehlt oder ist ungültig');
      }
    }
  });
});

export async function requireAuth(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.user) throw unauthorized();
}

export async function requireSuperadmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  if (!req.user) throw unauthorized();
  if (req.user.role !== 'superadmin') throw forbidden();
}

/** Für Routen-Handler: liefert den eingeloggten Nutzer oder wirft 401. */
export function currentUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
