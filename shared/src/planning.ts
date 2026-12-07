import { renderName } from './naming.js';
import type { FreeAddress, GroupAddress, Plan, Position } from './schemas/projects.js';
import {
  ADDRESS_LIMITS,
  normalizeReserves,
  type AddressScheme,
  type FunctionTemplateData,
} from './schemas/templates.js';

export type AddressKind = 'object' | 'reserve' | 'free';

export interface PlannedAddress {
  /** Stabiler Schlüssel: "<positionId>:<instanz>:o<objekt>" bzw. ":r<n>", Blockreserve "<positionId>:end:r<n>", frei "free:<id>" */
  key: string;
  kind: AddressKind;
  positionId: string | null;
  /** 1-basierte Instanznummer, 0 bei Blockreserve und freien Adressen */
  instance: number;
  address: GroupAddress;
  /** formatierte Adresse "1/2/3" bzw. "1/3" */
  text: string;
  name: string;
  dpt: string;
  description: string;
  functionName: string;
  label: string;
  floor: string;
  room: string;
  color: string;
  /** Welche Felder manuell geändert wurden */
  overridden: { name: boolean; address: boolean; dpt: boolean };
  /** Generierte Adresse, die gelöscht wurde (belegt weiterhin ihren Platz) */
  deleted: boolean;
}

export type ConflictType = 'duplicate' | 'overflow' | 'missing_floor' | 'missing_room';

export interface PlanConflict {
  type: ConflictType;
  text: string;
  keys: string[];
  positionId: string | null;
}

export interface GroupNode {
  main: number;
  name: string;
  middles: { middle: number; name: string; addresses: PlannedAddress[] }[];
  /** nur bei 2-stufig */
  addresses: PlannedAddress[];
}

export interface PlanResult {
  addresses: PlannedAddress[];
  /** inkl. gelöschter generierter Adressen */
  all: PlannedAddress[];
  conflicts: PlanConflict[];
  /** Overrides, zu denen es keine generierte Adresse mehr gibt */
  orphans: string[];
  tree: GroupNode[];
  count: { objects: number; reserves: number; free: number };
}

export function formatAddress(a: GroupAddress, scheme: AddressScheme): string {
  return scheme === 'two_level' || a.middle === null
    ? `${a.main}/${a.sub}`
    : `${a.main}/${a.middle}/${a.sub}`;
}

/** Parst "1/2/3" (3-stufig) oder "1/3" (2-stufig); null bei ungültiger Eingabe */
export function parseAddress(text: string, scheme: AddressScheme): GroupAddress | null {
  const parts = text.trim().split('/');
  if (!parts.every((p) => /^\d{1,4}$/.test(p))) return null;
  const n = parts.map(Number);
  if (scheme === 'three_level') {
    if (n.length !== 3) return null;
    const [main, middle, sub] = n as [number, number, number];
    if (main > ADDRESS_LIMITS.main || middle > ADDRESS_LIMITS.middle || sub > ADDRESS_LIMITS.sub3)
      return null;
    return { main, middle, sub };
  }
  if (n.length !== 2) return null;
  const [main, sub] = n as [number, number];
  if (main > ADDRESS_LIMITS.main || sub > ADDRESS_LIMITS.sub2) return null;
  return { main, middle: null, sub };
}

export function addressId(a: GroupAddress): string {
  return `${a.main}/${a.middle ?? '-'}/${a.sub}`;
}

export function compareAddress(a: GroupAddress, b: GroupAddress): number {
  return a.main - b.main || (a.middle ?? 0) - (b.middle ?? 0) || a.sub - b.sub;
}

/** Beschriftungen der Instanzen: fehlende werden aus der ersten bzw. dem Vorlagennamen nummeriert */
export function instanceLabels(
  p: Pick<Position, 'count' | 'labels' | 'template'>,
  fallback?: string,
): string[] {
  const labels = p.labels.map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < p.count; i++) {
    if (labels.length >= p.count) out.push(labels[i]!);
    else if (labels.length > 1 && i < labels.length) out.push(labels[i]!);
    else {
      const base = labels[0] ?? fallback ?? p.template.name;
      out.push(p.count > 1 ? `${base} ${i + 1}` : base);
    }
  }
  return out;
}

