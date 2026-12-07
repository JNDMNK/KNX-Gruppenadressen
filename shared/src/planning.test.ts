import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import {
  formatAddress,
  freezeAddresses,
  generatePlan,
  instanceLabels,
  parseAddress,
  templateDiffers,
} from './planning.js';
import { planSchema, type Plan, type PositionInput } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => {
  const f = ex.functions.find((x) => x.name === name);
  if (!f) throw new Error(name);
  return { ...f, sourceId: null };
};

function plan(positions: PositionInput[], extra: Partial<Plan> = {}): Plan {
  return planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    // Tests rechnen mit Nummerierung ab 1 (Standard ist 0)
    firstSub: 1,
    floors: [
      { id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 },
      { id: 'og', name: 'Obergeschoss', short: 'OG', middleGroup: 2 },
    ],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions,
    ...extra,
  });
}

describe('Beschriftungen', () => {
  const t = fn('Licht dimmbar');
  it('nummeriert bei einer Beschriftung und Anzahl > 1', () => {
    expect(instanceLabels({ count: 3, labels: ['Licht Wohnen'], template: t })).toEqual([
      'Licht Wohnen 1',
      'Licht Wohnen 2',
      'Licht Wohnen 3',
    ]);
  });
  it('übernimmt einzelne Beschriftungen', () => {
    expect(
      instanceLabels({
        count: 3,
        labels: ['Licht Wohnen', 'Licht Essen', 'Licht Küche'],
        template: t,
      }),
    ).toEqual(['Licht Wohnen', 'Licht Essen', 'Licht Küche']);
  });
  it('nimmt den Vorlagennamen ohne Beschriftung', () => {
    expect(instanceLabels({ count: 1, labels: [], template: t })).toEqual(['Licht dimmbar']);
  });
});

describe('Adressen', () => {
  it('formatiert und parst', () => {
    expect(formatAddress({ main: 1, middle: 2, sub: 3 }, 'three_level')).toBe('1/2/3');
    expect(formatAddress({ main: 1, middle: null, sub: 300 }, 'two_level')).toBe('1/300');
    expect(parseAddress('1/2/3', 'three_level')).toEqual({ main: 1, middle: 2, sub: 3 });
    expect(parseAddress('1/8/3', 'three_level')).toBeNull();
    expect(parseAddress('32/0/1', 'three_level')).toBeNull();
    expect(parseAddress('1/2047', 'two_level')).toEqual({ main: 1, middle: null, sub: 2047 });
    expect(parseAddress('1/2/3', 'two_level')).toBeNull();
  });
});

