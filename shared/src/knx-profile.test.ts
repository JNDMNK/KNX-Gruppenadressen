import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import {
  buildLinkCsv,
  buildLinkList,
  formatDpt,
  linkHints,
  matchObjects,
  type DeviceProfile,
  type ProfileObject,
} from './knx-profile.js';
import { planSchema } from './schemas/projects.js';

const obj = (
  number: number,
  func: string,
  dpt: string,
  dir: ProfileObject['dir'],
  visible = true,
): ProfileObject => ({
  number,
  text: `A1 - ${dir === 'out' ? 'Ausgang' : 'Eingang'}`,
  func,
  dpt,
  size: '1 Bit',
  dir,
  visible,
});

/** Kanal wie bei einem Schaltaktor (Gira-ähnlich) */
const switchChannel = (base: number, label: string) => ({
  label,
  objects: [
    obj(base, 'Schalten', 'DPST-1-1', 'in'),
    obj(base + 1, 'Schalten - Status', 'DPST-1-1', 'out'),
    obj(base + 2, 'Verknüpfungsfunktion - Eingang', 'DPST-1-2', 'in', false),
    obj(base + 7, 'Szenen - Erweiterter Szenenabruf', 'DPST-1-1', 'in', false),
    obj(base + 8, 'Sperrfunktion - Aktivieren/Deaktivieren', 'DPST-1-3', 'in', false),
    obj(base + 19, 'Sperrfunktion - Status', 'DPST-1-3', 'out', false),
  ],
});

describe('matchObjects', () => {
  it('ordnet Schalten und Rückmeldung den passenden Objekten zu', () => {
    const r = matchObjects(
      [
        { name: 'Schalten Licht Wohnen_S', dpt: 'DPST-1-1' },
        { name: 'Rückmeldung Schalten Licht Wohnen_RM_S', dpt: 'DPST-1-1' },
        { name: 'Sperren Licht Wohnen_SP', dpt: 'DPST-1-3' },
        { name: 'Helligkeitswert', dpt: 'DPST-5-1' },
      ],
      switchChannel(598, 'A1'),
    );
    expect(r.map((o) => o?.number ?? null)).toEqual([598, 599, 606, null]);
    expect(r[2]!.visible).toBe(false);
  });

  it('ohne Profil keine Zuordnung', () => {
    expect(matchObjects([{ name: 'Schalten', dpt: 'DPST-1-1' }], undefined)).toEqual([null]);
  });

  it('formatiert DPTs', () => {
    expect(formatDpt('DPST-1-1')).toBe('1.001');
    expect(formatDpt('DPT-9')).toBe('9.xxx');
    expect(formatDpt('')).toBe('');
  });
});

