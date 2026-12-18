import { orderedPositions, positionLabels } from './planning.js';
import {
  DALI_ECG_PER_LINE,
  DALI_GROUPS_PER_LINE,
  MAX_DALI_LINES,
  type ChannelRef,
  type DaliMode,
  type Device,
  type DeviceType,
  type Plan,
} from './schemas/projects.js';
import type { TemplateIcon } from './schemas/templates.js';

/** Welche Funktionsarten (Vorlagen-Icon) zu welchem Aktortyp passen */
export const DEVICE_ICONS: Record<DeviceType, TemplateIcon[] | null> = {
  switch: ['light', 'socket', 'fan', 'generic'],
  dimmer: ['dimmer'],
  dali: ['light', 'dimmer'],
  blind: ['blind', 'window'],
  heating: ['heating'],
  input: ['sensor', 'window'],
  sensor: null,
  system: [],
  other: null,
};

/**
 * Sensoren (Tastsensoren, Präsenzmelder, Wetterstation …) sitzen im Raum und bedienen
 * Funktionen, die ein Aktor schaltet: ihre Kanäle dürfen jede Funktion belegen, auch eine
 * bereits zugeordnete. Systemgeräte (X1, S1, IP-Router, Spannungsversorgung) haben keine Kanäle.
 */
export const isSensor = (type: DeviceType) => type === 'sensor';
export const isSystem = (type: DeviceType) => type === 'system';
/** Aktoren: Geräte, deren Kanäle eine Funktion ausführen (eine Funktion = ein Aktorkanal) */
export const isActuator = (type: DeviceType) => !isSensor(type) && !isSystem(type);

/** Übliche Kanalzahlen für die Auswahl beim Anlegen */
export const DEVICE_PRESETS: Record<DeviceType, number[]> = {
  switch: [4, 8, 12, 16, 20, 24],
  dimmer: [1, 2, 4, 6, 8],
  dali: [16, 32, 64],
  blind: [4, 8, 16],
  heating: [6, 8, 12, 16],
  input: [4, 8, 16],
  sensor: [1, 2, 3, 4, 6, 8],
  system: [0],
  other: [1, 2, 4, 8, 16],
};

