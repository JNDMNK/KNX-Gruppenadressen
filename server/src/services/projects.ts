import { and, desc, eq, isNull, ne, or } from 'drizzle-orm';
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
export function accessFor(user: SessionUser, row: Row): ProjectAccess | null {
  if (row.project.ownerUserId === user.id) return 'owner';
  if (!user.companyId || row.ownerCompanyId !== user.companyId) return null;
  if (row.project.sharing === 'company_write') return 'write';
  if (row.project.sharing === 'company_read') return 'read';
  return null;
}

function toSummary(user: SessionUser, row: Row, access: ProjectAccess): ProjectSummary {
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

export function toDetail(user: SessionUser, row: Row, access: ProjectAccess): ProjectDetail {
  return {
    ...toSummary(user, row, access),
    notes: row.project.notes,
    plan: planSchema.parse(row.project.plan),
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
