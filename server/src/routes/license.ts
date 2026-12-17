import type { FastifyInstance } from 'fastify';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  idSchema,
  LICENSE_REQUEST_STATUS,
  licenseInfo,
  licenseRequestApplySchema,
  licenseRequestSchema,
  licenseSettingsSchema,
  licenseUpdateSchema,
  registerSchema,
  type CompanyLicenseOverview,
  type LicenseRequestView,
  type LicenseSettings,
} from '@ga-planer/shared';
import { requireCompanyAdminScope } from '../auth/scope.js';
import { companies, invitations, licenseRequests, users } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireSuperadmin } from '../plugins/auth.js';
import { INVITATION_TTL_MS } from '../services/invitations.js';
import {
  companyLicense,
  licenseSettings,
  alertAdmins,
  seatsUsed,
  toRequestView,
} from '../services/license.js';
import { registrationMail } from '../services/mail-templates.js';

const idParams = z.object({ id: idSchema });
const listQuery = z.object({ status: z.enum(LICENSE_REQUEST_STATUS).optional() });

const PLAN_LABEL: Record<string, string> = {
  trial: 'Testversion',
  solo: 'Solo',
  company: 'Firma',
  custom: 'Individuell',
};

/** Lizenzen: Übersicht und Anfragen der Firma, Verwaltung durch den Server-Admin, Registrierung */
export default async function licenseRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, audit } = ctx;
  const logMailError = (err: unknown) =>
    app.log.warn({ err }, 'Benachrichtigung an Server-Admins fehlgeschlagen');

  // ---------- Firma ----------
  app.get('/api/company/license', async (req): Promise<CompanyLicenseOverview> => {
    const { companyId } = requireCompanyAdminScope(req);
    const company = db.select().from(companies).where(eq(companies.id, companyId)).get();
    if (!company) throw notFound();
    return {
      license: licenseInfo(companyLicense(company)),
      used: seatsUsed(db, companyId),
      requests: db
        .select()
        .from(licenseRequests)
        .where(eq(licenseRequests.companyId, companyId))
        .orderBy(desc(licenseRequests.createdAt))
        .limit(20)
        .all()
        .map((r) => toRequestView(db, r)),
    };
  });

  app.post(
    '/api/company/license/requests',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req, reply) => {
      const { user, companyId } = requireCompanyAdminScope(req);
      const input = parse(licenseRequestSchema, req.body);
      const open = db
        .select({ id: licenseRequests.id })
        .from(licenseRequests)
        .where(and(eq(licenseRequests.companyId, companyId), eq(licenseRequests.status, 'open')))
        .all();
      if (open.length >= 3) throw conflict('license_request_open');
      const id = randomUUID();
      db.insert(licenseRequests)
        .values({ id, companyId, userId: user.id, ...input })
        .run();
      audit.log({
        action: 'license.requested',
        actorUserId: user.id,
        actorEmail: user.email,
        companyId,
        targetType: 'company',
        targetId: companyId,
        ip: req.ip,
        details: { plan: input.plan, seats: input.seats, modules: input.modules },
      });
      const view = toRequestView(
        db,
        db.select().from(licenseRequests).where(eq(licenseRequests.id, id)).get()!,
      );
      void alertAdmins(
        ctx,
        {
          subject: 'Neue Lizenzanfrage',
          paragraphs: [
            `${user.name} (${user.email}) fragt für „${view.companyName}“ eine Lizenz an.`,
            `Gewünscht: ${PLAN_LABEL[input.plan]}, ${input.seats} Platz/Plätze${input.modules.length ? `, Module: ${input.modules.join(', ')}` : ''}.`,
            ...(input.message ? [`Nachricht: ${input.message}`] : []),
          ],
          path: '/admin/licenses',
          linkLabel: 'Anfrage ansehen',
          tag: 'license-request',
        },
        logMailError,
      );
      return reply.code(201).send(view);
    },
  );

  // ---------- Server-Admin ----------
  await app.register(async (admin) => {
    admin.addHook('preHandler', requireSuperadmin);

    admin.get('/api/admin/license-settings', async (): Promise<LicenseSettings> =>
      licenseSettings(ctx.settings),
    );

    admin.put('/api/admin/license-settings', async (req): Promise<LicenseSettings> => {
      const me = currentUser(req);
      const input = parse(licenseSettingsSchema, req.body);
      ctx.settings.set('license', input);
      audit.log({
        action: 'license.settings_updated',
        actorUserId: me.id,
        actorEmail: me.email,
        ip: req.ip,
        details: input,
      });
      return input;
    });

    admin.get('/api/admin/license-requests', async (req): Promise<LicenseRequestView[]> => {
      const { status } = parse(listQuery, req.query);
      return db
        .select()
        .from(licenseRequests)
        .where(status ? eq(licenseRequests.status, status) : undefined)
        .orderBy(desc(licenseRequests.createdAt))
        .limit(200)
        .all()
        .map((r) => toRequestView(db, r));
    });

    function openRequest(id: string) {
      const r = db.select().from(licenseRequests).where(eq(licenseRequests.id, id)).get();
      if (!r) throw notFound();
      if (r.status !== 'open') throw conflict('license_request_handled');
      return r;
    }

    /** Anfrage übernehmen: Lizenzart, Plätze und Module der Anfrage, Ablauf vom Admin */
    admin.post('/api/admin/license-requests/:id/apply', async (req) => {
      const me = currentUser(req);
      const { id } = parse(idParams, req.params);
      const { until } = parse(licenseRequestApplySchema, req.body);
      const r = openRequest(id);
      const nowMs = Date.now();
      db.transaction((tx) => {
        tx.update(companies)
          .set({
            licensePlan: r.plan,
            licenseSeats: r.seats,
            licenseUntil: until,
            licenseModules: r.modules,
            licenseReminder: null,
            updatedAt: nowMs,
          })
          .where(eq(companies.id, r.companyId))
          .run();
        tx.update(licenseRequests)
          .set({ status: 'done', handledAt: nowMs, handledByUserId: me.id })
          .where(eq(licenseRequests.id, id))
          .run();
      });
      audit.log({
        action: 'license.updated',
        actorUserId: me.id,
        actorEmail: me.email,
        companyId: r.companyId,
        targetType: 'company',
        targetId: r.companyId,
        ip: req.ip,
        details: { request: id, plan: r.plan, seats: r.seats, until, modules: r.modules },
      });
      return toRequestView(
        db,
        db.select().from(licenseRequests).where(eq(licenseRequests.id, id)).get()!,
      );
    });

    admin.post('/api/admin/license-requests/:id/reject', async (req) => {
      const me = currentUser(req);
      const { id } = parse(idParams, req.params);
      const r = openRequest(id);
      db.update(licenseRequests)
        .set({ status: 'rejected', handledAt: Date.now(), handledByUserId: me.id })
        .where(eq(licenseRequests.id, id))
        .run();
      audit.log({
        action: 'license.request_rejected',
        actorUserId: me.id,
        actorEmail: me.email,
        companyId: r.companyId,
        targetType: 'company',
        targetId: r.companyId,
        ip: req.ip,
        details: { request: id },
      });
      return toRequestView(
        db,
        db.select().from(licenseRequests).where(eq(licenseRequests.id, id)).get()!,
      );
    });

    admin.put('/api/admin/companies/:id/license', async (req) => {
      const me = currentUser(req);
      const { id } = parse(idParams, req.params);
      const input = parse(licenseUpdateSchema, req.body);
      const company = db.select().from(companies).where(eq(companies.id, id)).get();
      if (!company) throw notFound();
      db.update(companies)
        .set({
          licensePlan: input.plan,
          licenseSeats: input.seats,
          licenseUntil: input.until,
          licenseModules: input.modules,
          licenseReminder: null,
          updatedAt: Date.now(),
        })
        .where(eq(companies.id, id))
        .run();
      audit.log({
        action: 'license.updated',
        actorUserId: me.id,
        actorEmail: me.email,
        companyId: id,
        targetType: 'company',
        targetId: id,
        ip: req.ip,
        details: input,
      });
      return { license: input, used: seatsUsed(db, id) };
    });
  });

  // ---------- Selbst-Registrierung (Testversion) ----------
  app.post(
    '/api/auth/register',
    { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } },
    async (req) => {
      const settings = licenseSettings(ctx.settings);
      if (!settings.registrationOpen || !ctx.mailer.isConfigured()) {
        throw badRequest('registration_closed');
      }
      const input = parse(registerSchema, req.body);
      // Antwort immer gleich, damit sich nicht herausfinden lässt, welche Adressen existieren
      const exists = db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, input.email))
        .get();
      if (exists) return { ok: true };
      const token = randomToken(32);
      const nowMs = Date.now();
      const expiresAt = nowMs + INVITATION_TTL_MS;
      const id = randomUUID();
      db.transaction((tx) => {
        tx.update(invitations)
          .set({ revokedAt: nowMs })
          .where(
            and(
              eq(invitations.email, input.email),
              isNull(invitations.acceptedAt),
              isNull(invitations.revokedAt),
            ),
          )
          .run();
        tx.insert(invitations)
          .values({
            id,
            tokenHash: sha256(token),
            email: input.email,
            role: 'user',
            companyId: null,
            companyRole: null,
            invitedByUserId: null,
            createdAt: nowMs,
            expiresAt,
          })
          .run();
      });
      try {
        await ctx.mailer.send(
          registrationMail({
            to: input.email,
            name: input.name,
            link: `${ctx.config.publicUrl}/invite/${token}`,
            trialDays: settings.trialDays,
            expiresAt,
          }),
        );
      } catch (err) {
        req.log.warn({ err }, 'Registrierungs-Mail konnte nicht gesendet werden');
      }
      audit.log({
        action: 'license.registered',
        actorEmail: input.email,
        targetType: 'invitation',
        targetId: id,
        ip: req.ip,
      });
      void alertAdmins(
        ctx,
        {
          subject: 'Neue Registrierung für die Testversion',
          paragraphs: [
            `${input.name} (${input.email}) hat sich für die Testversion registriert (${settings.trialDays} Tage).`,
            'Die Testversion startet, sobald die E-Mail-Adresse bestätigt ist.',
          ],
          path: '/admin/companies',
          linkLabel: 'Firmen ansehen',
          tag: 'registration',
        },
        logMailError,
      );
      return { ok: true };
    },
  );
}
