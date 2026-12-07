import { orderedPositions, positionLabels } from './planning.js';
import type { ChannelRef, Device, DeviceType, Plan } from './schemas/projects.js';
import type { TemplateIcon } from './schemas/templates.js';

/** Welche Funktionsarten (Vorlagen-Icon) zu welchem Aktortyp passen */
export const DEVICE_ICONS: Record<DeviceType, TemplateIcon[] | null> = {
  switch: ['light', 'socket', 'fan', 'generic'],
  dimmer: ['dimmer'],
  blind: ['blind', 'window'],
  heating: ['heating'],
  input: ['sensor', 'window'],
  other: null,
};

/** Übliche Kanalzahlen für die Auswahl beim Anlegen */
export const DEVICE_PRESETS: Record<DeviceType, number[]> = {
  switch: [4, 8, 12, 16, 20, 24],
  dimmer: [1, 2, 4, 6, 8],
  blind: [4, 8, 16],
  heating: [6, 8, 12, 16],
  input: [4, 8, 16],
  other: [1, 2, 4, 8, 16],
};

/** Kanalbezeichnung: A, B, C … (bis 26 Kanäle), sonst 1, 2, 3 … */
export function channelLabel(index: number, total: number): string {
  return total <= 26 ? String.fromCharCode(65 + index) : String(index + 1);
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

/** Wo ist welche Instanz belegt? Schlüssel = instanceKey */
export function channelAssignments(plan: Plan): Map<string, ChannelAssignment> {
  const map = new Map<string, ChannelAssignment>();
  for (const d of plan.devices) {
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
    for (let i = 0; i < d.channels.length; i++) {
      if (d.channels[i]) continue;
      const idx = open.findIndex((f) => deviceFits(d.type, f.icon));
      if (idx < 0) break;
      const f = open.splice(idx, 1)[0]!;
      d.channels[i] = { positionId: f.positionId, instance: f.instance } satisfies ChannelRef;
      n++;
    }
  }
  return n;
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
  article: string;
  channels: number;
  count: number;
  names: string[];
}

/** Stückliste: gleiche Aktoren (Typ, Artikel, Kanalzahl) zusammengefasst */
export function billOfMaterials(plan: Plan): BomLine[] {
  const map = new Map<string, BomLine>();
  for (const d of plan.devices) {
    const k = `${d.type}|${d.article.toLowerCase()}|${d.channels.length}`;
    const line = map.get(k) ?? {
      type: d.type,
      article: d.article,
      channels: d.channels.length,
      count: 0,
      names: [],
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
