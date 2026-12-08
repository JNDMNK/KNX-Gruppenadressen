import { DPT_PATTERN, normalizeDpt } from './dpt.js';
import {
  addressId,
  formatAddress,
  generatePlan,
  newId,
  parseAddress,
  type PlannedAddress,
  type PlanResult,
} from './planning.js';
import type { FreeAddress, GroupAddress, Plan } from './schemas/projects.js';
import { ADDRESS_LIMITS, type AddressScheme } from './schemas/templates.js';

/**
 * Austausch von Gruppenadressen mit der ETS (ETS 5/6) als CSV.
 *
 * Format „3/1“ (Standard): drei Namensspalten (Haupt-, Mittel-, Untergruppe) und eine
 * Adressspalte; Haupt- und Mittelgruppen stehen als eigene Zeilen („1/-/-“, „1/1/-“).
 * Format „1/1“: eine Namens- und eine Adressspalte.
 */
export const ETS_CSV_FORMATS = ['3/1', '1/1'] as const;
export type EtsCsvFormat = (typeof ETS_CSV_FORMATS)[number];

export const CSV_DELIMITERS = { semicolon: ';', comma: ',', tab: '\t' } as const;
export type CsvDelimiterName = keyof typeof CSV_DELIMITERS;

export interface EtsExportOptions {
  format?: EtsCsvFormat;
  delimiter?: CsvDelimiterName;
  /** Reserveadressen mit exportieren (Standard: nein) */
  reserves?: boolean;
  /** Zusatz je Gruppenadresse (Schlüssel = PlannedAddress.key), z. B. Aktor/Kanal/Objekt */
  hints?: Map<string, string>;
}

export interface EtsExportResult {
  csv: string;
  /** exportierte Gruppenadressen (ohne Haupt-/Mittelgruppenzeilen) */
  count: number;
  /** nicht exportierbar: Untergruppe außerhalb des KNX-Bereichs */
  skipped: string[];
  /** Adressen, die mehrfach vorkommen (die ETS übernimmt nur eine) */
  duplicates: string[];
}

const HEADER_31 = [
  'Main',
  'Middle',
  'Sub',
  'Address',
  'Central',
  'Unfiltered',
  'Description',
  'DatapointType',
  'Security',
];
const HEADER_11 = [
  'Group name',
  'Address',
  'Central',
  'Unfiltered',
  'Description',
  'DatapointType',
  'Security',
];

/** UTF-8-BOM, damit die ETS und Excel Umlaute richtig erkennen */
export const CSV_BOM = '\uFEFF';

function quote(v: string): string {
  return `"${v.replace(/"/g, '""')}"`;
}

/** Namen dürfen keine Zeilenumbrüche enthalten */
function clean(v: string): string {
  return v.replace(/[\r\n\t]+/g, ' ').trim();
}

export function mainGroupLabel(main: number, name: string): string {
  return clean(name) || `Hauptgruppe ${main}`;
}

export function middleGroupLabel(main: number, middle: number, name: string): string {
  return clean(name) || `Mittelgruppe ${main}/${middle}`;
}

/** Erzeugt die CSV-Datei für den Gruppenadressen-Import der ETS. */
export function buildEtsCsv(
  plan: Plan,
  options: EtsExportOptions = {},
  result: PlanResult = generatePlan(plan),
): EtsExportResult {
  const format = options.format ?? '3/1';
  const sep = CSV_DELIMITERS[options.delimiter ?? 'semicolon'];
  const three = plan.addressScheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const rows: string[][] = [format === '3/1' ? HEADER_31 : HEADER_11];
  const skipped: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  let count = 0;

  const groupRow = (level: 0 | 1, name: string, address: string) =>
    format === '3/1'
      ? [level === 0 ? name : '', level === 1 ? name : '', '', address, '', '', '', '', 'Auto']
      : [name, address, '', '', '', '', 'Auto'];

  const addressRows = (list: PlannedAddress[]) => {
    for (const a of list) {
      if (a.kind === 'reserve' && !options.reserves) continue;
      if (a.address.sub > maxSub) {
        skipped.push(a.text);
        continue;
      }
      const id = addressId(a.address);
      if (seen.has(id)) {
        duplicates.push(a.text);
        continue;
      }
      seen.add(id);
      const name = clean(a.name) || a.text;
      const hint = options.hints?.get(a.key);
      const desc = clean([a.description, hint].filter(Boolean).join(' | '));
      rows.push(
        format === '3/1'
          ? ['', '', name, a.text, '', '', desc, a.dpt, 'Auto']
          : [name, a.text, '', '', desc, a.dpt, 'Auto'],
      );
      count++;
    }
  };

  for (const node of result.tree) {
    const exportable = (l: PlannedAddress[]) =>
      l.some((a) => a.kind !== 'reserve' || options.reserves);
    const hasContent = three
      ? node.middles.some((m) => exportable(m.addresses))
      : exportable(node.addresses);
    if (!hasContent) continue;
    rows.push(
      groupRow(
        0,
        mainGroupLabel(node.main, node.name),
        three ? `${node.main}/-/-` : `${node.main}/-`,
      ),
    );
    if (!three) {
      addressRows(node.addresses);
      continue;
    }
    for (const m of node.middles) {
      if (!exportable(m.addresses)) continue;
      rows.push(
        groupRow(1, middleGroupLabel(node.main, m.middle, m.name), `${node.main}/${m.middle}/-`),
      );
      addressRows(m.addresses);
    }
  }

  const csv = CSV_BOM + rows.map((r) => r.map(quote).join(sep)).join('\r\n') + '\r\n';
  return { csv, count, skipped, duplicates };
}

