import { describe, expect, it } from 'vitest';
import { applyBulk, replaceInName } from './bulk.js';
import { exampleGuideline } from './example-guideline.js';
import { generatePlan } from './planning.js';
import { planSchema, type Plan } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });

function plan(): Plan {
  return planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions: [{ id: 'a', template: fn('Licht schalten'), count: 2, roomId: 'wz' }],
    freeAddresses: [
      { id: 'f', address: { main: 0, middle: 0, sub: 1 }, name: 'Wohnen Szene', dpt: '' },
    ],
  });
}

const objects = (p: Plan) => generatePlan(p).addresses.filter((a) => a.kind !== 'reserve');

describe('Massenbearbeitung', () => {
  it('ersetzt Text in Namen (Groß-/Kleinschreibung egal)', () => {
    expect(replaceInName('Licht Wohnen 1', 'wohnen', 'Wohnzimmer')).toBe('Licht Wohnzimmer 1');
    expect(replaceInName('Licht Wohnen', 'Küche', 'x')).toBeNull();
    expect(replaceInName('a.b', '.', '-')).toBe('a-b');
    const p = plan();
    const keys = objects(p).map((a) => a.key);
    const r = applyBulk(p, keys, { type: 'replace', search: 'Wohnen', replace: 'Wohnzimmer' });
    expect(r.changed).toBe(keys.length);
    const names = objects(r.plan).map((a) => a.name);
    expect(names.every((n) => n.includes('Wohnzimmer'))).toBe(true);
    expect(r.plan.freeAddresses[0]!.name).toBe('Wohnzimmer Szene');
  });

  it('setzt den DPT und entfernt überflüssige Overrides wieder', () => {
    const p = plan();
    const keys = objects(p).map((a) => a.key);
    const r = applyBulk(p, keys, { type: 'dpt', dpt: 'DPST-5-1' });
    expect(objects(r.plan).every((a) => a.dpt === 'DPST-5-1')).toBe(true);
    const back = applyBulk(r.plan, keys, { type: 'reset' });
    expect(back.plan.overrides).toEqual({});
  });

  it('nummeriert fortlaufend neu und überspringt belegte Adressen', () => {
    const p = plan();
    const objs = objects(p).filter((a) => a.kind === 'object');
    const keys = objs.slice(0, 3).map((a) => a.key);
    const r = applyBulk(p, keys, { type: 'renumber', start: { main: 0, middle: 0, sub: 0 } });
    const moved = objects(r.plan)
      .filter((a) => keys.includes(a.key))
      .map((a) => a.text);
    // 0/0/1 ist mit der eigenen Adresse belegt
    expect(moved).toEqual(['0/0/0', '0/0/2', '0/0/3']);
    expect(generatePlan(r.plan).conflicts).toEqual([]);
    const full = applyBulk(p, keys, { type: 'renumber', start: { main: 0, middle: 0, sub: 254 } });
    expect(full.error).toBe('overflow');
  });

  it('löscht erzeugte und eigene Adressen', () => {
    const p = plan();
    const keys = objects(p).map((a) => a.key);
    const r = applyBulk(p, keys, { type: 'delete' });
    expect(objects(r.plan)).toHaveLength(0);
    expect(r.plan.freeAddresses).toHaveLength(0);
  });
});
