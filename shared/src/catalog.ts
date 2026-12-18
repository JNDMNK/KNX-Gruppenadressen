import { z } from 'zod';
import { DEVICE_TYPES, MAX_CHANNELS, type DeviceType } from './schemas/projects.js';
import { deviceProfileSchema, type DeviceProfile } from './schemas/knx-profile.js';

/** Aktoren-Katalog: Geräte von Herstellern (ABB, Gira, MDT …) mit Preisen und Breite */

export const MAX_CATALOG_ITEMS = 5000;
/** Persönlich, Firma oder vorgefertigt (vom Server-Admin gepflegt, mit Lizenzmodul „Kataloge“) */
export const CATALOG_SCOPES = ['personal', 'company', 'global'] as const;
export type CatalogScope = (typeof CATALOG_SCOPES)[number];
export const MAX_CATALOG_DESCRIPTION = 20_000;

const text = (max: number) => z.string().trim().max(max, { error: 'too_long' });
const price = z
  .number()
  .min(0)
  .max(1_000_000)
  .transform((v) => Math.round(v * 100) / 100)
  .nullable()
  .default(null);

export const catalogItemDataSchema = z.object({
  manufacturer: z
    .string()
    .trim()
    .min(1, { error: 'manufacturer_required' })
    .max(60, { error: 'too_long' }),
  name: z.string().trim().min(1, { error: 'name_required' }).max(120, { error: 'too_long' }),
  /** Artikelnummer des Herstellers */
  article: text(60).default(''),
  type: z.enum(DEVICE_TYPES).default('switch'),
  channels: z.number().int().min(0).max(MAX_CHANNELS),
  /** Breite in Teilungseinheiten */
  te: z.number().min(0).max(100).nullable().default(null),
  /** Stromaufnahme vom Bus in mA */
  busMa: z.number().min(0).max(1000).nullable().default(null),
  /** Einkaufspreis netto in Euro */
  priceBuy: price,
  /** Listenpreis netto in Euro */
  priceList: price,
  /** Beschreibung mit einfacher Formatierung (Markdown) */
  description: text(MAX_CATALOG_DESCRIPTION).default(''),
});
export type CatalogItemData = z.output<typeof catalogItemDataSchema>;
export type CatalogItemInput = z.input<typeof catalogItemDataSchema>;

export const createCatalogItemSchema = catalogItemDataSchema.extend({
  scope: z.enum(CATALOG_SCOPES).default('personal'),
});

/** Kurzinfo zum Geräteprofil aus einer KNX-Produktdatei */
export interface ProfileInfo {
  application: string;
  channels: number;
  objects: number;
}

export interface CatalogItemView extends CatalogItemData {
  id: string;
  scope: CatalogScope;
  editable: boolean;
  updatedAt: number;
  profileInfo: ProfileInfo | null;
  /** Vom Nutzer als Favorit (Standardsortiment) markiert */
  favorite: boolean;
  /**
   * Vorgefertigter Artikel mit eigenen Preisen der Firma: priceBuy/priceList sind dann die
   * Firmenpreise, basePriceBuy/basePriceList die Preise aus dem vorgefertigten Katalog.
   */
  ownPrices: boolean;
  basePriceBuy: number | null;
  basePriceList: number | null;
}

/** Katalog-Quelle in Filtern: alle Einträge oder eine Ablage */
export const CATALOG_SOURCES = ['all', ...CATALOG_SCOPES] as const;
export type CatalogSourceValue = (typeof CATALOG_SOURCES)[number];

/** Firmenpreise für einen vorgefertigten Artikel; beide null = eigene Preise entfernen */
export const catalogPricesSchema = z.object({ priceBuy: price, priceList: price });

/** Artikel in den Firmen- oder persönlichen Katalog kopieren */
export const catalogCopySchema = z.object({
  scope: z.enum(['company', 'personal']).default('company'),
});

/** Quelle, die Mitglieder der Firma im Katalog zuerst sehen (null = alle) */
export const catalogDefaultSourceSchema = z.object({
  source: z.enum(CATALOG_SOURCES).nullable(),
});

