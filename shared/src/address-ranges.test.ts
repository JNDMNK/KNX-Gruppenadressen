import { describe, expect, it } from 'vitest';
import {
  ADDRESS_RANGE_PRESETS,
  numberInRange,
  numberOrder,
  preferredNumbers,
  rangesFor,
} from './address-ranges.js';
import { addressRangeSchema, type AddressRange } from './schemas/address-ranges.js';
import { guidelineBaseSchema, updateGuidelineSchema } from './schemas/templates.js';
import { planSchema } from './schemas/projects.js';
import { moveToLine, nextFreeAddress, numberLine, topology } from './topology.js';

const nested: AddressRange[] = [
  {
    label: 'Aktoren',
    types: ['switch', 'dimmer', 'dali', 'blind', 'heating', 'input', 'other'],
    from: 10,
    to: 100,
  },
  { label: 'Schaltaktoren', types: ['switch'], from: 50, to: 69 },
  { label: 'Heizungsaktoren', types: ['heating'], from: 70, to: 89 },
  { label: 'Sensoren', types: ['sensor'], from: 120, to: 200 },
];

const dev = (id: string, type: string, physicalAddress = '') => ({
  id,
  type,
  name: `G ${id}`,
  physicalAddress,
  channels: type === 'sensor' || type === 'system' ? [] : [null],
});

describe('Gerätenummern-Bereiche', () => {
  it('prüft die Reihenfolge von/bis', () => {
    expect(addressRangeSchema.safeParse({ types: ['switch'], from: 20, to: 10 }).success).toBe(
      false,
    );
    expect(addressRangeSchema.safeParse({ types: [], from: 1, to: 10 }).success).toBe(false);
    expect(addressRangeSchema.parse({ types: ['sensor'], from: 5, to: 5 }).label).toBe('');
  });

  it('nimmt die spezifischste Regel und spart fremde Bereiche aus', () => {
    expect(rangesFor(nested, 'switch').map((r) => r.label)).toEqual(['Schaltaktoren', 'Aktoren']);
    expect(preferredNumbers(nested, 'switch').slice(0, 2)).toEqual([50, 51]);
    // Schaltaktoren voll → zurück in den allgemeinen Aktorenbereich (ohne Heizung)
    expect(preferredNumbers(nested, 'switch')[20]).toBe(10);
    const dimmer = preferredNumbers(nested, 'dimmer');
    expect(dimmer[0]).toBe(10);
    expect(dimmer).not.toContain(50);
    expect(dimmer).not.toContain(75);
    expect(dimmer).toContain(90);
    expect(preferredNumbers(nested, 'sensor')[0]).toBe(120);
    // Systemgeräte ohne Regel: Nummern außerhalb aller Bereiche
    expect(preferredNumbers(nested, 'system').slice(0, 10)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 101,
    ]);
    expect(numberInRange(nested, 'switch', 60)).toBe(true);
    expect(numberInRange(nested, 'switch', 130)).toBe(false);
    expect(numberInRange([], 'switch', 130)).toBe(true);
  });

  it('weicht bei vollem Bereich auf Nummern außerhalb aller Regeln aus', () => {
    const r: AddressRange[] = [
      { label: 'S', types: ['sensor'], from: 1, to: 2 },
      { label: 'A', types: ['switch'], from: 3, to: 4 },
    ];
    expect(numberOrder(r, 'sensor').slice(0, 3)).toEqual([1, 2, 5]);
    expect(numberOrder([], 'sensor').length).toBe(255);
  });

  it('vergibt Nummern in Linien nach Gerätetyp', () => {
    const p = planSchema.parse({
      addressRanges: nested,
      devices: [
        dev('s1', 'switch'),
        dev('h1', 'heating'),
        dev('t1', 'sensor'),
        dev('d1', 'dimmer'),
        dev('s2', 'switch', '1.1.50'),
        dev('x', 'system'),
      ],
    });
    moveToLine(p, ['s1', 'h1', 't1', 'd1', 'x'], 1, 1);
    const pa = Object.fromEntries(p.devices.map((d) => [d.id, d.physicalAddress]));
    expect(pa).toMatchObject({
      s1: '1.1.51',
      h1: '1.1.70',
      t1: '1.1.120',
      d1: '1.1.10',
      x: '1.1.1',
    });
    expect(nextFreeAddress(p, 1, 1, 'sensor')).toBe('1.1.121');
    expect(nextFreeAddress(p, 1, 1, 'switch')).toBe('1.1.52');
    // falsch einsortiertes Gerät wird gemeldet und beim Neu-Nummerieren richtig gesetzt
    p.devices.find((d) => d.id === 't1')!.physicalAddress = '1.1.30';
    expect(topology(p).lines[0]!.outOfRange).toBe(1);
    numberLine(p, 1, 1, true);
    expect(p.devices.find((d) => d.id === 't1')!.physicalAddress).toBe('1.1.120');
    expect(topology(p).lines[0]!.outOfRange).toBe(0);
  });

  it('liefert gültige Vorlagen', () => {
    for (const preset of ADDRESS_RANGE_PRESETS)
      for (const r of preset.ranges) expect(addressRangeSchema.safeParse(r).success).toBe(true);
    const simple = ADDRESS_RANGE_PRESETS.find((p) => p.key === 'simple')!;
    expect(preferredNumbers(simple.ranges, 'blind')[0]).toBe(10);
    expect(preferredNumbers(simple.ranges, 'sensor')[0]).toBe(120);
  });

  it('übernimmt Bereiche in Richtlinien, ohne sie beim Teil-Update zu leeren', () => {
    expect(guidelineBaseSchema.parse({ name: 'R', mainGroups: [] }).addressRanges).toEqual([]);
    expect(updateGuidelineSchema.parse({ name: 'X' }).addressRanges).toBeUndefined();
    expect(planSchema.parse({}).addressRanges).toEqual([]);
  });
});

describe('compressNumbers', () => {
  it('fasst Folgen zusammen', async () => {
    const { compressNumbers } = await import('./address-ranges.js');
    expect(compressNumbers([12, 10, 11, 20, 30, 31])).toBe('10–12, 20, 30–31');
    expect(compressNumbers([])).toBe('');
    expect(compressNumbers(preferredNumbers(nested, 'dimmer'))).toBe('10–49, 90–100');
  });
});
