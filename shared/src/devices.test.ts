import { describe, expect, it } from 'vitest';
import {
  autoAssign,
  billOfMaterials,
  channelAssignments,
  channelLabel,
  clearOrphanChannels,
  functionInstances,
  orphanChannels,
} from './devices.js';
import { checkPlan } from './checks.js';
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
    positions: [
      { id: 'l', template: fn('Licht schalten'), count: 3, roomId: 'wz' },
      { id: 'j', template: fn('Jalousie'), count: 2, roomId: 'wz' },
      { id: 'd', template: fn('Licht dimmbar'), count: 1, roomId: 'wz' },
    ],
    devices: [
      {
        id: 'sa',
        type: 'switch',
        name: 'SA1',
        article: 'MDT AKS-0410',
        channels: Array(4).fill(null),
      },
      { id: 'ja', type: 'blind', name: 'JA1', channels: Array(4).fill(null) },
      {
        id: 'sa2',
        type: 'switch',
        name: 'SA2',
        article: 'mdt aks-0410',
        channels: Array(4).fill(null),
      },
    ],
  });
}

describe('Aktor-Kanalplanung', () => {
  it('bezeichnet Kanäle', () => {
    expect(channelLabel(0, 16)).toBe('A');
    expect(channelLabel(15, 16)).toBe('P');
    expect(channelLabel(0, 32)).toBe('1');
  });

  it('ordnet passende Funktionen automatisch zu', () => {
    const p = plan();
    expect(functionInstances(p)).toHaveLength(6);
    expect(autoAssign(p)).toBe(5);
    const a = channelAssignments(p);
    expect(a.get('l:0')).toMatchObject({ channel: 0 });
    expect(a.get('l:2')!.device.name).toBe('SA1');
    expect(a.get('j:1')!.device.name).toBe('JA1');
    // Dimmer passt auf keinen Schalt- oder Jalousieaktor
    expect(a.has('d:0')).toBe(false);
    // zweiter Lauf ändert nichts
    expect(autoAssign(p)).toBe(0);
  });

  it('markiert nur die Adressen offener Funktionen', () => {
    const p = plan();
    autoAssign(p);
    const check = checkPlan(p).find((c) => c.type === 'no_channel')!;
    expect(check.params.count).toBe(1);
    const dimmer = generatePlan(p).addresses.filter((a) => a.positionId === 'd');
    expect(check.keys.sort()).toEqual(dimmer.map((a) => a.key).sort());
  });

  it('erkennt und entfernt verwaiste Kanäle', () => {
    const p = plan();
    autoAssign(p);
    p.positions[0]!.count = 1;
    expect(orphanChannels(p)).toHaveLength(2);
    expect(clearOrphanChannels(p)).toBe(2);
    expect(orphanChannels(p)).toHaveLength(0);
  });

  it('fasst die Stückliste zusammen', () => {
    const bom = billOfMaterials(plan());
    expect(bom).toEqual([
      expect.objectContaining({ type: 'switch', count: 2, channels: 4, names: ['SA1', 'SA2'] }),
      expect.objectContaining({ type: 'blind', count: 1 }),
    ]);
  });
});