/** Standard-Beschriftung einer Position: Vorlagenname plus Raum, z. B. „Licht dimmbar Wohnen“ */
export function defaultLabel(
  plan: Pick<Plan, 'rooms'>,
  p: Pick<Position, 'roomId' | 'template'>,
): string {
  const room = p.roomId ? plan.rooms.find((r) => r.id === p.roomId) : undefined;
  return room ? `${p.template.name} ${room.name}` : p.template.name;
}

/** Beschriftungen der Instanzen einer Position im Plan (mit Raum-Standard) */
export function positionLabels(plan: Pick<Plan, 'rooms'>, p: Position): string[] {
  return instanceLabels(p, defaultLabel(plan, p));
}

/**
 * Positionen in Gebäudereihenfolge: zuerst Positionen ohne Geschoss/Raum (zentral), dann je
 * Geschoss die Positionen ohne Raum und die Räume in ihrer Reihenfolge; Räume ohne Geschoss am Ende.
 * Innerhalb eines Raums bleibt die Reihenfolge der Positionen erhalten.
 */
export function orderedPositions(plan: Pick<Plan, 'floors' | 'rooms' | 'positions'>): Position[] {
  const floorIdx = new Map(plan.floors.map((f, i) => [f.id, i]));
  const roomIdx = new Map(plan.rooms.map((r, i) => [r.id, i]));
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const nFloors = plan.floors.length;
  const rank = (p: Position): [number, number] => {
    const room = p.roomId ? rooms.get(p.roomId) : undefined;
    if (room)
      return [
        room.floorId ? (floorIdx.get(room.floorId) ?? nFloors) : nFloors,
        roomIdx.get(room.id) ?? 0,
      ];
    if (p.floorId && floorIdx.has(p.floorId)) return [floorIdx.get(p.floorId)!, -1];
    return [-1, -1];
  };
  return plan.positions
    .map((p, i) => ({ p, i, r: rank(p) }))
    .sort((a, b) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.i - b.i)
    .map((x) => x.p);
}

interface Block {
  main: number;
  middle: number | null;
  middleName: string;
}

/**
 * Erzeugt alle Gruppenadressen eines Plans.
 * Adressen werden pro Block (HG/MG) fortlaufend ab `firstSub` vergeben; fest zugewiesene
 * (manuell verschobene oder freie) Adressen werden dabei übersprungen.
 */