/** Kanalbezeichnung: A, B, C … (bis 26 Kanäle), sonst 1, 2, 3 … */
export function channelLabel(index: number, total: number): string {
  return total <= 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

/** Übliche Kanalzahl eines DALI-Gateways je Adressierung */
export const DALI_PRESET: Record<DaliMode, number> = {
  group: DALI_GROUPS_PER_LINE,
  ecg: DALI_ECG_PER_LINE,
};

/** Kanäle je DALI-Linie: eingetragene Aufteilung oder 16 Gruppen bzw. 64 EVG je Linie */
export function daliLineSizes(
  d: Pick<Device, 'daliMode' | 'channels'> & { daliLineSizes?: number[] },
): number[] {
  const sizes = d.daliLineSizes ?? [];
  const total = d.channels.length;
  if (sizes.length && sizes.reduce((a, b) => a + b, 0) === total) return sizes;
  const per = d.daliMode === 'group' ? DALI_GROUPS_PER_LINE : DALI_ECG_PER_LINE;
  const out: number[] = [];
  for (let rest = total; rest > 0; rest -= per) out.push(Math.min(per, rest));
  return out.length ? out : [0];
}

/** DALI-Linie (1-basiert) und Position in der Linie (0-basiert) eines Kanals */
export function daliPosition(
  d: Pick<Device, 'daliMode' | 'channels'> & { daliLineSizes?: number[] },
  index: number,
): { line: number; pos: number } {
  const sizes = daliLineSizes(d);
  let start = 0;
  for (let l = 0; l < sizes.length; l++) {
    if (index < start + sizes[l]!) return { line: l + 1, pos: index - start };
    start += sizes[l]!;
  }
  return { line: sizes.length, pos: index - (start - (sizes.at(-1) ?? 0)) };
}

/**
 * Kanalbezeichnung eines Aktors. DALI: Gruppen „G1“ … „G16“, einzelne EVG „E1“ … „E64“;
 * bei mehreren Linien mit Linie davor („1G1“, „2E3“).
 */
export function deviceChannelLabel(
  d: Pick<Device, 'type' | 'daliMode' | 'channels'> & { daliLineSizes?: number[] },
  index: number,
): string {
  if (d.type !== 'dali') return channelLabel(index, d.channels.length);
  const { line, pos } = daliPosition(d, index);
  const label = `${d.daliMode === 'ecg' ? 'E' : 'G'}${pos + 1}`;
  return daliLineSizes(d).length > 1 ? `${line}${label}` : label;
}

/**
 * Setzt die Kanalzahl je DALI-Linie (auch Linien hinzufügen/entfernen). Kanäle und
 * EVG-Angaben werden linienweise eingefügt bzw. am Ende der Linie entfernt.
 */
export function setDaliLineSizes(d: Device, sizes: number[]): void {
  const per = d.daliMode === 'group' ? DALI_GROUPS_PER_LINE : DALI_ECG_PER_LINE;
  const next = sizes.slice(0, MAX_DALI_LINES).map((n) => Math.max(0, Math.min(per, Math.round(n))));
  if (!next.length) next.push(0);
  const old = daliLineSizes(d);
  const channels: Device['channels'] = [];
  const ecg: Device['daliEcg'] = [];
  let start = 0;
  next.forEach((n, l) => {
    const had = old[l] ?? 0;
    for (let i = 0; i < n; i++) {
      channels.push(i < had ? (d.channels[start + i] ?? null) : null);
      ecg.push(i < had ? (d.daliEcg[start + i] ?? null) : null);
    }
    start += had;
  });
  d.channels = channels;
  d.daliEcg = d.daliEcg.length ? ecg : [];
  d.daliLineSizes = next;
}

/** Belegte Kanäle, die bei einer neuen Aufteilung wegfallen würden */
export function daliLineRemovals(d: Device, sizes: number[]): number {
  const old = daliLineSizes(d);
  let start = 0;
  let removed = 0;
  old.forEach((had, l) => {
    const keep = sizes[l] ?? 0;
    for (let i = keep; i < had; i++) if (d.channels[start + i]) removed++;
    start += had;
  });
  return removed;
}

export interface DaliLineUsage {
  line: number;
  /** Belegte Kanäle (Gruppen bzw. EVG) */
  used: number;
  channels: number;
  /** EVG an der Linie (Gruppen: Summe der Angaben; Einzel-EVG: belegte Kanäle) */
  ecg: number;
  /** Gruppen ohne EVG-Angabe, aber mit Funktion */
  unknown: number;
}

/** Auslastung je DALI-Linie (max. 64 EVG) */
export function daliLines(d: Device): DaliLineUsage[] {
  if (d.type !== 'dali') return [];
  const lines = new Map<number, DaliLineUsage>();
  d.channels.forEach((c, i) => {
    const { line } = daliPosition(d, i);
    const u = lines.get(line) ?? { line, used: 0, channels: 0, ecg: 0, unknown: 0 };
    u.channels++;
    if (c) u.used++;
    if (d.daliMode === 'ecg') {
      if (c) u.ecg++;
    } else {
      const n = d.daliEcg[i];
      if (typeof n === 'number') u.ecg += n;
      else if (c) u.unknown++;
    }
    lines.set(line, u);
  });
  return [...lines.values()];
}

export const instanceKey = (positionId: string, instance: number) => `${positionId}:${instance}`;

/** Eine belegbare Funktionsinstanz (z. B. „Licht Wohnen 2“) */
export interface FunctionInstance {
  key: string;
  positionId: string;
  instance: number;
  label: string;
  functionName: string;
  icon: TemplateIcon;
  color: string;
  floor: string;
  room: string;
}

/** Alle Funktionsinstanzen in Gebäudereihenfolge */
export function functionInstances(plan: Plan): FunctionInstance[] {
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const floors = new Map(plan.floors.map((f) => [f.id, f]));
  const out: FunctionInstance[] = [];
  for (const p of orderedPositions(plan)) {
    const room = p.roomId ? rooms.get(p.roomId) : undefined;
    const floorId = room?.floorId ?? p.floorId;
    const floor = floorId ? floors.get(floorId) : undefined;
    positionLabels(plan, p).forEach((label, i) => {
      out.push({
        key: instanceKey(p.id, i),
        positionId: p.id,
        instance: i,
        label,
        functionName: p.template.name,
        icon: p.template.icon,
        color: p.template.color,
        floor: floor?.name ?? '',
        room: room?.name ?? '',
      });
    });
  }
  return out;
}

export const deviceFits = (type: DeviceType, icon: TemplateIcon) => {
  const icons = DEVICE_ICONS[type];
  return icons === null || icons.includes(icon);
};

export interface ChannelAssignment {
  device: Device;
  channel: number;
}

/** Wo ist welche Instanz auf einem Aktor belegt? Schlüssel = instanceKey */
export function channelAssignments(plan: Plan): Map<string, ChannelAssignment> {
  return assignments(plan, isActuator);
}

/** Welche Instanz bedient welcher Sensor (erste Zuordnung)? Schlüssel = instanceKey */
export function sensorAssignments(plan: Plan): Map<string, ChannelAssignment> {
  return assignments(plan, isSensor);
}

function assignments(
  plan: Plan,
  include: (type: DeviceType) => boolean,
): Map<string, ChannelAssignment> {
  const map = new Map<string, ChannelAssignment>();
  for (const d of plan.devices) {
    if (!include(d.type)) continue;
    d.channels.forEach((c, i) => {
      if (c && !map.has(instanceKey(c.positionId, c.instance))) {
        map.set(instanceKey(c.positionId, c.instance), { device: d, channel: i });
      }
    });
  }
  return map;
}

/** Kanäle, deren Funktion es nicht mehr gibt (Position gelöscht oder Anzahl verringert) */
export function orphanChannels(plan: Plan): { device: Device; channel: number }[] {
  const valid = new Set(functionInstances(plan).map((f) => f.key));
  const out: { device: Device; channel: number }[] = [];
  for (const d of plan.devices) {
    d.channels.forEach((c, i) => {
      if (c && !valid.has(instanceKey(c.positionId, c.instance)))
        out.push({ device: d, channel: i });
    });
  }
  return out;
}

/**
 * Belegt freie Kanäle mit passenden, noch nicht zugeordneten Funktionsinstanzen
 * (in Gebäudereihenfolge). Ohne deviceId für alle Aktoren. Liefert die Zahl der Zuordnungen.
 */
export function autoAssign(plan: Plan, deviceId?: string): number {
  const used = channelAssignments(plan);
  const open = functionInstances(plan).filter((f) => !used.has(f.key));
  let n = 0;
  for (const d of plan.devices) {
    if (deviceId && d.id !== deviceId) continue;
    if (!isActuator(d.type)) continue;
    for (let i = 0; i < d.channels.length; i++) {
      if (d.channels[i]) continue;
      const idx = open.findIndex((f) => deviceFits(d.type, f.icon));
      if (idx < 0) break;
      const f = open.splice(idx, 1)[0]!;
      d.channels[i] = { positionId: f.positionId, instance: f.instance } satisfies ChannelRef;
      n++;
    }
  }
  return n + autoAssignSensors(plan, deviceId);
}

/**
 * Sensoren mit Raum: freie Kanäle der Reihe nach mit Funktionen desselben Raums belegen,
 * die noch kein Sensor bedient.
 */
function autoAssignSensors(plan: Plan, deviceId?: string): number {
  const used = sensorAssignments(plan);
  const roomOf = new Map(plan.positions.map((p) => [p.id, p.roomId]));
  const open = functionInstances(plan).filter((f) => !used.has(f.key));
  let n = 0;
  for (const d of plan.devices) {
    if (deviceId && d.id !== deviceId) continue;
    if (!isSensor(d.type) || !d.roomId) continue;
    for (let i = 0; i < d.channels.length; i++) {
      if (d.channels[i]) continue;
      const idx = open.findIndex((f) => roomOf.get(f.positionId) === d.roomId);
      if (idx < 0) break;
      const f = open.splice(idx, 1)[0]!;
      d.channels[i] = { positionId: f.positionId, instance: f.instance } satisfies ChannelRef;
      n++;
    }
  }
  return n;
}

/**
 * Belegt einen Kanal mit einer Funktionsinstanz und verteilt die übrigen, noch freien
 * Instanzen derselben Funktion (z. B. „Licht dimmbar“ mit Anzahl 5) auf die folgenden
 * freien Kanäle des Aktors. Liefert die Kanäle der zusätzlich belegten Instanzen.
 */
export function assignWithSiblings(
  plan: Plan,
  deviceId: string,
  channel: number,
  ref: { positionId: string; instance: number },
): number[] {
  const d = plan.devices.find((x) => x.id === deviceId);
  if (!d || channel < 0 || channel >= d.channels.length) return [];
  d.channels[channel] = { positionId: ref.positionId, instance: ref.instance };
  const pos = plan.positions.find((p) => p.id === ref.positionId);
  if (!pos || pos.count < 2) return [];
  const used = isSensor(d.type) ? sensorAssignments(plan) : channelAssignments(plan);
  const open: number[] = [];
  for (let i = 1; i < pos.count; i++) {
    const inst = (ref.instance + i) % pos.count;
    if (!used.has(instanceKey(pos.id, inst))) open.push(inst);
  }
  const added: number[] = [];
  for (let c = channel + 1; c < d.channels.length && open.length; c++) {
    if (d.channels[c]) continue;
    d.channels[c] = { positionId: pos.id, instance: open.shift()! };
    added.push(c);
  }
  return added;
}

/** Entfernt Kanalbelegungen, deren Funktion es nicht mehr gibt */
export function clearOrphanChannels(plan: Plan): number {
  const valid = new Set(functionInstances(plan).map((f) => f.key));
  let n = 0;
  for (const d of plan.devices) {
    d.channels = d.channels.map((c) => {
      if (c && !valid.has(instanceKey(c.positionId, c.instance))) {
        n++;
        return null;
      }
      return c;
    });
  }
  return n;
}

export interface BomLine {
  type: DeviceType;
  manufacturer: string;
  article: string;
  channels: number;
  count: number;
  names: string[];
  te: number | null;
  /** Einzelpreise (aus dem ersten Aktor der Zeile) */
  priceBuy: number | null;
  priceList: number | null;
}

/** Summen der Stückliste; Preise/TE zählen nur, wo sie angegeben sind */
export interface BomTotals {
  devices: number;
  te: number;
  priceBuy: number;
  priceList: number;
  /** Aktoren ohne Preis- bzw. TE-Angabe */
  missingPrice: number;
  missingTe: number;
}

export function bomTotals(lines: BomLine[]): BomTotals {
  const t: BomTotals = {
    devices: 0,
    te: 0,
    priceBuy: 0,
    priceList: 0,
    missingPrice: 0,
    missingTe: 0,
  };
  for (const l of lines) {
    t.devices += l.count;
    if (l.te !== null) t.te += l.te * l.count;
    else t.missingTe += l.count;
    if (l.priceBuy !== null) t.priceBuy += l.priceBuy * l.count;
    if (l.priceList !== null) t.priceList += l.priceList * l.count;
    if (l.priceBuy === null && l.priceList === null) t.missingPrice += l.count;
  }
  t.priceBuy = Math.round(t.priceBuy * 100) / 100;
  t.priceList = Math.round(t.priceList * 100) / 100;
  return t;
}

/** Belegte Teilungseinheiten je Verteiler */
export function cabinetWidth(devices: Device[]): number {
  return devices.reduce((n, d) => n + (d.te ?? 0), 0);
}

/** Stückliste: gleiche Aktoren (Typ, Artikel, Kanalzahl) zusammengefasst */
export function billOfMaterials(plan: Plan): BomLine[] {
  const map = new Map<string, BomLine>();
  for (const d of plan.devices) {
    const k = `${d.type}|${d.manufacturer.toLowerCase()}|${d.article.toLowerCase()}|${d.channels.length}`;
    const line = map.get(k) ?? {
      type: d.type,
      manufacturer: d.manufacturer,
      article: d.article,
      channels: d.channels.length,
      count: 0,
      names: [],
      te: d.te,
      priceBuy: d.priceBuy,
      priceList: d.priceList,
    };
    line.count++;
    line.names.push(d.name);
    map.set(k, line);
  }
  return [...map.values()];
}

/** Belegungsstatistik eines Aktors */
export function deviceUsage(d: Device): { used: number; free: number } {
  const used = d.channels.filter(Boolean).length;
  return { used, free: d.channels.length - used };
}
