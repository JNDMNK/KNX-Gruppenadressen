import { addressId, compareAddress, generatePlan, type PlannedAddress } from './planning.js';
import type { AddressOverride, GroupAddress, Plan } from './schemas/projects.js';
import { ADDRESS_LIMITS } from './schemas/templates.js';

/** Aktionen für mehrere ausgewählte Adressen auf einmal */
export type BulkOp =
  | { type: 'dpt'; dpt: string }
  | { type: 'replace'; search: string; replace: string; caseSensitive?: boolean }
  | { type: 'renumber'; start: GroupAddress }
  | { type: 'delete' }
  | { type: 'reset' };

export interface BulkResult {
  plan: Plan;
  changed: number;
  /** z. B. 'overflow', wenn die Adressen beim Neu-Nummerieren nicht in den Block passen */
  error?: 'overflow' | 'empty_name';
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Ersetzt in einem Namen (alle Vorkommen); liefert null, wenn nichts passt */
export function replaceInName(
  name: string,
  search: string,
  replace: string,
  caseSensitive = false,
): string | null {
  if (!search) return null;
  const re = new RegExp(escapeRe(search), caseSensitive ? 'g' : 'gi');
  if (!re.test(name)) return null;
  return name.replace(re, () => replace).trim();
}

/**
 * Wendet eine Aktion auf die Adressen mit den angegebenen Schlüsseln an. Erzeugte Adressen
 * erhalten manuelle Änderungen (Overrides), eigene Adressen werden direkt geändert.
 * Overrides, die dem erzeugten Wert entsprechen, werden entfernt.
 */
export function applyBulk(plan: Plan, keys: string[], op: BulkOp): BulkResult {
  const next: Plan = structuredClone(plan);
  const wanted = new Set(keys);
  const result = generatePlan(plan);
  const selected = result.all
    .filter((a) => wanted.has(a.key) && !a.deleted)
    .sort((x, y) => compareAddress(x.address, y.address));
  if (!selected.length) return { plan, changed: 0 };

  // Erzeugte Werte ohne die Overrides der Auswahl (zum Vergleich)
  const plain = structuredClone(plan);
  for (const k of wanted) delete plain.overrides[k];
  const generated = new Map(generatePlan(plain).all.map((a) => [a.key, a]));

  // Neue Adressen fortlaufend ab Start, belegte Adressen anderer überspringen
  const newAddress = new Map<string, GroupAddress>();
  if (op.type === 'renumber') {
    const max = plan.addressScheme === 'three_level' ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
    const taken = new Set(
      result.addresses.filter((a) => !wanted.has(a.key)).map((a) => addressId(a.address)),
    );
    let sub = op.start.sub;
    const middle = plan.addressScheme === 'three_level' ? op.start.middle : null;
    for (const a of selected) {
      while (taken.has(addressId({ main: op.start.main, middle, sub }))) sub++;
      if (sub > max) return { plan, changed: 0, error: 'overflow' };
      newAddress.set(a.key, { main: op.start.main, middle, sub });
      sub++;
    }
  }

  let changed = 0;
  let emptyName = false;
  for (const a of selected) {
    if (a.kind === 'free') {
      const id = a.key.slice('free:'.length);
      const idx = next.freeAddresses.findIndex((f) => f.id === id);
      const f = next.freeAddresses[idx];
      if (!f) continue;
      if (op.type === 'dpt' && f.dpt !== op.dpt) {
        f.dpt = op.dpt;
        changed++;
      } else if (op.type === 'replace') {
        const n = replaceInName(f.name, op.search, op.replace, op.caseSensitive);
        if (n === null) continue;
        if (!n) {
          emptyName = true;
          continue;
        }
        if (n !== f.name) {
          f.name = n;
          changed++;
        }
      } else if (op.type === 'renumber') {
        const na = newAddress.get(a.key)!;
        if (compareAddress(na, f.address) !== 0) {
          f.address = na;
          changed++;
        }
      } else if (op.type === 'delete') {
        next.freeAddresses.splice(idx, 1);
        changed++;
      }
      continue;
    }

    const gen: PlannedAddress | undefined = generated.get(a.key);
    const before = JSON.stringify(next.overrides[a.key] ?? {});
    const o: AddressOverride = { ...(next.overrides[a.key] ?? {}) };
    if (op.type === 'dpt') {
      o.dpt = op.dpt;
      if (gen && gen.dpt === op.dpt) delete o.dpt;
    } else if (op.type === 'replace') {
      const n = replaceInName(a.name, op.search, op.replace, op.caseSensitive);
      if (n === null) continue;
      if (!n) {
        emptyName = true;
        continue;
      }
      o.name = n;
      if (gen && gen.name === n) delete o.name;
    } else if (op.type === 'renumber') {
      const na = newAddress.get(a.key)!;
      o.address = na;
      if (gen && compareAddress(gen.address, na) === 0) delete o.address;
    } else if (op.type === 'delete') {
      o.deleted = true;
    } else if (op.type === 'reset') {
      delete o.name;
      delete o.address;
      delete o.dpt;
    }
    if (Object.keys(o).length) next.overrides[a.key] = o;
    else delete next.overrides[a.key];
    if (JSON.stringify(next.overrides[a.key] ?? {}) !== before) changed++;
  }
  return {
    plan: next,
    changed,
    ...(emptyName && changed === 0 ? { error: 'empty_name' as const } : {}),
  };
}
