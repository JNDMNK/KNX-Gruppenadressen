import { describe, expect, it } from 'vitest';
import { buildEtsAppExport, etsAppFileName } from './ets-app-export.js';
import { exampleGuideline } from './example-guideline.js';
import type { DeviceProfile } from './knx-profile.js';
import { planSchema } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });
const obj = (number: number, func: string, dir: 'in' | 'out') => ({
  number,
  text: `A - ${dir === 'out' ? 'Ausgang' : 'Eingang'}`,
  func,
  dpt: 'DPST-1-1',
  size: '1 Bit',
  dir,
  visible: true,
});
const profile: DeviceProfile = {
  source: 'knxprod',
  manufacturer: 'Gira',
  product: 'Schaltaktor 2fach 16 A',
  orderNumber: '5005 00',
  application: 'Switching v2.1',
  channels: [
    { label: 'A1', objects: [obj(598, 'Schalten', 'in'), obj(599, 'Schalten - Status', 'out')] },
    { label: 'A2', objects: [obj(620, 'Schalten', 'in'), obj(621, 'Schalten - Status', 'out')] },
  ],
};

const plan = planSchema.parse({
  addressScheme: 'three_level',
  mainGroups: ex.mainGroups,
  floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
  rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
  positions: [{ id: 'l', template: fn('Licht schalten'), count: 2, roomId: 'wz' }],
  freeAddresses: [
    {
      id: 'z',
      address: { main: 0, middle: 0, sub: 1 },
      name: 'Alles aus',
      dpt: 'DPST-1-1',
    },
  ],
  devices: [
    {
      id: 'sa',
      type: 'switch',
      name: 'SA1',
      physicalAddress: '1.1.5',
      cabinet: 'UV EG',
      channels: [null, { positionId: 'l', instance: 1 }],
      profile,
      // aus einem ETS-Projekt übernommen: Zentral-Aus auf Kanal A1
      links: [{ object: 598, address: { main: 0, middle: 0, sub: 1 } }],
    },
    { id: 'sb', type: 'switch', name: 'SA2', channels: [{ positionId: 'l', instance: 0 }] },
  ],
});

describe('Export für die ETS-App', () => {
  it('enthält Gruppenbereiche, Adressen und Verknüpfungen je Aktor', () => {
    const out = buildEtsAppExport(plan, {
      projectName: 'EFH Müller',
      generator: 'GA-Planer 9.9.9',
      now: new Date('2026-12-14T10:00:00Z'),
    });
    const d = out.data;
    expect(d).toMatchObject({
      format: 'ga-planer/ets-app',
      version: 1,
      generator: 'GA-Planer 9.9.9',
      exportedAt: '2026-12-14T10:00:00.000Z',
      project: { name: 'EFH Müller', customer: '' },
      addressScheme: 'three_level',
    });
    expect(d.groupRanges.map((r) => [r.main, r.middles.map((m) => m.middle)])).toEqual([
      [0, [0]],
      [1, [1]],
    ]);
    const zentral = d.groupAddresses.find((a) => a.address === '0/0/1')!;
    expect(zentral).toMatchObject({ value: 1, main: 0, middle: 0, sub: 1, name: 'Alles aus' });
    const first = d.groupAddresses.find((a) => a.address === '1/1/0')!;
    expect(first.value).toBe((1 << 11) | (1 << 8));
    expect(first.dpt).toBe('DPST-1-1');
    expect(d.groupAddresses.every((a) => !a.reserve)).toBe(true);

    const sa = d.devices.find((x) => x.name === 'SA1')!;
    expect(sa).toMatchObject({
      physicalAddress: '1.1.5',
      manufacturer: 'Gira',
      orderNumber: '5005 00',
      cabinet: 'UV EG',
    });
    expect(sa.links.map((l) => [l.channel, l.groupAddress, l.object, l.source])).toEqual([
      ['A2', '1/1/3', 620, 'channel'],
      ['A2', '1/1/4', 621, 'channel'],
      ['A1', '0/0/1', 598, 'ets'],
    ]);
    // Aktor ohne Objektdaten und ohne physikalische Adresse: nur „unverknüpft“
    const sb = d.devices.find((x) => x.name === 'SA2')!;
    expect(sb.links).toEqual([]);
    expect(sb.unlinked).toEqual([
      { groupAddress: '1/1/0', channel: 'A', reason: 'no_profile' },
      { groupAddress: '1/1/1', channel: 'A', reason: 'no_profile' },
    ]);
    expect(out.counts).toEqual({
      addresses: d.groupAddresses.length,
      devices: 2,
      links: 3,
      unlinked: 2,
    });
    expect(out.noAddress).toEqual([]);
    expect(JSON.parse(out.json)).toEqual(d);
  });

  it('nimmt Reserven nur auf Wunsch mit und bildet einen Dateinamen', () => {
    const without = buildEtsAppExport(plan, { projectName: 'P', generator: 'x' });
    const withRes = buildEtsAppExport(plan, { projectName: 'P', generator: 'x', reserves: true });
    expect(withRes.counts.addresses).toBeGreaterThan(without.counts.addresses);
    expect(withRes.data.groupAddresses.some((a) => a.reserve)).toBe(true);
    expect(etsAppFileName('EFH Müller')).toBe('ets-app-efh-mueller.json');
  });
});