/** Dateiname für den Export, z. B. „ga-efh-schmidt.csv“ */
export function csvFileName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `ga-${slug || 'projekt'}.csv`;
}

// ---------- Import ----------

export interface ImportedAddress {
  address: GroupAddress;
  text: string;
  name: string;
  dpt: string;
  description: string;
  /** Zeile in der Datei (1-basiert) */
  line: number;
}

export type CsvWarningCode =
  | 'invalid_address'
  | 'invalid_dpt'
  | 'duplicate_address'
  | 'name_truncated'
  | 'mixed_scheme'
  | 'empty_name';

export interface CsvWarning {
  line: number;
  code: CsvWarningCode;
  value: string;
}

export interface EtsImportData {
  format: EtsCsvFormat;
  scheme: AddressScheme;
  delimiter: CsvDelimiterName;
  /** Namen der Haupt-/Mittelgruppen, Schlüssel "1" bzw. "1/2" */
  groupNames: Record<string, string>;
  addresses: ImportedAddress[];
  warnings: CsvWarning[];
}

/** Fehler beim Lesen einer CSV-Datei; `code` wird im UI übersetzt */
export class CsvImportError extends Error {
  constructor(public code: 'csv_empty' | 'csv_no_addresses' | 'csv_unknown_format') {
    super(code);
  }
}

const MAX_NAME = 120;
const MAX_DESCRIPTION = 200;

/** Zerlegt CSV-Text nach RFC 4180 (Anführungszeichen, "" als Escape, Zeilenumbrüche in Feldern). */
export function parseCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Erkennt das Trennzeichen an der ersten nicht leeren Zeile (außerhalb von Anführungszeichen). */
export function detectDelimiter(text: string): CsvDelimiterName {
  const line = text.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const counts: Record<CsvDelimiterName, number> = { semicolon: 0, comma: 0, tab: 0 };
  let quoted = false;
  for (const c of line) {
    if (c === '"') quoted = !quoted;
    else if (!quoted) {
      if (c === ';') counts.semicolon++;
      else if (c === ',') counts.comma++;
      else if (c === '\t') counts.tab++;
    }
  }
  const best = (Object.keys(counts) as CsvDelimiterName[]).sort(
    (a, b) => counts[b] - counts[a],
  )[0]!;
  return counts[best] > 0 ? best : 'semicolon';
}

const ADDRESS_RE = /^\d{1,4}\/(\d{1,4}|-)(\/(\d{1,4}|-))?$/;

/** Kopfzeilen der ETS (englisch und deutsch) */
const HEADER_ALIASES: Record<string, string[]> = {
  main: ['main', 'hauptgruppe'],
  middle: ['middle', 'mittelgruppe'],
  sub: ['sub', 'untergruppe'],
  name: ['group name', 'name', 'gruppenname', 'gruppenadresse', 'group address'],
  address: ['address', 'adresse'],
  description: ['description', 'beschreibung'],
  dpt: ['datapointtype', 'datapoint type', 'dpt', 'datenpunkttyp', 'datenpunktyp'],
};

interface Columns {
  format: EtsCsvFormat;
  names: number[];
  address: number;
  description: number;
  dpt: number;
  header: boolean;
}

function findHeader(row: string[]): Columns | null {
  const norm = row.map((c) => c.trim().toLowerCase());
  const col = (k: string) => norm.findIndex((c) => HEADER_ALIASES[k]!.includes(c));
  const address = col('address');
  if (address < 0) return null;
  const main = col('main');
  const middle = col('middle');
  const sub = col('sub');
  const description = col('description');
  const dpt = col('dpt');
  if (main >= 0 && sub >= 0)
    return {
      format: '3/1',
      names: middle >= 0 ? [main, middle, sub] : [main, -1, sub],
      address,
      description,
      dpt,
      header: true,
    };
  const name = col('name');
  if (name >= 0) return { format: '1/1', names: [name], address, description, dpt, header: true };
  return null;
}

