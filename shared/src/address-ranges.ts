import type { AddressRange } from './schemas/address-ranges.js';
import type { DeviceType } from './schemas/device-types.js';

/**
 * Gerätenummern-Bereiche nach Gerätetyp („Aktoren 10–100, Sensoren 120–200“).
 *
 * Für ein Gerät gelten die Regeln, die seinen Typ enthalten, die spezifischste zuerst
 * (wenigste Typen). Aus jedem Bereich fallen die Nummern heraus, die eine Regel ohne
 * diesen Typ belegt (z. B. Schaltaktoren 50–69 innerhalb von Aktoren 10–100). Ist alles
 * voll, geht es mit Nummern außerhalb aller Regeln weiter.
 */

export const ACTUATOR_TYPES: DeviceType[] = [
  'switch',
  'dimmer',
  'dali',
  'blind',
  'heating',
  'input',
  'other',
];

export interface AddressRangePreset {
  key: string;
  ranges: AddressRange[];
}

export const ADDRESS_RANGE_PRESETS: AddressRangePreset[] = [
  {
    key: 'simple',
    ranges: [
      { label: 'Systemgeräte', types: ['system'], from: 1, to: 9 },
      { label: 'Aktoren', types: [...ACTUATOR_TYPES], from: 10, to: 100 },
      { label: 'Sensoren', types: ['sensor'], from: 120, to: 200 },
    ],
  },
  {
    key: 'detailed',
    ranges: [
      { label: 'Systemgeräte', types: ['system'], from: 1, to: 9 },
      { label: 'Binäreingänge', types: ['input'], from: 10, to: 19 },
      { label: 'Dimmaktoren / DALI', types: ['dimmer', 'dali'], from: 20, to: 39 },
      { label: 'Jalousieaktoren', types: ['blind'], from: 40, to: 49 },
      { label: 'Schaltaktoren', types: ['switch'], from: 50, to: 69 },
      { label: 'Heizungsaktoren', types: ['heating'], from: 70, to: 89 },
      { label: 'Sonstige Aktoren', types: ['other'], from: 90, to: 100 },
      { label: 'Sensoren', types: ['sensor'], from: 120, to: 200 },
    ],
  },
];

const covers = (r: AddressRange, n: number) => n >= r.from && n <= r.to;

/** Passende Regeln für einen Gerätetyp, spezifischste zuerst */
export function rangesFor(ranges: AddressRange[], type: DeviceType): AddressRange[] {
  return ranges
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => r.types.includes(type))
    .sort((a, b) => a.r.types.length - b.r.types.length || a.i - b.i)
    .map(({ r }) => r);
}

/** Bevorzugte Gerätenummern eines Typs in Reihenfolge (ohne Ausweichnummern) */
export function preferredNumbers(ranges: AddressRange[], type: DeviceType): number[] {
  const own = rangesFor(ranges, type);
  const all = (n: number) => !ranges.some((r) => covers(r, n));
  if (!own.length) {
    const out: number[] = [];
    for (let n = 1; n <= 255; n++) if (all(n)) out.push(n);
    return out;
  }
  const foreign = ranges.filter((r) => !r.types.includes(type));
  const seen = new Set<number>();
  const out: number[] = [];
  for (const r of own) {
    for (let n = r.from; n <= r.to; n++) {
      if (seen.has(n) || foreign.some((f) => covers(f, n))) continue;
      seen.add(n);
      out.push(n);
    }
  }
  return out;
}

/** Alle Gerätenummern eines Typs in Vergabereihenfolge: bevorzugte, dann außerhalb aller Regeln */
export function numberOrder(ranges: AddressRange[], type: DeviceType): number[] {
  if (!ranges.length) return Array.from({ length: 255 }, (_, i) => i + 1);
  const pref = preferredNumbers(ranges, type);
  if (!rangesFor(ranges, type).length) return pref;
  const seen = new Set(pref);
  for (let n = 1; n <= 255; n++)
    if (!seen.has(n) && !ranges.some((r) => covers(r, n))) pref.push(n);
  return pref;
}

/** Liegt eine Gerätenummer im Bereich ihres Typs? (ohne Regeln immer) */
export function numberInRange(ranges: AddressRange[], type: DeviceType, n: number): boolean {
  if (!ranges.length) return true;
  return preferredNumbers(ranges, type).includes(n);
}

/** Kurzform eines Bereichs für Anzeigen, z. B. "50–69" */
export function formatRange(r: Pick<AddressRange, 'from' | 'to'>): string {
  return r.from === r.to ? String(r.from) : `${r.from}–${r.to}`;
}

/** Nummernliste kompakt, z. B. [10, 11, 12, 20] → "10–12, 20" */
export function compressNumbers(list: number[]): string {
  const sorted = [...list].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length;) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j]! + 1) j++;
    parts.push(formatRange({ from: sorted[i]!, to: sorted[j]! }));
    i = j + 1;
  }
  return parts.join(', ');
}
