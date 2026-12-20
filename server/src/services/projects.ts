import { and, desc, eq, getTableColumns, isNull, ne, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  generatePlan,
  planSchema,
  type Plan,
  type PlanInput,
  type ProjectAccess,
  type ProjectDetail,
  type ProjectSummary,
  type SessionUser,
} from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { guidelines, projects, users, type Guideline, type Project } from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

type Row = {
  project: Project;
  ownerName: string;
  ownerCompanyId: string | null;
  guidelineName: string | null;
};

/** Alle Spalten außer dem Plan (bei großen Projekten mehrere MB JSON) */
const { plan: _plan, ...projectMetaColumns } = getTableColumns(projects);

function baseQuery(db: Db) {
  return db
    .select({
      project: projects,
      ownerName: users.name,
      ownerCompanyId: users.companyId,
      guidelineName: guidelines.name,
    })
    .from(projects)
    .innerJoin(users, eq(users.id, projects.ownerUserId))
    .leftJoin(guidelines, eq(guidelines.id, projects.guidelineId));
}

/**
 * Zugriff auf ein Projekt: Eigentümer immer; Mitglieder derselben Firma wie der Eigentümer
 * nur bei Freigabe. Alle anderen (auch Server-Admins) erhalten keinen Zugriff.
 */
/** Projektzeile ohne Plan */
type MetaRow = Omit<Row, 'project'> & { project: Omit<Project, 'plan'> };

export function accessFor(user: SessionUser, row: MetaRow): ProjectAccess | null {
  if (row.project.ownerUserId === user.id) return 'owner';
  if (!user.companyId || row.ownerCompanyId !== user.companyId) return null;
  if (row.project.sharing === 'company_write') return 'write';
  if (row.project.sharing === 'company_read') return 'read';
  return null;
}

function toSummary(user: SessionUser, row: MetaRow, access: ProjectAccess): ProjectSummary {
  const p = row.project;
  return {
    id: p.id,
    name: p.name,
    customer: p.customer,
    sharing: p.sharing,
    archived: p.archived,
    access,
    ownerName: row.ownerName,
    guidelineId: p.guidelineId,
    guidelineName: row.guidelineName,
    addressCount: p.addressCount,
    conflictCount: p.conflictCount ?? 0,
    updatedAt: p.updatedAt,
    createdAt: p.createdAt,
  };
}

/**
 * Geprüfte Pläne der zuletzt geöffneten Projekte. Die Schema-Prüfung (mit Defaults für
 * ältere Stände) dauert bei 20.000 Adressen spürbar; jede Änderung am Plan setzt
 * updatedAt neu, Speichern zusätzlich die Revision.
 */
const PLAN_CACHE_SIZE = 2;
const planCache = new Map<string, Plan>();
function rememberParsedPlan(id: string, key: string, plan: Plan): void {
  for (const k of planCache.keys()) if (k.startsWith(`${id}:`)) planCache.delete(k);
  planCache.set(key, plan);
  while (planCache.size > PLAN_CACHE_SIZE) planCache.delete(planCache.keys().next().value!);
}
function cachedPlan(key: string): Plan | undefined {
  const hit = planCache.get(key);
  if (hit) {
    planCache.delete(key);
    planCache.set(key, hit);
  }
  return hit;
}
function parsedPlan(p: Row['project']): Plan {
  const key = `${p.id}:${p.revision}:${p.updatedAt}`;
  const hit = cachedPlan(key);
  if (hit) return hit;
  const plan = planSchema.parse(p.plan);
  rememberParsedPlan(p.id, key, plan);
  return plan;
}

/**
 * Geprüfter Plan eines Projekts zum Stand `p` (aus dem Zwischenspeicher, sonst aus der
 * Datenbank). Nicht verändern: das Objekt wird geteilt.
 */
export function currentPlan(db: Db, p: { id: string; revision: number; updatedAt: number }): Plan {
  const key = `${p.id}:${p.revision}:${p.updatedAt}`;
  const hit = cachedPlan(key);
  if (hit) return hit;
  const raw = db.select({ plan: projects.plan }).from(projects).where(eq(projects.id, p.id)).get();
  if (!raw) throw notFound();
  const plan = planSchema.parse(raw.plan);
  rememberParsedPlan(p.id, key, plan);
  return plan;
}

export function toDetail(user: SessionUser, row: Row, access: ProjectAccess): ProjectDetail {
  return {
    ...toSummary(user, row, access),
    notes: row.project.notes,
    plan: parsedPlan(row.project),
    revision: row.project.revision,
    canShare: access === 'owner' && Boolean(user.companyId),
  };
}

export function listProjects(db: Db, user: SessionUser, archived: boolean): ProjectSummary[] {
  const visible = user.companyId
    ? or(
        eq(projects.ownerUserId, user.id),
        and(eq(users.companyId, user.companyId), ne(projects.sharing, 'private')),
      )
    : eq(projects.ownerUserId, user.id);
  const rows = baseQuery(db)
    .where(and(visible, eq(projects.archived, archived)))
    .orderBy(desc(projects.updatedAt))
    .all();
  return rows.flatMap((r) => {
    const access = accessFor(user, r);
    return access ? [toSummary(user, r, access)] : [];
  });
}

/** Lädt ein Projekt mit Zugriffsprüfung – ohne Zugriff 404 (keine Auskunft über fremde Projekte). */
export type ProjectMeta = Omit<Project, 'plan'>;

/**
 * Wie loadProject, aber ohne den Plan zu lesen: für Rechteprüfungen und Angaben wie die
 * Richtlinie (Presence-Ping alle 20 s, Funktionsliste, Versionen, Kunden-Links).
 */
