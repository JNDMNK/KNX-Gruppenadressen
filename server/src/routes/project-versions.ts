import type { FastifyInstance } from 'fastify';
import { and, count, desc, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  createVersionSchema,
  idSchema,
  planSchema,
  restoreVersionSchema,
  updateVersionSchema,
  type ProjectVersionDetail,
  type ProjectVersionView,
  type SessionUser,
  type VersionRestored,
} from '@ga-planer/shared';
import { projects, projectVersions, users, type ProjectVersion } from '../db/schema.js';
import { AppError, badRequest, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { loadProject, loadProjectMeta, planStats, toDetail } from '../services/projects.js';

/** Höchstzahl gespeicherter Versionen pro Projekt */
export const MAX_VERSIONS = 100;

const idParams = z.object({ id: idSchema });
const versionParams = z.object({ id: idSchema, vid: idSchema });

/** Benannte Stände eines Projekts: speichern, vergleichen, wiederherstellen */
export default async function projectVersionRoutes(app: FastifyInstance) {
  const { db, audit } = app.ctx;
  app.addHook('preHandler', requireAuth);

  const log = (
    user: SessionUser,
    action: string,
    projectId: string,
    ip: string,
    details: Record<string, unknown>,
  ) =>
    audit.log({
      action,
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      targetType: 'project',
      targetId: projectId,
      ip,
      details,
    });

  const select = () =>
    db
      .select({ v: projectVersions, createdByName: users.name })
      .from(projectVersions)
      .leftJoin(users, eq(users.id, projectVersions.createdByUserId));

  const toView = (r: { v: ProjectVersion; createdByName: string | null }): ProjectVersionView => ({
    id: r.v.id,
    name: r.v.name,
    note: r.v.note,
    addressCount: r.v.addressCount,
    revision: r.v.revision,
    createdAt: r.v.createdAt,
    createdByName: r.createdByName,
    auto: r.v.auto,
  });

  function list(projectId: string): ProjectVersionView[] {
    return select()
      .where(eq(projectVersions.projectId, projectId))
      .orderBy(desc(projectVersions.createdAt))
      .all()
      .map(toView);
  }

  function loadVersion(projectId: string, vid: string) {
    const r = select()
      .where(and(eq(projectVersions.id, vid), eq(projectVersions.projectId, projectId)))
      .get();
    if (!r) throw notFound();
    return r;
  }

  function insertVersion(
    projectId: string,
    user: SessionUser,
    data: { name: string; note: string; plan: unknown; revision: number; auto?: boolean },
  ): ProjectVersionView {
    const n = db
      .select({ n: count() })
      .from(projectVersions)
      .where(eq(projectVersions.projectId, projectId))
      .get()!.n;
    if (n >= MAX_VERSIONS) throw badRequest('version_limit', { max: MAX_VERSIONS });
    const plan = planSchema.parse(data.plan);
    const id = randomUUID();
    db.insert(projectVersions)
      .values({
        id,
        projectId,
        name: data.name,
        note: data.note,
        plan,
        revision: data.revision,
        addressCount: planStats(plan).addressCount,
        auto: data.auto ?? false,
        createdByUserId: user.id,
      })
      .run();
    return toView(loadVersion(projectId, id));
  }

  app.get('/api/projects/:id/versions', async (req) => {
    const { id } = parse(idParams, req.params);
    loadProjectMeta(db, currentUser(req), id);
    return list(id);
  });

  app.post('/api/projects/:id/versions', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { row } = loadProject(db, user, id, 'write');
    const input = parse(createVersionSchema, req.body);
    const v = insertVersion(id, user, {
      ...input,
      plan: row.project.plan,
      revision: row.project.revision,
    });
    log(user, 'project.version_created', id, req.ip, { version: v.name });
    return reply.code(201).send(v);
  });

  app.get('/api/projects/:id/versions/:vid', async (req): Promise<ProjectVersionDetail> => {
    const { id, vid } = parse(versionParams, req.params);
    loadProjectMeta(db, currentUser(req), id);
    const r = loadVersion(id, vid);
    return { ...toView(r), plan: planSchema.parse(r.v.plan) };
  });

  app.patch('/api/projects/:id/versions/:vid', async (req) => {
    const user = currentUser(req);
    const { id, vid } = parse(versionParams, req.params);
    loadProjectMeta(db, user, id, 'write');
    const input = parse(updateVersionSchema, req.body);
    const r = loadVersion(id, vid);
    db.update(projectVersions)
      .set({ name: input.name ?? r.v.name, note: input.note ?? r.v.note })
      .where(eq(projectVersions.id, vid))
      .run();
    return toView(loadVersion(id, vid));
  });

  app.delete('/api/projects/:id/versions/:vid', async (req) => {
    const user = currentUser(req);
    const { id, vid } = parse(versionParams, req.params);
    loadProjectMeta(db, user, id, 'write');
    const r = loadVersion(id, vid);
    db.delete(projectVersions).where(eq(projectVersions.id, vid)).run();
    log(user, 'project.version_deleted', id, req.ip, { version: r.v.name });
    return list(id);
  });

  /**
   * Setzt das Projekt auf eine Version zurück. Der bisherige Stand wird vorher
   * automatisch als Version gesichert, damit nichts verloren geht.
   */
  app.post('/api/projects/:id/versions/:vid/restore', async (req): Promise<VersionRestored> => {
    const user = currentUser(req);
    const { id, vid } = parse(versionParams, req.params);
    const { row } = loadProject(db, user, id, 'write');
    const { revision } = parse(restoreVersionSchema, req.body);
    if (revision !== row.project.revision) {
      throw new AppError(409, 'plan_conflict', 'Projekt wurde zwischenzeitlich geändert', {
        revision: row.project.revision,
      });
    }
    const target = loadVersion(id, vid);
    const plan = planSchema.parse(target.v.plan);
    const backup = db.transaction(() => {
      const b = insertVersion(id, user, {
        name: `Vor Wiederherstellung von ${target.v.name}`.slice(0, 80),
        note: '',
        plan: row.project.plan,
        revision: row.project.revision,
        auto: true,
      });
      const res = db
        .update(projects)
        .set({
          plan,
          revision: row.project.revision + 1,
          ...planStats(plan),
          updatedAt: Date.now(),
          updatedByUserId: user.id,
        })
        .where(and(eq(projects.id, id), eq(projects.revision, row.project.revision)))
        .run();
      if (res.changes !== 1) throw new AppError(409, 'plan_conflict');
      return b;
    });
    log(user, 'project.version_restored', id, req.ip, { version: target.v.name });
    const fresh = loadProject(db, user, id);
    return { project: toDetail(user, fresh.row, fresh.access), backup };
  });
}