/** Vorrang bei doppelten Artikeln: Firma vor vorgefertigt vor persönlich */
const SCOPE_RANK: Record<CatalogScope, number> = { company: 0, global: 1, personal: 2 };

/**
 * Blendet Artikel aus, die es (gleicher Hersteller und gleiche Artikelnummer bzw. Bezeichnung)
 * in mehreren Ablagen gibt. Es bleibt der aus dem Firmenkatalog, sonst der vorgefertigte,
 * sonst der persönliche. Reihenfolge der übrigen Einträge bleibt erhalten.
 */
export function dedupeCatalog<
  T extends Pick<CatalogItemView, 'manufacturer' | 'article' | 'name' | 'scope'>,
>(items: T[]): { items: T[]; hidden: number } {
  const best = new Map<string, T>();
  for (const i of items) {
    const k = catalogKey(i);
    const b = best.get(k);
    if (!b || SCOPE_RANK[i.scope] < SCOPE_RANK[b.scope]) best.set(k, i);
  }
  const keep = new Set(best.values());
  // gleiche Ablage doppelt (kommt praktisch nicht vor): beide behalten
  const out = items.filter((i) => keep.has(i) || i.scope === best.get(catalogKey(i))!.scope);
  return { items: out, hidden: items.length - out.length };
}

export const CATALOG_SORT_KEYS = [
  'manufacturer',
  'name',
  'type',
  'channels',
  'priceBuy',
  'priceList',
] as const;
export type CatalogSortKey = (typeof CATALOG_SORT_KEYS)[number];

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });

/** Sortiert Katalogeinträge; leere Zahlen stehen immer am Ende */
export function sortCatalog<T extends CatalogItemData>(
  items: T[],
  key: CatalogSortKey,
  dir: 'asc' | 'desc' = 'asc',
): T[] {
  const sign = dir === 'asc' ? 1 : -1;
  const byText = (a: T, b: T) =>
    collator.compare(a.manufacturer, b.manufacturer) || collator.compare(a.name, b.name);
  return [...items].sort((a, b) => {
    if (key === 'channels' || key === 'priceBuy' || key === 'priceList') {
      const x = a[key];
      const y = b[key];
      if (x === null || y === null) return x === y ? byText(a, b) : x === null ? 1 : -1;
      return (x - y) * sign || byText(a, b);
    }
    if (key === 'name') return sign * (collator.compare(a.name, b.name) || byText(a, b));
    if (key === 'type')
      return sign * (DEVICE_TYPES.indexOf(a.type) - DEVICE_TYPES.indexOf(b.type)) || byText(a, b);
    return sign * byText(a, b);
  });
}

export const profileInfo = (p: DeviceProfile): ProfileInfo => ({
  application: p.application,
  channels: p.channels.length,
  objects: p.channels.reduce((n, c) => n + c.objects.length, 0),
});

// ---------- KNX-Produktdateien ----------

export const MAX_KNXPROD_BYTES = 64 * 1024 * 1024;

/** Ein Produkt aus einer .knxprod-Datei (Vorschau vor dem Import) */
export interface KnxprodProduct {
  key: string;
  manufacturer: string;
  name: string;
  orderNumber: string;
  widthMm: number | null;
  te: number | null;
  /** Stromaufnahme vom Bus in mA (Hardware, BusCurrent) */
  busMa: number | null;
  type: DeviceType;
  channels: number;
  profile: DeviceProfile;
}

export interface KnxprodResult {
  manufacturer: string;
  products: KnxprodProduct[];
  /** Applikationen, die nicht gelesen werden konnten */
  warnings: string[];
}

