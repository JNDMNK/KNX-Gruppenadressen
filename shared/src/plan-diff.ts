import { z } from 'zod';

/**
 * Änderung an einem Bestandteil des Plans (Liste oder Zuordnung), damit beim Speichern
 * nicht 20.000 eigene Adressen übertragen werden, wenn sich eine geändert hat.
 *
 * - Liste: neue Länge und die geänderten Einträge je Position
 * - Zuordnung (z. B. overrides): geänderte und entfernte Schlüssel
 */
export const partDiffSchema = z.object({
  length: z.number().int().min(0).max(1_000_000).optional(),
  set: z.record(z.string().max(200), z.unknown()).default({}),
  del: z.array(z.string().max(200)).max(1_000_000).default([]),
});
export type PartDiff = z.output<typeof partDiffSchema>;

/** Ab diesem Anteil geänderter Einträge wird der ganze Bestandteil gesendet */
const MAX_SHARE = 0.5;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Unterschied zwischen zwei Ständen eines Bestandteils. Unveränderte Einträge müssen
 * dasselbe Objekt sein (der Editor teilt sie zwischen den Ständen). `null`: ganzen
 * Bestandteil senden (andere Art, einfacher Wert oder zu viele Änderungen).
 */
export function diffPart(prev: unknown, cur: unknown): PartDiff | null {
  if (Array.isArray(prev) && Array.isArray(cur)) {
    const set: Record<string, unknown> = {};
    let n = 0;
    for (let i = 0; i < cur.length; i++) {
      if (i < prev.length && cur[i] === prev[i]) continue;
      set[i] = cur[i];
      n++;
    }
    if (n > 20 && n > cur.length * MAX_SHARE) return null;
    return { length: cur.length, set, del: [] };
  }
  if (isRecord(prev) && isRecord(cur)) {
    const set: Record<string, unknown> = {};
    const del: string[] = [];
    let n = 0;
    for (const k of Object.keys(cur)) {
      if (cur[k] === prev[k] && Object.hasOwn(prev, k)) continue;
      set[k] = cur[k];
      n++;
    }
    for (const k of Object.keys(prev)) if (!Object.hasOwn(cur, k)) del.push(k);
    n += del.length;
    if (n > 20 && n > Object.keys(cur).length * MAX_SHARE) return null;
    return { set, del };
  }
  return null;
}

/** Wendet eine Änderung auf den gespeicherten Bestandteil an (Server). Wirft bei Unsinn. */
export function applyPartDiff(base: unknown, d: PartDiff): unknown {
  if (Array.isArray(base)) {
    if (d.length === undefined || d.del.length) throw new Error('bad_diff');
    const out: unknown[] = base.slice(0, d.length);
    for (const [k, v] of Object.entries(d.set)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= d.length || String(i) !== k) {
        throw new Error('bad_diff');
      }
      out[i] = v;
    }
    // keine Lücken: neue Positionen müssen mitgeschickt sein
    if (out.length !== d.length) throw new Error('bad_diff');
    for (let i = base.length; i < d.length; i++) if (!(i in out)) throw new Error('bad_diff');
    return out;
  }
  if (isRecord(base)) {
    if (d.length !== undefined) throw new Error('bad_diff');
    const out: Record<string, unknown> = { ...base };
    for (const k of d.del) delete out[k];
    for (const [k, v] of Object.entries(d.set)) {
      if (k === '__proto__') throw new Error('bad_diff');
      out[k] = v;
    }
    return out;
  }
  throw new Error('bad_diff');
}

/** Gleicher Inhalt (JSON-Werte); für das Wiederverwenden unveränderter Einträge */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameValue(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!Object.hasOwn(b, k)) return false;
    if (!sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) {
      return false;
    }
  }
  return true;
}
