import { numberInRange, numberOrder } from './address-ranges.js';
import type { BusLine, Device, DeviceType, Plan } from './schemas/projects.js';

/**
 * KNX-Topologie: Bereiche und Linien, physikalische Adressen und Buslast.
 *
 * Ein Gerät gehört über seine physikalische Adresse zu einer Linie ("1.1.5" → Linie 1.1;
 * "1.1." = Linie 1.1, Gerätenummer noch offen). Gerätenummer 0 ist Kopplern vorbehalten.
 */

/** Teilnehmer je Liniensegment ohne Linienverstärker */
export const LINE_SEGMENT_DEVICES = 64;
/** Höchste Gerätenummer einer Linie */
export const MAX_DEVICE_NUMBER = 255;
/** Ab diesem Anteil des Nennstroms der Spannungsversorgung wird gewarnt */
export const BUS_LOAD_WARN = 0.8;
/** Übliche Spannungsversorgungen (mA) */
export const SUPPLY_SIZES = [160, 320, 640, 1280] as const;

export interface PhysicalAddress {
  area: number;
  line: number;
  /** null = nur Linie zugeordnet */
  device: number | null;
}

/** Liest "1.1.5" oder "1.1." (nur Linie); sonst null */
export function parsePhysicalAddress(text: string): PhysicalAddress | null {
  const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{0,3})\s*$/.exec(text);
  if (!m) return null;
  const area = Number(m[1]);
  const line = Number(m[2]);
  const device = m[3] ? Number(m[3]) : null;
  if (area > 15 || line > 15 || (device !== null && device > MAX_DEVICE_NUMBER)) return null;
  return { area, line, device };
}

export const lineKey = (area: number, line: number) => `${area}.${line}`;

const SUPPLY = /spannungsversorgung|power ?supply|netzteil|\bpsu\b/i;

/**
 * Spannungsversorgung (mit Drossel): versorgt die Linie, ist aber kein adressierbarer
 * Teilnehmer. Bekommt keine Gerätenummer und zählt nicht zu den 64 Geräten.
 */
export const isPowerSupply = (d: Pick<Device, 'type' | 'name' | 'article'>) =>
  d.type === 'system' && SUPPLY.test(`${d.name} ${d.article}`);

/** Spannungsversorgung aus einem Systemgerät der Linie ablesen, z. B. "Spannungsversorgung 640 mA" */
export function detectSupplyMa(devices: Device[]): number | null {
  let best: number | null = null;
  for (const d of devices) {
    if (!isPowerSupply(d)) continue;
    const text = `${d.name} ${d.article}`;
    const m = /(\d{3,4})\s*m\s?a\b/i.exec(text);
    if (!m) continue;
    const ma = Number(m[1]);
    best = (best ?? 0) + ma;
  }
  return best;
}

export interface LineInfo {
  key: string;
  area: number;
  line: number;
  /** Eintrag im Plan (null: nur über Geräteadressen bekannt) */
  def: BusLine | null;
  name: string;
  /** Alle Geräte der Linie (auch Spannungsversorgungen) */
  devices: Device[];
  /** Teilnehmer (ohne Spannungsversorgungen) */
  count: number;
  /** Summe der bekannten Stromaufnahmen in mA */
  busMa: number;
  /** Geräte ohne Angabe der Stromaufnahme */
  unknownMa: number;
  /** Nennstrom der Spannungsversorgung (eingetragen oder aus den Geräten ermittelt) */
  supplyMa: number | null;
  supplyDetected: boolean;
  /** Auslastung 0..n (null ohne Spannungsversorgung) */
  load: number | null;
  /** Doppelt vergebene Gerätenummern */
  duplicates: number[];
  /** Geräte ohne Gerätenummer */
  unnumbered: number;
  /** Geräte, deren Nummer außerhalb des Bereichs ihres Gerätetyps liegt */
  outOfRange: number;
}

export interface Topology {
  lines: LineInfo[];
  /** Geräte ohne (gültige) physikalische Adresse */
  unassigned: Device[];
  /** Geräte mit einer Adresse, die nicht gelesen werden kann (z. B. "1-1-5") */
  invalid: Device[];
}

export function topology(plan: Plan): Topology {
  const map = new Map<string, LineInfo>();
  const get = (area: number, line: number, def: BusLine | null) => {
    const key = lineKey(area, line);
    let l = map.get(key);
    if (!l) {
      l = {
        key,
        area,
        line,
        def,
        name: def?.name ?? '',
        devices: [],
        count: 0,
        busMa: 0,
        unknownMa: 0,
        supplyMa: null,
        supplyDetected: false,
        load: null,
        duplicates: [],
        unnumbered: 0,
        outOfRange: 0,
      };
      map.set(key, l);
    } else if (def && !l.def) {
      l.def = def;
      l.name = def.name;
    }
    return l;
  };
  for (const l of plan.lines) get(l.area, l.line, l);
  const unassigned: Device[] = [];
  const invalid: Device[] = [];
  for (const d of plan.devices) {
    if (!d.physicalAddress.trim()) {
      unassigned.push(d);
      continue;
    }
    const pa = parsePhysicalAddress(d.physicalAddress);
    if (!pa) {
      invalid.push(d);
      continue;
    }
    get(pa.area, pa.line, null).devices.push(d);
  }
  const ranges = plan.addressRanges ?? [];
  for (const l of map.values()) {
    const seen = new Set<number>();
    const dup = new Set<number>();
    for (const d of l.devices) {
      if (isPowerSupply(d)) continue;
      l.count++;
      if (d.busMa === null) l.unknownMa++;
      else l.busMa += d.busMa;
      const n = parsePhysicalAddress(d.physicalAddress)!.device;
      if (n === null) l.unnumbered++;
      else {
        if (seen.has(n)) dup.add(n);
        else seen.add(n);
        if (!numberInRange(ranges, d.type, n)) l.outOfRange++;
      }
    }
    l.busMa = Math.round(l.busMa * 10) / 10;
    l.duplicates = [...dup].sort((a, b) => a - b);
    const detected = detectSupplyMa(l.devices);
    l.supplyMa = l.def?.supplyMa ?? detected;
    l.supplyDetected = l.def?.supplyMa == null && detected !== null;
    l.load = l.supplyMa ? l.busMa / l.supplyMa : null;
  }
  const lines = [...map.values()].sort((a, b) => a.area - b.area || a.line - b.line);
  return { lines, unassigned, invalid };
}