export const knxprodImportSchema = z.object({
  scope: z.enum(CATALOG_SCOPES).default('personal'),
  items: z
    .array(
      z.object({
        manufacturer: z
          .string()
          .trim()
          .min(1, { error: 'manufacturer_required' })
          .max(60, { error: 'too_long' }),
        name: z.string().trim().min(1, { error: 'name_required' }).max(120, { error: 'too_long' }),
        article: text(60).default(''),
        type: z.enum(DEVICE_TYPES).default('switch'),
        channels: z.number().int().min(0).max(MAX_CHANNELS),
        te: z.number().min(0).max(100).nullable().default(null),
        busMa: z.number().min(0).max(1000).nullable().default(null),
        profile: deviceProfileSchema,
      }),
    )
    .min(1)
    .max(500),
});
export type KnxprodImportInput = z.input<typeof knxprodImportSchema>;

export interface KnxprodImportResult {
  created: number;
  updated: number;
}

export interface CatalogOverview {
  items: CatalogItemView[];
  /** Nutzer darf Firmenkatalog pflegen */
  canEditCompany: boolean;
  /** Nutzer darf vorgefertigte Kataloge pflegen (Server-Admin) */
  canEditGlobal: boolean;
  /** Von der Firma vorgegebene Quelle, die zuerst gezeigt wird (null = alle) */
  defaultSource: CatalogSourceValue | null;
}

export const CATALOG_IMPORT_MODES = ['skip', 'update'] as const;
export const catalogImportSchema = z.object({
  csv: z.string().max(5_000_000),
  scope: z.enum(CATALOG_SCOPES).default('personal'),
  /** Vorhandene Artikel (Hersteller + Artikelnummer) überspringen oder aktualisieren */
  mode: z.enum(CATALOG_IMPORT_MODES).default('update'),
  dryRun: z.boolean().default(false),
});

export interface CatalogImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: { line: number; message: string }[];
}

/** Schlüssel für Duplikate: Hersteller + Artikelnummer (sonst Name) */
export const catalogKey = (i: Pick<CatalogItemData, 'manufacturer' | 'article' | 'name'>) =>
  `${i.manufacturer.trim().toLowerCase()}|${(i.article.trim() || i.name.trim()).toLowerCase()}`;

// ---------- CSV ----------

export const CATALOG_CSV_HEADER = [
  'Hersteller',
  'Bezeichnung',
  'Artikelnummer',
  'Typ',
  'Kanäle',
  'TE',
  'EK',
  'LP',
  'Beschreibung',
  'Busstrom (mA)',
];

/** Deutsche Typbezeichnungen für CSV (Import akzeptiert auch die Schlüssel) */
export const CATALOG_TYPE_NAMES: Record<DeviceType, string> = {
  switch: 'Schaltaktor',
  dimmer: 'Dimmaktor',
  dali: 'DALI-Gateway',
  blind: 'Jalousieaktor',
  heating: 'Heizungsaktor',
  input: 'Binäreingang',
  sensor: 'Sensor',
  system: 'Systemgerät',
  other: 'Sonstiges',
};

const TYPE_ALIASES: [RegExp, DeviceType][] = [
  [/^dali/i, 'dali'],
  [/^(switch|schalt)/i, 'switch'],
  [/^(dimmer|dimm)/i, 'dimmer'],
  [/^(blind|jalousie|rollladen|rolladen|shutter)/i, 'blind'],
  [/^(heating|heiz)/i, 'heating'],
  [/^(input|bin(ä|ae)r|tasterschnitt)/i, 'input'],
  [/^(sensor|taster|tastsensor|pr(ä|ae)senz|bewegung|wetter|raumtemperatur)/i, 'sensor'],
  [/^(system|server|x1|s1|ip|router|spannungsversorgung|koppler|linienkoppler)/i, 'system'],
  [/^(other|sonst)/i, 'other'],
];

export function parseDeviceType(v: string): DeviceType | null {
  const s = v.trim();
  if (!s) return 'other';
  return TYPE_ALIASES.find(([re]) => re.test(s))?.[1] ?? null;
}