export function generatePlan(plan: Plan): PlanResult {
  const scheme = plan.addressScheme;
  const three = scheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const floors = new Map(plan.floors.map((f) => [f.id, f]));
  const rooms = new Map(plan.rooms.map((r) => [r.id, r]));
  const conflicts: PlanConflict[] = [];

  // Fest belegte Adressen (manuell verschoben oder frei angelegt)
  const fixed = new Set<string>();
  for (const o of Object.values(plan.overrides))
    if (o.address) fixed.add(addressId(norm(o.address)));
  for (const f of plan.freeAddresses) fixed.add(addressId(norm(f.address)));

  function norm(a: GroupAddress): GroupAddress {
    return three ? { ...a, middle: a.middle ?? 0 } : { ...a, middle: null };
  }

  const cursors = new Map<string, number>();
  const middleNames = new Map<string, string>();

  function next(block: Block): GroupAddress {
    const bid = `${block.main}/${block.middle ?? '-'}`;
    let sub = cursors.get(bid) ?? plan.firstSub;
    while (fixed.has(`${bid}/${sub}`)) sub++;
    cursors.set(bid, sub + 1);
    return { main: block.main, middle: block.middle, sub };
  }

  const all: PlannedAddress[] = [];
  const mainName = (n: number) => plan.mainGroups.find((m) => m.number === n)?.name ?? '';

  for (const p of orderedPositions(plan)) {
    const t = p.template;
    const floor = p.floorId ? floors.get(p.floorId) : undefined;
    const room = p.roomId ? rooms.get(p.roomId) : undefined;
    const roomFloor = room?.floorId ? floors.get(room.floorId) : undefined;
    const effFloor = floor ?? roomFloor;

    let middle: number | null = null;
    let middleName = '';
    if (three) {
      switch (t.middleGroupMode) {
        case 'fixed':
          middle = t.middleGroup ?? 0;
          middleName = t.middleGroupName;
          break;
        case 'per_floor':
          if (effFloor) {
            middle = effFloor.middleGroup;
            middleName = effFloor.name;
          } else {
            middle = p.middleGroup ?? 0;
            conflicts.push({ type: 'missing_floor', text: t.name, keys: [], positionId: p.id });
          }
          break;
        case 'per_room':
          if (room) {
            middle = room.middleGroup;
            middleName = room.name;
          } else {
            middle = p.middleGroup ?? 0;
            conflicts.push({ type: 'missing_room', text: t.name, keys: [], positionId: p.id });
          }
          break;
        case 'free':
          middle = p.middleGroup ?? 0;
          break;
      }
    }
    const block: Block = { main: t.mainGroup, middle, middleName };
    if (three && middleName && !middleNames.has(`${block.main}/${middle}`)) {
      middleNames.set(`${block.main}/${middle}`, middleName);
    }

    const labels = instanceLabels(p, room ? `${t.name} ${room.name}` : t.name);
    const base = {
      positionId: p.id,
      functionName: t.name,
      floor: effFloor?.name ?? '',
      room: room?.name ?? '',
      color: t.color,
    };
    const vars = {
      raum: room?.name ?? '',
      geschoss: effFloor?.short || effFloor?.name || '',
      gewerk: mainName(t.mainGroup),
      kuerzel: t.abbreviation,
    };

    labels.forEach((label, i) => {
      const instance = i + 1;
      // Schlüssel je Art fortlaufend (o0, o1 … / r0, r1 …), damit manuelle Änderungen beim
      // Verschieben von Reserven innerhalb der Liste an ihren Objekten hängen bleiben
      let oi = 0;
      let ri = 0;
      const reserve = (name: string) => {
        all.push({
          ...base,
          key: `${p.id}:${instance}:r${ri++}`,
          kind: 'reserve',
          instance,
          address: next(block),
          text: '',
          name,
          dpt: '',
          description: '',
          label,
          overridden: { name: false, address: false, dpt: false },
          deleted: false,
        });
      };
      for (const o of t.objects) {
        if (o.kind === 'reserve') {
          // Eigene Namen werden unverändert übernommen (ohne Namensmuster, Suffix oder Nummer)
          reserve(o.description.trim() || `Reserve ${label}`);
          continue;
        }
        all.push({
          ...base,
          key: `${p.id}:${instance}:o${oi++}`,
          kind: 'object',
          instance,
          address: next(block),
          text: '',
          name: renderName(t.namePattern, {
            ...vars,
            name: label,
            suffix: o.suffix,
            nr: instance,
            beschreibung: o.description,
          }),
          dpt: o.dpt,
          description: o.description,
          label,
          overridden: { name: false, address: false, dpt: false },
          deleted: false,
        });
      }
      // Altformat: Reserven je Instanz am Ende
      for (let r = 0; r < t.reservePerInstance; r++) {
        reserve(reserveName(t.reserveNames, r, `Reserve ${label}`));
      }
    });
    for (let r = 0; r < t.reserveAtEnd; r++) {
      all.push({
        ...base,
        key: `${p.id}:end:r${r}`,
        kind: 'reserve',
        instance: 0,
        address: next(block),
        text: '',
        name: reserveName(t.reserveEndNames, r, `Reserve ${t.name}`),
        dpt: '',
        description: '',
        label: '',
        overridden: { name: false, address: false, dpt: false },
        deleted: false,
      });
    }
  }

  // Overrides anwenden
  const used = new Set<string>();
  for (const a of all) {
    const o = plan.overrides[a.key];
    if (!o) continue;
    used.add(a.key);
    if (o.name !== undefined) {
      a.name = o.name;
      a.overridden.name = true;
    }
    if (o.address) {
      a.address = norm(o.address);
      a.overridden.address = true;
    }
    if (o.dpt !== undefined) {
      a.dpt = o.dpt;
      a.overridden.dpt = true;
    }
    if (o.deleted) a.deleted = true;
  }
  const orphans = Object.keys(plan.overrides).filter((k) => !used.has(k));

  for (const f of plan.freeAddresses) {
    const fa = freeToPlanned(f, norm);
    const room = f.roomId ? rooms.get(f.roomId) : undefined;
    if (room) {
      fa.room = room.name;
      fa.floor = (room.floorId ? floors.get(room.floorId)?.name : '') ?? '';
    }
    all.push(fa);
  }

  for (const a of all) a.text = formatAddress(a.address, scheme);

  const visible = all.filter((a) => !a.deleted);

  // Konflikte: Überlauf und doppelte Adressen
  const overflow = visible.filter((a) => a.address.sub > maxSub);
  if (overflow.length) {
    conflicts.push({
      type: 'overflow',
      text: overflow[0]!.text,
      keys: overflow.map((a) => a.key),
      positionId: null,
    });
  }
  const byAddr = new Map<string, PlannedAddress[]>();
  for (const a of visible) {
    const id = addressId(a.address);
    byAddr.set(id, [...(byAddr.get(id) ?? []), a]);
  }
  for (const list of byAddr.values()) {
    if (list.length > 1) {
      conflicts.push({
        type: 'duplicate',
        text: list[0]!.text,
        keys: list.map((a) => a.key),
        positionId: null,
      });
    }
  }

  const sorted = [...visible].sort((a, b) => compareAddress(a.address, b.address));
  const tree = buildTree(sorted, plan, middleNames, mainName);

  return {
    addresses: sorted,
    all,
    conflicts,
    orphans,
    tree,
    count: {
      objects: visible.filter((a) => a.kind === 'object').length,
      reserves: visible.filter((a) => a.kind === 'reserve').length,
      free: visible.filter((a) => a.kind === 'free').length,
    },
  };
}