/**
 * Vergibt freie Gerätenummern einer Linie: nach den Bereichen des Gerätetyps
 * (`plan.addressRanges`), ohne Bereiche fortlaufend ab 1; Lücken werden genutzt.
 */
function freeNumbers(plan: Plan, area: number, line: number, except: Set<string>) {
  const used = new Set<number>();
  for (const d of plan.devices) {
    if (except.has(d.id)) continue;
    const pa = parsePhysicalAddress(d.physicalAddress);
    if (pa && pa.area === area && pa.line === line && pa.device !== null) used.add(pa.device);
  }
  const ranges = plan.addressRanges ?? [];
  const orders = new Map<DeviceType, number[]>();
  return (type: DeviceType): number | null => {
    let order = orders.get(type);
    if (!order) orders.set(type, (order = numberOrder(ranges, type)));
    const n = order.find((x) => !used.has(x));
    if (n === undefined) return null;
    used.add(n);
    return n;
  };
}

/**
 * Ordnet Geräte einer Linie zu und vergibt freie Gerätenummern (ab 1, Lücken werden
 * genutzt). Liefert die Zahl der geänderten Geräte.
 */
export function moveToLine(plan: Plan, deviceIds: string[], area: number, line: number): number {
  const ids = new Set(deviceIds);
  // schon mit Nummer in dieser Linie: bleibt
  const todo = plan.devices.filter((d) => {
    if (!ids.has(d.id)) return false;
    const pa = parsePhysicalAddress(d.physicalAddress);
    return !(pa && pa.area === area && pa.line === line && pa.device !== null);
  });
  const next = freeNumbers(plan, area, line, new Set(todo.map((d) => d.id)));
  for (const d of todo) {
    const num = isPowerSupply(d) ? null : next(d.type);
    d.physicalAddress = num === null ? `${area}.${line}.` : `${area}.${line}.${num}`;
  }
  return todo.length;
}

/**
 * Vergibt Gerätenummern in einer Linie: nur fehlende (Standard) oder alle neu in der
 * Reihenfolge der Geräteliste. Liefert die Zahl der geänderten Geräte.
 */
export function numberLine(plan: Plan, area: number, line: number, renumber = false): number {
  const inLine = plan.devices.filter((d) => {
    if (isPowerSupply(d)) return false;
    const pa = parsePhysicalAddress(d.physicalAddress);
    return pa && pa.area === area && pa.line === line;
  });
  const todo = renumber
    ? inLine
    : inLine.filter((d) => parsePhysicalAddress(d.physicalAddress)!.device === null);
  const next = freeNumbers(plan, area, line, new Set(todo.map((d) => d.id)));
  let n = 0;
  for (const d of todo) {
    const num = next(d.type);
    const pa = num === null ? `${area}.${line}.` : `${area}.${line}.${num}`;
    if (pa !== d.physicalAddress) n++;
    d.physicalAddress = pa;
  }
  return n;
}

/**
 * Nächste freie physikalische Adresse einer Linie für einen Gerätetyp, z. B. "1.1.7"
 * (null: Linie voll)
 */
export function nextFreeAddress(
  plan: Plan,
  area: number,
  line: number,
  type: DeviceType = 'other',
): string | null {
  const n = freeNumbers(plan, area, line, new Set())(type);
  return n === null ? null : `${area}.${line}.${n}`;
}

/**
 * Prüft eine physikalische Adresse für ein neues bzw. geändertes Gerät: '' = in Ordnung
 * (auch leer), sonst 'invalid' oder 'duplicate'.
 */
export function checkPhysicalAddress(
  plan: Plan,
  text: string,
  exceptId?: string,
): '' | 'invalid' | 'duplicate' {
  if (!text.trim()) return '';
  const pa = parsePhysicalAddress(text);
  if (!pa) return 'invalid';
  if (pa.device === null) return '';
  const dup = plan.devices.some((d) => {
    if (d.id === exceptId) return false;
    const o = parsePhysicalAddress(d.physicalAddress);
    return !!o && o.area === pa.area && o.line === pa.line && o.device === pa.device;
  });
  return dup ? 'duplicate' : '';
}

/** Verteiler des Plans: angelegte und an Geräten eingetragene, in dieser Reihenfolge */
export function planCabinets(plan: Pick<Plan, 'cabinets' | 'devices'>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (c: string) => {
    const v = c.trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  };
  for (const c of plan.cabinets ?? []) add(c);
  for (const d of plan.devices) if (d.type !== 'sensor') add(d.cabinet);
  return out;
}
