import { and, eq, lt } from 'drizzle-orm';
import type { SessionUser } from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { companies, sessions, users, type Company, type User } from '../db/schema.js';
import { userLicense } from '../services/license.js';
import { passkeyCount } from './mfa.js';
import { randomToken, sha256 } from '../lib/crypto.js';

export const SESSION_COOKIE = 'gap_session';
export const CSRF_COOKIE = 'gap_csrf';
/** Session-Aktivität wird höchstens alle 5 Minuten in die DB geschrieben. */
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export interface LoadedSession {
  sessionId: string;
  user: User;
  sessionUser: SessionUser;
}

export function createSessionStore(db: Db, ttlMs: number) {
  return {
    create(
      userId: string,
      meta: { ip?: string; userAgent?: string },
    ): { token: string; expiresAt: number } {
      const token = randomToken(32);
      const nowMs = Date.now();
      const expiresAt = nowMs + ttlMs;
      db.insert(sessions)
        .values({
          id: sha256(token),
          userId,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent?.slice(0, 300) ?? null,
          createdAt: nowMs,
          lastSeenAt: nowMs,
          expiresAt,
        })
        .run();
      return { token, expiresAt };
    },

    load(token: string): LoadedSession | null {
      const id = sha256(token);
      const row = db
        .select({
          session: sessions,
          user: users,
          company: companies,
        })
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .leftJoin(companies, eq(companies.id, users.companyId))
        .where(eq(sessions.id, id))
        .get();
      if (!row) return null;
      const nowMs = Date.now();
      if (row.session.expiresAt <= nowMs || row.user.disabled) {
        db.delete(sessions).where(eq(sessions.id, id)).run();
        return null;
      }
      if (nowMs - row.session.lastSeenAt > TOUCH_INTERVAL_MS) {
        // Gleitende Ablaufzeit
        db.update(sessions)
          .set({ lastSeenAt: nowMs, expiresAt: nowMs + ttlMs })
          .where(eq(sessions.id, id))
          .run();
      }
      return {
        sessionId: id,
        user: row.user,
        sessionUser: toSessionUser(row.user, row.company, {
          passkeys: passkeyCount(db, row.user.id),
        }),
      };
    },

    destroy(token: string): void {
      db.delete(sessions)
        .where(eq(sessions.id, sha256(token)))
        .run();
    },

    destroyById(sessionId: string): void {
      db.delete(sessions).where(eq(sessions.id, sessionId)).run();
    },

    /** Alle Sessions eines Nutzers beenden, optional außer der aktuellen. */
    destroyAllForUser(userId: string, exceptSessionId?: string): void {
      const all = db
        .select({ id: sessions.id })
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .all();
      for (const s of all) {
        if (s.id !== exceptSessionId) db.delete(sessions).where(eq(sessions.id, s.id)).run();
      }
    },

    purgeExpired(): number {
      return db.delete(sessions).where(lt(sessions.expiresAt, Date.now())).run().changes;
    },

    countForUser(userId: string): number {
      return db
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.userId, userId)))
        .all().length;
    },
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;

export function toSessionUser(
  user: User,
  company: Company | null,
  mfa: { passkeys: number },
): SessionUser {
  const mfaEnabled = user.totpEnabled || mfa.passkeys > 0;
  const companyName = company?.name ?? null;
  const mfaRequired = !!user.companyId && (company?.enforce2fa ?? false);
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    companyId: user.companyId,
    companyName: user.companyId ? companyName : null,
    companyRole: user.companyId ? (user.companyRole ?? 'member') : null,
    mfaEnabled,
    mfaRequired,
    mfaSetupRequired: mfaRequired && !mfaEnabled,
    license: userLicense(user.role, user.companyId ? company : null),
  };
}