function canonical(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    return Object.fromEntries(
      Object.keys(v as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
    );
  }
  return v;
}

/**
 * Unterscheidet sich die Momentaufnahme einer Position von der aktuellen Funktionsvorlage?
 * Verglichen wird nur der Inhalt (ohne IDs/Zeitstempel); fehlende Felder älterer
 * Momentaufnahmen zählen wie ihre Standardwerte.
 */
export function templateDiffers(snapshot: object, current: object): boolean {
  const pick = (t: object) => {
    const {
      sourceId: _s,
      id: _i,
      guidelineId: _g,
      sortOrder: _o,
      updatedAt: _u,
      ...rest
    } = t as Record<string, unknown>;
    const full = {
      reservePerInstance: 0,
      reserveNames: [],
      reserveEndNames: [],
      ...rest,
      objects: ((rest.objects as Record<string, unknown>[] | undefined) ?? []).map((o) => ({
        kind: 'object',
        ...o,
      })),
    } as unknown as FunctionTemplateData;
    return normalizeReserves(full);
  };
  return JSON.stringify(canonical(pick(snapshot))) !== JSON.stringify(canonical(pick(current)));
}

/** Name einer Reserve: eigener Name aus der Vorlage (wörtlich) oder Standardname */
export function reserveName(names: string[] | undefined, index: number, fallback: string): string {
  return names?.[index]?.trim() || fallback;
}

function freeToPlanned(f: FreeAddress, norm: (a: GroupAddress) => GroupAddress): PlannedAddress {
  return {
    key: `free:${f.id}`,
    kind: 'free',
    positionId: null,
    instance: 0,
    address: norm(f.address),
    text: '',
    name: f.name,
    dpt: f.dpt,
    description: f.description,
    functionName: '',
    label: '',
    floor: '',
    room: '',
    color: '',
    overridden: { name: false, address: false, dpt: false },
    deleted: false,
  };
}