export function loadProjectMeta(
  db: Db,
  user: SessionUser,
  id: string,
  need: 'read' | 'write' | 'owner' = 'read',
): { project: ProjectMeta; row: MetaRow; access: ProjectAccess } {
  const row = db
    .select({
      project: projectMetaColumns,
      ownerName: users.name,
      ownerCompanyId: users.companyId,
      guidelineName: guidelines.name,
    })
    .from(projects)
    .innerJoin(users, eq(users.id, projects.ownerUserId))
    .leftJoin(guidelines, eq(guidelines.id, projects.guidelineId))
    .where(eq(projects.id, id))
    .get();
  const access = row ? accessFor(user, row) : null;
  if (!row || !access) throw notFound();
  if (need === 'write' && access === 'read') throw forbidden('project_read_only');
  if (need === 'owner' && access !== 'owner') throw forbidden('project_owner_only');
  return { project: row.project, row, access };
}

/**
 * Fertiges JSON der geprüften Pläne zuletzt geöffneter Projekte. Ein erneutes Öffnen
 * liest dann nur die Projektdaten ohne Plan; bei 20.000 Adressen (~4 MB) spart das
 * Lesen, Prüfen und Serialisieren.
 */
const PLAN_JSON_CACHE_SIZE = 8;
const planJsonCache = new Map<string, string>();

function rememberPlanJson(id: string, key: string, planJson: string): void {
  for (const k of planJsonCache.keys()) if (k.startsWith(`${id}:`)) planJsonCache.delete(k);
  planJsonCache.set(key, planJson);
  while (planJsonCache.size > PLAN_JSON_CACHE_SIZE)
    planJsonCache.delete(planJsonCache.keys().next().value!);
}

/** Nach dem Speichern: der geprüfte Plan ist bekannt, das nächste Öffnen braucht ihn */
export function cachePlanJson(id: string, revision: number, updatedAt: number, plan: Plan): void {
  const key = `${id}:${revision}:${updatedAt}`;
  rememberPlanJson(id, key, JSON.stringify(plan));
  rememberParsedPlan(id, key, plan);
}

/** Projekt mit Plan als JSON-Text (für GET /api/projects/:id) */
export function projectDetailJson(db: Db, user: SessionUser, id: string): string {
  const { row, access } = loadProjectMeta(db, user, id);
  const p = row.project;
  const key = `${p.id}:${p.revision}:${p.updatedAt}`;
  let planJson = planJsonCache.get(key);
  if (!planJson) {
    const raw = db.select({ plan: projects.plan }).from(projects).where(eq(projects.id, id)).get();
    if (!raw) throw notFound();
    planJson = JSON.stringify(planSchema.parse(raw.plan));
  }
  rememberPlanJson(p.id, key, planJson);
  const rest: Omit<ProjectDetail, 'plan'> = {
    ...toSummary(user, row, access),
    notes: p.notes,
    revision: p.revision,
    canShare: access === 'owner' && Boolean(user.companyId),
  };
  const head = JSON.stringify(rest);
  return `${head.slice(0, -1)},"plan":${planJson}}`;
}

export function loadProject(
  db: Db,
  user: SessionUser,
  id: string,
  need: 'read' | 'write' | 'owner' = 'read',
): { row: Row; access: ProjectAccess } {
  const row = baseQuery(db).where(eq(projects.id, id)).get();
  const access = row ? accessFor(user, row) : null;
  if (!row || !access) throw notFound();
  if (need === 'write' && access === 'read') throw forbidden('project_read_only');
  if (need === 'owner' && access !== 'owner') throw forbidden('project_owner_only');
  return { row, access };
}

export function emptyPlan(g: Guideline | null): Plan {
  return planSchema.parse({
    addressScheme: g?.addressScheme ?? 'three_level',
    mainGroups: g?.mainGroups ?? [],
    addressRanges: g?.addressRanges ?? [],
  });
}

export function addressCount(plan: Plan): number {
  return generatePlan(plan).addresses.length;
}

/** Kennzahlen, die beim Speichern mitgeschrieben werden */
export function planStats(plan: Plan): { addressCount: number; conflictCount: number } {
  const r = generatePlan(plan);
  return { addressCount: r.addresses.length, conflictCount: r.conflicts.length };
}

/** Rechnet fehlende Konfliktzahlen nach (Projekte aus älteren Versionen). */
export function backfillProjectStats(db: Db): number {
  const rows = db
    .select({ id: projects.id, plan: projects.plan })
    .from(projects)
    .where(isNull(projects.conflictCount))
    .all();
  for (const r of rows) {
    let stats = { addressCount: 0, conflictCount: 0 };
    try {
      stats = planStats(planSchema.parse(r.plan));
    } catch {
      /* fehlerhafter Plan: Kennzahlen bleiben 0 */
    }
    db.update(projects).set(stats).where(eq(projects.id, r.id)).run();
  }
  return rows.length;
}

export function insertProject(
  db: Db,
  ownerUserId: string,
  data: {
    name: string;
    customer: string;
    notes: string;
    guidelineId: string | null;
    plan: PlanInput;
  },
): string {
  const id = randomUUID();
  const plan = planSchema.parse(data.plan);
  db.insert(projects)
    .values({
      id,
      ownerUserId,
      guidelineId: data.guidelineId,
      name: data.name,
      customer: data.customer,
      notes: data.notes,
      plan,
      ...planStats(plan),
      updatedByUserId: ownerUserId,
    })
    .run();
  return id;
}

export function projectNames(db: Db, ownerUserId: string): string[] {
  return db
    .select({ name: projects.name })
    .from(projects)
    .where(eq(projects.ownerUserId, ownerUserId))
    .all()
    .map((r) => r.name);
}
