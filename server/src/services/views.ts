import { companyLicense } from './license.js';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { CompanyView, InvitationStatus, InvitationView, UserView } from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import {
  companies,
  invitations,
  users,
  type Company,
  type Invitation,
  type User,
} from '../db/schema.js';

export function invitationStatus(inv: Invitation, nowMs = Date.now()): InvitationStatus {
  if (inv.acceptedAt) return 'accepted';
  if (inv.revokedAt) return 'revoked';
  if (inv.expiresAt <= nowMs) return 'expired';
  return 'open';
}

export function toUserView(u: User, companyName: string | null, passkeyCount = 0): UserView {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    companyId: u.companyId,
    companyName: u.companyId ? companyName : null,
    companyRole: u.companyId ? (u.companyRole ?? 'member') : null,
    disabled: u.disabled,
    totpEnabled: u.totpEnabled,
    passkeyCount,
    lockedUntil: u.lockedUntil && u.lockedUntil > Date.now() ? u.lockedUntil : null,
    lastLoginAt: u.lastLoginAt,
    createdAt: u.createdAt,
  };
}

const passkeyCountSql = sql<number>`(select count(*) from webauthn_credentials w where w.user_id = ${users.id})`;

export function listUserViews(db: Db, companyId?: string): UserView[] {
  const q = db
    .select({ user: users, companyName: companies.name, passkeys: passkeyCountSql })
    .from(users)
    .leftJoin(companies, eq(companies.id, users.companyId));
  const rows = companyId ? q.where(eq(users.companyId, companyId)).all() : q.all();
  return rows
    .map((r) => toUserView(r.user, r.companyName, r.passkeys))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

export function getUserView(db: Db, userId: string): UserView | null {
  const r = db
    .select({ user: users, companyName: companies.name, passkeys: passkeyCountSql })
    .from(users)
    .leftJoin(companies, eq(companies.id, users.companyId))
    .where(eq(users.id, userId))
    .get();
  return r ? toUserView(r.user, r.companyName, r.passkeys) : null;
}

export function listInvitationViews(db: Db, companyId?: string): InvitationView[] {
  const inviter = sql<
    string | null
  >`(select name from users u2 where u2.id = ${invitations.invitedByUserId})`;
  const q = db
    .select({ inv: invitations, companyName: companies.name, invitedBy: inviter })
    .from(invitations)
    .leftJoin(companies, eq(companies.id, invitations.companyId));
  const rows = companyId ? q.where(eq(invitations.companyId, companyId)).all() : q.all();
  const nowMs = Date.now();
  return rows
    .map((r) => toInvitationView(r.inv, r.companyName, r.invitedBy, nowMs))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function toInvitationView(
  inv: Invitation,
  companyName: string | null,
  invitedBy: string | null,
  nowMs = Date.now(),
): InvitationView {
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    companyId: inv.companyId,
    companyName,
    companyRole: inv.companyRole,
    status: invitationStatus(inv, nowMs),
    createdAt: inv.createdAt,
    expiresAt: inv.expiresAt,
    invitedBy,
  };
}

export function toCompanyView(db: Db, c: Company): CompanyView {
  const members = db
    .select({ role: users.companyRole })
    .from(users)
    .where(eq(users.companyId, c.id))
    .all();
  const open = db
    .select({ id: invitations.id })
    .from(invitations)
    .where(
      and(
        eq(invitations.companyId, c.id),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, Date.now()),
      ),
    )
    .all().length;
  return {
    id: c.id,
    name: c.name,
    enforce2fa: c.enforce2fa,
    onlyCompanyTemplates: c.onlyCompanyTemplates,
    memberCount: members.length,
    adminCount: members.filter((m) => m.role === 'admin').length,
    openInvitations: open,
    createdAt: c.createdAt,
    license: companyLicense(c),
  };
}