function buildTree(
  sorted: PlannedAddress[],
  plan: Plan,
  middleNames: Map<string, string>,
  mainName: (n: number) => string,
): GroupNode[] {
  const three = plan.addressScheme === 'three_level';
  const nodes = new Map<number, GroupNode>();
  const node = (main: number) => {
    let n = nodes.get(main);
    if (!n) {
      n = {
        main,
        name: plan.groupNames[String(main)] || mainName(main),
        middles: [],
        addresses: [],
      };
      nodes.set(main, n);
    }
    return n;
  };
  for (const a of sorted) {
    const n = node(a.address.main);
    if (!three) {
      n.addresses.push(a);
      continue;
    }
    const mg = a.address.middle ?? 0;
    let m = n.middles.find((x) => x.middle === mg);
    if (!m) {
      const key = `${a.address.main}/${mg}`;
      m = { middle: mg, name: plan.groupNames[key] || middleNames.get(key) || '', addresses: [] };
      n.middles.push(m);
    }
    m.addresses.push(a);
  }
  return [...nodes.values()].sort((a, b) => a.main - b.main);
}

/** Erzeugt eine kurze, zufällige ID (für Positionen, Geschosse, Räume) */
export function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().slice(0, 12);
  return Math.random().toString(36).slice(2, 14);
}

/** Legt für alle aktuell berechneten Adressen ein Adress-Override an (Adressen „einfrieren“) */
export function freezeAddresses(plan: Plan): Plan {
  const res = generatePlan(plan);
  const overrides = { ...plan.overrides };
  for (const a of res.all) {
    if (a.kind === 'free') continue;
    overrides[a.key] = { ...overrides[a.key], address: { ...a.address } };
  }
  return { ...plan, overrides };
}

/** Baut die Gebäudestruktur aus einer einfachen Liste (beim Anlegen eines Projekts) */
export function buildingFromList(
  floors: { name: string; short: string; rooms: string[] }[],
): Pick<Plan, 'floors' | 'rooms'> {
  const out: Pick<Plan, 'floors' | 'rooms'> = { floors: [], rooms: [] };
  floors.forEach((f, fi) => {
    const id = newId();
    out.floors.push({ id, name: f.name, short: f.short, middleGroup: Math.min(7, fi) });
    f.rooms.forEach((name, ri) => {
      out.rooms.push({ id: newId(), floorId: id, name, short: '', middleGroup: Math.min(7, ri) });
    });
  });
  return out;
}

export interface RoomGroup {
  /** Geschossname ('' = zentral) */
  floor: string;
  /** Raumname ('' = Geschoss allgemein bzw. zentral) */
  room: string;
  addresses: PlannedAddress[];
}

/**
 * Gruppiert Adressen nach Gebäude: zuerst Zentral, dann Geschoss für Geschoss
 * (allgemein, dann Raum für Raum) in der Reihenfolge des Plans; innerhalb nach Adresse.
 */
export function groupByRoom(
  plan: Pick<Plan, 'floors' | 'rooms'>,
  addresses: PlannedAddress[],
): RoomGroup[] {
  const order: RoomGroup[] = [{ floor: '', room: '', addresses: [] }];
  const index = new Map<string, RoomGroup>([['|', order[0]!]]);
  const add = (floor: string, room: string) => {
    const k = `${floor}|${room}`;
    if (!index.has(k)) {
      const g = { floor, room, addresses: [] };
      index.set(k, g);
      order.push(g);
    }
  };
  for (const f of plan.floors) {
    add(f.name, '');
    for (const r of plan.rooms) if (r.floorId === f.id) add(f.name, r.name);
  }
  // Räume ohne Geschoss
  for (const r of plan.rooms) if (!r.floorId) add('', r.name);
  for (const a of addresses) {
    const k = `${a.floor}|${a.room}`;
    if (!index.has(k)) add(a.floor, a.room);
    index.get(k)!.addresses.push(a);
  }
  for (const g of order) g.addresses.sort((x, y) => compareAddress(x.address, y.address));
  return order.filter((g) => g.addresses.length > 0);
}
