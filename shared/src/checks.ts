import {
  channelAssignments,
  daliLines,
  functionInstances,
  instanceKey,
  isActuator,
  orphanChannels,
  sensorAssignments,
} from './devices.js';
import { findDpt } from './dpt.js';
import { generatePlan, type PlannedAddress, type PlanResult } from './planning.js';
import { DALI_ECG_PER_LINE, type Plan } from './schemas/projects.js';
import { ADDRESS_LIMITS } from './schemas/templates.js';
import { BUS_LOAD_WARN, LINE_SEGMENT_DEVICES, topology } from './topology.js';

/** Ab dieser Zahl freier Untergruppen wird vor einem vollen Block gewarnt */
export const BLOCK_WARN_FREE = 16;
const MAX_DUPLICATE_HINTS = 20;

export type CheckType =
  | 'no_dpt'
  | 'unknown_dpt'
  | 'no_name'
  | 'duplicate_name'
  | 'block_full'
  | 'empty_room'
  | 'no_channel'
  | 'orphan_channel'
  | 'dali_line_full'
  | 'line_full'
  | 'bus_overload'
  | 'bus_load_high'
  | 'no_supply'
  | 'pa_duplicate'
  | 'pa_invalid';

export interface PlanCheck {
  type: CheckType;
  level: 'warning' | 'info';
  /** Werte für den Hinweistext */
  params: Record<string, string | number>;
  /** Betroffene Adressen (Schlüssel) zum Anzeigen in der Liste */
  keys: string[];
}

const real = (a: PlannedAddress) => a.kind !== 'reserve';

/**
 * Plausibilitätsprüfung: Hinweise, die keine harten Konflikte sind, aber beim
 * Import in die ETS oder bei späteren Erweiterungen stören können.
 */
