import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { eq } from 'drizzle-orm';
import {
  loginSchema,
  mfaVerifySchema,
  passkeyAuthSchema,
  type LoginResponse,
  type MeResponse,
  type SessionUser,
} from '@ga-planer/shared';
import {
  consumeRecoveryCode,
  createSigner,
  MFA_COOKIE,
  MFA_TICKET_TTL_MS,
  mfaMethods,
  passkeyCount,
} from '../auth/mfa.js';
import { SESSION_COOKIE, toSessionUser } from '../auth/session.js';
import { verifyTotp } from '../auth/totp.js';
import { createWebauthn } from '../auth/webauthn.js';
import { companies, users, type User } from '../db/schema.js';
import { AppError, badRequest, unauthorized } from '../lib/errors.js';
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
    .select({ user: users, companyName: companies.name, enforce2fa: companies.enforce2fa })
    .from(users)
    .leftJoin(companies, eq(companies.id, users.companyId))
    .where(eq(users.id, userId))
    .get();
  if (!row) throw unauthorized();
  app.ctx.db.update(users).set({ lastLoginAt: Date.now() }).where(eq(users.id, userId)).run();
  return toSessionUser(row.user, row.companyName, {
    enforce2fa: row.enforce2fa ?? false,
    passkeys: passkeyCount(app.ctx.db, userId),
  });
}

export default async function authRoutes(app: FastifyInstance) {
  const { db, hasher, audit, config, secretBox } = app.ctx;
  const ticketSigner = createSigner(config.appSecret, 'mfa-ticket');
  const webauthn = createWebauthn(app);
  // Vergleichshash, damit unbekannte E-Mails gleich lange brauchen wie falsche Passwörter
  let dummyHash: string | null = null;
  const getDummyHash = async () => (dummyHash ??= await hasher.hash('ga-planer-dummy-password'));
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  function assertNotLocked(user: User) {
    if (user.lockedUntil && user.lockedUntil > Date.now()) {
      throw new AppError(423, 'account_locked', undefined, { lockedUntil: user.lockedUntil });
    }
  }

  function assertEnabled(user: User, req: FastifyRequest) {
    if (!user.disabled) return;
    audit.log({
      action: 'auth.login_failed',
      actorUserId: user.id,
      actorEmail: user.email,
      ip: req.ip,
      details: { reason: 'disabled' },
    });
    throw new AppError(403, 'account_disabled');
  }

  /** Zählt einen Fehlversuch (Passwort oder zweiter Faktor) und sperrt ggf. das Konto. */
  function registerFailure(user: User, req: FastifyRequest, reason: string, code: string): never {
    const nowMs = Date.now();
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
      details: { reason, attempts: failed },
    });
    if (lock)
      throw new AppError(423, 'account_locked', undefined, {
        lockedUntil: nowMs + config.lockout.durationMs,
      });
    throw unauthorized(code);
  }

  function completeLogin(req: FastifyRequest, reply: FastifyReply, user: User, method: string) {
    db.update(users)
      .set({ failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, user.id))
      .run();
    reply.clearCookie(MFA_COOKIE, { path: '/' });
    const sessionUser = startSession(app, req, reply, user.id);
    audit.log({
      action: 'auth.login',
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      ip: req.ip,
      details: { method },
    });
    return { user: sessionUser };
  }

  /** Nutzer aus dem Zwischenschritt-Cookie (nach korrektem Passwort) */
  function ticketUser(req: FastifyRequest): User {
    const p = ticketSigner.verify<{ u: string }>(req.cookies[MFA_COOKIE]);
    const user = p ? db.select().from(users).where(eq(users.id, p.u)).get() : undefined;
    if (!user) throw unauthorized('mfa_expired');
    assertNotLocked(user);
    assertEnabled(user, req);
    return user;
  }

  app.get('/api/auth/me', async (req): Promise<MeResponse> => ({
    user: req.user,
    csrfToken: req.csrfToken,
  }));

  app.post('/api/auth/login', strict, async (req, reply): Promise<LoginResponse> => {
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

    assertNotLocked(user);
    const ok = await hasher.verify(user.passwordHash, input.password);
    if (!ok) registerFailure(user, req, 'wrong_password', 'invalid_credentials');
    assertEnabled(user, req);

    const methods = mfaMethods(db, user);
    if (methods.length) {
      reply.setCookie(
        MFA_COOKIE,
        ticketSigner.sign({ u: user.id }, MFA_TICKET_TTL_MS),
        cookieOptions(Math.floor(MFA_TICKET_TTL_MS / 1000)),
      );
      return { mfaRequired: true, methods };
    }
    return completeLogin(req, reply, user, 'password');
  });

  /** Zweiter Schritt: Code aus der Authenticator-App oder Wiederherstellungscode */
  app.post('/api/auth/mfa', strict, async (req, reply) => {
    const input = parse(mfaVerifySchema, req.body);
    const user = ticketUser(req);
    if (input.method === 'totp') {
      if (!user.totpEnabled || !user.totpSecretEnc) throw badRequest('totp_not_enabled');
      const step = verifyTotp(secretBox.decrypt(user.totpSecretEnc), input.code, user.totpLastStep);
      if (step === null) registerFailure(user, req, 'wrong_totp', 'invalid_totp_code');
      db.update(users).set({ totpLastStep: step }).where(eq(users.id, user.id)).run();
      return completeLogin(req, reply, user, 'password+totp');
    }
    if (!consumeRecoveryCode(db, user.id, input.code))
      registerFailure(user, req, 'wrong_recovery_code', 'invalid_recovery_code');
    audit.log({
      action: 'auth.recovery_code_used',
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      ip: req.ip,
    });
    return completeLogin(req, reply, user, 'password+recovery');
  });

  app.post('/api/auth/mfa/passkey/options', strict, async (req, reply) => {
    const user = ticketUser(req);
    return webauthn.authenticationOptions(reply, user.id);
  });

  app.post('/api/auth/mfa/passkey', strict, async (req, reply) => {
    const input = parse(passkeyAuthSchema, req.body);
    const user = ticketUser(req);
    await webauthn.verifyAuthentication(req, reply, input.response, user.id);
    return completeLogin(req, reply, user, 'password+passkey');
  });

  /** Anmeldung nur mit Passkey (ohne Passwort) */
  app.post('/api/auth/passkey/options', strict, async (_req, reply) =>
    webauthn.authenticationOptions(reply),
  );

  app.post('/api/auth/passkey', strict, async (req, reply) => {
    const input = parse(passkeyAuthSchema, req.body);
    const cred = await webauthn.verifyAuthentication(req, reply, input.response);
    const user = db.select().from(users).where(eq(users.id, cred.userId)).get();
    if (!user) throw unauthorized('passkey_unknown');
    assertNotLocked(user);
    assertEnabled(user, req);
    return completeLogin(req, reply, user, 'passkey');
  });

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
