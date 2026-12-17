import { resetMfa } from '../auth/mfa.js';
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  adminInviteSchema,
  adminUpdateUserSchema,
  createCompanySchema,
  idSchema,
  smtpSettingsSchema,
  testMailSchema,
  updateCompanySchema,
  type CompanyDetail,
  type CompanyRole,
  type SmtpSettingsView,
  PLAN_SEATS,
} from '@ga-planer/shared';
import { assertCompanyKeepsAdmin, assertNotLastSuperadmin } from '../auth/scope.js';
import { companies, invitations, users } from '../db/schema.js';
import { AppError, badRequest, conflict, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireSuperadmin } from '../plugins/auth.js';
import { createInvitation, resendInvitation, revokeInvitation } from '../services/invitations.js';
import {
  assertSeatFree,
  createPersonalCompany,
  dropEmptyCompany,
  isSoleMember,
  licenseSettings,
} from '../services/license.js';
import { testMail } from '../services/mail-templates.js';
import type { StoredSmtp } from '../services/settings.js';
import {
  getUserView,
  listInvitationViews,
  listUserViews,
  toCompanyView,
} from '../services/views.js';

const idParams = z.object({ id: idSchema });

/** Server-Admin: Firmen, Nutzer, Einladungen, SMTP. Alle Routen nur für Superadmins. */
export default async function adminRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, audit } = ctx;
  app.addHook('preHandler', requireSuperadmin);

  // ---------- Firmen ----------
  app.get('/api/admin/companies', async () =>
    db
      .select()
      .from(companies)
      .all()
      .map((c) => toCompanyView(db, c))
      .sort((a, b) => a.name.localeCompare(b.name, 'de')),
  );

  app.post('/api/admin/companies', async (req, reply) => {
    const me = currentUser(req);
    const input = parse(createCompanySchema, req.body);
    const id = randomUUID();
    let assignUserId: string | null = null;
    let previousCompanyId: string | null = null;
    if (input.adminEmail) {
      const existing = db.select().from(users).where(eq(users.email, input.adminEmail)).get();
      // Einzelnutzer (allein in der eigenen Firma) dürfen wechseln, Mitglieder anderer Firmen nicht
      if (existing?.companyId && !isSoleMember(db, existing.companyId, existing.id)) {
        throw conflict('user_in_company');
      }
      assignUserId = existing?.id ?? null;
      previousCompanyId = existing?.companyId ?? null;
    }
    db.transaction((tx) => {
      // Vom Admin angelegte Firmen: Firmenlizenz, unbegrenzt (im Firmen-Detail änderbar)
      tx.insert(companies)
        .values({ id, name: input.name, licensePlan: 'company', licenseSeats: PLAN_SEATS.company })
        .run();
      if (assignUserId) {
        tx.update(users)
          .set({ companyId: id, companyRole: 'admin', updatedAt: Date.now() })
          .where(eq(users.id, assignUserId))
          .run();
        if (previousCompanyId) dropEmptyCompany(tx, previousCompanyId);
      }
    });
    audit.log({
      action: 'company.created',
      actorUserId: me.id,
      actorEmail: me.email,
      companyId: id,
      targetType: 'company',
      targetId: id,
      ip: req.ip,
      details: { name: input.name },
    });
    if (assignUserId) {
      audit.log({
        action: 'user.role_changed',
        actorUserId: me.id,
        actorEmail: me.email,
        companyId: id,
        targetType: 'user',
        targetId: assignUserId,
        ip: req.ip,
        details: { companyRole: 'admin' },
      });
    }
    const invitation =
      input.adminEmail && !assignUserId
        ? await createInvitation(
            ctx,
            { email: input.adminEmail, role: 'user', companyId: id, companyRole: 'admin' },
            me,
            req.ip,
          )
        : null;
    const company = db.select().from(companies).where(eq(companies.id, id)).get()!;
    return reply.code(201).send({ company: toCompanyView(db, company), invitation });
  });

  app.get('/api/admin/companies/:id', async (req): Promise<CompanyDetail> => {
    const { id } = parse(idParams, req.params);
    const company = db.select().from(companies).where(eq(companies.id, id)).get();
    if (!company) throw notFound();
    return {
      company: toCompanyView(db, company),
      members: listUserViews(db, id),
      invitations: listInvitationViews(db, id),
    };
  });

  app.patch('/api/admin/companies/:id', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(updateCompanySchema, req.body);
    const company = db.select().from(companies).where(eq(companies.id, id)).get();
    if (!company) throw notFound();
    db.update(companies)
      .set({ ...input, updatedAt: Date.now() })
      .where(eq(companies.id, id))
      .run();
    audit.log({
      action: 'company.updated',
      actorUserId: me.id,
      actorEmail: me.email,
      companyId: id,
      targetType: 'company',
      targetId: id,
      ip: req.ip,
      details: input,
    });
    return toCompanyView(db, db.select().from(companies).where(eq(companies.id, id)).get()!);
  });

  app.delete('/api/admin/companies/:id', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const company = db.select().from(companies).where(eq(companies.id, id)).get();
    if (!company) throw notFound();
    // Mitglieder bekommen eine eigene Firma (Testversion); ihre privaten Daten bleiben erhalten.
    const trialDays = licenseSettings(ctx.settings).trialDays;
    db.transaction((tx) => {
      const members = tx
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.companyId, id))
        .all();
      for (const m of members) createPersonalCompany(tx, m, 'trial', trialDays);
      tx.delete(companies).where(eq(companies.id, id)).run();
    });
    audit.log({
      action: 'company.deleted',
      actorUserId: me.id,
      actorEmail: me.email,
      companyId: id,
      targetType: 'company',
      targetId: id,
      ip: req.ip,
      details: { name: company.name },
    });
    return { ok: true };
  });

  // ---------- Nutzer ----------
  app.get('/api/admin/users', async () => listUserViews(db));

  app.patch('/api/admin/users/:id', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(adminUpdateUserSchema, req.body);
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) throw notFound();

    const isSelf = target.id === me.id;
    if (isSelf && (input.disabled === true || (input.role && input.role !== target.role))) {
      throw badRequest('cannot_modify_self');
    }
    const demotesSuperadmin =
      target.role === 'superadmin' &&
      ((input.role && input.role !== 'superadmin') || input.disabled === true);
    if (demotesSuperadmin) assertNotLastSuperadmin(db, target.id);

    const newCompanyId = input.companyId === undefined ? target.companyId : input.companyId;
    if (newCompanyId && newCompanyId !== target.companyId) {
      if (
        !db.select({ id: companies.id }).from(companies).where(eq(companies.id, newCompanyId)).get()
      ) {
        throw notFound('company_not_found');
      }
      if (!target.disabled && input.disabled !== true) assertSeatFree(db, newCompanyId);
    }
    let newCompanyRole: CompanyRole | null;
    if (!newCompanyId) newCompanyRole = null;
    else if (input.companyRole) newCompanyRole = input.companyRole;
    else if (newCompanyId !== target.companyId) newCompanyRole = 'member';
    else newCompanyRole = target.companyRole ?? 'member';

    // Verlässt der Nutzer seine Firma als Admin (Wechsel, Herabstufung, Sperre), muss ein anderer Admin bleiben.
    const leavesAdminRole =
      target.companyId &&
      target.companyRole === 'admin' &&
      (newCompanyId !== target.companyId || newCompanyRole !== 'admin' || input.disabled === true);
    if (leavesAdminRole) assertCompanyKeepsAdmin(db, target.companyId!, target.id);

    const changes = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.disabled !== undefined ? { disabled: input.disabled } : {}),
      companyId: newCompanyId,
      companyRole: newCompanyRole,
      updatedAt: Date.now(),
    };
    db.transaction((tx) => {
      tx.update(users).set(changes).where(eq(users.id, id)).run();
      if (target.companyId && target.companyId !== newCompanyId) {
        dropEmptyCompany(tx, target.companyId);
      }
      // „Keine Firma“ gibt es nicht mehr: das Konto bekommt eine eigene (Testversion)
      if (!newCompanyId) {
        createPersonalCompany(
          tx,
          { id, name: changes.name ?? target.name },
          'trial',
          licenseSettings(ctx.settings).trialDays,
        );
      }
    });
    if (input.disabled === true) ctx.sessions.destroyAllForUser(id);

    const roleChanged =
      (input.role !== undefined && input.role !== target.role) ||
      newCompanyId !== target.companyId ||
      newCompanyRole !== target.companyRole;
    if (roleChanged) {
      audit.log({
        action: 'user.role_changed',
        actorUserId: me.id,
        actorEmail: me.email,
        companyId: newCompanyId,
        targetType: 'user',
        targetId: id,
        ip: req.ip,
        details: {
          from: { role: target.role, companyId: target.companyId, companyRole: target.companyRole },
          to: {
            role: changes.role ?? target.role,
            companyId: newCompanyId,
            companyRole: newCompanyRole,
          },
        },
      });
    }
    if (input.disabled !== undefined && input.disabled !== target.disabled) {
      audit.log({
        action: input.disabled ? 'user.disabled' : 'user.enabled',
        actorUserId: me.id,
        actorEmail: me.email,
        targetType: 'user',
        targetId: id,
        ip: req.ip,
        details: { email: target.email },
      });
    }
    return getUserView(db, id);
  });

  app.post('/api/admin/users/:id/unlock', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) throw notFound();
    db.update(users).set({ lockedUntil: null, failedLoginCount: 0 }).where(eq(users.id, id)).run();
    audit.log({
      action: 'user.unlocked',
      actorUserId: me.id,
      actorEmail: me.email,
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      details: { email: target.email },
    });
    return getUserView(db, id);
  });

  /** Zwei-Faktor-Anmeldung zurücksetzen (z. B. bei verlorenem Handy) */
  app.post('/api/admin/users/:id/reset-2fa', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) throw notFound();
    resetMfa(db, id);
    audit.log({
      action: 'mfa.reset',
      actorUserId: me.id,
      actorEmail: me.email,
      companyId: target.companyId,
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      details: { email: target.email },
    });
    return getUserView(db, id);
  });

  app.delete('/api/admin/users/:id', async (req) => {
    const me = currentUser(req);
    const { id } = parse(idParams, req.params);
    const target = db.select().from(users).where(eq(users.id, id)).get();
    if (!target) throw notFound();
    if (target.id === me.id) throw badRequest('cannot_modify_self');
    if (target.role === 'superadmin') assertNotLastSuperadmin(db, target.id);
    if (target.companyId && target.companyRole === 'admin')
      assertCompanyKeepsAdmin(db, target.companyId, target.id);
    db.delete(users).where(eq(users.id, id)).run();
    audit.log({
      action: 'user.deleted',
      actorUserId: me.id,
      actorEmail: me.email,
      companyId: target.companyId,
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      details: { email: target.email },
    });
    return { ok: true };
  });

  // ---------- Einladungen ----------
  app.get('/api/admin/invitations', async () => listInvitationViews(db));

  app.post('/api/admin/invitations', async (req, reply) => {
    const me = currentUser(req);
    const input = parse(adminInviteSchema, req.body);
    if (input.companyId) assertSeatFree(db, input.companyId);
    return reply.code(201).send(await createInvitation(ctx, input, me, req.ip));
  });

  app.post('/api/admin/invitations/:id/resend', async (req) => {
    const { id } = parse(idParams, req.params);
    const inv = db.select().from(invitations).where(eq(invitations.id, id)).get();
    if (!inv) throw notFound();
    return resendInvitation(ctx, inv, currentUser(req), req.ip);
  });

  app.delete('/api/admin/invitations/:id', async (req) => {
    const { id } = parse(idParams, req.params);
    const inv = db.select().from(invitations).where(eq(invitations.id, id)).get();
    if (!inv) throw notFound();
    revokeInvitation(ctx, inv, currentUser(req), req.ip);
    return { ok: true };
  });

  // ---------- SMTP ----------
  const smtpView = (): SmtpSettingsView => {
    const s = ctx.settings.get('smtp');
    return {
      configured: Boolean(s?.host),
      host: s?.host ?? '',
      port: s?.port ?? 587,
      security: s?.security ?? 'starttls',
      username: s?.username ?? '',
      passwordSet: Boolean(s?.passwordEnc),
      fromName: s?.fromName ?? 'GA-Planer',
      fromEmail: s?.fromEmail ?? '',
    };
  };

  app.get('/api/admin/settings/smtp', async () => smtpView());

  app.put('/api/admin/settings/smtp', async (req) => {
    const me = currentUser(req);
    const input = parse(smtpSettingsSchema, req.body);
    const prev = ctx.settings.get('smtp');
    let passwordEnc = prev?.passwordEnc ?? null;
    if (input.password !== undefined)
      passwordEnc = input.password ? ctx.secretBox.encrypt(input.password) : null;
    const stored: StoredSmtp = {
      host: input.host,
      port: input.port,
      security: input.security,
      username: input.username,
      passwordEnc,
      fromName: input.fromName,
      fromEmail: input.fromEmail,
    };
    ctx.settings.set('smtp', stored);
    audit.log({
      action: 'settings.smtp_updated',
      actorUserId: me.id,
      actorEmail: me.email,
      ip: req.ip,
      details: {
        host: input.host,
        port: input.port,
        security: input.security,
        passwordChanged: input.password !== undefined,
      },
    });
    return smtpView();
  });

  app.delete('/api/admin/settings/smtp', async (req) => {
    const me = currentUser(req);
    ctx.settings.delete('smtp');
    audit.log({
      action: 'settings.smtp_deleted',
      actorUserId: me.id,
      actorEmail: me.email,
      ip: req.ip,
    });
    return smtpView();
  });

  app.post(
    '/api/admin/settings/smtp/test',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const input = parse(testMailSchema, req.body);
      if (!ctx.mailer.isConfigured()) throw badRequest('smtp_not_configured');
      try {
        await ctx.mailer.send(testMail(input.to, ctx.config.publicUrl));
      } catch (err) {
        throw new AppError(502, 'mail_failed', undefined, {
          message: String((err as Error).message ?? err).slice(0, 500),
        });
      }
      return { ok: true };
    },
  );
}
