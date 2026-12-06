import { and, eq, ne } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { SessionUser } from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { users } from '../db/schema.js';
import { conflict, forbidden, unauthorized } from '../lib/errors.js';

/**
 * Zentrale Berechtigungsprüfungen. Jede Route leitet ihren Zugriffsbereich aus
 * der Session ab – IDs aus dem Request werden immer gegen diesen Bereich geprüft.
 */
export interface CompanyAdminScope {
  user: SessionUser;
  companyId: string;
}

export function requireCompanyAdminScope(req: FastifyRequest): CompanyAdminScope {
  const user = req.user;
  if (!user) throw unauthorized();
  if (!user.companyId || user.companyRole !== 'admin') throw forbidden();
  return { user, companyId: user.companyId };
}

export function countCompanyAdmins(db: Db, companyId: string, excludeUserId?: string): number {
  const where = excludeUserId
    ? and(
        eq(users.companyId, companyId),
        eq(users.companyRole, 'admin'),
        eq(users.disabled, false),
        ne(users.id, excludeUserId),
      )
    : and(
        eq(users.companyId, companyId),
        eq(users.companyRole, 'admin'),
        eq(users.disabled, false),
      );
  return db.select({ id: users.id }).from(users).where(where).all().length;
}

export function countCompanyMembers(db: Db, companyId: string, excludeUserId?: string): number {
  const where = excludeUserId
    ? and(eq(users.companyId, companyId), ne(users.id, excludeUserId))
    : eq(users.companyId, companyId);
  return db.select({ id: users.id }).from(users).where(where).all().length;
}

/**
 * Stellt sicher, dass eine Firma nach der Änderung noch einen aktiven Firmen-Admin hat,
 * sofern sie weiterhin Mitglieder besitzt.
 */
export function assertCompanyKeepsAdmin(db: Db, companyId: string, changedUserId: string): void {
  const remainingMembers = countCompanyMembers(db, companyId, changedUserId);
  if (remainingMembers > 0 && countCompanyAdmins(db, companyId, changedUserId) === 0) {
    throw conflict('last_company_admin');
  }
}

export function assertNotLastSuperadmin(db: Db, userId: string): void {
  const others = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'superadmin'), eq(users.disabled, false), ne(users.id, userId)))
    .all();
  if (others.length === 0) throw conflict('last_superadmin');
}
