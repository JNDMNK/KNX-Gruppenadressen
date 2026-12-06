import { and, eq, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import type { CompanyRole, InvitationCreated, SessionUser, SystemRole } from '@ga-planer/shared';
import type { AppContext } from '../context.js';
import { companies, invitations, users, type Invitation } from '../db/schema.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { conflict, notFound } from '../lib/errors.js';
import { invitationMail } from './mail-templates.js';
import { invitationStatus, toInvitationView } from './views.js';

export const INVITATION_TTL_MS = 72 * 60 * 60 * 1000;

export interface InvitationParams {
  email: string;
  role: SystemRole;
  companyId: string | null;
  companyRole: CompanyRole | null;
}

function companyName(ctx: AppContext, companyId: string | null): string | null {
  if (!companyId) return null;
  return (
    ctx.db.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId)).get()
      ?.name ?? null
  );
}

async function deliver(
  ctx: AppContext,
  inv: Invitation,
  token: string,
  actor: SessionUser,
): Promise<InvitationCreated> {
  const link = `${ctx.config.publicUrl}/invite/${token}`;
  const cName = companyName(ctx, inv.companyId);
  let mailSent = false;
  let mailError: string | undefined;
  if (ctx.mailer.isConfigured()) {
    try {
      await ctx.mailer.send(
        invitationMail({
          to: inv.email,
          link,
          inviterName: actor.name,
          companyName: cName,
          expiresAt: inv.expiresAt,
        }),
      );
      mailSent = true;
    } catch (err) {
      mailError = 'mail_failed';
      ctx.audit.log({
        action: 'mail.failed',
        actorUserId: actor.id,
        targetType: 'invitation',
        targetId: inv.id,
        details: { error: String((err as Error).message ?? err).slice(0, 300) },
      });
    }
  } else {
    mailError = 'smtp_not_configured';
  }
  return {
    invitation: toInvitationView(inv, cName, actor.name),
    link,
    mailSent,
    ...(mailError ? { mailError } : {}),
  };
}

/** Legt eine Einladung an. Ältere offene Einladungen derselben Adresse werden widerrufen. */
export async function createInvitation(
  ctx: AppContext,
  params: InvitationParams,
  actor: SessionUser,
  ip: string,
): Promise<InvitationCreated> {
  const { db } = ctx;
  const existingUser = db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, params.email))
    .get();
  if (existingUser) throw conflict('user_exists');
  if (params.companyId && !companyName(ctx, params.companyId)) throw notFound('company_not_found');

  const token = randomToken(32);
  const nowMs = Date.now();
  const inv: Invitation = {
    id: randomUUID(),
    tokenHash: sha256(token),
    email: params.email,
    role: params.role,
    companyId: params.companyId,
    companyRole: params.companyId ? (params.companyRole ?? 'member') : null,
    invitedByUserId: actor.id,
    createdAt: nowMs,
    expiresAt: nowMs + INVITATION_TTL_MS,
    acceptedAt: null,
    acceptedUserId: null,
    revokedAt: null,
  };

  db.transaction((tx) => {
    tx.update(invitations)
      .set({ revokedAt: nowMs })
      .where(
        and(
          eq(invitations.email, params.email),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      )
      .run();
    tx.insert(invitations).values(inv).run();
  });

  ctx.audit.log({
    action: 'invitation.created',
    actorUserId: actor.id,
    actorEmail: actor.email,
    companyId: params.companyId,
    targetType: 'invitation',
    targetId: inv.id,
    ip,
    details: { email: params.email, role: params.role, companyRole: inv.companyRole },
  });
  return deliver(ctx, inv, token, actor);
}

/** Erzeugt einen neuen Link (neues Token, neue Frist) und versendet die Einladung erneut. */
export async function resendInvitation(
  ctx: AppContext,
  inv: Invitation,
  actor: SessionUser,
  ip: string,
): Promise<InvitationCreated> {
  const status = invitationStatus(inv);
  if (status === 'accepted') throw conflict('invitation_accepted');
  const existingUser = ctx.db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, inv.email))
    .get();
  if (existingUser) throw conflict('user_exists');
  const token = randomToken(32);
  const nowMs = Date.now();
  const updated: Invitation = {
    ...inv,
    tokenHash: sha256(token),
    expiresAt: nowMs + INVITATION_TTL_MS,
    revokedAt: null,
  };
  ctx.db
    .update(invitations)
    .set({ tokenHash: updated.tokenHash, expiresAt: updated.expiresAt, revokedAt: null })
    .where(eq(invitations.id, inv.id))
    .run();
  ctx.audit.log({
    action: 'invitation.resent',
    actorUserId: actor.id,
    actorEmail: actor.email,
    companyId: inv.companyId,
    targetType: 'invitation',
    targetId: inv.id,
    ip,
    details: { email: inv.email },
  });
  return deliver(ctx, updated, token, actor);
}

export function revokeInvitation(
  ctx: AppContext,
  inv: Invitation,
  actor: SessionUser,
  ip: string,
): void {
  if (inv.acceptedAt) throw conflict('invitation_accepted');
  ctx.db.update(invitations).set({ revokedAt: Date.now() }).where(eq(invitations.id, inv.id)).run();
  ctx.audit.log({
    action: 'invitation.revoked',
    actorUserId: actor.id,
    actorEmail: actor.email,
    companyId: inv.companyId,
    targetType: 'invitation',
    targetId: inv.id,
    ip,
    details: { email: inv.email },
  });
}

/** Sucht eine noch gültige Einladung anhand des Tokens aus dem Link. */
export function findOpenInvitationByToken(ctx: AppContext, token: string): Invitation | null {
  if (!token || token.length > 200) return null;
  const inv = ctx.db
    .select()
    .from(invitations)
    .where(eq(invitations.tokenHash, sha256(token)))
    .get();
  if (!inv || invitationStatus(inv) !== 'open') return null;
  return inv;
}
