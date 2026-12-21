import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import { isOpenObject } from './function-objects.js';
import {
  profileChannelFor,
  addObjectLink,
  assignFromEtsLinks,
  mergeEtsLinks,
  objectLinkBlocks,
  etsChannelLinks,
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

describe('Kanalbelegung aus ETS-Verknüpfungen', () => {
  const ex = exampleGuideline();
  const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });
  const ga = (main: number, middle: number, sub: number) => ({ main, middle, sub });
  const make = () =>
    planSchema.parse({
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
          channels: [null, null],
          profile: {
            source: 'knxprod',
            manufacturer: 'Gira',
            product: 'Schaltaktor 2fach',
            orderNumber: '',
            application: '',
            channels: [switchChannel(598, 'A1'), switchChannel(620, 'A2')],
          },
          links: [
            { object: 598, address: ga(1, 1, 3), text: '', func: '' },
            { object: 599, address: ga(1, 1, 4), text: '', func: '' },
            { object: 620, address: ga(1, 1, 0), text: '', func: '' },
            // Adresse gibt es im Plan nicht, Objekt ohne Kanal
            { object: 621, address: ga(5, 0, 0), text: '', func: '' },
            { object: 9999, address: ga(1, 1, 1), text: '', func: '' },
          ],
        },
      ],
    });

  it('ermittelt die Verknüpfungen je Kanal', () => {
    const plan = make();
    const m = etsChannelLinks(plan, plan.devices[0]!);
    expect([...m.keys()]).toEqual([0, 1]);
    expect(m.get(0)!.map((l) => [l.ga, l.positionId, l.instance])).toEqual([
      ['1/1/3', 'l', 1],
      ['1/1/4', 'l', 1],
    ]);
    expect(m.get(1)!.map((l) => l.ga)).toEqual(['1/1/0']);
  });

  it('belegt freie Kanäle mit der Funktion der verknüpften Adressen', () => {
    const plan = make();
    expect(assignFromEtsLinks(plan)).toBe(2);
    expect(plan.devices[0]!.channels).toEqual([
      { positionId: 'l', instance: 1 },
      { positionId: 'l', instance: 0 },
    ]);
    // zweiter Lauf ändert nichts, belegte Kanäle bleiben
    expect(assignFromEtsLinks(plan)).toBe(0);
  });
});

