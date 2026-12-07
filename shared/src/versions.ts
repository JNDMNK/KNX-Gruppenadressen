import { compareAddress, generatePlan, type PlannedAddress } from './planning.js';
import type { Plan } from './schemas/projects.js';

/** Eine Adresse im Vergleich (Objekt oder eigene Adresse) */
export interface DiffAddress {
  key: string;
  text: string;
  name: string;
  dpt: string;
  room: string;
}

export type DiffField = 'address' | 'name' | 'dpt' | 'description';

export interface DiffChange {
  key: string;
  before: DiffAddress;
  after: DiffAddress;
  fields: DiffField[];
}

export interface PlanDiff {
  added: DiffAddress[];
  removed: DiffAddress[];
  changed: DiffChange[];
  summary: {
    added: number;
    removed: number;
    /** Adresse geändert */
    moved: number;
    renamed: number;
    dptChanged: number;
    unchanged: number;
    reservesBefore: number;
    reservesAfter: number;
    roomsAdded: string[];
    roomsRemoved: string[];
    /** Adressen insgesamt (ohne Reserven) */
    totalBefore: number;
    totalAfter: number;
  };
}

function toDiff(a: PlannedAddress): DiffAddress {
  return { key: a.key, text: a.text, name: a.name, dpt: a.dpt, room: a.room };
}

function roomNames(plan: Plan): Map<string, string> {
  const floors = new Map(plan.floors.map((f) => [f.id, f]));
  return new Map(
    plan.rooms.map((r) => {
      const f = r.floorId ? floors.get(r.floorId) : undefined;
      return [r.id, f ? `${f.short || f.name} ${r.name}` : r.name];
    }),
  );
}

/**
 * Vergleicht zwei Planstände. Objekte werden über ihren stabilen Schlüssel
 * (Position, Instanz, Objekt) zugeordnet, eigene Adressen über ihre ID.
 * Reserven werden nur gezählt.
 */
export function diffPlans(before: Plan, after: Plan): PlanDiff {
  const a = generatePlan(before).addresses;
  const b = generatePlan(after).addresses;
  const real = (x: PlannedAddress) => x.kind !== 'reserve';
  const mapA = new Map(a.filter(real).map((x) => [x.key, x]));
  const mapB = new Map(b.filter(real).map((x) => [x.key, x]));

  const added: PlannedAddress[] = [];
  const removed: PlannedAddress[] = [];
  const changed: { a: PlannedAddress; b: PlannedAddress; fields: DiffField[] }[] = [];
  let unchanged = 0;

  for (const [key, nb] of mapB) {
    const na = mapA.get(key);
    if (!na) {
      added.push(nb);
      continue;
    }
    const fields: DiffField[] = [];
    if (compareAddress(na.address, nb.address) !== 0) fields.push('address');
    if (na.name !== nb.name) fields.push('name');
    if (na.dpt !== nb.dpt) fields.push('dpt');
    if (na.description !== nb.description) fields.push('description');
    if (fields.length) changed.push({ a: na, b: nb, fields });
    else unchanged++;
  }
  for (const [key, na] of mapA) if (!mapB.has(key)) removed.push(na);

  const byAddr = (x: PlannedAddress, y: PlannedAddress) => compareAddress(x.address, y.address);
  added.sort(byAddr);
  removed.sort(byAddr);
  changed.sort((x, y) => byAddr(x.b, y.b));

  const ra = roomNames(before);
  const rb = roomNames(after);
  const count = (f: DiffField) => changed.filter((c) => c.fields.includes(f)).length;

  return {
    added: added.map(toDiff),
    removed: removed.map(toDiff),
    changed: changed.map((c) => ({
      key: c.b.key,
      before: toDiff(c.a),
      after: toDiff(c.b),
      fields: c.fields,
    })),
    summary: {
      added: added.length,
      removed: removed.length,
      moved: count('address'),
      renamed: count('name'),
      dptChanged: count('dpt'),
      unchanged,
      reservesBefore: a.length - mapA.size,
      reservesAfter: b.length - mapB.size,
      roomsAdded: [...rb].filter(([id]) => !ra.has(id)).map(([, n]) => n),
      roomsRemoved: [...ra].filter(([id]) => !rb.has(id)).map(([, n]) => n),
      totalBefore: mapA.size,
      totalAfter: mapB.size,
    },
  };
}

/** Ohne Unterschiede? */
export function diffIsEmpty(d: PlanDiff): boolean {
  const s = d.summary;
  return (
    s.added + s.removed + d.changed.length === 0 &&
    s.reservesBefore === s.reservesAfter &&
    s.roomsAdded.length + s.roomsRemoved.length === 0
  );
}