describe('Verknüpfungsliste', () => {
  const ex = exampleGuideline();
  const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });
  const profile: DeviceProfile = {
    source: 'knxprod',
    manufacturer: 'Gira',
    product: 'Schaltaktor 2fach 16 A',
    orderNumber: '5005 00',
    application: 'Switching v2.1',
    channels: [switchChannel(598, 'A1'), switchChannel(620, 'A2')],
  };
  const plan = planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions: [{ id: 'l', template: fn('Licht schalten'), count: 2, roomId: 'wz' }],
    devices: [
      {
        id: 'sa',
        type: 'switch',
        name: 'SA1',
        physicalAddress: '1.1.5',
        channels: [null, { positionId: 'l', instance: 1 }],
        profile,
      },
      {
        id: 'sb',
        type: 'switch',
        name: 'SA2',
        channels: [{ positionId: 'l', instance: 0 }],
      },
    ],
  });

  it('listet je belegtem Kanal die Gruppenadressen mit Objekt', () => {
    const links = buildLinkList(plan);
    const sa = links[0]!.rows;
    expect(sa).toHaveLength(2);
    expect(sa.map((r) => [r.channelLabel, r.ga, r.object?.number])).toEqual([
      ['A2', '1/1/3', 620],
      ['A2', '1/1/4', 621],
    ]);
    expect(sa[0]!.product).toBe('Schaltaktor 2fach 16 A · 5005 00');
    // Aktor ohne Profil: Gruppenadressen ja, Objekt nein
    const sb = links[1]!.rows;
    expect(sb.map((r) => [r.channelLabel, r.ga, r.object, r.noProfile])).toEqual([
      ['A', '1/1/0', null, true],
      ['A', '1/1/1', null, true],
    ]);
  });

  it('liefert Hinweise für die ETS-Beschreibung und eine CSV', () => {
    const links = buildLinkList(plan);
    const hints = linkHints(links);
    expect([...hints.values()]).toContain('SA1 (1.1.5) A2 · Obj. 620');
    expect([...hints.values()]).toContain('SA2 A');
    const csv = buildLinkCsv(links);
    expect(csv.startsWith('﻿Aktor;Physikalische Adresse')).toBe(true);
    expect(csv).toContain(
      'SA1;1.1.5;Schaltaktor 2fach 16 A · 5005 00;;A2;Licht schalten Wohnen 2;620;A1 - Eingang;Schalten;;1/1/3;',
    );
    expect(csv).toContain('kein Geräteprofil');
  });
});

describe('ETS-Export mit Aktor-Hinweisen', () => {
  it('hängt Aktor, Kanal und Objekt an die Beschreibung an', async () => {
    const { buildEtsCsv } = await import('./ets-csv.js');
    const { exampleGuideline: g } = await import('./example-guideline.js');
    const ex = g();
    const plan = planSchema.parse({
      addressScheme: 'three_level',
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [
        {
          id: 'l',
          template: { ...ex.functions.find((x) => x.name === 'Licht schalten')!, sourceId: null },
          count: 1,
          roomId: 'wz',
        },
      ],
      devices: [
        {
          id: 'sa',
          type: 'switch',
          name: 'SA1',
          physicalAddress: '1.1.5',
          channels: [{ positionId: 'l', instance: 0 }],
          profile: {
            channels: [switchChannel(598, 'A1')],
          },
        },
      ],
    });
    const csv = buildEtsCsv(plan, { hints: linkHints(buildLinkList(plan)) }).csv;
    expect(csv).toContain('Schalten | SA1 (1.1.5) A1 · Obj. 598');
    expect(csv).toContain('Rückmeldung Schalten | SA1 (1.1.5) A1 · Obj. 599');
    expect(buildEtsCsv(plan).csv).not.toContain('Obj. 598');
  });
});

describe('Kanalname im Objektnamen', () => {
  it('hält „Ausgang A“ am Anfang nicht für eine Rückmeldung', () => {
    const ch = {
      label: 'Ausgang A',
      objects: [
        {
          number: 95,
          text: 'Ausgang A - Direkt',
          func: 'auf/ab',
          dpt: 'DPST-1-8',
          size: '1 Bit',
          dir: 'in' as const,
          visible: true,
        },
        {
          number: 107,
          text: 'Ausgang A - Status',
          func: 'Status Höhe',
          dpt: 'DPST-5-1',
          size: '1 Byte',
          dir: 'out' as const,
          visible: false,
        },
        {
          number: 98,
          text: 'Ausgang A - Direkt',
          func: 'Höhe anfahren',
          dpt: 'DPST-5-1',
          size: '1 Byte',
          dir: 'in' as const,
          visible: false,
        },
      ],
    };
    const r = matchObjects(
      [
        { name: 'Auf/Ab', dpt: 'DPST-1-8' },
        { name: 'Position', dpt: 'DPST-5-1' },
        { name: 'Rückmeldung Position', dpt: 'DPST-5-1' },
      ],
      ch,
    );
    expect(r.map((o) => o?.number ?? null)).toEqual([95, 98, 107]);
  });
});
