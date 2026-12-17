import { resetMfa } from '../auth/mfa.js';
import type { FastifyInstance } from 'fastify';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  companyInviteSchema,
  companySettingsSchema,
  idSchema,
  updateMemberSchema,
  type CompanyDetail,
} from '@ga-planer/shared';
import { assertCompanyKeepsAdmin, requireCompanyAdminScope } from '../auth/scope.js';
import { companies, invitations, users } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { createInvitation, resendInvitation, revokeInvitation } from '../services/invitations.js';
import { assertSeatFree, createPersonalCompany, licenseSettings } from '../services/license.js';
import {
  getUserView,
  listInvitationViews,
  listUserViews,
  toCompanyView,
} from '../services/views.js';

const idParams = z.object({ id: idSchema });

/**
 * Firmen-Admin: verwaltet ausschließlich die eigene Firma. Die Firma ergibt sich immer
 * aus der Session; fremde IDs führen zu 404, damit nichts über andere Firmen verraten wird.
 */
export default async function companyRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  const { db, audit } = ctx;

  function loadDetail(companyId: string): CompanyDetail {
    const company = db.select().from(companies).where(eq(companies.id, companyId)).get();
    if (!company) throw notFound();
    return {
      company: toCompanyView(db, company),
      members: listUserViews(db, companyId),
      invitations: listInvitationViews(db, companyId),
    };
  }

  function ownInvitation(companyId: string, id: string) {
    const inv = db
      .select()
      .from(invitations)
      .where(and(eq(invitations.id, id), eq(invitations.companyId, companyId)))
      .get();
    if (!inv) throw notFound();
    return inv;
  }

  function ownMember(companyId: string, id: string) {
    const member = db
      .select()
      .from(users)
      .where(and(eq(users.id, id), eq(users.companyId, companyId)))
      .get();
    if (!member) throw notFound();
    return member;
  }

  app.get('/api/company', async (req) => loadDetail(requireCompanyAdminScope(req).companyId));

  app.patch('/api/company/settings', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const input = parse(companySettingsSchema, req.body);
    // Sonst sperrt sich der Admin selbst aus
    if (input.enforce2fa && !user.mfaEnabled) throw badRequest('mfa_enable_self_first');
    db.update(companies)
      .set({ ...input, updatedAt: Date.now() })
      .where(eq(companies.id, companyId))
      .run();
    audit.log({
      action: 'company.settings_updated',
      actorUserId: user.id,
      actorEmail: user.email,
      companyId,
      targetType: 'company',
      targetId: companyId,
      ip: req.ip,
      details: input,
    });
    return loadDetail(companyId).company;
  });

  app.post('/api/company/invitations', async (req, reply) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const input = parse(companyInviteSchema, req.body);
    assertSeatFree(db, companyId);
    // Firmen-Admins laden immer nur als normale Benutzer in die eigene Firma ein.
    const created = await createInvitation(
      ctx,
      { email: input.email, role: 'user', companyId, companyRole: input.companyRole },
      user,
      req.ip,
    );
    return reply.code(201).send(created);
  });

  app.post('/api/company/invitations/:id/resend', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const { id } = parse(idParams, req.params);
    return resendInvitation(ctx, ownInvitation(companyId, id), user, req.ip);
  });

  app.delete('/api/company/invitations/:id', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const { id } = parse(idParams, req.params);
    revokeInvitation(ctx, ownInvitation(companyId, id), user, req.ip);
    return { ok: true };
  });

  app.patch('/api/company/members/:id', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const { id } = parse(idParams, req.params);
    const input = parse(updateMemberSchema, req.body);
    const member = ownMember(companyId, id);
    if (member.companyRole === 'admin' && input.companyRole !== 'admin')
      assertCompanyKeepsAdmin(db, companyId, id);
    db.update(users)
      .set({ companyRole: input.companyRole, updatedAt: Date.now() })
      .where(eq(users.id, id))
      .run();
    if (member.companyRole !== input.companyRole) {
      audit.log({
        action: 'user.role_changed',
        actorUserId: user.id,
        actorEmail: user.email,
        companyId,
        targetType: 'user',
        targetId: id,
        ip: req.ip,
        details: {
          from: { companyRole: member.companyRole },
          to: { companyRole: input.companyRole },
        },
      });
    }
    return getUserView(db, id);
  });

  /** Zwei-Faktor-Anmeldung eines Mitglieds zurücksetzen */
  app.post('/api/company/members/:id/reset-2fa', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const { id } = parse(idParams, req.params);
    const member = ownMember(companyId, id);
    if (member.role === 'superadmin') throw forbidden();
    resetMfa(db, id);
    audit.log({
      action: 'mfa.reset',
      actorUserId: user.id,
      actorEmail: user.email,
      companyId,
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      details: { email: member.email },
    });
    return getUserView(db, id);
  });

  /** Entfernt ein Mitglied aus der Firma; das Konto bleibt als Einzelnutzer bestehen. */
  app.delete('/api/company/members/:id', async (req) => {
    const { user, companyId } = requireCompanyAdminScope(req);
    const { id } = parse(idParams, req.params);
    const member = ownMember(companyId, id);
    if (member.companyRole === 'admin') assertCompanyKeepsAdmin(db, companyId, id);
    // Das Konto bekommt eine eigene Firma mit Testversion
    db.transaction((tx) =>
      createPersonalCompany(tx, member, 'trial', licenseSettings(ctx.settings).trialDays),
    );
    audit.log({
      action: 'company.member_removed',
      actorUserId: user.id,
      actorEmail: user.email,
      companyId,
      targetType: 'user',
      targetId: id,
      ip: req.ip,
      details: { email: member.email },
    });
    return { ok: true };
  });
}
