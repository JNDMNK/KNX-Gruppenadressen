import type { FastifyInstance, FastifyRequest } from 'fastify';
import { and, eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import { z } from 'zod';
import {
  confirmPasswordSchema,
  passkeyRegisterSchema,
  passkeyRenameSchema,
  totpEnableSchema,
  type RecoveryCodesResponse,
  type SecurityOverview,
  type TotpSetup,
} from '@ga-planer/shared';
import { passkeyCount, recoveryCodesLeft, regenerateRecoveryCodes } from '../auth/mfa.js';
import { generateTotpSecret, totpUri, verifyTotp } from '../auth/totp.js';
import { createWebauthn } from '../auth/webauthn.js';
import { companies, recoveryCodes, users, webauthnCredentials, type User } from '../db/schema.js';
import { badRequest, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';

const passkeyParams = z.object({ id: z.string().min(1).max(512) });

/** Profil → Sicherheit: Authenticator-App, Passkeys, Wiederherstellungscodes */
export default async function securityRoutes(app: FastifyInstance) {
  const { db, hasher, audit, secretBox } = app.ctx;
  const webauthn = createWebauthn(app);
  const strict = {
    preHandler: requireAuth,
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  };
  const auth = { preHandler: requireAuth };

  const record = (req: FastifyRequest): User => {
    currentUser(req);
    const u = db.select().from(users).where(eq(users.id, req.user!.id)).get();
    if (!u) throw notFound();
    return u;
  };

  const companyEnforces = (u: User) =>
    !!u.companyId &&
    !!db
      .select({ e: companies.enforce2fa })
      .from(companies)
      .where(eq(companies.id, u.companyId))
      .get()?.e;

  async function confirmPassword(u: User, password: string) {
    if (!u.passwordHash || !(await hasher.verify(u.passwordHash, password))) {
      throw badRequest('wrong_current_password');
    }
  }

  /** Nach dem Entfernen eines Faktors: ohne verbleibende 2FA gibt es auch keine Codes mehr. */
  function cleanupIfNoFactor(userId: string) {
    const u = db.select().from(users).where(eq(users.id, userId)).get();
    if (u && !u.totpEnabled && passkeyCount(db, userId) === 0) {
      db.delete(recoveryCodes).where(eq(recoveryCodes.userId, userId)).run();
    }
  }

  /** Darf der letzte Faktor entfernt werden? Nicht, wenn die Firma 2FA vorschreibt. */
  function assertMayRemove(u: User, removing: 'totp' | 'passkey') {
    if (!companyEnforces(u)) return;
    const remaining =
      (removing === 'totp' ? 0 : u.totpEnabled ? 1 : 0) +
      passkeyCount(db, u.id) -
      (removing === 'passkey' ? 1 : 0);
    if (remaining <= 0) throw badRequest('mfa_required_by_company');
  }

  /** Erste Einrichtung eines Faktors: Wiederherstellungscodes erzeugen */
  function codesIfFirst(userId: string): string[] | undefined {
    return recoveryCodesLeft(db, userId) === 0 ? regenerateRecoveryCodes(db, userId) : undefined;
  }

  const log = (req: FastifyRequest, u: User, action: string, details?: Record<string, unknown>) =>
    audit.log({
      action,
      actorUserId: u.id,
      actorEmail: u.email,
      companyId: u.companyId,
      targetType: 'user',
      targetId: u.id,
      ip: req.ip,
      details,
    });

  app.get('/api/profile/security', auth, async (req): Promise<SecurityOverview> => {
    const u = record(req);
    const passkeys = db
      .select()
      .from(webauthnCredentials)
      .where(eq(webauthnCredentials.userId, u.id))
      .all()
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((c) => ({
        id: c.id,
        name: c.name,
        backedUp: c.backedUp,
        createdAt: c.createdAt,
        lastUsedAt: c.lastUsedAt,
      }));
    return {
      totpEnabled: u.totpEnabled,
      passkeys,
      recoveryCodesLeft: recoveryCodesLeft(db, u.id),
      mfaRequired: companyEnforces(u),
      hasPassword: !!u.passwordHash,
      passkeyOrigin: app.ctx.config.origin,
      passkeyRpId: app.ctx.config.rpId,
    };
  });

  // ---------- Authenticator-App (TOTP) ----------

  app.post('/api/profile/totp/setup', strict, async (req): Promise<TotpSetup> => {
    const u = record(req);
    if (u.totpEnabled) throw badRequest('totp_already_enabled');
    const secret = generateTotpSecret();
    db.update(users)
      .set({ totpSecretEnc: secretBox.encrypt(secret), updatedAt: Date.now() })
      .where(eq(users.id, u.id))
      .run();
    const uri = totpUri(secret, u.email, 'GA-Planer');
    const qrSvg = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { secret, uri, qrSvg };
  });

  app.post(
    '/api/profile/totp/enable',
    strict,
    async (req): Promise<{ ok: true; recoveryCodes?: string[] }> => {
      const u = record(req);
      const input = parse(totpEnableSchema, req.body);
      if (u.totpEnabled) throw badRequest('totp_already_enabled');
      if (!u.totpSecretEnc) throw badRequest('totp_setup_missing');
      const step = verifyTotp(secretBox.decrypt(u.totpSecretEnc), input.code, null);
      if (step === null) throw badRequest('invalid_totp_code');
      db.update(users)
        .set({ totpEnabled: true, totpLastStep: step, updatedAt: Date.now() })
        .where(eq(users.id, u.id))
        .run();
      log(req, u, 'mfa.totp_enabled');
      const codes = codesIfFirst(u.id);
      return codes ? { ok: true, recoveryCodes: codes } : { ok: true };
    },
  );

  app.post('/api/profile/totp/disable', strict, async (req) => {
    const u = record(req);
    const input = parse(confirmPasswordSchema, req.body);
    await confirmPassword(u, input.password);
    if (!u.totpEnabled) return { ok: true };
    assertMayRemove(u, 'totp');
    db.update(users)
      .set({ totpEnabled: false, totpSecretEnc: null, totpLastStep: null, updatedAt: Date.now() })
      .where(eq(users.id, u.id))
      .run();
    cleanupIfNoFactor(u.id);
    log(req, u, 'mfa.totp_disabled');
    return { ok: true };
  });

  app.post('/api/profile/recovery-codes', strict, async (req): Promise<RecoveryCodesResponse> => {
    const u = record(req);
    const input = parse(confirmPasswordSchema, req.body);
    await confirmPassword(u, input.password);
    if (!u.totpEnabled && passkeyCount(db, u.id) === 0) throw badRequest('mfa_not_enabled');
    const codes = regenerateRecoveryCodes(db, u.id);
    log(req, u, 'mfa.recovery_codes_regenerated');
    return { recoveryCodes: codes };
  });

  // ---------- Passkeys ----------

  app.post('/api/profile/passkeys/options', strict, async (req, reply) =>
    webauthn.registrationOptions(reply, record(req)),
  );

  app.post('/api/profile/passkeys', strict, async (req, reply) => {
    const u = record(req);
    const input = parse(passkeyRegisterSchema, req.body);
    const cred = await webauthn.verifyRegistration(req, reply, u, input.response);
    if (db.select().from(webauthnCredentials).where(eq(webauthnCredentials.id, cred.id)).get()) {
      throw badRequest('passkey_exists');
    }
    const name = (input.name ?? cred.providerName ?? 'Passkey').slice(0, 60);
    db.insert(webauthnCredentials)
      .values({
        id: cred.id,
        userId: u.id,
        name,
        publicKey: cred.publicKey,
        counter: cred.counter,
        transports: cred.transports,
        backedUp: cred.backedUp,
      })
      .run();
    log(req, u, 'mfa.passkey_added', { name });
    const codes = codesIfFirst(u.id);
    return { ok: true, ...(codes ? { recoveryCodes: codes } : {}) };
  });

  app.patch('/api/profile/passkeys/:id', auth, async (req) => {
    const u = record(req);
    const { id } = parse(passkeyParams, req.params);
    const input = parse(passkeyRenameSchema, req.body);
    const res = db
      .update(webauthnCredentials)
      .set({ name: input.name })
      .where(and(eq(webauthnCredentials.id, id), eq(webauthnCredentials.userId, u.id)))
      .run();
    if (!res.changes) throw notFound();
    return { ok: true };
  });

  app.delete('/api/profile/passkeys/:id', auth, async (req) => {
    const u = record(req);
    const { id } = parse(passkeyParams, req.params);
    const cred = db
      .select()
      .from(webauthnCredentials)
      .where(and(eq(webauthnCredentials.id, id), eq(webauthnCredentials.userId, u.id)))
      .get();
    if (!cred) throw notFound();
    assertMayRemove(u, 'passkey');
    db.delete(webauthnCredentials).where(eq(webauthnCredentials.id, id)).run();
    cleanupIfNoFactor(u.id);
    log(req, u, 'mfa.passkey_removed', { name: cred.name });
    return { ok: true };
  });
}