/** Ohne Kopfzeile: Adressspalte suchen, Namen davor, danach Central/Unfiltered/Description/DPT */
function guessColumns(rows: string[][]): Columns | null {
  const width = Math.max(...rows.map((r) => r.length));
  let best = -1;
  let bestHits = 0;
  for (let c = 0; c < width; c++) {
    const hits = rows.filter((r) => ADDRESS_RE.test((r[c] ?? '').trim())).length;
    if (hits > bestHits) {
      best = c;
      bestHits = hits;
    }
  }
  if (best < 0 || bestHits === 0) return null;
  const names = best >= 3 ? [best - 3, best - 2, best - 1] : best >= 1 ? [best - 1] : [];
  if (!names.length) return null;
  return {
    format: names.length === 3 ? '3/1' : '1/1',
    names,
    address: best,
    description: best + 3 < width ? best + 3 : -1,
    dpt: best + 4 < width ? best + 4 : -1,
    header: false,
  };
}

/** Liest eine ETS-Gruppenadressen-CSV (Format 3/1 oder 1/1, mit oder ohne Kopfzeile). */
export function parseEtsCsv(input: string): EtsImportData {
  const text = input.replace(/^\uFEFF/, '');
  if (!text.trim()) throw new CsvImportError('csv_empty');
  const delimiter = detectDelimiter(text);
  const rows = parseCsv(text, CSV_DELIMITERS[delimiter]).filter((r) =>
    r.some((c) => c.trim() !== ''),
  );
  if (!rows.length) throw new CsvImportError('csv_empty');

  const cols = findHeader(rows[0]!) ?? guessColumns(rows);
  if (!cols) throw new CsvImportError('csv_unknown_format');
  const body = cols.header ? rows.slice(1) : rows;
  const lineOffset = cols.header ? 2 : 1;

  // Schema: Anzahl der Adressteile der ersten echten Gruppenadresse
  const texts = body.map((r) => (r[cols.address] ?? '').trim());
  const firstFull = texts.find((t) => ADDRESS_RE.test(t) && !t.includes('-'));
  if (!firstFull) throw new CsvImportError('csv_no_addresses');
  const scheme: AddressScheme = firstFull.split('/').length === 3 ? 'three_level' : 'two_level';

  const groupNames: Record<string, string> = {};
  const addresses: ImportedAddress[] = [];
  const warnings: CsvWarning[] = [];
  const seen = new Set<string>();
  const cell = (r: string[], i: number) => (i >= 0 ? clean(r[i] ?? '') : '');

  body.forEach((r, idx) => {
    const line = idx + lineOffset;
    const addr = texts[idx]!;
    const name =
      cols.format === '3/1'
        ? cell(r, cols.names[2]!) || cell(r, cols.names[1]!) || cell(r, cols.names[0]!)
        : cell(r, cols.names[0]!);
    if (!addr) return;
    if (!ADDRESS_RE.test(addr)) {
      warnings.push({ line, code: 'invalid_address', value: addr });
      return;
    }
    const parts = addr.split('/');
    // Gruppenzeilen: "1/-/-", "1/2/-", "1/-"
    if (parts.includes('-')) {
      const main = Number(parts[0]);
      if (main > ADDRESS_LIMITS.main) {
        warnings.push({ line, code: 'invalid_address', value: addr });
        return;
      }
      if (parts[1] === '-') {
        if (name) groupNames[String(main)] = name.slice(0, 80);
      } else if (scheme === 'three_level') {
        const middle = Number(parts[1]);
        if (middle <= ADDRESS_LIMITS.middle && name)
          groupNames[`${main}/${middle}`] = name.slice(0, 80);
      }
      return;
    }
    if ((parts.length === 3) !== (scheme === 'three_level')) {
      warnings.push({ line, code: 'mixed_scheme', value: addr });
      return;
    }
    const address = parseAddress(addr, scheme);
    if (!address) {
      warnings.push({ line, code: 'invalid_address', value: addr });
      return;
    }
    const id = addressId(address);
    if (seen.has(id)) {
      warnings.push({ line, code: 'duplicate_address', value: addr });
      return;
    }
    seen.add(id);
    let finalName = name;
    if (!finalName) {
      warnings.push({ line, code: 'empty_name', value: addr });
      finalName = addr;
    }
    if (finalName.length > MAX_NAME) {
      warnings.push({ line, code: 'name_truncated', value: addr });
      finalName = finalName.slice(0, MAX_NAME).trim();
    }
    const rawDpt = cell(r, cols.dpt);
    let dpt = rawDpt ? normalizeDpt(rawDpt.split(/[,\s]+/)[0]!) : '';
    if (dpt && !DPT_PATTERN.test(dpt)) {
      warnings.push({ line, code: 'invalid_dpt', value: rawDpt });
      dpt = '';
    }
    addresses.push({
      address,
      text: formatAddress(address, scheme),
      name: finalName,
      dpt,
      description: cell(r, cols.description).slice(0, MAX_DESCRIPTION),
      line,
    });
  });

  if (!addresses.length) throw new CsvImportError('csv_no_addresses');
  return { format: cols.format, scheme, delimiter, groupNames, addresses, warnings };
}

