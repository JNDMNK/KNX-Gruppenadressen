import type { FastifyInstance } from 'fastify';
import { and, asc, count, eq, isNull, or } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  buildCatalogCsv,
  catalogImportSchema,
  catalogItemDataSchema,
  catalogCopySchema,
  catalogDefaultSourceSchema,
  catalogKey,
  catalogPricesSchema,
  createCatalogItemSchema,
  idSchema,
  knxprodImportSchema,
  MAX_CATALOG_ITEMS,
  MAX_KNXPROD_BYTES,
  parseCatalogCsv,
  profileInfo,
  type DeviceProfile,
  type KnxprodImportResult,
  type KnxprodResult,
  type CatalogImportResult,
  type CatalogItemData,
  hasModule,
  type CatalogItemView,
  type CatalogScope,
  type CatalogOverview,
  type SessionUser,
} from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import {
  catalogFavorites,
  catalogPrices,
  companies,
  deviceCatalog,
  type CatalogPriceRow,
  type DeviceCatalogRow,
} from '../db/schema.js';
import { badRequest, forbidden, notFound } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { currentUser, requireAuth } from '../plugins/auth.js';
import { KnxprodError, parseKnxprod } from '../services/knxprod.js';
import { ownerForScope, type Owner } from '../services/templates.js';

const idParams = z.object({ id: idSchema });

const tenths = (v: number | null) => (v === null ? null : Math.round(v * 10));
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
    busMaTenths: tenths(d.busMa),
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
    busMa: r.busMaTenths === null ? null : r.busMaTenths / 10,
    priceBuy: fromCents(r.priceBuyCents),
    priceList: fromCents(r.priceListCents),
    description: r.description,
  };
}

const isGlobal = (r: DeviceCatalogRow) => r.ownerUserId === null && r.ownerCompanyId === null;
const seesGlobal = (user: SessionUser) => hasModule(user.license, 'catalogs');

/** Persönlich, Firma oder vorgefertigt (beide Besitzer leer, nur Server-Admins) */
type CatalogOwner = Owner | { userId: null; companyId: null };

function catalogOwner(user: SessionUser, scope: CatalogScope): CatalogOwner {
  if (scope !== 'global') return ownerForScope(user, scope);
  if (user.role !== 'superadmin') throw forbidden('catalog_global_admin');
  return { userId: null, companyId: null };
}

const ownerWhere = (owner: CatalogOwner) =>
  owner.companyId
    ? eq(deviceCatalog.ownerCompanyId, owner.companyId)
    : owner.userId
      ? eq(deviceCatalog.ownerUserId, owner.userId)
      : and(isNull(deviceCatalog.ownerUserId), isNull(deviceCatalog.ownerCompanyId));

const canEditRow = (user: SessionUser, r: DeviceCatalogRow) =>
  (isGlobal(r) && user.role === 'superadmin') ||
  r.ownerUserId === user.id ||
  (r.ownerCompanyId !== null &&
    r.ownerCompanyId === user.companyId &&
    user.companyRole === 'admin');

const canSeeRow = (user: SessionUser, r: DeviceCatalogRow) =>
  (isGlobal(r) && seesGlobal(user)) ||
  r.ownerUserId === user.id ||
  (r.ownerCompanyId !== null && r.ownerCompanyId === user.companyId);

/** Favoriten des Nutzers und Firmenpreise (für vorgefertigte Artikel) */
interface ViewExtras {
  favorites: Set<string>;
  prices: Map<string, CatalogPriceRow>;
}

function viewExtras(db: Db, user: SessionUser, itemId?: string): ViewExtras {
  const favorites = new Set(
    db
      .select({ id: catalogFavorites.itemId })
      .from(catalogFavorites)
      .where(
        itemId
          ? and(eq(catalogFavorites.userId, user.id), eq(catalogFavorites.itemId, itemId))
          : eq(catalogFavorites.userId, user.id),
      )
      .all()
      .map((f) => f.id),
  );
  const prices = new Map<string, CatalogPriceRow>();
  if (user.companyId) {
    for (const p of db
      .select()
      .from(catalogPrices)
      .where(
        itemId
          ? and(eq(catalogPrices.companyId, user.companyId), eq(catalogPrices.itemId, itemId))
          : eq(catalogPrices.companyId, user.companyId),
      )
      .all())
      prices.set(p.itemId, p);
  }
  return { favorites, prices };
}

/** Katalogdaten mit den Firmenpreisen, sofern die Firma für den Artikel eigene hat */
function effectiveData(r: DeviceCatalogRow, extras: ViewExtras): CatalogItemData {
  const data = toData(r);
  const own = isGlobal(r) ? extras.prices.get(r.id) : undefined;
  return own
    ? { ...data, priceBuy: fromCents(own.priceBuyCents), priceList: fromCents(own.priceListCents) }
    : data;
}

