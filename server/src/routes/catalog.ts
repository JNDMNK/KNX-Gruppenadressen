import type { FastifyInstance } from 'fastify';
import { asc, count, eq, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  buildCatalogCsv,
  catalogImportSchema,
  catalogItemDataSchema,
  catalogKey,
  createCatalogItemSchema,
  idSchema,
  MAX_CATALOG_ITEMS,
  parseCatalogCsv,
  type CatalogImportResult,
  type CatalogItemData,
  type CatalogItemView,
  type CatalogOverview,
  type SessionUser,
} from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { deviceCatalog, type DeviceCatalogRow } from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { ownerForScope, type Owner } from '../services/templates.js';

const idParams = z.object({ id: idSchema });

const toCents = (v: number | null) => (v === null ? null : Math.round(v * 100));
const fromCents = (v: number | null) => (v === null ? null : v / 100);

function rowValues(d: CatalogItemData) {
  return {
    manufacturer: d.manufacturer,
    name: d.name,
    article: d.article,
    type: d.type,
    channels: d.channels,
    teTenths: d.te === null ? null : Math.round(d.te * 10),
    priceBuyCents: toCents(d.priceBuy),
    priceListCents: toCents(d.priceList),
    description: d.description,
  };
}

function toData(r: DeviceCatalogRow): CatalogItemData {
  return {
    manufacturer: r.manufacturer,
    name: r.name,
    article: r.article,
    type: r.type,
    channels: r.channels,
    te: r.teTenths === null ? null : r.teTenths / 10,
    priceBuy: fromCents(r.priceBuyCents),
    priceList: fromCents(r.priceListCents),
    description: r.description,
  };
}

const canEditRow = (user: SessionUser, r: DeviceCatalogRow) =>
  r.ownerUserId === user.id ||
  (r.ownerCompanyId !== null &&
    r.ownerCompanyId === user.companyId &&
    user.companyRole === 'admin');

const canSeeRow = (user: SessionUser, r: DeviceCatalogRow) =>
  r.ownerUserId === user.id || (r.ownerCompanyId !== null && r.ownerCompanyId === user.companyId);

function toView(user: SessionUser, r: DeviceCatalogRow): CatalogItemView {
  return {
    id: r.id,
    scope: r.ownerCompanyId ? 'company' : 'personal',
    editable: canEditRow(user, r),
    updatedAt: r.updatedAt,
    ...toData(r),
  };
}

function visibleRows(db: Db, user: SessionUser): DeviceCatalogRow[] {
  const where = user.companyId
    ? or(eq(deviceCatalog.ownerUserId, user.id), eq(deviceCatalog.ownerCompanyId, user.companyId))
    : eq(deviceCatalog.ownerUserId, user.id);
  return db
    .select()
    .from(deviceCatalog)
    .where(where)
    .orderBy(asc(deviceCatalog.manufacturer), asc(deviceCatalog.name))
    .all();
}

function ownerRows(db: Db, owner: Owner): DeviceCatalogRow[] {
  return db
    .select()
    .from(deviceCatalog)
    .where(
      owner.companyId
        ? eq(deviceCatalog.ownerCompanyId, owner.companyId)
        : eq(deviceCatalog.ownerUserId, owner.userId!),
    )
    .all();
}

function countFor(db: Db, owner: Owner): number {
  return db
    .select({ n: count() })
    .from(deviceCatalog)
    .where(
      owner.companyId
        ? eq(deviceCatalog.ownerCompanyId, owner.companyId)
        : eq(deviceCatalog.ownerUserId, owner.userId!),
    )
    .get()!.n;
}

