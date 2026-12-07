import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import { exampleGuideline } from './example-guideline.js';
import { planSchema, type Plan } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });

function plan(extra: Partial<Plan>): Plan {
  return planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [
      { id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 },
      { id: 'ku', floorId: 'eg', name: 'Küche', short: 'KU', middleGroup: 4 },
    ],
    ...extra,
  });
}

describe('Plausibilitätsprüfung', () => {
  it('findet fehlende DPT, doppelte Namen, leere Räume', () => {
    const p = plan({
      positions: [{ id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' }],
      freeAddresses: [
        { id: 'f1', address: { main: 0, middle: 0, sub: 1 }, name: 'Szene', dpt: '' },
        { id: 'f2', address: { main: 0, middle: 0, sub: 2 }, name: 'szene ', dpt: 'DPST-17-1' },
        { id: 'f3', address: { main: 0, middle: 0, sub: 3 }, name: 'Andere', dpt: 'DPST-999-1' },
      ],
    });
    const c = checkPlan(p);
    const types = c.map((x) => x.type);
    expect(types).toEqual(
      expect.arrayContaining(['no_dpt', 'unknown_dpt', 'duplicate_name', 'empty_room']),
    );
    expect(c.find((x) => x.type === 'no_dpt')!.keys).toEqual(['free:f1']);
    expect(c.find((x) => x.type === 'duplicate_name')!.params.addresses).toBe('0/0/1, 0/0/2');
    expect(c.find((x) => x.type === 'empty_room')!.params.rooms).toBe('Küche');
    expect(types).not.toContain('block_full');
  });

  it('warnt bei fast voller Mittelgruppe', () => {
    const p = plan({
      freeAddresses: [
        {
          id: 'f',
          address: { main: 0, middle: 0, sub: 250 },
          name: 'Ganz hinten',
          dpt: 'DPST-1-1',
        },
      ],
    });
    const full = checkPlan(p).find((x) => x.type === 'block_full');
    expect(full?.params).toMatchObject({ block: '0/0', free: 5 });
  });

  it('meldet bei sauberer Planung nur leere Räume', () => {
    const p = plan({
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [{ id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' }],
    });
    expect(checkPlan(p)).toEqual([]);
  });
});
