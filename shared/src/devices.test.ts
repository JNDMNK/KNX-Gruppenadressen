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

describe('Aktoren-Katalog', () => {
  it('liest eine CSV mit deutschem Zahlenformat', async () => {
    const { parseCatalogCsv, buildCatalogCsv } = await import('./catalog.js');
    const csv =
      '﻿Hersteller;Bezeichnung;Artikelnummer;Typ;Kanäle;TE;EK;LP;Beschreibung\r\n' +
      'Muster;Schaltaktor 8fach;SA-8;Schaltaktor;8;4;"1.234,50 €";199,9;"mit ""Handbedienung"""\r\n' +
      'Muster;Unbekannt;X;Toaster;1;;;;\r\n' +
      'Muster;Dimmer;D-4;dimmer;4;4;abc;;\r\n';
    const r = parseCatalogCsv(csv);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]!.data).toMatchObject({
      type: 'switch',
      channels: 8,
      te: 4,
      priceBuy: 1234.5,
      priceList: 199.9,
      description: 'mit "Handbedienung"',
    });
    expect(r.errors).toEqual([
      { line: 3, message: 'invalid_type' },
      { line: 4, message: 'invalid_number' },
    ]);
    // Rundreise
    const again = parseCatalogCsv(buildCatalogCsv(r.items.map((i) => i.data)));
    expect(again.items[0]!.data).toEqual(r.items[0]!.data);
  });

  it('fehlende Kopfzeile wird gemeldet', async () => {
    const { parseCatalogCsv } = await import('./catalog.js');
    expect(parseCatalogCsv('a;b\n1;2').errors[0]!.message).toBe('header_missing');
  });

  it('summiert Preise und TE in der Stückliste', async () => {
    const { bomTotals } = await import('./devices.js');
    const p = plan();
    p.devices[0]!.te = 4;
    p.devices[0]!.priceBuy = 100;
    p.devices[0]!.priceList = 150;
    p.devices[2]!.te = 4;
    p.devices[2]!.priceBuy = 100;
    p.devices[2]!.priceList = 150;
    const totals = bomTotals(billOfMaterials(p));
    expect(totals).toMatchObject({
      devices: 3,
      te: 8,
      priceBuy: 200,
      priceList: 300,
      missingTe: 1,
    });
  });
});
