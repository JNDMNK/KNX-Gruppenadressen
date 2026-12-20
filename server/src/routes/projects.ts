import type { FastifyInstance } from 'fastify';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import {
  buildEtsCsv,
  cleanRoomTemplates,
  buildingFromList,
  CSV_DELIMITERS,
  csvFileName,
  ETS_CSV_FORMATS,
  copyProjectSchema,
  createProjectSchema,
  idSchema,
  planForCopy,
  planSchema,
  presenceSchema,
  savePlanSchema,
  savePlanPartsSchema,
  applyPartDiff,
  updateProjectSchema,
  type PlanSaved,
  type PresenceResponse,
  type ProjectFunctions,
  type SessionUser,
} from '@ga-planer/shared';
import type { AppContext } from '../context.js';
import { functionTemplates, guidelines, projects, users } from '../db/schema.js';
import { AppError, badRequest } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import {
  emptyPlan,
  insertProject,
  listProjects,
  loadProject,
  planStats,
  projectNames,
  toDetail,
  loadProjectMeta,
  projectDetailJson,
  cachePlanJson,
  currentPlan,
} from '../services/projects.js';
import {
  canEdit,
  canSee,
  companyOnlyTemplates,
  loadGuidelineForRead,
  rowToFunctionView,
  uniqueName,
} from '../services/templates.js';

const idParams = z.object({ id: idSchema });
const listQuery = z.object({ archived: z.enum(['0', '1']).default('0') });
const exportQuery = z.object({
  format: z.enum(ETS_CSV_FORMATS).default('3/1'),
  delimiter: z
    .enum(Object.keys(CSV_DELIMITERS) as [keyof typeof CSV_DELIMITERS])
    .default('semicolon'),
  reserves: z.enum(['0', '1']).default('0'),
});

