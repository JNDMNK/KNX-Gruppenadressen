import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import { autoAssign, daliLines, deviceChannelLabel } from './devices.js';
import { exampleGuideline } from './example-guideline.js';
import { planSchema } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });

describe('DALI-Gateway', () => {
  it('benennt Gruppen und EVG', () => {
    const g16 = { type: 'dali' as const, daliMode: 'group' as const, channels: Array(16) };
    expect(deviceChannelLabel(g16, 0)).toBe('G1');
    expect(deviceChannelLabel(g16, 15)).toBe('G16');
    const g32 = { ...g16, channels: Array(32) };
    expect(deviceChannelLabel(g32, 0)).toBe('1G1');
    expect(deviceChannelLabel(g32, 17)).toBe('2G2');
    const e = { type: 'dali' as const, daliMode: 'ecg' as const, channels: Array(64) };
    expect(deviceChannelLabel(e, 63)).toBe('E64');
    expect(deviceChannelLabel({ ...e, type: 'switch' }, 1)).toBe('2');
  });

  it('belegt Licht automatisch und prüft die 64 EVG je Linie', () => {
    const plan = planSchema.parse({
      addressScheme: 'three_level',
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [
        { id: 'l', template: fn('Licht schalten'), count: 2, roomId: 'wz' },
        { id: 'd', template: fn('Licht dimmbar'), count: 1, roomId: 'wz' },
      ],
      devices: [
        {
          id: 'dg',
          type: 'dali',
          name: 'DG1',
          channels: Array(16).fill(null),
          daliEcg: [40, 20],
        },
      ],
    });
    expect(autoAssign(plan)).toBe(3);
    expect(daliLines(plan.devices[0]!)).toEqual([
      { line: 1, used: 3, channels: 16, ecg: 60, unknown: 1 },
    ]);
    expect(checkPlan(plan).some((c) => c.type === 'dali_line_full')).toBe(false);
    plan.devices[0]!.daliEcg = [40, 20, 10];
    const full = checkPlan(plan).find((c) => c.type === 'dali_line_full');
    expect(full?.params).toMatchObject({ device: 'DG1', line: 1, ecg: 70 });
  });
});

describe('Funktion mit mehreren Instanzen', () => {
  it('verteilt die übrigen Instanzen auf die folgenden freien Kanäle', async () => {
    const { assignWithSiblings } = await import('./devices.js');
    const plan = planSchema.parse({
      addressScheme: 'three_level',
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [{ id: 'd', template: fn('Licht dimmbar'), count: 5, roomId: 'wz' }],
      devices: [
        {
          id: 'dg',
          type: 'dali',
          name: 'DG1',
          channels: [null, null, { positionId: 'x', instance: 0 }, null, null, null, null, null],
        },
        { id: 'da', type: 'dimmer', name: 'DA1', channels: [{ positionId: 'd', instance: 2 }] },
      ],
    });
    // Instanz 0 auf G1; Instanz 2 liegt schon auf DA1, G3 ist belegt
    expect(assignWithSiblings(plan, 'dg', 0, { positionId: 'd', instance: 0 })).toEqual([1, 3, 4]);
    expect(plan.devices[0]!.channels.slice(0, 5).map((c) => c?.instance ?? null)).toEqual([
      0, 1, 0, 3, 4,
    ]);
    // Funktion mit Anzahl 1: nichts weiter
    plan.positions[0]!.count = 1;
    expect(assignWithSiblings(plan, 'dg', 5, { positionId: 'd', instance: 0 })).toEqual([]);
  });
});
