import type { FastifyInstance } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  acceptInvitationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  type PublicInvitationInfo,
} from '@ga-planer/shared';
import { companies, invitations, passwordResets, users } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { conflict, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { findOpenInvitationByToken } from '../services/invitations.js';
import { passwordResetMail } from '../services/mail-templates.js';
import { startSession } from './auth.js';
import { createPersonalCompany, licenseSettings } from '../services/license.js';

const tokenParams = z.object({ token: z.string().min(10).max(200) });
export const RESET_TTL_MS = 60 * 60 * 1000;

/** Öffentliche Routen: Einladung annehmen, Passwort vergessen/zurücksetzen. */
export default async function publicRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, audit } = ctx;
  const strict = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  app.get('/api/invitations/:token', strict, async (req): Promise<PublicInvitationInfo> => {
    const { token } = parse(tokenParams, req.params);
    const inv = findOpenInvitationByToken(ctx, token);
    if (!inv) throw notFound('invitation_invalid');
    const companyName = inv.companyId
      ? (db
          .select({ name: companies.name })
          .from(companies)
          .where(eq(companies.id, inv.companyId))
          .get()?.name ?? null)
      : null;
    return {
      email: inv.email,
      companyName,
      role: inv.role,
      companyRole: inv.companyRole,
      expiresAt: inv.expiresAt,
    };
  });

  app.post('/api/invitations/:token/accept', strict, async (req, reply) => {
    const { token } = parse(tokenParams, req.params);
    const input = parse(acceptInvitationSchema, req.body);
    const inv = findOpenInvitationByToken(ctx, token);
    if (!inv) throw notFound('invitation_invalid');
    const passwordHash = await ctx.hasher.hash(input.password);
    const userId = randomUUID();

    db.transaction((tx) => {
      // Erneut prüfen (gleichzeitige Annahme, inzwischen widerrufen, E-Mail inzwischen vergeben)
      const fresh = tx
        .select()
        .from(invitations)
        .where(
          and(
            eq(invitations.id, inv.id),
            isNull(invitations.acceptedAt),
            isNull(invitations.revokedAt),
          ),
        )
        .get();
      if (!fresh || fresh.expiresAt <= Date.now()) throw notFound('invitation_invalid');
      if (tx.select({ id: users.id }).from(users).where(eq(users.email, inv.email)).get())
        throw conflict('user_exists');
      const companyExists = inv.companyId
        ? Boolean(
            tx
              .select({ id: companies.id })
              .from(companies)
              .where(eq(companies.id, inv.companyId))
              .get(),
          )
        : false;
      tx.insert(users)
        .values({
          id: userId,
          email: inv.email,
          name: input.name,
          passwordHash,
          role: inv.role,
          companyId: companyExists ? inv.companyId : null,
          companyRole: companyExists ? (inv.companyRole ?? 'member') : null,
        })
        .run();
      // Ohne Firma: eigene Firma mit Testversion (Server-Admins sind ohnehin ausgenommen)
      if (!companyExists) {
        createPersonalCompany(
          tx,
          { id: userId, name: input.name },
          'trial',
          licenseSettings(ctx.settings).trialDays,
        );
      }
      tx.update(invitations)
        .set({ acceptedAt: Date.now(), acceptedUserId: userId })
        .where(eq(invitations.id, inv.id))
        .run();
    });

    audit.log({
      action: 'invitation.accepted',
      actorUserId: userId,
      actorEmail: inv.email,
      companyId: inv.companyId,
      targetType: 'invitation',
      targetId: inv.id,
      ip: req.ip,
    });
    const user = startSession(app, req, reply, userId);
    return reply.code(201).send({ user });
  });

  app.post(
    '/api/auth/forgot',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const { email } = parse(forgotPasswordSchema, req.body);
      const user = db.select().from(users).where(eq(users.email, email)).get();
      // Antwort ist immer gleich, damit sich nicht herausfinden lässt, welche Adressen existieren.
      if (user && !user.disabled && ctx.mailer.isConfigured()) {
        const token = randomToken(32);
        const nowMs = Date.now();
        const expiresAt = nowMs + RESET_TTL_MS;
        db.transaction((tx) => {
          tx.update(passwordResets)
            .set({ usedAt: nowMs })
            .where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.usedAt)))
            .run();
          tx.insert(passwordResets)
            .values({
              id: randomUUID(),
              tokenHash: sha256(token),
              userId: user.id,
              createdAt: nowMs,
              expiresAt,
            })
            .run();
        });
        try {
          await ctx.mailer.send(
            passwordResetMail({
              to: user.email,
              name: user.name,
              link: `${ctx.config.publicUrl}/reset/${token}`,
              expiresAt,
            }),
          );
          audit.log({
            action: 'auth.password_reset_requested',
            actorUserId: user.id,
            actorEmail: user.email,
            ip: req.ip,
          });
        } catch (err) {
          req.log.warn({ err }, 'Passwort-Reset-Mail konnte nicht gesendet werden');
          audit.log({
            action: 'mail.failed',
            actorUserId: user.id,
            actorEmail: user.email,
            ip: req.ip,
            details: { type: 'password_reset' },
          });
        }
      }
      return { ok: true };
    },
  );

  function findReset(token: string) {
    const row = db
      .select()
      .from(passwordResets)
      .where(eq(passwordResets.tokenHash, sha256(token)))
      .get();
    if (!row || row.usedAt || row.expiresAt <= Date.now()) return null;
    return row;
  }

  app.get('/api/auth/reset/:token', strict, async (req) => {
    const { token } = parse(tokenParams, req.params);
    if (!findReset(token)) throw notFound('reset_invalid');
    return { valid: true };
  });

  app.post('/api/auth/reset/:token', strict, async (req) => {
    const { token } = parse(tokenParams, req.params);
    const { password } = parse(resetPasswordSchema, req.body);
    const row = findReset(token);
    if (!row) throw notFound('reset_invalid');
    const hash = await ctx.hasher.hash(password);
    db.transaction((tx) => {
      tx.update(passwordResets)
        .set({ usedAt: Date.now() })
        .where(eq(passwordResets.id, row.id))
        .run();
      tx.update(users)
        .set({ passwordHash: hash, failedLoginCount: 0, lockedUntil: null, updatedAt: Date.now() })
        .where(eq(users.id, row.userId))
        .run();
    });
    ctx.sessions.destroyAllForUser(row.userId);
    const user = db
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, row.userId))
      .get();
    audit.log({
      action: 'auth.password_reset',
      actorUserId: row.userId,
      actorEmail: user?.email ?? null,
      ip: req.ip,
    });
    return { ok: true };
  });
}
