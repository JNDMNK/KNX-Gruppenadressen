import { describe, expect, it } from 'vitest';
import { checkPlan } from './checks.js';
import { planSchema, type Plan } from './schemas/projects.js';
import {
  checkPhysicalAddress,
  detectSupplyMa,
  moveToLine,
  nextFreeAddress,
  numberLine,
  parsePhysicalAddress,
  planCabinets,
  topology,
} from './topology.js';

const dev = (id: string, physicalAddress = '', busMa: number | null = null, name = `G ${id}`) => ({
  id,
  type: 'switch' as const,
  name,
  physicalAddress,
  busMa,
  channels: [],
});

function plan(devices: object[], lines: object[] = []): Plan {
  return planSchema.parse({ devices, lines });
}

describe('Topologie', () => {
  it('liest physikalische Adressen', () => {
    expect(parsePhysicalAddress('1.1.5')).toEqual({ area: 1, line: 1, device: 5 });
    expect(parsePhysicalAddress('1.2.')).toEqual({ area: 1, line: 2, device: null });
    expect(parsePhysicalAddress('16.1.1')).toBeNull();
    expect(parsePhysicalAddress('1.1.256')).toBeNull();
    expect(parsePhysicalAddress('1-1-5')).toBeNull();
  });

  it('erkennt die Spannungsversorgung am Namen', () => {
    const p = plan([{ ...dev('a', '1.1.', null, 'Spannungsversorgung 640 mA'), type: 'system' }]);
    expect(detectSupplyMa(p.devices)).toBe(640);
    expect(detectSupplyMa(plan([dev('b', '', null, 'Schaltaktor 640')]).devices)).toBeNull();
  });

  it('summiert die Buslast je Linie und meldet Überlast und volle Linien', () => {
    const devices = [
      { ...dev('psu', '1.1.', null, 'Spannungsversorgung 160mA'), type: 'system' as const },
      ...Array.from({ length: 70 }, (_, i) => dev(`d${i}`, `1.1.${i + 1}`, 5)),
      dev('x', '1.1.3', 10),
      dev('y', '1.2.', null),
      dev('z', '1-2-3'),
      dev('w'),
    ];
    const p = plan(devices, [{ id: 'l1', area: 1, line: 2, name: 'OG', supplyMa: 640 }]);
    const t = topology(p);
    const l11 = t.lines.find((l) => l.key === '1.1')!;
    expect(l11).toMatchObject({
      busMa: 360,
      supplyMa: 160,
      supplyDetected: true,
      unknownMa: 0,
      count: 71,
    });
    expect(l11.duplicates).toEqual([3]);
    const l12 = t.lines.find((l) => l.key === '1.2')!;
    expect(l12).toMatchObject({ name: 'OG', supplyMa: 640, unnumbered: 1, load: 0 });
    expect(t.unassigned.map((d) => d.id)).toEqual(['w']);
    expect(t.invalid.map((d) => d.id)).toEqual(['z']);

    const types = checkPlan(p).map((c) => c.type);
    expect(types).toEqual(
      expect.arrayContaining(['line_full', 'bus_overload', 'pa_duplicate', 'pa_invalid']),
    );
  });

  it('Spannungsversorgungen bekommen keine Nummer und zählen nicht als Teilnehmer', () => {
    const psu = { ...dev('psu'), type: 'system' as const, name: 'Spannungsversorgung 640 mA' };
    const p = plan([psu, dev('a')]);
    moveToLine(p, ['psu', 'a'], 1, 1);
    expect(p.devices.map((d) => d.physicalAddress)).toEqual(['1.1.', '1.1.1']);
    const l = topology(p).lines[0]!;
    expect(l).toMatchObject({ count: 1, unnumbered: 0, supplyMa: 640, unknownMa: 1 });
  });

  it('vergibt freie Gerätenummern', () => {
    const p = plan([dev('a', '1.1.1'), dev('b', '1.1.3'), dev('c'), dev('d'), dev('e', '1.1.')]);
    expect(moveToLine(p, ['c', 'd', 'a'], 1, 1)).toBe(2);
    expect(p.devices.map((d) => d.physicalAddress)).toEqual([
      '1.1.1',
      '1.1.3',
      '1.1.2',
      '1.1.4',
      '1.1.',
    ]);
    expect(numberLine(p, 1, 1)).toBe(1);
    expect(p.devices[4]!.physicalAddress).toBe('1.1.5');
    // alles neu in Listenreihenfolge
    numberLine(p, 1, 1, true);
    expect(p.devices.map((d) => d.physicalAddress)).toEqual([
      '1.1.1',
      '1.1.2',
      '1.1.3',
      '1.1.4',
      '1.1.5',
    ]);
  });
});

describe('Gerät hinzufügen: Adresse und Verteiler', () => {
  const plan = planSchema.parse({
    cabinets: ['UV OG', 'UV EG'],
    devices: [
      {
        id: 'a',
        type: 'switch',
        name: 'SA1',
        cabinet: 'UV EG',
        physicalAddress: '1.1.1',
        channels: [null],
      },
      {
        id: 'b',
        type: 'switch',
        name: 'SA2',
        cabinet: 'UV Keller',
        physicalAddress: '1.1.3',
        channels: [null],
      },
      {
        id: 'c',
        type: 'sensor',
        name: 'TS1',
        cabinet: 'egal',
        physicalAddress: '1.2.',
        channels: [null],
      },
    ],
  });

  it('schlägt die nächste freie Adresse je Linie vor', () => {
    expect(nextFreeAddress(plan, 1, 1)).toBe('1.1.2');
    expect(nextFreeAddress(plan, 1, 2)).toBe('1.2.1');
  });

  it('prüft Format und doppelte Adressen', () => {
    expect(checkPhysicalAddress(plan, '')).toBe('');
    expect(checkPhysicalAddress(plan, '1.1.2')).toBe('');
    expect(checkPhysicalAddress(plan, '1-1-2')).toBe('invalid');
    expect(checkPhysicalAddress(plan, '1.1.3')).toBe('duplicate');
    expect(checkPhysicalAddress(plan, '1.1.3', 'b')).toBe('');
  });

  it('listet angelegte Verteiler vor denen der Geräte, ohne Sensoren', () => {
    expect(planCabinets(plan)).toEqual(['UV OG', 'UV EG', 'UV Keller']);
  });
});
