import type { Db } from '../db/index.js';
import { auditLog } from '../db/schema.js';

export type AuditAction =
  | 'setup.completed'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.locked'
  | 'auth.logout'
  | 'auth.password_changed'
  | 'profile.updated';

export interface AuditEntry {
  action: AuditAction | (string & {});
  actorUserId?: string | null;
  actorEmail?: string | null;
  companyId?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  ip?: string | null;
  details?: Record<string, unknown> | null;
}

export function createAudit(db: Db) {
  return {
    log(entry: AuditEntry): void {
      db.insert(auditLog)
        .values({
          action: entry.action,
          actorUserId: entry.actorUserId ?? null,
          actorEmail: entry.actorEmail ?? null,
          companyId: entry.companyId ?? null,
          targetType: entry.targetType ?? null,
          targetId: entry.targetId ?? null,
          ip: entry.ip ?? null,
          details: entry.details ?? null,
        })
        .run();
    },
  };
}

export type Audit = ReturnType<typeof createAudit>;