describe('Generierung', () => {
  it('übernimmt eigene Reservenamen wörtlich, leere Einträge bekommen den Standardnamen', () => {
    const t = {
      ...fn('Licht schalten'),
      namePattern: '{geschoss} {name}{suffix}',
      reservePerInstance: 3,
      reserveNames: ['Reserve Szene', '', '  Frei für Präsenz  '],
      reserveAtEnd: 2,
      reserveEndNames: ['Erweiterung Garten'],
    };
    const r = generatePlan(
      plan([{ id: 'p1', template: t, count: 2, labels: ['Licht Wohnen'], floorId: 'eg' }]),
    );
    const reserves = r.addresses.filter((a) => a.kind === 'reserve').map((a) => a.name);
    expect(reserves).toEqual([
      'Reserve Szene',
      'Reserve Licht Wohnen 1',
      'Frei für Präsenz',
      'Reserve Szene',
      'Reserve Licht Wohnen 2',
      'Frei für Präsenz',
      'Erweiterung Garten',
      'Reserve Licht schalten',
    ]);
  });

  it('erzeugt das Beispiel „Licht dimmbar“ mit Reserve', () => {
    const r = generatePlan(
      plan([
        {
          id: 'p1',
          template: fn('Licht dimmbar'),
          count: 1,
          labels: ['Licht Wohnen'],
          floorId: 'eg',
        },
      ]),
    );
    expect(r.addresses.map((a) => `${a.text} ${a.name}`)).toEqual([
      '1/1/1 Licht Wohnen_S',
      '1/1/2 Licht Wohnen_RM_S',
      '1/1/3 Licht Wohnen_D',
      '1/1/4 Licht Wohnen_W',
      '1/1/5 Licht Wohnen_RM_W',
      '1/1/6 Reserve Licht Wohnen',
    ]);
    expect(r.addresses[0]?.dpt).toBe('DPST-1-1');
    expect(r.conflicts).toEqual([]);
    expect(r.count).toEqual({ objects: 5, reserves: 1, free: 0 });
    expect(r.tree[0]).toMatchObject({ main: 1, name: 'Licht' });
    expect(r.tree[0]?.middles[0]).toMatchObject({ middle: 1, name: 'Erdgeschoss' });
  });

  it('vergibt fortlaufend pro HG/MG und trennt Geschosse', () => {
    const r = generatePlan(
      plan([
        { id: 'a', template: fn('Licht schalten'), count: 2, labels: ['Flur'], floorId: 'eg' },
        { id: 'b', template: fn('Licht schalten'), count: 1, labels: ['Bad'], floorId: 'og' },
        { id: 'c', template: fn('Licht schalten'), count: 1, labels: ['Küche'], floorId: 'eg' },
      ]),
    );
    const names = Object.fromEntries(r.addresses.map((a) => [a.name, a.text]));
    expect(names['Flur 1_S']).toBe('1/1/1');
    expect(names['Flur 2_S']).toBe('1/1/4');
    expect(names['Bad_S']).toBe('1/2/1');
    expect(names['Küche_S']).toBe('1/1/7');
  });

  it('nutzt Raum für „pro Raum“ und Geschoss des Raums für „pro Geschoss“', () => {
    const t = { ...fn('Licht schalten'), middleGroupMode: 'per_room' as const };
    const r = generatePlan(
      plan([{ id: 'a', template: t, count: 1, labels: ['Decke'], roomId: 'wz' }]),
    );
    expect(r.addresses[0]?.text).toBe('1/3/1');
    const r2 = generatePlan(
      plan([{ id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' }]),
    );
    expect(r2.addresses[0]?.text).toBe('1/1/1');
    expect(r2.addresses[0]?.room).toBe('Wohnen');
  });

  it('meldet fehlendes Geschoss', () => {
    const r = generatePlan(plan([{ id: 'a', template: fn('Licht schalten'), count: 1 }]));
    expect(r.conflicts.map((c) => c.type)).toContain('missing_floor');
  });

  it('wendet Namensmuster mit Platzhaltern an', () => {
    const t = {
      ...fn('Licht schalten'),
      namePattern: '{geschoss} {raum} {name}{suffix} #{nr} {gewerk} {kuerzel}',
    };
    const r = generatePlan(
      plan([{ id: 'a', template: t, count: 1, labels: ['Decke'], roomId: 'wz' }]),
    );
    expect(r.addresses[0]?.name).toBe('EG Wohnen Decke_S #1 Licht LS');
  });

  it('behält manuelle Änderungen bei Neuberechnung und überspringt feste Adressen', () => {
    const positions: PositionInput[] = [
      { id: 'a', template: fn('Licht schalten'), count: 2, labels: ['Flur'], floorId: 'eg' },
    ];
    const r1 = generatePlan(plan(positions));
    const key = r1.addresses[0]!.key;
    const overrides = {
      [key]: { name: 'Flur Decke', address: { main: 1, middle: 1, sub: 100 }, dpt: 'DPST-1-2' },
      [r1.addresses[1]!.key]: { deleted: true },
    };
    // neue Position davor einfügen → Override hängt am Schlüssel, nicht an der Reihenfolge
    const r2 = generatePlan(
      plan(
        [
          { id: 'z', template: fn('Licht schalten'), count: 1, labels: ['Neu'], floorId: 'eg' },
          ...positions,
        ],
        {
          overrides,
        },
      ),
    );
    const flur = r2.addresses.find((a) => a.key === key)!;
    expect(flur).toMatchObject({ name: 'Flur Decke', text: '1/1/100', dpt: 'DPST-1-2' });
    expect(flur.overridden).toEqual({ name: true, address: true, dpt: true });
    expect(r2.addresses.some((a) => a.key === r1.addresses[1]!.key)).toBe(false);
    expect(r2.orphans).toEqual([]);
    // feste Adresse 1/1/1 belegt? Hier nicht – aber eine freie Adresse auf 1/1/2 wird übersprungen
    const r3 = generatePlan(
      plan(positions, {
        freeAddresses: [
          { id: 'f', address: { main: 1, middle: 1, sub: 2 }, name: 'Zentral', dpt: '' },
        ],
      }),
    );
    expect(r3.addresses.map((a) => a.text)).toEqual([
      '1/1/1',
      '1/1/2',
      '1/1/3',
      '1/1/4',
      '1/1/5',
      '1/1/6',
      '1/1/7',
    ]);
    expect(r3.addresses.find((a) => a.text === '1/1/2')?.name).toBe('Zentral');
    expect(r3.conflicts).toEqual([]);
  });

  it('meldet verwaiste Overrides und doppelte Adressen', () => {
    const r = generatePlan(
      plan([{ id: 'a', template: fn('Licht schalten'), count: 1, floorId: 'eg' }], {
        overrides: { 'weg:1:o0': { name: 'x' } },
        freeAddresses: [
          { id: 'f1', address: { main: 5, middle: 0, sub: 1 }, name: 'A', dpt: '' },
          { id: 'f2', address: { main: 5, middle: 0, sub: 1 }, name: 'B', dpt: '' },
        ],
      }),
    );
    expect(r.orphans).toEqual(['weg:1:o0']);
    expect(r.conflicts.find((c) => c.type === 'duplicate')?.keys).toEqual(['free:f1', 'free:f2']);
  });

  it('meldet Überlauf der Untergruppe', () => {
    const t = { ...fn('Licht schalten'), reservePerInstance: 20 };
    const r = generatePlan(plan([{ id: 'a', template: t, count: 15, floorId: 'eg' }]));
    expect(r.conflicts.map((c) => c.type)).toContain('overflow');
  });

  it('unterstützt das 2-stufige Schema', () => {
    const r = generatePlan(
      plan([{ id: 'a', template: fn('Licht schalten'), count: 1, labels: ['Flur'] }], {
        addressScheme: 'two_level',
      }),
    );
    expect(r.addresses.map((a) => a.text)).toEqual(['1/1', '1/2', '1/3']);
    expect(r.conflicts).toEqual([]);
    expect(r.tree[0]?.addresses).toHaveLength(3);
  });

  it('friert Adressen ein', () => {
    const positions: PositionInput[] = [
      { id: 'a', template: fn('Licht schalten'), count: 1, labels: ['Flur'], floorId: 'eg' },
    ];
    const frozen = freezeAddresses(plan(positions));
    const r = generatePlan({
      ...frozen,
      positions: [
        planSchema.shape.positions.parse([
          { id: 'z', template: fn('Licht schalten'), count: 1, labels: ['Neu'], floorId: 'eg' },
        ])[0]!,
        ...frozen.positions,
      ],
    });
    const byName = Object.fromEntries(r.addresses.map((a) => [a.name, a.text]));
    expect(byName['Flur_S']).toBe('1/1/1');
    expect(byName['Neu_S']).toBe('1/1/4');
    expect(r.conflicts).toEqual([]);
  });
});

describe('Raum-Konfigurator', () => {
  it('vergibt Adressen in Gebäudereihenfolge und beschriftet mit Raum', () => {
    const base = plan([], {});
    const p2 = planSchema.parse({
      ...base,
      rooms: [
        { id: 'wz', floorId: 'eg', name: 'Wohnen', middleGroup: 3 },
        { id: 'ku', floorId: 'eg', name: 'Küche', middleGroup: 4 },
        { id: 'bad', floorId: 'og', name: 'Bad', middleGroup: 1 },
      ],
      positions: [
        { id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'ku' },
        { id: 'b', template: fn('Licht schalten'), count: 2, roomId: 'wz' },
        { id: 'c', template: fn('Licht schalten'), count: 1, roomId: 'bad' },
        { id: 'z', template: fn('Licht schalten'), count: 1, labels: ['Zentral'], floorId: 'eg' },
        { id: 'd', template: fn('Licht schalten'), count: 1, roomId: 'wz', labels: ['Stehlampe'] },
      ],
    });
    const names = generatePlan(p2)
      .addresses.filter(
        (a) => a.kind === 'object' && a.name.endsWith('_S') && !a.name.endsWith('RM_S'),
      )
      .map((a) => `${a.text} ${a.name}`);
    expect(names).toEqual([
      '1/1/1 Zentral_S',
      '1/1/4 Licht schalten Wohnen 1_S',
      '1/1/7 Licht schalten Wohnen 2_S',
      '1/1/10 Stehlampe_S',
      '1/1/13 Licht schalten Küche_S',
      '1/2/1 Licht schalten Bad_S',
    ]);
  });

  it('ordnet eigene Adressen einem Raum zu', () => {
    const r = generatePlan(
      plan([], {
        freeAddresses: [
          { id: 'f', address: { main: 0, middle: 0, sub: 1 }, name: 'Szene Wohnen', roomId: 'wz' },
        ],
      }),
    );
    expect(r.addresses[0]).toMatchObject({ room: 'Wohnen', floor: 'Erdgeschoss', kind: 'free' });
  });

  it('baut die Gebäudestruktur aus einer Liste', async () => {
    const { buildingFromList } = await import('./planning.js');
    const b = buildingFromList([
      { name: 'Erdgeschoss', short: 'EG', rooms: ['Wohnen', 'Küche'] },
      { name: 'Obergeschoss', short: 'OG', rooms: ['Bad'] },
    ]);
    expect(b.floors.map((f) => [f.name, f.middleGroup])).toEqual([
      ['Erdgeschoss', 0],
      ['Obergeschoss', 1],
    ]);
    expect(b.rooms.map((r) => [r.name, r.floorId === b.floors[0]!.id, r.middleGroup])).toEqual([
      ['Wohnen', true, 0],
      ['Küche', true, 1],
      ['Bad', false, 0],
    ]);
  });
});

describe('Vorlagenvergleich', () => {
  it('erkennt Änderungen, ignoriert IDs, Reihenfolge der Schlüssel und alte Momentaufnahmen', () => {
    const t = fn('Licht dimmbar');
    const view = { ...t, id: 'x', guidelineId: 'g', sortOrder: 3, updatedAt: 1 };
    const { reserveNames: _r, reserveEndNames: _e, ...old } = t;
    expect(templateDiffers(old, view)).toBe(false);
    expect(templateDiffers({ ...t, sourceId: 'x' }, view)).toBe(false);
    expect(templateDiffers(t, { ...view, reserveNames: ['Reserve Szene'] })).toBe(true);
    expect(templateDiffers(t, { ...view, objects: t.objects.slice(1) })).toBe(true);
  });
});

describe('Erste Untergruppe', () => {
  it('beginnt standardmäßig bei 0, ältere Projekte behalten ihren gespeicherten Wert', () => {
    const t = fn('Licht schalten');
    const fresh = planSchema.parse({
      mainGroups: ex.mainGroups,
      floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
      positions: [{ id: 'p1', template: t, count: 1, labels: ['Bad'], floorId: 'eg' }],
    });
    expect(fresh.firstSub).toBe(0);
    expect(generatePlan(fresh).addresses[0]?.text).toBe('1/1/0');
    expect(generatePlan({ ...fresh, firstSub: 1 }).addresses[0]?.text).toBe('1/1/1');
  });
});

describe('Namensmuster', () => {
  it('setzt die Objektbeschreibung über {beschreibung} ein', () => {
    const t = { ...fn('Licht dimmbar'), namePattern: '{name} {beschreibung}' };
    const r = generatePlan(
      plan([{ id: 'p1', template: t, count: 1, labels: ['Licht Bad'], floorId: 'eg' }]),
    );
    expect(r.addresses.slice(0, 2).map((a) => a.name)).toEqual([
      'Licht Bad Schalten',
      'Licht Bad Rückmeldung Schalten',
    ]);
  });
});

describe('Reserve-Zeilen in der Objektliste', () => {
  const base = fn('Licht schalten');
  const obj = base.objects;
  const t = {
    ...base,
    reservePerInstance: 0,
    objects: [
      obj[0]!,
      { kind: 'reserve' as const, suffix: '', description: '', dpt: '', flags: null, note: '' },
      obj[1]!,
      {
        kind: 'reserve' as const,
        suffix: '',
        description: 'Frei für Szene',
        dpt: '',
        flags: null,
        note: '',
      },
    ],
  };

  it('vergibt Reserven an ihrer Position zwischen und nach den Objekten', () => {
    const r = generatePlan(
      plan([{ id: 'p1', template: t, count: 2, labels: ['Licht Bad'], floorId: 'eg' }]),
    );
    expect(r.addresses.map((a) => `${a.text} ${a.name} ${a.kind}`)).toEqual([
      '1/1/1 Licht Bad 1_S object',
      '1/1/2 Reserve Licht Bad 1 reserve',
      '1/1/3 Licht Bad 1_RM_S object',
      '1/1/4 Frei für Szene reserve',
      '1/1/5 Licht Bad 2_S object',
      '1/1/6 Reserve Licht Bad 2 reserve',
      '1/1/7 Licht Bad 2_RM_S object',
      '1/1/8 Frei für Szene reserve',
    ]);
    // Schlüssel je Art fortlaufend: Objekte o0/o1, Reserven r0/r1
    expect(r.addresses.slice(0, 4).map((a) => a.key)).toEqual([
      'p1:1:o0',
      'p1:1:r0',
      'p1:1:o1',
      'p1:1:r1',
    ]);
  });

  it('Altformat ergibt dieselben Adressen und gilt nicht als geänderte Vorlage', async () => {
    const { normalizeReserves } = await import('./schemas/templates.js');
    const legacy = { ...base, reservePerInstance: 2, reserveNames: ['', 'Frei für Szene'] };
    const converted = normalizeReserves(legacy);
    expect(converted.reservePerInstance).toBe(0);
    expect(converted.objects.map((o) => o.kind)).toEqual([
      'object',
      'object',
      'reserve',
      'reserve',
    ]);
    const gen = (tpl: typeof legacy) =>
      generatePlan(
        plan([{ id: 'p1', template: tpl, count: 1, labels: ['Licht Bad'], floorId: 'eg' }]),
      ).addresses.map((a) => `${a.key} ${a.text} ${a.name}`);
    expect(gen(converted)).toEqual(gen(legacy));
    expect(templateDiffers(legacy, converted)).toBe(false);
    expect(templateDiffers(legacy, t)).toBe(true);
  });
});

describe('Vorlagen aus älteren Versionen', () => {
  it('ergänzt fehlendes kind bei Objekten (vor 0.0.14)', async () => {
    const { normalizeReserves } = await import('./schemas/templates.js');
    const base = fn('Licht schalten');
    const old = {
      ...base,
      reservePerInstance: 0,
      objects: base.objects.map(({ kind: _k, ...o }) => o),
    } as unknown as typeof base;
    const n = normalizeReserves(old);
    expect(n.objects.map((o) => o.kind)).toEqual(['object', 'object']);
    expect(n.objects[0]).toMatchObject({ suffix: '_S', description: 'Schalten' });
  });
});

describe('Gruppierung nach Räumen', () => {
  it('ordnet Zentral, Geschoss und Räume in Planreihenfolge', async () => {
    const { groupByRoom } = await import('./planning.js');
    const p = plan(
      [
        { id: 'a', template: fn('Licht schalten'), count: 1, roomId: 'wz' },
        { id: 'b', template: fn('Licht schalten'), count: 1, floorId: 'eg' },
      ],
      {
        freeAddresses: [{ id: 'f', address: { main: 0, middle: 0, sub: 1 }, name: 'Alles aus' }],
      },
    );
    const groups = groupByRoom(p, generatePlan(p).addresses);
    expect(groups.map((g) => `${g.floor}|${g.room}`)).toEqual([
      '|',
      'Erdgeschoss|',
      'Erdgeschoss|Wohnen',
    ]);
    expect(groups[0]!.addresses[0]!.name).toBe('Alles aus');
  });
});