export function checkPlan(plan: Plan, result: PlanResult = generatePlan(plan)): PlanCheck[] {
  const checks: PlanCheck[] = [];
  const addrs = result.addresses.filter(real);

  const noDpt = addrs.filter((a) => !a.dpt);
  if (noDpt.length) {
    checks.push({
      type: 'no_dpt',
      level: 'warning',
      params: { count: noDpt.length },
      keys: noDpt.map((a) => a.key),
    });
  }

  const unknown = addrs.filter((a) => a.dpt && !findDpt(a.dpt));
  if (unknown.length) {
    checks.push({
      type: 'unknown_dpt',
      level: 'warning',
      params: { count: unknown.length, dpt: [...new Set(unknown.map((a) => a.dpt))].join(', ') },
      keys: unknown.map((a) => a.key),
    });
  }

  const noName = addrs.filter((a) => !a.name.trim());
  if (noName.length) {
    checks.push({
      type: 'no_name',
      level: 'warning',
      params: { count: noName.length },
      keys: noName.map((a) => a.key),
    });
  }

  // Gleiche Namen auf verschiedenen Adressen (in der ETS kaum zu unterscheiden)
  const byName = new Map<string, PlannedAddress[]>();
  for (const a of addrs) {
    const n = a.name.trim().toLowerCase();
    if (!n) continue;
    const list = byName.get(n) ?? [];
    list.push(a);
    byName.set(n, list);
  }
  const dupes = [...byName.values()].filter((l) => l.length > 1);
  for (const l of dupes.slice(0, MAX_DUPLICATE_HINTS)) {
    checks.push({
      type: 'duplicate_name',
      level: 'warning',
      params: { name: l[0]!.name.trim(), addresses: l.map((a) => a.text).join(', ') },
      keys: l.map((a) => a.key),
    });
  }

  // Fast volle Blöcke (Mittelgruppe bzw. Hauptgruppe bei 2-stufig)
  const three = plan.addressScheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const blocks: { text: string; name: string; list: PlannedAddress[] }[] = [];
  for (const m of result.tree) {
    if (three) {
      for (const g of m.middles) {
        blocks.push({ text: `${m.main}/${g.middle}`, name: g.name, list: g.addresses });
      }
    } else if (m.addresses.length) {
      blocks.push({ text: `${m.main}`, name: m.name, list: m.addresses });
    }
  }
  for (const b of blocks) {
    if (!b.list.length) continue;
    const highest = Math.max(...b.list.map((a) => a.address.sub));
    const free = maxSub - highest;
    // Überlauf meldet bereits die Konfliktprüfung
    if (free >= 0 && free < BLOCK_WARN_FREE) {
      checks.push({
        type: 'block_full',
        level: 'warning',
        params: { block: b.text, name: b.name, free },
        keys: b.list.map((a) => a.key),
      });
    }
  }

  // Räume ohne Adressen
  const used = new Set(result.addresses.map((a) => `${a.floor}|${a.room}`));
  const floors = new Map(plan.floors.map((f) => [f.id, f.name]));
  const empty = plan.rooms
    .filter((r) => !used.has(`${(r.floorId && floors.get(r.floorId)) || ''}|${r.name}`))
    .map((r) => r.name);
  if (empty.length) {
    checks.push({
      type: 'empty_room',
      level: 'info',
      params: { count: empty.length, rooms: empty.join(', ') },
      keys: [],
    });
  }

  // Aktorkanäle (nur wenn Aktoren geplant sind)
  if (plan.devices.some((d) => isActuator(d.type))) {
    const assigned = channelAssignments(plan);
    const sensed = sensorAssignments(plan);
    // Sensor-Funktionen (Präsenz, Wetter …) brauchen keinen Aktor, wenn ein Sensor sie liefert
    const open = functionInstances(plan).filter(
      (f) => !assigned.has(f.key) && !(f.icon === 'sensor' && sensed.has(f.key)),
    );
    if (open.length) {
      const openKeys = new Set(open.map((f) => instanceKey(f.positionId, f.instance)));
      checks.push({
        type: 'no_channel',
        level: 'info',
        params: { count: open.length },
        keys: result.addresses
          .filter(
            (a) =>
              a.positionId &&
              // Adress-Instanzen zählen ab 1, Funktionsinstanzen ab 0
              openKeys.has(instanceKey(a.positionId, a.instance - 1)),
          )
          .map((a) => a.key),
      });
    }
  }
  if (plan.devices.length) {
    const orphans = orphanChannels(plan);
    if (orphans.length) {
      checks.push({
        type: 'orphan_channel',
        level: 'warning',
        params: { count: orphans.length },
        keys: [],
      });
    }
    for (const d of plan.devices) {
      for (const l of daliLines(d)) {
        if (l.ecg > DALI_ECG_PER_LINE) {
          checks.push({
            type: 'dali_line_full',
            level: 'warning',
            params: { device: d.name, line: l.line, ecg: l.ecg, max: DALI_ECG_PER_LINE },
            keys: [],
          });
        }
      }
    }
  }

  // Topologie: Teilnehmer je Linie, Buslast, physikalische Adressen
  if (plan.devices.length || plan.lines.length) {
    const topo = topology(plan);
    for (const l of topo.lines) {
      const line = l.key;
      const count = l.count;
      if (count > LINE_SEGMENT_DEVICES) {
        checks.push({
          type: 'line_full',
          level: 'warning',
          params: { line, count, max: LINE_SEGMENT_DEVICES },
          keys: [],
        });
      }
      const pct = l.load === null ? 0 : Math.round(l.load * 100);
      const load = { line, ma: l.busMa, supply: l.supplyMa ?? 0, pct };
      if (l.load !== null && l.load > 1) {
        checks.push({ type: 'bus_overload', level: 'warning', params: load, keys: [] });
      } else if (l.load !== null && l.load > BUS_LOAD_WARN) {
        checks.push({ type: 'bus_load_high', level: 'info', params: load, keys: [] });
      }
      if (l.supplyMa === null && l.busMa > 0) {
        checks.push({ type: 'no_supply', level: 'info', params: { line, ma: l.busMa }, keys: [] });
      }
      if (l.duplicates.length) {
        checks.push({
          type: 'pa_duplicate',
          level: 'warning',
          params: { addresses: l.duplicates.map((n) => `${line}.${n}`).join(', ') },
          keys: [],
        });
      }
    }
    if (topo.invalid.length) {
      checks.push({
        type: 'pa_invalid',
        level: 'warning',
        params: {
          count: topo.invalid.length,
          devices: topo.invalid.map((d) => `${d.name} (${d.physicalAddress})`).join(', '),
        },
        keys: [],
      });
    }
  }

  return checks;
}
