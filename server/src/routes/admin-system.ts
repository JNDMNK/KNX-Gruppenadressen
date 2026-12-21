import type { FastifyInstance } from 'fastify';
import {
  and,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  like,
  lt,
  notInArray,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { z } from 'zod';
import type {
  AdminBadges,
  AdminDashboard,
  AuditEntryView,
  AuditPage,
  BackupsOverview,
} from '@ga-planer/shared';
import {
  auditLog,
  companies,
  guidelines,
  invitations,
  licenseRequests,
  projects,
  sessions,
  supportTickets,
  users,
  webauthnCredentials,
} from '../db/schema.js';
import { badRequest } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { APP_VERSION } from '../lib/version.js';
import { currentUser, requireSuperadmin } from '../plugins/auth.js';

const backupParams = z.object({ name: z.string().min(1).max(120) });
const auditQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  before: z.coerce.number().int().positive().optional(),
  q: z.string().trim().max(100).optional(),
  action: z.string().trim().max(60).optional(),
  /** Anmeldungen und Abmeldungen ausblenden */
  hideLogins: z.enum(['0', '1']).optional(),
});

/** Server-Admin: Übersicht, Audit-Log, Backups und Neustart */
export default async function adminSystemRoutes(app: FastifyInstance) {
  const { db, audit, config, backups } = app.ctx;
  app.addHook('preHandler', requireSuperadmin);

  // Upload einer Datenbankdatei (Rohdaten)
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: 512 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );

  const companyName = sql<
    string | null
  >`(select name from companies c where c.id = ${auditLog.companyId})`;

  function auditEntries(where: ReturnType<typeof and> | undefined, limit: number) {
    return db
      .select({ log: auditLog, companyName })
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.id))
      .limit(limit)
      .all()
      .map((r): AuditEntryView => ({
        id: r.log.id,
        createdAt: r.log.createdAt,
        action: r.log.action,
        actorEmail: r.log.actorEmail,
        companyName: r.companyName,
        targetType: r.log.targetType,
        targetId: r.log.targetId,
        ip: r.log.ip,
        details: r.log.details,
      }));
  }

  const n = (v: number | string | null | undefined) => Number(v ?? 0);

  function badges(): AdminBadges {
    return {
      licenseRequests: n(
        db
          .select({ n: count() })
          .from(licenseRequests)
          .where(eq(licenseRequests.status, 'open'))
          .get()?.n,
      ),
      supportPending: n(
        db
          .select({ n: count() })
          .from(supportTickets)
          .where(
            and(
              inArray(supportTickets.status, ['open', 'in_progress']),
              eq(supportTickets.lastFromAdmin, false),
            ),
          )
          .get()?.n,
      ),
    };
  }

  app.get('/api/admin/badges', async (): Promise<AdminBadges> => badges());

  app.get('/api/admin/dashboard', async (): Promise<AdminDashboard> => {
    const nowMs = Date.now();
    const u = db
      .select({
        total: count(),
        disabled: sum(sql`case when ${users.disabled} then 1 else 0 end`),
        locked: sum(sql`case when ${users.lockedUntil} > ${nowMs} then 1 else 0 end`),
        active: sum(
          sql`case when ${users.lastLoginAt} > ${nowMs - 30 * 86400000} then 1 else 0 end`,
        ),
        mfa: sum(
          sql`case when ${users.totpEnabled} or exists (select 1 from ${webauthnCredentials} w where w.user_id = ${users.id}) then 1 else 0 end`,
        ),
      })
      .from(users)
      .get()!;
    const p = db
      .select({
        total: count(),
        archived: sum(sql`case when ${projects.archived} then 1 else 0 end`),
        addresses: sum(projects.addressCount),
        conflicts: sum(sql`case when ${projects.conflictCount} > 0 then 1 else 0 end`),
      })
      .from(projects)
      .get()!;
    const dbFile = config.databaseFile;
    let dbSize = 0;
    for (const ext of ['', '-wal']) {
      if (dbFile !== ':memory:' && existsSync(dbFile + ext)) dbSize += statSync(dbFile + ext).size;
    }
    return {
      version: APP_VERSION,
      node: process.version,
      startedAt: app.ctx.startedAt,
      users: {
        total: n(u.total),
        disabled: n(u.disabled),
        locked: n(u.locked),
        withMfa: n(u.mfa),
        activeLast30d: n(u.active),
      },
      companies: n(db.select({ n: count() }).from(companies).get()?.n),
      projects: {
        total: n(p.total),
        archived: n(p.archived),
        addresses: n(p.addresses),
        withConflicts: n(p.conflicts),
      },
      guidelines: n(db.select({ n: count() }).from(guidelines).get()?.n),
      sessions: n(
        db.select({ n: count() }).from(sessions).where(gt(sessions.expiresAt, nowMs)).get()?.n,
      ),
      failedLogins24h: n(
        db
          .select({ n: count() })
          .from(auditLog)
          .where(
            and(
              or(eq(auditLog.action, 'auth.login_failed'), eq(auditLog.action, 'auth.locked')),
              gt(auditLog.createdAt, nowMs - 86400000),
            ),
          )
          .get()?.n,
      ),
      database: { size: dbSize, file: dbFile },
      lastBackup: backups.list()[0] ?? null,
      backupKeep: config.backupKeep,
      mailConfigured: app.ctx.mailer.isConfigured(),
      appSecretFromEnv: !!process.env.APP_SECRET,
      recent: auditEntries(undefined, 8),
      todo: {
        ...badges(),
        openInvitations: n(
          db
            .select({ n: count() })
            .from(invitations)
            .where(
              and(
                isNull(invitations.acceptedAt),
                isNull(invitations.revokedAt),
                gt(invitations.expiresAt, nowMs),
              ),
            )
            .get()?.n,
        ),
      },
    };
  });

  app.get('/api/admin/audit', async (req): Promise<AuditPage> => {
    const q = parse(auditQuery, req.query);
    const conds = [];
    if (q.before) conds.push(lt(auditLog.id, q.before));
    if (q.action) conds.push(like(auditLog.action, `${q.action.replace(/[%_]/g, '')}%`));
    if (q.hideLogins === '1')
      conds.push(notInArray(auditLog.action, ['auth.login', 'auth.logout']));
    if (q.q) {
      const term = `%${q.q.replace(/[%_]/g, '')}%`;
      conds.push(
        or(like(auditLog.actorEmail, term), like(auditLog.ip, term), like(auditLog.action, term)),
      );
    }
    const entries = auditEntries(conds.length ? and(...conds) : undefined, q.limit + 1);
    const more = entries.length > q.limit;
    const page = more ? entries.slice(0, q.limit) : entries;
    return { entries: page, nextBefore: more ? page[page.length - 1]!.id : null };
  });

  // ---------- Backups ----------

  const overview = (): BackupsOverview => ({
    backups: backups.list(),
    keep: config.backupKeep,
    restorePending: backups.pendingRestore(),
    directory: backups.dir,
  });

  const log = (
    req: { ip: string; user: { id: string; email: string } | null },
    action: string,
    details: Record<string, unknown>,
  ) =>
    audit.log({
      action,
      actorUserId: req.user?.id,
      actorEmail: req.user?.email,
      ip: req.ip,
      details,
    });

  app.get('/api/admin/backups', async () => overview());

  app.post('/api/admin/backups', async (req, reply) => {
    currentUser(req);
    const b = await backups.create('manual');
    log(req, 'backup.created', { name: b.name });
    return reply.code(201).send(b);
  });

  app.post('/api/admin/backups/upload', async (req, reply) => {
    currentUser(req);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('backup_invalid');
    const b = backups.saveUpload(req.body);
    log(req, 'backup.uploaded', { name: b.name, size: b.size });
    return reply.code(201).send(b);
  });

  app.get('/api/admin/backups/:name', async (req, reply) => {
    const { name } = parse(backupParams, req.params);
    const file = backups.fileFor(name);
    log(req, 'backup.downloaded', { name });
    return reply
      .header('Content-Type', 'application/vnd.sqlite3')
      .header('Content-Disposition', `attachment; filename="${name}"`)
      .header('Cache-Control', 'no-store')
      .send(createReadStream(file));
  });

  app.delete('/api/admin/backups/:name', async (req) => {
    const { name } = parse(backupParams, req.params);
    backups.remove(name);
    log(req, 'backup.deleted', { name });
    return overview();
  });

  /** Merkt ein Backup zur Wiederherstellung vor; angewendet wird es beim Neustart. */
  app.post('/api/admin/backups/:name/restore', async (req) => {
    const { name } = parse(backupParams, req.params);
    backups.stageRestore(name);
    log(req, 'backup.restore_scheduled', { name });
    return overview();
  });

  app.delete('/api/admin/restore', async (req) => {
    backups.cancelRestore();
    log(req, 'backup.restore_cancelled', {});
    return overview();
  });

  app.post('/api/admin/restart', async (req) => {
    log(req, 'system.restart', { restorePending: backups.pendingRestore() });
    app.ctx.restart();
    return { ok: true };
  });
}