function toView(user: SessionUser, r: DeviceCatalogRow, extras: ViewExtras): CatalogItemView {
  const base = toData(r);
  return {
    id: r.id,
    scope: isGlobal(r) ? 'global' : r.ownerCompanyId ? 'company' : 'personal',
    editable: canEditRow(user, r),
    updatedAt: r.updatedAt,
    ...effectiveData(r, extras),
    profileInfo: r.profile ? profileInfo(r.profile) : null,
    favorite: extras.favorites.has(r.id),
    ownPrices: isGlobal(r) && extras.prices.has(r.id),
    basePriceBuy: base.priceBuy,
    basePriceList: base.priceList,
  };
}

function visibleRows(db: Db, user: SessionUser): DeviceCatalogRow[] {
  const own = user.companyId
    ? or(eq(deviceCatalog.ownerUserId, user.id), eq(deviceCatalog.ownerCompanyId, user.companyId))
    : eq(deviceCatalog.ownerUserId, user.id);
  const where = seesGlobal(user)
    ? or(own, and(isNull(deviceCatalog.ownerUserId), isNull(deviceCatalog.ownerCompanyId)))
    : own;
  return db
    .select()
    .from(deviceCatalog)
    .where(where)
    .orderBy(asc(deviceCatalog.manufacturer), asc(deviceCatalog.name))
    .all();
}

function ownerRows(db: Db, owner: CatalogOwner): DeviceCatalogRow[] {
  return db.select().from(deviceCatalog).where(ownerWhere(owner)).all();
}

