import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { cleanRoomTemplates, normalizeReserves } from '@ga-planer/shared';
import { randomUUID } from 'node:crypto';
import type {
  FunctionTemplateData,
  FunctionTemplateView,
  GuidelineDetail,
  GuidelineExportData,
  GuidelineSummary,
  MainGroup,
  SessionUser,
  TemplateScope,
} from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import {
  companies,
  functionTemplates,
  guidelines,
  type FunctionTemplate,
  type Guideline,
} from '../db/schema.js';
import { forbidden, notFound } from '../lib/errors.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type DbOrTx = Db | Tx;

/** Eigentümer einer Richtlinie: Nutzer (persönlich) oder Firma. */
export type Owner = { userId: string; companyId: null } | { userId: null; companyId: string };

// ---------- Zugriff ----------

export function canSee(user: SessionUser, g: Guideline): boolean {
  return (
    g.ownerUserId === user.id || (g.ownerCompanyId !== null && g.ownerCompanyId === user.companyId)
  );
}

export function canEdit(user: SessionUser, g: Guideline): boolean {
  if (g.ownerUserId === user.id) return true;
  return (
    g.ownerCompanyId !== null && g.ownerCompanyId === user.companyId && user.companyRole === 'admin'
  );
}

/** Ermittelt den Eigentümer für einen Ziel-Bereich; Firmenvorlagen nur für Firmen-Admins. */
export function ownerForScope(user: SessionUser, scope: TemplateScope): Owner {
  if (scope === 'company') {
    if (!user.companyId || user.companyRole !== 'admin') throw forbidden('company_admin_required');
    return { userId: null, companyId: user.companyId };
  }
  return { userId: user.id, companyId: null };
}

/** Lädt eine Richtlinie, die der Nutzer sehen darf – sonst 404 (keine Auskunft über fremde Daten). */
export function loadGuidelineForRead(db: Db, user: SessionUser, id: string): Guideline {
  const g = db.select().from(guidelines).where(eq(guidelines.id, id)).get();
  if (!g || !canSee(user, g)) throw notFound();
  return g;
}

/** Wie loadGuidelineForRead, zusätzlich 403, wenn nur Lesezugriff besteht. */
export function loadGuidelineForWrite(db: Db, user: SessionUser, id: string): Guideline {
  const g = loadGuidelineForRead(db, user, id);
  if (!canEdit(user, g)) throw forbidden('template_read_only');
  return g;
}

export function loadFunctionForRead(
  db: Db,
  user: SessionUser,
  id: string,
): { fn: FunctionTemplate; guideline: Guideline } {
  const fn = db.select().from(functionTemplates).where(eq(functionTemplates.id, id)).get();
  if (!fn) throw notFound();
  return { fn, guideline: loadGuidelineForRead(db, user, fn.guidelineId) };
}

export function loadFunctionForWrite(db: Db, user: SessionUser, id: string) {
  const r = loadFunctionForRead(db, user, id);
  if (!canEdit(user, r.guideline)) throw forbidden('template_read_only');
  return r;
}

export function companyOnlyTemplates(db: Db, user: SessionUser): boolean {
  if (!user.companyId) return false;
  return Boolean(
    db
      .select({ v: companies.onlyCompanyTemplates })
      .from(companies)
      .where(eq(companies.id, user.companyId))
      .get()?.v,
  );
}

// ---------- Abbildung ----------

export function rowToFunctionData(r: FunctionTemplate): FunctionTemplateData {
  // Reserven im Altformat werden als Reserve-Zeilen der Objektliste ausgeliefert
  return normalizeReserves({
    name: r.name,
    abbreviation: r.abbreviation,
    color: r.color,
    icon: r.icon as FunctionTemplateData['icon'],
    mainGroup: r.mainGroup,
    middleGroupMode: r.middleGroupMode,
    middleGroup: r.middleGroup,
    middleGroupName: r.middleGroupName,
    objects: r.objects,
    reservePerInstance: r.reservePerInstance,
    reserveAtEnd: r.reserveAtEnd,
    reserveNames: r.reserveNames ?? [],
    reserveEndNames: r.reserveEndNames ?? [],
    namePattern: r.namePattern,
  });
}

export function rowToFunctionView(r: FunctionTemplate): FunctionTemplateView {
  return {
    ...rowToFunctionData(r),
    id: r.id,
    guidelineId: r.guidelineId,
    sortOrder: r.sortOrder,
    updatedAt: r.updatedAt,
  };
}

function functionsOf(db: DbOrTx, guidelineId: string): FunctionTemplate[] {
  return db
    .select()
    .from(functionTemplates)
    .where(eq(functionTemplates.guidelineId, guidelineId))
    .orderBy(asc(functionTemplates.sortOrder), asc(functionTemplates.createdAt))
    .all();
}

