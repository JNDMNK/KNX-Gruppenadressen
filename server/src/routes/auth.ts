import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import { loginSchema, type MeResponse, type SessionUser } from '@ga-planer/shared';
import { SESSION_COOKIE, toSessionUser } from '../auth/session.js';
import { companies, users } from '../db/schema.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { cookieOptions } from '../plugins/auth.js';

/** Legt eine Session an, setzt das Cookie und liefert den Session-Nutzer. */
export function startSession(
  app: FastifyInstance,
  req: FastifyRequest,
  reply: FastifyReply,
  userId: string,
): SessionUser {
  const { token } = app.ctx.sessions.create(userId, {
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });
  reply.setCookie(
    SESSION_COOKIE,
    token,
    cookieOptions(Math.floor(app.ctx.config.sessionTtlMs / 1000)),
  );
  const row = app.ctx.db
    .select({ user: users, companyName: companies.name })
    .from(users)
    .leftJoin(companies, eq(companies.id, users.companyId))
    .where(eq(users.id, userId))
    .get();
  if (!row) throw unauthorized();
  app.ctx.db.update(users).set({ lastLoginAt: Date.now() }).where(eq(users.id, userId)).run();
  return toSessionUser(row.user, row.companyName);
}

export default async function authRoutes(app: FastifyInstance) {
  const { db, hasher, audit, config } = app.ctx;
  // Vergleichshash, damit unbekannte E-Mails gleich lange brauchen wie falsche Passwörter
  let dummyHash: string | null = null;
  const getDummyHash = async () => (dummyHash ??= await hasher.hash('ga-planer-dummy-password'));

  app.get('/api/auth/me', async (req): Promise<MeResponse> => ({
    user: req.user,
    csrfToken: req.csrfToken,
  }));

  app.post(
    '/api/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const input = parse(loginSchema, req.body);
      const user = db.select().from(users).where(eq(users.email, input.email)).get();

      if (!user || !user.passwordHash) {
        await hasher.verify(await getDummyHash(), input.password);
        audit.log({
          action: 'auth.login_failed',
          actorEmail: input.email,
          ip: req.ip,
          details: { reason: 'unknown_user' },
        });
        throw unauthorized('invalid_credentials');
      }

      const nowMs = Date.now();
      if (user.lockedUntil && user.lockedUntil > nowMs) {
        throw new AppError(423, 'account_locked', undefined, { lockedUntil: user.lockedUntil });
      }

      const ok = await hasher.verify(user.passwordHash, input.password);
      if (!ok) {
        const failed = user.failedLoginCount + 1;
        const lock = failed >= config.lockout.maxAttempts;
        db.update(users)
          .set({
            failedLoginCount: lock ? 0 : failed,
            lockedUntil: lock ? nowMs + config.lockout.durationMs : user.lockedUntil,
          })
          .where(eq(users.id, user.id))
          .run();
        audit.log({
          action: lock ? 'auth.locked' : 'auth.login_failed',
          actorUserId: user.id,
          actorEmail: user.email,
          companyId: user.companyId,
          ip: req.ip,
          details: { reason: 'wrong_password', attempts: failed },
        });
        if (lock)
          throw new AppError(423, 'account_locked', undefined, {
            lockedUntil: nowMs + config.lockout.durationMs,
          });
        throw unauthorized('invalid_credentials');
      }

      if (user.disabled) {
        audit.log({
          action: 'auth.login_failed',
          actorUserId: user.id,
          actorEmail: user.email,
          ip: req.ip,
          details: { reason: 'disabled' },
        });
        throw new AppError(403, 'account_disabled');
      }

      db.update(users)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(eq(users.id, user.id))
        .run();
      const sessionUser = startSession(app, req, reply, user.id);
      audit.log({
        action: 'auth.login',
        actorUserId: user.id,
        actorEmail: user.email,
        companyId: user.companyId,
        ip: req.ip,
        details: { method: 'password' },
      });
      return { user: sessionUser };
    },
  );

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) app.ctx.sessions.destroy(token);
    if (req.user)
      audit.log({
        action: 'auth.logout',
        actorUserId: req.user.id,
        actorEmail: req.user.email,
        ip: req.ip,
      });
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });
}