describe('Objekte von Systemgeräten', () => {
  const ex = exampleGuideline();
  const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });
  const sysObj = (number: number, func: string, visible = true): ProfileObject => ({
    number,
    text: func,
    func,
    dpt: 'DPST-1-1',
    size: '1 Bit',
    dir: 'out',
    visible,
  });
  const profile: DeviceProfile = {
    source: 'knxprod',
    manufacturer: 'Gira',
    product: 'S1',
    orderNumber: '2089 00',
    application: 'S1',
    channels: [
      { label: 'Allgemein', objects: [sysObj(1, 'Fehler'), sysObj(2, 'Fernzugriff aktiv')] },
      { label: 'Benachrichtigung 1', objects: [sysObj(101, 'Auslöser', false)] },
    ],
  };
  const make = () =>
    planSchema.parse({
      addressScheme: 'three_level',
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
      positions: [{ id: 'l', template: fn('Licht schalten'), count: 1, roomId: 'wz' }],
      devices: [{ id: 's1', type: 'system', name: 'S1', channels: [], profile }],
    });

  it('ordnet Objekten von Hand Gruppenadressen zu und zeigt sie je Funktionsblock', async () => {
    const { generatePlan } = await import('./planning.js');
    const plan = make();
    const d = plan.devices[0]!;
    const ga = generatePlan(plan).addresses.find((a) => a.text === '1/1/0')!;
    expect(addObjectLink(d, profile.channels[0]!.objects[0]!, ga.address)).toBe(true);
    // doppelt nicht
    expect(addObjectLink(d, profile.channels[0]!.objects[0]!, ga.address)).toBe(false);
    // Objekt außerhalb des Profils (Nummer erst nach Parametrierung)
    addObjectLink(d, { number: 102, text: 'Benachrichtigung 2', func: 'Auslöser' }, ga.address);
    // Adresse, die es im Plan nicht gibt
    addObjectLink(d, profile.channels[0]!.objects[1]!, { main: 9, middle: 7, sub: 200 });

    const result = generatePlan(plan);
    const blocks = objectLinkBlocks(d, result);
    expect(blocks.map((b) => [b.label, b.objects.map((o) => o.object.number)])).toEqual([
      ['Allgemein', [1, 2]],
      ['Benachrichtigung 1', [101]],
      ['', [102]],
    ]);
    const fehler = blocks[0]!.objects[0]!.links[0]!;
    expect([fehler.ga, fehler.manual, fehler.address?.name]).toEqual(['1/1/0', true, ga.name]);
    expect(blocks[0]!.objects[1]!.links[0]!).toMatchObject({ ga: '9/7/200', address: null });
    expect(blocks[2]!.objects[0]!.object.text).toBe('Benachrichtigung 2');

    // Verknüpfungsliste: Funktionsblock als Kanal
    const rows = buildLinkList(plan, result)[0]!.rows;
    expect(rows.map((r) => [r.channelLabel, r.ga, r.object?.number])).toEqual([
      ['Allgemein', '1/1/0', 1],
      ['–', '1/1/0', 102],
    ]);
    // JSON-Export für die ETS-App: Herkunft „manual“
    const { buildEtsAppExport } = await import('./ets-app-export.js');
    const app = buildEtsAppExport(plan, { projectName: 'P', generator: 'x' }).data;
    expect(app.devices[0]!.links.map((l) => [l.object, l.source])).toEqual([
      [1, 'manual'],
      [102, 'manual'],
    ]);
  });

  it('behält von Hand zugeordnete Verknüpfungen bei einem erneuten ETS-Import', () => {
    const a = { main: 1, middle: 1, sub: 0 };
    const b = { main: 1, middle: 1, sub: 1 };
    const merged = mergeEtsLinks(
      [
        { object: 1, address: a, text: '', func: '', manual: true },
        { object: 2, address: b, text: '', func: '', manual: true },
        { object: 5, address: b, text: '', func: '', manual: false },
      ],
      [{ object: 1, address: a, text: 'Fehler', func: '', manual: false }],
    );
    expect(merged.map((l) => [l.object, l.manual])).toEqual([
      [1, false],
      [2, true],
    ]);
  });

  it('Taster: „Ausgang“ ist der Befehl, „Eingang“ die Rückmeldung', () => {
    const ch = {
      label: 'Rocker 1',
      objects: [
        {
          number: 33,
          text: 'Rocker 1 - Ausgang',
          func: 'Schalten',
          dpt: 'DPST-1-1',
          size: '',
          dir: 'out',
          visible: true,
        },
        {
          number: 34,
          text: 'Rocker 1 - Eingang',
          func: 'Schalten Rückmeldung',
          dpt: 'DPST-1-1',
          size: '',
          dir: 'in',
          visible: true,
        },
      ],
    } as never;
    const gas = [
      { name: 'Deckenlicht Wohnen_S', dpt: 'DPST-1-1' },
      { name: 'Deckenlicht Wohnen_RM_S', dpt: 'DPST-1-1' },
    ];
    expect(matchObjects(gas, ch, true).map((o) => o?.number)).toEqual([33, 34]);
  });

  it('Taster: Funktionen ohne feste Nummer (Dimmen, Wert) werden zugeordnet, aber nicht exportiert', () => {
    const real = (number: number, text: string, func: string, dir: 'in' | 'out') => ({
      number,
      text,
      func,
      dpt: 'DPST-1-1',
      size: '',
      dir,
      visible: true,
    });
    const ch = {
      label: 'Rocker 1',
      objects: [
        real(33, 'Rocker 1 - Ausgang', 'Schalten', 'out'),
        real(34, 'Rocker 1 - Eingang', 'Schalten Rückmeldung', 'in'),
      ],
    };
    const device = { type: 'sensor', channels: [{}], profile: { channels: [ch] } } as never;
    const objs = profileChannelFor(device, 0)!.objects;
    expect(objs.slice(0, 2).map((o) => o.number)).toEqual([33, 34]);
    expect(objs.some((o) => isOpenObject(o.number) && o.func === 'Dimmen relativ')).toBe(true);
    const m = matchObjects(
      [
        { name: 'Licht_S', dpt: 'DPST-1-1' },
        { name: 'Licht_D', dpt: 'DPST-3-7' },
        { name: 'Licht_W', dpt: 'DPST-5-1' },
        { name: 'Licht_RM_W', dpt: 'DPST-5-1' },
      ],
      profileChannelFor(device, 0),
      true,
    );
    expect(m[0]?.number).toBe(33);
    expect(m[1]?.func).toBe('Dimmen relativ');
    expect(m[2]?.func).toBe('Helligkeitswert');
    expect(m[3]?.func).toBe('Helligkeitswert Rückmeldung');
  });
});