function companyName(db: Db, id: string | null): string | null {
  if (!id) return null;
  return (
    db.select({ name: companies.name }).from(companies).where(eq(companies.id, id)).get()?.name ??
    null
  );
}

export function toSummary(
  db: Db,
  user: SessionUser,
  g: Guideline,
  onlyCompany: boolean,
  functionCount?: number,
): GuidelineSummary {
  const scope: TemplateScope = g.ownerCompanyId ? 'company' : 'personal';
  return {
    id: g.id,
    name: g.name,
    description: g.description,
    addressScheme: g.addressScheme,
    scope,
    companyName: companyName(db, g.ownerCompanyId),
    editable: canEdit(user, g),
    usable: scope === 'company' || !onlyCompany,
    functionCount: functionCount ?? functionsOf(db, g.id).length,
    updatedAt: g.updatedAt,
  };
}

export function toDetail(db: Db, user: SessionUser, g: Guideline): GuidelineDetail {
  const fns = functionsOf(db, g.id);
  return {
    ...toSummary(db, user, g, companyOnlyTemplates(db, user), fns.length),
    mainGroups: g.mainGroups,
    addressRanges: g.addressRanges ?? [],
    functions: fns.map(rowToFunctionView),
    roomTemplates: cleanRoomTemplates(
      g.roomTemplates,
      fns.map((f) => f.name),
    ),
  };
}

/** Alle sichtbaren Richtlinien: Firmenvorlagen zuerst, dann persönliche, jeweils nach Name. */
export function listVisibleGuidelines(db: Db, user: SessionUser): GuidelineSummary[] {
  const own = db.select().from(guidelines).where(eq(guidelines.ownerUserId, user.id)).all();
  const company = user.companyId
    ? db.select().from(guidelines).where(eq(guidelines.ownerCompanyId, user.companyId)).all()
    : [];
  const all = [...company, ...own];
  const counts = new Map<string, number>();
  if (all.length) {
    for (const f of db
      .select({ g: functionTemplates.guidelineId })
      .from(functionTemplates)
      .where(
        inArray(
          functionTemplates.guidelineId,
          all.map((g) => g.id),
        ),
      )
      .all()) {
      counts.set(f.g, (counts.get(f.g) ?? 0) + 1);
    }
  }
  const onlyCompany = companyOnlyTemplates(db, user);
  const byName = (a: Guideline, b: Guideline) => a.name.localeCompare(b.name, 'de');
  return [...company.sort(byName), ...own.sort(byName)].map((g) =>
    toSummary(db, user, g, onlyCompany, counts.get(g.id) ?? 0),
  );
}

export function exportData(db: Db, g: Guideline): GuidelineExportData {
  const data = {
    name: g.name,
    description: g.description,
    addressScheme: g.addressScheme,
    mainGroups: g.mainGroups,
    addressRanges: g.addressRanges ?? [],
    functions: functionsOf(db, g.id).map(rowToFunctionData),
  };
  // Nur Raumvorlagen mit vorhandenen Funktionen exportieren
  return {
    ...data,
    roomTemplates: cleanRoomTemplates(
      g.roomTemplates,
      data.functions.map((f) => f.name),
    ),
  };
}

// ---------- Schreiben ----------

/** Fehlende Hauptgruppen der Funktionen werden mit Standardnamen ergänzt. */
export function ensureMainGroups(
  mainGroups: MainGroup[],
  fns: { mainGroup: number }[],
): MainGroup[] {
  const result = [...mainGroups];
  for (const f of fns) {
    if (!result.some((g) => g.number === f.mainGroup))
      result.push({ number: f.mainGroup, name: `Hauptgruppe ${f.mainGroup}` });
  }
  return result.sort((a, b) => a.number - b.number);
}

function ownerWhere(owner: Owner) {
  return owner.userId
    ? and(eq(guidelines.ownerUserId, owner.userId), isNull(guidelines.ownerCompanyId))
    : eq(guidelines.ownerCompanyId, owner.companyId!);
}

export function findGuidelineByName(db: DbOrTx, owner: Owner, name: string): Guideline | undefined {
  const lower = name.trim().toLowerCase();
  return db
    .select()
    .from(guidelines)
    .where(ownerWhere(owner))
    .all()
    .find((g) => g.name.trim().toLowerCase() === lower);
}