/** Zahl mit Komma oder Punkt, optional mit € und Tausenderpunkten ("1.234,50 €") */
export function parseDecimal(v: string): number | null {
  let s = v.replace(/[€\s]/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function detectDelimiter(line: string): string {
  const counts = [';', ',', '\t'].map((d) => [d, line.split(d).length] as const);
  return counts.sort((a, b) => b[1] - a[1])[0]![0];
}

/** Einfacher CSV-Parser mit Anführungszeichen ("" als Escape) */
export function parseCsvRows(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = detectDelimiter(firstLine);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const COLUMN_ALIASES: Record<string, keyof CatalogItemData> = {
  hersteller: 'manufacturer',
  manufacturer: 'manufacturer',
  bezeichnung: 'name',
  name: 'name',
  artikelnummer: 'article',
  artikel: 'article',
  'art.-nr.': 'article',
  'art-nr': 'article',
  artnr: 'article',
  article: 'article',
  typ: 'type',
  type: 'type',
  kanäle: 'channels',
  kanaele: 'channels',
  kanal: 'channels',
  channels: 'channels',
  te: 'te',
  breite: 'te',
  'busstrom (ma)': 'busMa',
  busstrom: 'busMa',
  stromaufnahme: 'busMa',
  'stromaufnahme (ma)': 'busMa',
  ma: 'busMa',
  ek: 'priceBuy',
  einkaufspreis: 'priceBuy',
  lp: 'priceList',
  listenpreis: 'priceList',
  beschreibung: 'description',
  description: 'description',
};

/** Liest eine Katalog-CSV (Kopfzeile erforderlich, Spaltenreihenfolge beliebig) */
export function parseCatalogCsv(text: string): {
  items: { line: number; data: CatalogItemData }[];
  errors: { line: number; message: string }[];
} {
  const rows = parseCsvRows(text);
  const items: { line: number; data: CatalogItemData }[] = [];
  const errors: { line: number; message: string }[] = [];
  if (!rows.length) return { items, errors: [{ line: 1, message: 'empty' }] };
  const header = rows[0]!.map((h) => COLUMN_ALIASES[h.trim().toLowerCase()]);
  if (!header.includes('manufacturer') || !header.includes('name')) {
    return { items, errors: [{ line: 1, message: 'header_missing' }] };
  }
  rows.slice(1).forEach((r, idx) => {
    const line = idx + 2;
    const raw: Record<string, string> = {};
    header.forEach((k, i) => {
      if (k) raw[k] = (r[i] ?? '').trim();
    });
    const type = parseDeviceType(raw.type ?? '');
    if (!type) {
      errors.push({ line, message: 'invalid_type' });
      return;
    }
    const num = (k: string) => (raw[k] ? parseDecimal(raw[k]!) : null);
    const values = {
      channels: num('channels') ?? 1,
      te: num('te'),
      busMa: num('busMa'),
      priceBuy: num('priceBuy'),
      priceList: num('priceList'),
    };
    if (Object.values(values).some((v) => Number.isNaN(v))) {
      errors.push({ line, message: 'invalid_number' });
      return;
    }
    const parsed = catalogItemDataSchema.safeParse({
      manufacturer: raw.manufacturer ?? '',
      name: raw.name ?? '',
      article: raw.article ?? '',
      type,
      description: raw.description ?? '',
      ...values,
    });
    if (!parsed.success) {
      errors.push({ line, message: parsed.error.issues[0]?.message ?? 'invalid' });
      return;
    }
    items.push({ line, data: parsed.data });
  });
  return { items, errors };
}

const fmtNum = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','));
const quote = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Katalog als CSV (Semikolon, UTF-8 mit BOM, Dezimalkomma – passend für Excel) */
export function buildCatalogCsv(items: CatalogItemData[]): string {
  const rows = [
    CATALOG_CSV_HEADER,
    ...items.map((i) => [
      i.manufacturer,
      i.name,
      i.article,
      CATALOG_TYPE_NAMES[i.type],
      String(i.channels),
      fmtNum(i.te),
      fmtNum(i.priceBuy),
      fmtNum(i.priceList),
      i.description,
      fmtNum(i.busMa),
    ]),
  ];
  return '﻿' + rows.map((r) => r.map(quote).join(';')).join('\r\n') + '\r\n';
}