export default async function projectRoutes(app: FastifyInstance) {
  const ctx: AppContext = app.ctx;
  const { db, audit } = ctx;
  app.addHook('preHandler', requireAuth);

  const log = (
    user: SessionUser,
    action: string,
    targetId: string,
    ip: string,
    details?: Record<string, unknown>,
  ) =>
    audit.log({
      action,
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      targetType: 'project',
      targetId,
      ip,
      details: details ?? null,
    });

  const detail = (user: SessionUser, id: string) => {
    const { row, access } = loadProject(db, user, id);
    return toDetail(user, row, access);
  };

  /** Prüft, ob die Richtlinie sichtbar und (bei „nur Firmenvorlagen“) erlaubt ist. */
  function checkGuideline(user: SessionUser, guidelineId: string) {
    const g = loadGuidelineForRead(db, user, guidelineId);
    if (g.ownerCompanyId === null && companyOnlyTemplates(db, user)) {
      throw new AppError(403, 'company_templates_only');
    }
    return g;
  }

  app.get('/api/projects', async (req) => {
    const user = currentUser(req);
    const { archived } = parse(listQuery, req.query);
    return listProjects(db, user, archived === '1');
  });

  app.post('/api/projects', async (req, reply) => {
    const user = currentUser(req);
    const input = parse(createProjectSchema, req.body);
    const g = input.guidelineId ? checkGuideline(user, input.guidelineId) : null;
    const { floors, ...meta } = input;
    const id = insertProject(db, user.id, {
      ...meta,
      name: uniqueName(input.name, projectNames(db, user.id)),
      plan: { ...emptyPlan(g), ...buildingFromList(floors) },
    });
    log(user, 'project.created', id, req.ip);
    return reply.code(201).send(detail(user, id));
  });

  app.get('/api/projects/:id', async (req, reply) => {
    const { id } = parse(idParams, req.params);
    // fertiger JSON-Text: der Plan kommt bei großen Projekten aus dem Zwischenspeicher
    return reply
      .type('application/json; charset=utf-8')
      .send(projectDetailJson(db, currentUser(req), id));
  });

  app.patch('/api/projects/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(updateProjectSchema, req.body);
    const ownerOnly =
      input.sharing !== undefined ||
      input.archived !== undefined ||
      input.guidelineId !== undefined;
    const { row } = loadProject(db, user, id, ownerOnly ? 'owner' : 'write');
    const p = row.project;
    if (input.sharing && input.sharing !== 'private' && !user.companyId)
      throw badRequest('no_company');

    let plan: typeof p.plan | undefined;
    if (input.guidelineId) {
      const g = checkGuideline(user, input.guidelineId);
      const current = planSchema.parse(p.plan);
      if (current.positions.length === 0) {
        plan = { ...current, addressScheme: g.addressScheme, mainGroups: g.mainGroups };
        if (!current.addressRanges.length) plan.addressRanges = g.addressRanges ?? [];
      } else {
        // Hauptgruppen-Namen ergänzen, bestehende bleiben
        const known = new Set(current.mainGroups.map((m) => m.number));
        plan = {
          ...current,
          addressRanges: current.addressRanges.length
            ? current.addressRanges
            : (g.addressRanges ?? []),
          mainGroups: [
            ...current.mainGroups,
            ...g.mainGroups.filter((m) => !known.has(m.number)),
          ].sort((a, b) => a.number - b.number),
        };
      }
    }
    db.update(projects)
      .set({
        name: input.name ?? p.name,
        customer: input.customer ?? p.customer,
        notes: input.notes ?? p.notes,
        sharing: input.sharing ?? p.sharing,
        archived: input.archived ?? p.archived,
        guidelineId: input.guidelineId === undefined ? p.guidelineId : input.guidelineId,
        ...(plan ? { plan } : {}),
        updatedAt: Date.now(),
        updatedByUserId: user.id,
      })
      .where(eq(projects.id, id))
      .run();
    if (input.sharing && input.sharing !== p.sharing) {
      log(user, 'project.sharing_changed', id, req.ip, { sharing: input.sharing });
    }
    if (input.archived !== undefined && input.archived !== p.archived) {
      log(user, input.archived ? 'project.archived' : 'project.restored', id, req.ip);
    }
    return detail(user, id);
  });

  app.delete('/api/projects/:id', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    loadProjectMeta(db, user, id, 'owner');
    db.delete(projects).where(eq(projects.id, id)).run();
    ctx.presence.drop(id);
    log(user, 'project.deleted', id, req.ip);
    return reply.code(204).send();
  });

  app.post('/api/projects/:id/copy', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const input = parse(copyProjectSchema, req.body);
    const { row } = loadProject(db, user, id);
    const p = row.project;
    // Richtlinie nur übernehmen, wenn der neue Eigentümer sie sehen darf
    const g = p.guidelineId
      ? db.select().from(guidelines).where(eq(guidelines.id, p.guidelineId)).get()
      : undefined;
    const newId = insertProject(db, user.id, {
      name: uniqueName(input.name ?? p.name, projectNames(db, user.id), !input.name),
      customer: input.customer ?? p.customer,
      notes: input.includeNotes ? p.notes : '',
      guidelineId: g && canSee(user, g) ? g.id : null,
      plan: planForCopy(planSchema.parse(p.plan), input.content),
    });
    log(user, 'project.copied', newId, req.ip, { from: id, content: input.content });
    return reply.code(201).send(detail(user, newId));
  });

  app.put(
    '/api/projects/:id/plan',
    { bodyLimit: 16 * 1024 * 1024 },
    async (req): Promise<PlanSaved> => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      const { row } = loadProject(db, user, id, 'write');
      const input = parse(savePlanSchema, req.body);
      if (input.revision !== row.project.revision) {
        throw new AppError(409, 'plan_conflict', 'Projekt wurde zwischenzeitlich geändert', {
          revision: row.project.revision,
        });
      }
      const stats = planStats(input.plan);
      const updatedAt = Date.now();
      const revision = row.project.revision + 1;
      const res = db
        .update(projects)
        .set({
          plan: input.plan,
          revision,
          ...stats,
          updatedAt,
          updatedByUserId: user.id,
        })
        .where(eq(projects.id, id))
        .run();
      if (res.changes !== 1) throw new AppError(409, 'plan_conflict');
      cachePlanJson(id, revision, updatedAt, input.plan);
      return { revision, ...stats, updatedAt };
    },
  );

  /**
   * Speichert nur die geänderten Bestandteile des Plans (bei großen Projekten wenige KB statt
   * mehrerer MB). Der Server ergänzt den Rest aus dem gespeicherten Stand derselben Revision.
   */
  app.patch(
    '/api/projects/:id/plan',
    { bodyLimit: 16 * 1024 * 1024 },
    async (req): Promise<PlanSaved> => {
      const user = currentUser(req);
      const { id } = parse(idParams, req.params);
      const { project: p } = loadProjectMeta(db, user, id, 'write');
      const input = parse(savePlanPartsSchema, req.body);
      if (input.revision !== p.revision) {
        throw new AppError(409, 'plan_conflict', 'Projekt wurde zwischenzeitlich geändert', {
          revision: p.revision,
        });
      }
      const merged: Record<string, unknown> = { ...currentPlan(db, p), ...input.parts };
      for (const [key, d] of Object.entries(input.diffs)) {
        try {
          merged[key] = applyPartDiff(merged[key], d);
        } catch {
          throw badRequest('invalid_diff');
        }
      }
      const plan = parse(planSchema, merged);
      const stats = planStats(plan);
      const updatedAt = Date.now();
      const revision = p.revision + 1;
      const res = db
        .update(projects)
        .set({ plan, revision, ...stats, updatedAt, updatedByUserId: user.id })
        .where(and(eq(projects.id, id), eq(projects.revision, p.revision)))
        .run();
      if (res.changes !== 1) throw new AppError(409, 'plan_conflict');
      cachePlanJson(id, revision, updatedAt, plan);
      return { revision, ...stats, updatedAt };
    },
  );

  /**
   * Lebenszeichen einer geöffneten Projektseite (etwa alle 20 s). Liefert, wer das Projekt
   * sonst noch geöffnet hat, und den aktuellen Stand, damit fremde Änderungen auffallen.
   */
  app.post('/api/projects/:id/presence', async (req): Promise<PresenceResponse> => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { project: p, access } = loadProjectMeta(db, user, id);
    const { tabId } = parse(presenceSchema, req.body);
    const others = ctx.presence.touch(id, {
      tabId,
      userId: user.id,
      name: user.name,
      editing: access !== 'read',
    });
    const by = p.updatedByUserId
      ? db.select({ name: users.name }).from(users).where(eq(users.id, p.updatedByUserId)).get()
      : undefined;
    return {
      others: others.map((e) => ({
        name: e.name,
        self: e.userId === user.id,
        editing: e.editing,
        since: e.since,
      })),
      revision: p.revision,
      updatedAt: p.updatedAt,
      updatedByName: by?.name ?? null,
    };
  });

  app.delete('/api/projects/:id/presence', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { tabId } = parse(presenceSchema, req.query);
    ctx.presence.leave(id, tabId, user.id);
    return reply.code(204).send();
  });

  /** Gruppenadressen als CSV für den Import in die ETS */
  app.get('/api/projects/:id/export/ets.csv', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const q = parse(exportQuery, req.query);
    const { row } = loadProject(db, user, id);
    const { csv, count } = buildEtsCsv(planSchema.parse(row.project.plan), {
      format: q.format,
      delimiter: q.delimiter,
      reserves: q.reserves === '1',
    });
    log(user, 'project.exported_csv', id, req.ip, { format: q.format, count });
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${csvFileName(row.project.name)}"`)
      .header('Cache-Control', 'no-store')
      .send(csv);
  });

  /** Funktionsvorlagen der Projekt-Richtlinie (Zugriff über das Projekt) */
  app.get('/api/projects/:id/functions', async (req): Promise<ProjectFunctions> => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { project } = loadProjectMeta(db, user, id);
    const gid = project.guidelineId;
    const g = gid ? db.select().from(guidelines).where(eq(guidelines.id, gid)).get() : undefined;
    if (!g) return { guideline: null, functions: [], roomTemplates: [], guidelineEditable: false };
    const fns = db
      .select()
      .from(functionTemplates)
      .where(eq(functionTemplates.guidelineId, g.id))
      .orderBy(asc(functionTemplates.sortOrder))
      .all()
      .map(rowToFunctionView);
    return {
      guideline: {
        id: g.id,
        name: g.name,
        addressScheme: g.addressScheme,
        scope: g.ownerCompanyId ? 'company' : 'personal',
        addressRanges: g.addressRanges ?? [],
      },
      functions: fns,
      roomTemplates: cleanRoomTemplates(
        g.roomTemplates,
        fns.map((f) => f.name),
      ),
      guidelineEditable: canEdit(user, g),
    };
  });
}