function countFor(db: Db, owner: CatalogOwner): number {
  return db.select({ n: count() }).from(deviceCatalog).where(ownerWhere(owner)).get()!.n;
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

  // KNX-Produktdatei (Rohdaten)
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: MAX_KNXPROD_BYTES },
    (_req, body, done) => done(null, body),
  );

  /** Einzelner Eintrag als Ansicht (mit Favorit und Firmenpreisen) */
  const view = (user: SessionUser, r: DeviceCatalogRow) =>
    toView(user, r, viewExtras(db, user, r.id));
  const isCompanyAdmin = (user: SessionUser) =>
    Boolean(user.companyId && user.companyRole === 'admin');

  app.get('/api/catalog', async (req): Promise<CatalogOverview> => {
    const user = currentUser(req);
    const extras = viewExtras(db, user);
    const company = user.companyId
      ? db
          .select({ source: companies.catalogDefaultSource })
          .from(companies)
          .where(eq(companies.id, user.companyId))
          .get()
      : undefined;
    return {
      items: visibleRows(db, user).map((r) => toView(user, r, extras)),
      canEditCompany: isCompanyAdmin(user),
      canEditGlobal: user.role === 'superadmin',
      defaultSource: company?.source ?? null,
    };
  });

  /** Quelle, die Mitglieder der Firma zuerst sehen (Firmen-Admin) */
  app.put('/api/catalog/default-source', async (req) => {
    const user = currentUser(req);
    if (!isCompanyAdmin(user)) throw forbidden('company_admin_required');
    const { source } = parse(catalogDefaultSourceSchema, req.body);
    db.update(companies)
      .set({ catalogDefaultSource: source, updatedAt: Date.now() })
      .where(eq(companies.id, user.companyId!))
      .run();
    log(user, 'catalog.default_source', req.ip, { source });
    return { defaultSource: source };
  });

  /** Favorit (Standardsortiment) setzen oder entfernen */
  app.put('/api/catalog/:id/favorite', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { favorite } = parse(z.object({ favorite: z.boolean() }), req.body);
    load(user, id, false);
    if (favorite) {
      db.insert(catalogFavorites)
        .values({ userId: user.id, itemId: id })
        .onConflictDoNothing()
        .run();
    } else {
      db.delete(catalogFavorites)
        .where(and(eq(catalogFavorites.userId, user.id), eq(catalogFavorites.itemId, id)))
        .run();
    }
    return { favorite };
  });

  /** Eigene Preise der Firma für einen vorgefertigten Artikel; beide leer = entfernen */
  app.put('/api/catalog/:id/prices', async (req) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    if (!isCompanyAdmin(user)) throw forbidden('company_admin_required');
    const r = load(user, id, false);
    if (!isGlobal(r)) throw badRequest('catalog_prices_global_only');
    const { priceBuy, priceList } = parse(catalogPricesSchema, req.body);
    const companyId = user.companyId!;
    const where = and(eq(catalogPrices.companyId, companyId), eq(catalogPrices.itemId, id));
    if (priceBuy === null && priceList === null) {
      db.delete(catalogPrices).where(where).run();
    } else {
      const values = {
        priceBuyCents: toCents(priceBuy),
        priceListCents: toCents(priceList),
        updatedAt: Date.now(),
      };
      db.insert(catalogPrices)
        .values({ companyId, itemId: id, ...values })
        .onConflictDoUpdate({
          target: [catalogPrices.companyId, catalogPrices.itemId],
          set: values,
        })
        .run();
    }
    log(user, 'catalog.prices_updated', req.ip, { name: r.name, priceBuy, priceList });
    return view(user, r);
  });

  /** Artikel (meist aus dem vorgefertigten Katalog) in den Firmen- oder eigenen Katalog kopieren */
  app.post('/api/catalog/:id/copy', async (req, reply) => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    const { scope } = parse(catalogCopySchema, req.body);
    const r = load(user, id, false);
    const owner = catalogOwner(user, scope);
    const key = catalogKey(r);
    if (ownerRows(db, owner).some((x) => catalogKey(x) === key)) {
      throw badRequest('catalog_copy_exists');
    }
    if (countFor(db, owner) >= MAX_CATALOG_ITEMS) {
      throw badRequest('catalog_limit', { max: MAX_CATALOG_ITEMS });
    }
    const newId = randomUUID();
    db.insert(deviceCatalog)
      .values({
        id: newId,
        ownerUserId: owner.userId,
        ownerCompanyId: owner.companyId,
        // mit den Preisen, die der Nutzer sieht (ggf. Firmenpreise)
        ...rowValues(effectiveData(r, viewExtras(db, user, r.id))),
        profile: r.profile ?? null,
      })
      .run();
    log(user, 'catalog.copied', req.ip, { name: r.name, scope });
    return reply.code(201).send(view(user, load(user, newId, false)));
  });

  app.post('/api/catalog', async (req, reply) => {
    const user = currentUser(req);
    const { scope, ...data } = parse(createCatalogItemSchema, req.body);
    const owner = catalogOwner(user, scope);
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
    return reply.code(201).send(view(user, load(user, id, false)));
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
    return view(user, load(user, id, false));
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
    const owner = catalogOwner(user, input.scope);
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

  app.get('/api/catalog/:id/profile', async (req): Promise<DeviceProfile | null> => {
    const user = currentUser(req);
    const { id } = parse(idParams, req.params);
    return load(user, id, false).profile ?? null;
  });

  /** .knxprod lesen und Produkte zur Auswahl zurückgeben (speichert nichts) */
  app.post(
    '/api/catalog/knxprod',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req): Promise<KnxprodResult> => {
      const body = req.body;
      if (!Buffer.isBuffer(body) || body.length === 0) throw badRequest('knxprod_invalid');
      try {
        return parseKnxprod(new Uint8Array(body.buffer, body.byteOffset, body.length));
      } catch (e) {
        if (e instanceof KnxprodError) throw badRequest(e.code);
        throw e;
      }
    },
  );

  /** Ausgewählte Produkte übernehmen: vorhandene (Hersteller + Artikelnummer) aktualisieren */
  app.post('/api/catalog/knxprod/import', async (req): Promise<KnxprodImportResult> => {
    const user = currentUser(req);
    const input = parse(knxprodImportSchema, req.body);
    const owner = catalogOwner(user, input.scope);
    const existing = new Map(ownerRows(db, owner).map((r) => [catalogKey(toData(r)), r]));
    let total = existing.size;
    const result: KnxprodImportResult = { created: 0, updated: 0 };
    const nowMs = Date.now();
    db.transaction(() => {
      for (const it of input.items) {
        const key = catalogKey(it);
        const hit = existing.get(key);
        const teTenths = it.te === null ? null : Math.round(it.te * 10);
        if (hit) {
          // Preise und Beschreibung bleiben erhalten
          db.update(deviceCatalog)
            .set({
              name: it.name,
              type: it.type,
              channels: it.channels,
              teTenths: teTenths ?? hit.teTenths,
              busMaTenths: tenths(it.busMa) ?? hit.busMaTenths,
              profile: it.profile,
              updatedAt: nowMs,
            })
            .where(eq(deviceCatalog.id, hit.id))
            .run();
          result.updated++;
        } else {
          if (total >= MAX_CATALOG_ITEMS)
            throw badRequest('catalog_limit', { max: MAX_CATALOG_ITEMS });
          total++;
          const id = randomUUID();
          db.insert(deviceCatalog)
            .values({
              id,
              ownerUserId: owner.userId,
              ownerCompanyId: owner.companyId,
              manufacturer: it.manufacturer,
              name: it.name,
              article: it.article,
              type: it.type,
              channels: it.channels,
              teTenths,
              busMaTenths: tenths(it.busMa),
              profile: it.profile,
            })
            .run();
          existing.set(key, db.select().from(deviceCatalog).where(eq(deviceCatalog.id, id)).get()!);
          result.created++;
        }
      }
    });
    log(user, 'catalog.knxprod_imported', req.ip, { scope: input.scope, ...result });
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
    const extras = viewExtras(db, user);
    return buildCatalogCsv(rows.map((r) => effectiveData(r, extras)));
  });
}