// ---------- Übernahme in einen Plan ----------

/** Umgang mit Adressen, die im Projekt bereits belegt sind */
export const CSV_COLLISION_MODES = ['skip', 'overwrite'] as const;
export type CsvCollisionMode = (typeof CSV_COLLISION_MODES)[number];

export interface CsvImportSummary {
  added: number;
  updated: number;
  skipped: number;
  groupNames: number;
}

export type CsvApplyError = 'csv_scheme_mismatch' | 'csv_too_many';

export const MAX_FREE_ADDRESSES = 5000;

/** Hat der Plan schon Inhalte? (dann darf das Adressschema nicht mehr wechseln) */
export function planHasContent(plan: Plan): boolean {
  return plan.positions.length > 0 || plan.freeAddresses.length > 0;
}

/**
 * Übernimmt importierte Adressen in einen Plan. Neue Adressen werden als eigene (freie) Adressen
 * angelegt. Belegte Adressen werden je nach Modus übersprungen oder mit Name/DPT/Beschreibung
 * aus der Datei überschrieben (generierte Adressen per Override).
 * Gruppennamen werden nur gesetzt, wo das Projekt noch keinen eigenen Namen hat.
 */
export function applyEtsImport(
  plan: Plan,
  data: EtsImportData,
  mode: CsvCollisionMode,
): { plan: Plan; summary: CsvImportSummary } | { error: CsvApplyError } {
  let base = plan;
  if (data.scheme !== plan.addressScheme) {
    if (planHasContent(plan)) return { error: 'csv_scheme_mismatch' };
    base = { ...plan, addressScheme: data.scheme };
  }
  const result = generatePlan(base);
  const occupied = new Map<string, PlannedAddress>();
  for (const a of result.addresses) occupied.set(addressId(a.address), a);

  const overrides = { ...base.overrides };
  const free = base.freeAddresses.map((f) => ({ ...f }));
  const freeById = new Map(free.map((f) => [f.id, f]));
  const summary: CsvImportSummary = { added: 0, updated: 0, skipped: 0, groupNames: 0 };

  for (const imp of data.addresses) {
    const existing = occupied.get(addressId(imp.address));
    if (!existing) {
      const entry: FreeAddress = {
        id: newId(),
        address: imp.address,
        name: imp.name,
        dpt: imp.dpt,
        description: imp.description,
        roomId: null,
      };
      free.push(entry);
      summary.added++;
      continue;
    }
    if (mode === 'skip') {
      summary.skipped++;
      continue;
    }
    if (existing.kind === 'free') {
      const f = freeById.get(existing.key.slice('free:'.length));
      if (f) {
        f.name = imp.name;
        f.dpt = imp.dpt;
        if (imp.description) f.description = imp.description;
      }
    } else {
      const o = { ...overrides[existing.key] };
      if (imp.name !== existing.name) o.name = imp.name;
      if (imp.dpt !== existing.dpt) o.dpt = imp.dpt;
      if (Object.keys(o).length) overrides[existing.key] = o;
    }
    summary.updated++;
  }

  if (free.length > MAX_FREE_ADDRESSES) return { error: 'csv_too_many' };

  // Vorhandene Namen (eigene, aus der Richtlinie oder vom Geschoss/Raum) bleiben erhalten
  const current = new Map<string, string>();
  for (const m of base.mainGroups) current.set(String(m.number), m.name);
  for (const n of result.tree) {
    if (n.name) current.set(String(n.main), n.name);
    for (const m of n.middles) if (m.name) current.set(`${n.main}/${m.middle}`, m.name);
  }
  for (const [k, v] of Object.entries(base.groupNames)) if (v) current.set(k, v);
  const groupNames = { ...base.groupNames };
  for (const [k, v] of Object.entries(data.groupNames)) {
    if (current.get(k)) continue;
    groupNames[k] = v;
    summary.groupNames++;
  }

  return {
    plan: { ...base, overrides, freeAddresses: free, groupNames },
    summary,
  };
}