/** Aktoren-Katalog: persönliche und Firmen-Einträge */
export default async function catalogRoutes(app: FastifyInstance) {
  const { db, audit } = app.ctx;
  app.addHook('preHandler', requireAuth);

  const log = (user: SessionUser, action: string, ip: string, details: Record<string, unknown>) =>
    audit.log({
      action,
      actorUserId: user.id,
      actorEmail: user.email,
      companyId: user.companyId,
      targetType: 'catalog',
      targetId: null,
      ip,
      details,
    });

  function load(user: SessionUser, id: string, write: boolean): DeviceCatalogRow {
    const r = db.select().from(deviceCatalog).where(eq(deviceCatalog.id, id)).get();
    if (!r || !canSeeRow(user, r)) throw notFound();
    if (write && !canEditRow(user, r)) throw forbidden('catalog_read_only');
    return r;
  }

  app.get('/api/catalog', async (req): Promise<CatalogOverview> => {
    const user = currentUser(req);
    return {
      items: visibleRows(db, user).map((r) => toView(user, r)),
      canEditCompany: Boolean(user.companyId && user.companyRole === 'admin'),
    };
  });

  app.post('/api/catalog', async (req, reply) => {
    const user = currentUser(req);
    const { scope, ...data } = parse(createCatalogItemSchema, req.body);
    const owner = ownerForScope(user, scope);
    if (countFor(db, owner) >= MAX_CATALOG_ITEMS) {
      throw badRequest('catalog_limit', { max: MAX_CATALOG_ITEMS });
    }
    const id = randomUUID();
    db.insert(deviceCatalog)
      .values({
        id,
        ownerUserId: owner.userId,
        ownerCompanyId: owner.companyId,
        ...rowValues(data),
      })
      .run();
    return reply.code(201).send(toView(user, load(user, id, false)));
  });

  app.put('/api/catalog/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const data = parse(catalogItemDataSchema, req.body);
    load(user, id, true);
    db.update(deviceCatalog)
      .set({ ...rowValues(data), updatedAt: Date.now() })
      .where(eq(deviceCatalog.id, id))
      .run();
    return toView(user, load(user, id, false));
  });

  app.delete('/api/catalog/:id', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    load(user, id, true);
    db.delete(deviceCatalog).where(eq(deviceCatalog.id, id)).run();
    return { ok: true };
  });

  /** CSV-Import; mit dryRun nur prüfen und zählen */
  app.post('/api/catalog/import', async (req): Promise<CatalogImportResult> => {
    const user = currentUser(req);
    const input = parse(catalogImportSchema, req.body);
    const owner = ownerForScope(user, input.scope);
    const { items, errors } = parseCatalogCsv(input.csv);
    const existing = new Map(ownerRows(db, owner).map((r) => [catalogKey(toData(r)), r]));
    const result: CatalogImportResult = { created: 0, updated: 0, skipped: 0, errors };
    let total = existing.size;
    const seen = new Set<string>();
    const ops: (() => void)[] = [];
    const nowMs = Date.now();
    for (const { line, data } of items) {
      const key = catalogKey(data);
      if (seen.has(key)) {
        result.errors.push({ line, message: 'duplicate_in_file' });
        continue;
      }
      seen.add(key);
      const hit = existing.get(key);
      if (hit) {
        if (input.mode === 'skip') {
          result.skipped++;
          continue;
        }
        result.updated++;
        ops.push(() =>
          db
            .update(deviceCatalog)
            .set({ ...rowValues(data), updatedAt: nowMs })
            .where(eq(deviceCatalog.id, hit.id))
            .run(),
        );
      } else {
        if (total >= MAX_CATALOG_ITEMS) {
          result.errors.push({ line, message: 'catalog_limit' });
          continue;
        }
        total++;
        result.created++;
        ops.push(() =>
          db
            .insert(deviceCatalog)
            .values({
              id: randomUUID(),
              ownerUserId: owner.userId,
              ownerCompanyId: owner.companyId,
              ...rowValues(data),
            })
            .run(),
        );
      }
    }
    if (!input.dryRun && ops.length) {
      db.transaction(() => ops.forEach((op) => op()));
      log(user, 'catalog.imported', req.ip, {
        scope: input.scope,
        created: result.created,
        updated: result.updated,
      });
    }
    result.errors.sort((a, b) => a.line - b.line);
    return result;
  });

  app.get('/api/catalog/export.csv', async (req, reply) => {
    const user = currentUser(req);
    const q = parse(
      z.object({ scope: z.enum(['personal', 'company', 'all']).default('all') }),
      req.query,
    );
    const rows = visibleRows(db, user).filter(
      (r) =>
        q.scope === 'all' ||
        (q.scope === 'company' ? r.ownerCompanyId !== null : r.ownerUserId !== null),
    );
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="aktoren-katalog.csv"');
    return buildCatalogCsv(rows.map(toData));
  });
}
