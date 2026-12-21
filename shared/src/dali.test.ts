import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import {
  autoAssign,
  daliLineRemovals,
  daliLines,
  daliLineSizes,
  daliPosition,
  deviceChannelLabel,
  setDaliLineSizes,
} from './devices.js';
import { buildLinkList, profileChannelFor, setChannelObject } from './knx-profile.js';
import { generatePlan } from './planning.js';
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

describe('DALI-Linien mit eigener Kanalzahl', () => {
  const gateway = () =>
    planSchema.parse({
      addressScheme: 'three_level',
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [{ id: 'd', template: fn('Licht dimmbar'), count: 2, roomId: 'wz' }],
      devices: [
        {
          id: 'dg',
          type: 'dali',
          name: 'DG1',
          daliMode: 'ecg',
          channels: Array(21).fill(null),
          daliLineSizes: [6, 15],
          profile: {
            product: 'DALI Gateway 2fach',
            channels: [1, 2].map((line) => ({
              label: '[1]',
              objects: [
                {
                  number: line === 1 ? 191 : 2367,
                  text: 'Eingang',
                  func: 'Schalten',
                  dpt: 'DPST-1-1',
                  dir: 'in',
                  step: 34,
                },
                {
                  number: line === 1 ? 194 : 2370,
                  text: 'Eingang',
                  func: 'Dimmen relativ',
                  dpt: 'DPST-3-7',
                  dir: 'in',
                  step: 34,
                },
                {
                  number: line === 1 ? 4611 : 5059,
                  text: 'Ausgang',
                  func: 'Betriebsstunden',
                  dpt: 'DPST-13-100',
                  dir: 'out',
                  step: 7,
                },
              ],
            })),
          },
        },
      ],
    });

  it('benennt die Kanäle je Linie (6 + 15 EVG)', () => {
    const d = gateway().devices[0]!;
    expect(daliLineSizes(d)).toEqual([6, 15]);
    expect(deviceChannelLabel(d, 0)).toBe('1E1');
    expect(deviceChannelLabel(d, 5)).toBe('1E6');
    expect(deviceChannelLabel(d, 6)).toBe('2E1');
    expect(deviceChannelLabel(d, 20)).toBe('2E15');
    expect(daliPosition(d, 7)).toEqual({ line: 2, pos: 1 });
    // Aufteilung passt nicht zur Kanalzahl: 64 EVG je Linie
    expect(daliLineSizes({ ...d, channels: Array(70) })).toEqual([64, 6]);
  });

  it('vervielfacht den Objektblock, wenn die Produktdatei keine Schrittweite hat', () => {
    const d = gateway().devices[0]!;
    d.daliLineSizes = [5];
    d.channels = Array(5).fill(null);
    d.profile = {
      product: 'DALI ohne Schrittweite',
      channels: [
        {
          label: 'E1',
          objects: [
            {
              number: 10,
              text: 'Schalten',
              func: '',
              dpt: 'DPST-1-1',
              size: '',
              dir: 'in',
              visible: true,
            },
            {
              number: 12,
              text: 'Dimmen',
              func: '',
              dpt: 'DPST-3-7',
              size: '',
              dir: 'in',
              visible: true,
            },
          ],
        },
      ],
    } as never;
    expect(profileChannelFor(d, 0)?.objects.map((o) => o.number)).toEqual([10, 12]);
    expect(profileChannelFor(d, 1)?.objects.map((o) => o.number)).toEqual([13, 15]);
    expect(profileChannelFor(d, 4)?.objects.map((o) => o.number)).toEqual([22, 24]);
    expect(profileChannelFor(d, 4)?.label).toBe('E5');
  });

  it('ändert Linien und behält die Belegung je Linie', () => {
    const plan = gateway();
    const d = plan.devices[0]!;
    d.channels[1] = { positionId: 'd', instance: 0 };
    d.channels[7] = { positionId: 'd', instance: 1 };
    expect(daliLineRemovals(d, [1, 15])).toBe(1);
    expect(daliLineRemovals(d, [8, 15])).toBe(0);
    setDaliLineSizes(d, [8, 15]);
    expect(d.channels).toHaveLength(23);
    expect(d.channels[1]).toEqual({ positionId: 'd', instance: 0 });
    expect(d.channels[9]).toEqual({ positionId: 'd', instance: 1 });
    expect(deviceChannelLabel(d, 9)).toBe('2E2');
    setDaliLineSizes(d, [8]);
    expect(d.channels).toHaveLength(8);
    expect(d.daliLineSizes).toEqual([8]);
    expect(deviceChannelLabel(d, 7)).toBe('E8');
    // Höchstwerte je Linie
    setDaliLineSizes(d, [100, 3, 3, 3, 3]);
    expect(d.daliLineSizes).toEqual([64, 3, 3, 3]);
  });

  it('leitet die Objekte weiterer EVG aus der Schrittweite ab', () => {
    const d = gateway().devices[0]!;
    expect(profileChannelFor(d, 0)?.objects.map((o) => o.number)).toEqual([191, 194, 4611]);
    expect(profileChannelFor(d, 2)?.objects.map((o) => o.number)).toEqual([259, 262, 4625]);
    expect(profileChannelFor(d, 6)?.label).toBe('2E1');
    expect(profileChannelFor(d, 7)?.objects.map((o) => o.number)).toEqual([2401, 2404, 5066]);
  });

  it('Verknüpfungsliste: EVG-Objekte und Objekt von Hand festlegen', () => {
    const plan = gateway();
    const d = plan.devices[0]!;
    d.channels[7] = { positionId: 'd', instance: 0 };
    let rows = buildLinkList(plan)[0]!.rows;
    const sw = rows.find((r) => r.object?.func === 'Schalten')!;
    expect(sw.channelLabel).toBe('2E2');
    expect(sw.object?.number).toBe(2401);
    expect(sw.manual).toBe(false);
    expect(sw.fromChannel).toBe(true);
    // Falsch erkannt: von Hand auf ein anderes Objekt legen …
    const result = generatePlan(plan);
    const addr = result.addresses.find((a) => a.key === sw.gaKey)!;
    setChannelObject(d, 7, addr.address, profileChannelFor(d, 7)!.objects[1]!);
    rows = buildLinkList(plan)[0]!.rows;
    const fixed = rows.find((r) => r.gaKey === sw.gaKey)!;
    expect(fixed.object?.number).toBe(2404);
    expect(fixed.manual).toBe(true);
    expect(rows.filter((r) => r.gaKey === sw.gaKey)).toHaveLength(1);
    // … erneut ändern ersetzt die Festlegung, '' setzt sie zurück
    setChannelObject(d, 7, addr.address, profileChannelFor(d, 7)!.objects[2]!);
    expect(d.links.map((l) => l.object)).toEqual([5066]);
    setChannelObject(d, 7, addr.address, null);
    expect(d.links).toEqual([]);
    expect(buildLinkList(plan)[0]!.rows.find((r) => r.gaKey === sw.gaKey)?.object?.number).toBe(
      2401,
    );
  });
});
