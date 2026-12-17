import { normalizeDpt } from './dpt.js';
import type { ImportedAddress } from './ets-csv.js';
import { addressId, type PlannedAddress, type PlanResult } from './planning.js';
import type { AddressScheme } from './schemas/templates.js';

/**
 * Abgleich eines ETS-Projekts mit der Planung, über die Gruppenadresse: was ist nur in der
 * ETS, nur in der Planung, und wo weichen Name oder Datenpunkttyp ab. Gedacht für den
 * erneuten Import, nachdem in der ETS weitergearbeitet wurde.
 */

export interface EtsDiffEntry {
  /** Adresse als Text, z. B. "1/2/3" */
  text: string;
  /** Sortierschlüssel */
  sort: number;
  etsName: string;
  etsDpt: string;
  planName: string;
  planDpt: string;
  /** Raum (Planung) */
  room: string;
}

export interface EtsDiff {
  /** Adressdarstellung passt nicht (ETS zweistufig, Planung dreistufig o. ä.) */
  schemeMismatch: boolean;
  onlyEts: EtsDiffEntry[];
  onlyPlan: EtsDiffEntry[];
  renamed: EtsDiffEntry[];
  dptChanged: EtsDiffEntry[];
  same: number;
}

const sortKey = (a: { main: number; middle: number | null; sub: number }) =>
  a.main * 65536 + (a.middle ?? 0) * 2048 + a.sub;

/** Gleicher DPT; ein Haupttyp ohne Untertyp ("DPT-1") passt zu jedem Untertyp ("DPST-1-1") */
export function sameDpt(a: string, b: string): boolean {
  const x = normalizeDpt(a);
  const y = normalizeDpt(b);
  if (x === y) return true;
  const main = (s: string) => /^(?:DPST|DPT)-(\d+)/.exec(s)?.[1];
  const sub = (s: string) => s.startsWith('DPST-');
  return !!x && !!y && main(x) === main(y) && (!sub(x) || !sub(y));
}

export function diffEtsProject(
  ets: { scheme: AddressScheme; addresses: ImportedAddress[] },
  planScheme: AddressScheme,
  result: PlanResult,
): EtsDiff {
  const out: EtsDiff = {
    schemeMismatch: ets.scheme !== planScheme,
    onlyEts: [],
    onlyPlan: [],
    renamed: [],
    dptChanged: [],
    same: 0,
  };
  if (out.schemeMismatch) return out;
  const plan = new Map<string, PlannedAddress>();
  for (const a of result.addresses) if (a.kind !== 'reserve') plan.set(addressId(a.address), a);
  const seen = new Set<string>();
  for (const e of ets.addresses) {
    const id = addressId(e.address);
    seen.add(id);
    const p = plan.get(id);
    const entry: EtsDiffEntry = {
      text: e.text,
      sort: sortKey(e.address),
      etsName: e.name,
      etsDpt: e.dpt,
      planName: p?.name ?? '',
      planDpt: p?.dpt ?? '',
      room: p ? [p.floor, p.room].filter(Boolean).join(' · ') : '',
    };
    if (!p) {
      out.onlyEts.push(entry);
      continue;
    }
    let differs = false;
    if (e.name.trim() !== p.name.trim()) {
      out.renamed.push(entry);
      differs = true;
    }
    if (!sameDpt(e.dpt, p.dpt)) {
      out.dptChanged.push(entry);
      differs = true;
    }
    if (!differs) out.same++;
  }
  for (const [id, p] of plan) {
    if (seen.has(id)) continue;
    out.onlyPlan.push({
      text: p.text,
      sort: sortKey(p.address),
      etsName: '',
      etsDpt: '',
      planName: p.name,
      planDpt: p.dpt,
      room: [p.floor, p.room].filter(Boolean).join(' · '),
    });
  }
  const by = (a: EtsDiffEntry, b: EtsDiffEntry) => a.sort - b.sort;
  out.onlyEts.sort(by);
  out.onlyPlan.sort(by);
  out.renamed.sort(by);
  out.dptChanged.sort(by);
  return out;
}