/** Liefert einen freien Namen: „Name“, „Name (Kopie)“, „Name (Kopie 2)“ … */
export function uniqueName(name: string, taken: string[], forceCopy = false): string {
  const set = new Set(taken.map((n) => n.trim().toLowerCase()));
  if (!forceCopy && !set.has(name.trim().toLowerCase())) return name;
  const base = name.replace(/ \(Kopie(?: \d+)?\)$/, '');
  for (let i = 1; i < 1000; i++) {
    const candidate = i === 1 ? `${base} (Kopie)` : `${base} (Kopie ${i})`;
    if (!set.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} (${randomUUID().slice(0, 8)})`;
}

export function guidelineNames(db: DbOrTx, owner: Owner): string[] {
  return db
    .select({ name: guidelines.name })
    .from(guidelines)
    .where(ownerWhere(owner))
    .all()
    .map((r) => r.name);
}

export function functionNames(db: DbOrTx, guidelineId: string): string[] {
  return db
    .select({ name: functionTemplates.name })
    .from(functionTemplates)
    .where(eq(functionTemplates.guidelineId, guidelineId))
    .all()
    .map((r) => r.name);
}

function fnValues(guidelineId: string, f: FunctionTemplateData, sortOrder: number) {
  const nowMs = Date.now();
  return {
    id: randomUUID(),
    guidelineId,
    sortOrder,
    ...normalizeReserves(f),
    createdAt: nowMs,
    updatedAt: nowMs,
  };
}

export function insertGuideline(
  tx: Tx,
  owner: Owner,
  data: GuidelineExportData,
  createdBy: string,
): string {
  const id = randomUUID();
  const nowMs = Date.now();
  tx.insert(guidelines)
    .values({
      id,
      ownerUserId: owner.userId,
      ownerCompanyId: owner.companyId,
      name: data.name,
      description: data.description,
      addressScheme: data.addressScheme,
      mainGroups: ensureMainGroups(data.mainGroups, data.functions),
      roomTemplates: data.roomTemplates ?? [],
      addressRanges: data.addressRanges ?? [],
      createdByUserId: createdBy,
      createdAt: nowMs,
      updatedAt: nowMs,
    })
    .run();
  data.functions.forEach((f, i) =>
    tx
      .insert(functionTemplates)
      .values(fnValues(id, f, i))
      .run(),
  );
  return id;
}

/** Ersetzt den Inhalt einer bestehenden Richtlinie (Import mit „überschreiben“). */
export function replaceGuidelineContent(tx: Tx, g: Guideline, data: GuidelineExportData): void {
  tx.update(guidelines)
    .set({
      description: data.description,
      addressScheme: data.addressScheme,
      mainGroups: ensureMainGroups(data.mainGroups, data.functions),
      roomTemplates: data.roomTemplates ?? [],
      addressRanges: data.addressRanges ?? [],
      updatedAt: Date.now(),
    })
    .where(eq(guidelines.id, g.id))
    .run();
  tx.delete(functionTemplates).where(eq(functionTemplates.guidelineId, g.id)).run();
  data.functions.forEach((f, i) =>
    tx
      .insert(functionTemplates)
      .values(fnValues(g.id, f, i))
      .run(),
  );
}

export function insertFunction(tx: Tx, g: Guideline, f: FunctionTemplateData): string {
  const existing = functionsOf(tx, g.id);
  const values = fnValues(
    g.id,
    f,
    existing.reduce((m, x) => Math.max(m, x.sortOrder + 1), 0),
  );
  tx.insert(functionTemplates).values(values).run();
  touchGuideline(tx, g, [f]);
  return values.id;
}

export function updateFunction(tx: Tx, g: Guideline, fnId: string, f: FunctionTemplateData): void {
  tx.update(functionTemplates)
    .set({ ...normalizeReserves(f), updatedAt: Date.now() })
    .where(eq(functionTemplates.id, fnId))
    .run();
  touchGuideline(tx, g, [f]);
}

/** Aktualisiert Zeitstempel und ergänzt fehlende Hauptgruppen. */
export function touchGuideline(tx: DbOrTx, g: Guideline, fns: { mainGroup: number }[] = []): void {
  const current = tx
    .select({ mainGroups: guidelines.mainGroups })
    .from(guidelines)
    .where(eq(guidelines.id, g.id))
    .get();
  tx.update(guidelines)
    .set({
      mainGroups: ensureMainGroups(current?.mainGroups ?? g.mainGroups, fns),
      updatedAt: Date.now(),
    })
    .where(eq(guidelines.id, g.id))
    .run();
}

export function findFunctionByName(
  db: DbOrTx,
  guidelineId: string,
  name: string,
): FunctionTemplate | undefined {
  const lower = name.trim().toLowerCase();
  return functionsOf(db, guidelineId).find((f) => f.name.trim().toLowerCase() === lower);
}

export function reorderFunctions(tx: Tx, g: Guideline, ids: string[]): boolean {
  const current = functionsOf(tx, g.id).map((f) => f.id);
  if (
    current.length !== ids.length ||
    new Set(ids).size !== ids.length ||
    !ids.every((id) => current.includes(id))
  ) {
    return false;
  }
  ids.forEach((id, i) =>
    tx.update(functionTemplates).set({ sortOrder: i }).where(eq(functionTemplates.id, id)).run(),
  );
  touchGuideline(tx, g);
  return true;
}
