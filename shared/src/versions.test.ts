import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import { planSchema, type Plan, type PositionInput } from './schemas/projects.js';
import { diffIsEmpty, diffPlans } from './versions.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });

function plan(positions: PositionInput[], extra: Partial<Plan> = {}): Plan {
  return planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions,
    ...extra,
  });
}

describe('Versionsvergleich', () => {
  const a = plan([{ id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' }]);

  it('erkennt gleiche Stände', () => {
    expect(diffIsEmpty(diffPlans(a, structuredClone(a)))).toBe(true);
  });

  it('zählt neue, entfernte, verschobene und umbenannte Adressen', () => {
    const before = plan([
      { id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' },
      { id: 'b', template: fn('Licht schalten'), count: 1, roomId: 'wz' },
    ]);
    const after = plan(
      [
        { id: 'a', template: fn('Licht schalten'), count: 2, roomId: 'wz' },
        { id: 'c', template: fn('Licht dimmbar'), count: 1, roomId: 'wz' },
      ],
      {
        overrides: { 'a:1:o0': { name: 'Deckenlicht', address: { main: 1, middle: 1, sub: 200 } } },
        rooms: [
          { id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 },
          { id: 'ku', floorId: 'eg', name: 'Küche', short: 'KU', middleGroup: 4 },
        ],
      },
    );
    const d = diffPlans(before, after);
    const objs = (n: string) => fn(n).objects.length;
    expect(d.summary.removed).toBe(objs('Licht schalten'));
    expect(d.summary.added).toBe(objs('Licht schalten') + objs('Licht dimmbar'));
    // Beschriftung wird bei Anzahl 2 nummeriert, dazu der manuelle Name
    expect(d.summary.renamed).toBe(2);
    expect(d.summary.moved).toBeGreaterThanOrEqual(1);
    const renamed = d.changed.find((c) => c.fields.includes('address'))!;
    expect(renamed.after.name).toBe('Deckenlicht');
    expect(renamed.after.text).toBe('1/1/200');
    expect(d.summary.roomsAdded).toEqual(['EG Küche']);
    expect(diffIsEmpty(d)).toBe(false);
  });
});
