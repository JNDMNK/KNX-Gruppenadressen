import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import {
  applyEtsImport,
  buildEtsCsv,
  csvFileName,
  CsvImportError,
  detectDelimiter,
  parseCsv,
  parseEtsCsv,
  type EtsImportData,
} from './ets-csv.js';
import { generatePlan } from './planning.js';
import {
  MAX_FREE_ADDRESSES,
  planSchema,
  type Plan,
  type PositionInput,
} from './schemas/projects.js';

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
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions,
    ...extra,
  });
}

const lights = plan([{ id: 'p1', template: fn('Licht dimmbar'), count: 1, roomId: 'wz' }]);
const lines = (csv: string) =>
  csv
    .replace(/^\uFEFF/, '')
    .trim()
    .split('\r\n');

describe('ETS-Export', () => {
  it('erzeugt das Format 3/1 mit Gruppenzeilen, BOM und Semikolon', () => {
    const { csv, count } = buildEtsCsv(lights);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const l = lines(csv);
    expect(l[0]).toBe(
      '"Main";"Middle";"Sub";"Address";"Central";"Unfiltered";"Description";"DatapointType";"Security"',
    );
    expect(l[1]).toBe('"Licht";"";"";"1/-/-";"";"";"";"";"Auto"');
    expect(l[2]).toBe('"";"Erdgeschoss";"";"1/1/-";"";"";"";"";"Auto"');
    expect(l[3]).toBe('"";"";"Licht dimmbar Wohnen_S";"1/1/1";"";"";"Schalten";"DPST-1-1";"Auto"');
    // Reserven werden standardmäßig nicht exportiert
    expect(count).toBe(generatePlan(lights).count.objects);
    expect(csv).not.toContain('Reserve');
  });

  it('exportiert auf Wunsch Reserven, im Format 1/1 und mit Komma', () => {
    const { csv, count } = buildEtsCsv(lights, {
      format: '1/1',
      delimiter: 'comma',
      reserves: true,
    });
    const l = lines(csv);
    expect(l[0]).toBe(
      '"Group name","Address","Central","Unfiltered","Description","DatapointType","Security"',
    );
    expect(l[1]).toBe('"Licht","1/-/-","","","","","Auto"');
    expect(csv).toContain('Reserve');
    const r = generatePlan(lights).count;
    expect(count).toBe(r.objects + r.reserves);
  });

  it('maskiert Anführungszeichen und ersetzt leere Gruppennamen', () => {
    const p = plan([], {
      freeAddresses: [
        {
          id: 'f1',
          address: { main: 9, middle: 2, sub: 1 },
          name: 'Szene "Abend"',
          dpt: 'DPST-17-1',
          description: '',
          roomId: null,
        },
      ],
    });
    const l = lines(buildEtsCsv(p).csv);
    expect(l[1]).toContain('"Hauptgruppe 9"');
    expect(l[2]).toContain('"Mittelgruppe 9/2"');
    expect(l[3]).toContain('"Szene ""Abend"""');
  });

  it('meldet Überlauf und doppelte Adressen', () => {
    const p = plan([], {
      freeAddresses: [
        {
          id: 'a',
          address: { main: 1, middle: 1, sub: 5 },
          name: 'A',
          dpt: '',
          description: '',
          roomId: null,
        },
        {
          id: 'b',
          address: { main: 1, middle: 1, sub: 5 },
          name: 'B',
          dpt: '',
          description: '',
          roomId: null,
        },
        {
          id: 'c',
          address: { main: 1, middle: 1, sub: 300 },
          name: 'C',
          dpt: '',
          description: '',
          roomId: null,
        },
      ],
    });
    const r = buildEtsCsv(p);
    expect(r.count).toBe(1);
    expect(r.duplicates).toEqual(['1/1/5']);
    expect(r.skipped).toEqual(['1/1/300']);
  });

  it('2-stufig ohne Mittelgruppen', () => {
    const p = plan([], {
      addressScheme: 'two_level',
      freeAddresses: [
        {
          id: 'a',
          address: { main: 3, middle: null, sub: 700 },
          name: 'Wind',
          dpt: 'DPST-9-5',
          description: '',
          roomId: null,
        },
      ],
    });
    const l = lines(buildEtsCsv(p).csv);
    expect(l[1]).toBe('"Heizung";"";"";"3/-";"";"";"";"";"Auto"');
    expect(l[2]).toBe('"";"";"Wind";"3/700";"";"";"";"DPST-9-5";"Auto"');
  });

  it('Dateiname', () => {
    expect(csvFileName('EFH Müller / Neubau')).toBe('ga-efh-mueller-neubau.csv');
  });
});

describe('CSV lesen', () => {
  it('parst Anführungszeichen, Zeilenumbrüche und CRLF', () => {
    expect(parseCsv('"a;b";"c""d"\r\n"x\ny";z\n', ';')).toEqual([
      ['a;b', 'c"d'],
      ['x\ny', 'z'],
    ]);
  });
  it('erkennt das Trennzeichen', () => {
    expect(detectDelimiter('"a;b","c","d"')).toBe('comma');
    expect(detectDelimiter('a;b;c')).toBe('semicolon');
    expect(detectDelimiter('a\tb\tc')).toBe('tab');
  });

  it('liest den eigenen Export wieder ein (Rundreise)', () => {
    const data = parseEtsCsv(buildEtsCsv(lights).csv);
    expect(data.format).toBe('3/1');
    expect(data.scheme).toBe('three_level');
    expect(data.groupNames).toEqual({ '1': 'Licht', '1/1': 'Erdgeschoss' });
    const exported = generatePlan(lights).addresses.filter((a) => a.kind === 'object');
    expect(data.addresses.map((a) => [a.text, a.name, a.dpt])).toEqual(
      exported.map((a) => [a.text, a.name, a.dpt]),
    );
    expect(data.warnings).toEqual([]);
  });

  it('liest ETS-Export 1/1 ohne Kopfzeile mit Komma', () => {
    const csv = [
      '"Zentral","0/-/-","","","","","Auto"',
      '"Szenen","0/0/-","","","","","Auto"',
      '"Alles aus","0/0/1","","","Zentral aus","DPST-1-1","Auto"',
      '"Wind","0/0/2","","","","DPT-9","Auto"',
    ].join('\n');
    const data = parseEtsCsv(csv);
    expect(data.format).toBe('1/1');
    expect(data.groupNames).toEqual({ '0': 'Zentral', '0/0': 'Szenen' });
    expect(data.addresses).toMatchObject([
      { text: '0/0/1', name: 'Alles aus', dpt: 'DPST-1-1', description: 'Zentral aus', line: 3 },
      { text: '0/0/2', name: 'Wind', dpt: 'DPT-9' },
    ]);
  });

  it('versteht deutsche Kopfzeilen und meldet fehlerhafte Zeilen', () => {
    const csv = [
      'Hauptgruppe;Mittelgruppe;Untergruppe;Adresse;Zentral;Ungefiltert;Beschreibung;DatenpunktTyp;Sicherheit',
      'Licht;;;1/-/-;;;;;Auto',
      ';;Licht Bad;1/1/1;;;;1.001;Auto',
      ';;Doppelt;1/1/1;;;;;Auto',
      ';;Kaputt;1/9/1;;;;;Auto',
      ';;Falscher DPT;1/1/2;;;;abc;Auto',
      ';;Zweistufig;1/5;;;;;Auto',
    ].join('\r\n');
    const data = parseEtsCsv(csv);
    expect(data.addresses.map((a) => [a.text, a.dpt])).toEqual([
      ['1/1/1', 'DPST-1-1'],
      ['1/1/2', ''],
    ]);
    expect(data.warnings.map((w) => [w.line, w.code])).toEqual([
      [4, 'duplicate_address'],
      [5, 'invalid_address'],
      [6, 'invalid_dpt'],
      [7, 'mixed_scheme'],
    ]);
  });

  it('lehnt leere und unbekannte Dateien ab', () => {
    expect(() => parseEtsCsv('\uFEFF  \n')).toThrow(CsvImportError);
    expect(() => parseEtsCsv('foo;bar\n1;2')).toThrow(/csv_unknown_format/);
    expect(() => parseEtsCsv('Main;Sub;Address\nLicht;;1/-/-')).toThrow(/csv_no_addresses/);
  });
});

describe('Import in ein Projekt', () => {
  const csv = [
    'Main;Middle;Sub;Address;Central;Unfiltered;Description;DatapointType;Security',
    'Licht;;;1/-/-;;;;;Auto',
    ';Erdgeschoss;;1/1/-;;;;;Auto',
    ';;Licht ETS;1/1/1;;;;DPST-1-1;Auto',
    ';;Neu;1/1/200;;;Info;DPST-5-1;Auto',
    'Sonstiges;;;9/-/-;;;;;Auto',
    ';Wetter;;9/1/-;;;;;Auto',
    ';;Wind;9/1/1;;;;DPST-9-5;Auto',
  ].join('\n');
  const data = parseEtsCsv(csv);

  it('legt freie Adressen an und überspringt belegte', () => {
    const r = applyEtsImport(lights, data, 'skip');
    if ('error' in r) throw new Error(r.error);
    expect(r.summary).toEqual({ added: 2, updated: 0, skipped: 1, groupNames: 2 });
    const res = generatePlan(r.plan);
    expect(res.conflicts).toEqual([]);
    expect(res.addresses.find((a) => a.text === '1/1/1')?.name).toBe('Licht dimmbar Wohnen_S');
    expect(res.addresses.find((a) => a.text === '1/1/200')).toMatchObject({
      kind: 'free',
      name: 'Neu',
      dpt: 'DPST-5-1',
      description: 'Info',
    });
    // Namen aus Richtlinie/Geschoss bleiben, neue Gruppen bekommen den Namen aus der Datei
    expect(r.plan.groupNames).toEqual({ '9': 'Sonstiges', '9/1': 'Wetter' });
  });

  it('überschreibt belegte Adressen per Override', () => {
    const r = applyEtsImport(lights, data, 'overwrite');
    if ('error' in r) throw new Error(r.error);
    expect(r.summary.updated).toBe(1);
    const a = generatePlan(r.plan).addresses.find((x) => x.text === '1/1/1');
    expect(a).toMatchObject({ name: 'Licht ETS', kind: 'object', overridden: { name: true } });
  });

  it('übernimmt das Schema nur in leeren Projekten', () => {
    const two = parseEtsCsv(
      '"Licht","1/-","","","","","Auto"\n"Bad","1/1","","","","DPST-1-1","Auto"',
    );
    expect(applyEtsImport(lights, two, 'skip')).toEqual({ error: 'csv_scheme_mismatch' });
    const r = applyEtsImport(plan([]), two, 'skip');
    if ('error' in r) throw new Error(r.error);
    expect(r.plan.addressScheme).toBe('two_level');
    expect(generatePlan(r.plan).addresses[0]?.text).toBe('1/1');
  });

  it('übernimmt große Projekte bis 20.000 eigene Adressen', () => {
    const many = (n: number): EtsImportData => ({
      format: '3/1',
      scheme: 'three_level',
      delimiter: 'semicolon',
      groupNames: {},
      warnings: [],
      addresses: Array.from({ length: n }, (_, i) => {
        const v = i + 1;
        return {
          address: { main: (v >> 11) & 31, middle: (v >> 8) & 7, sub: v & 255 },
          text: '',
          name: `GA ${v}`,
          dpt: '',
          description: '',
          line: v,
        };
      }),
    });
    const ok = applyEtsImport(plan([]), many(MAX_FREE_ADDRESSES), 'skip');
    if ('error' in ok) throw new Error(ok.error);
    expect(ok.summary.added).toBe(MAX_FREE_ADDRESSES);
    expect(planSchema.safeParse(ok.plan).success).toBe(true);
    expect(applyEtsImport(plan([]), many(MAX_FREE_ADDRESSES + 1), 'skip')).toEqual({
      error: 'csv_too_many',
    });
  });

  it('Rundreise: Export eines Projekts in ein leeres Projekt ergibt dieselben Adressen', () => {
    const imported = applyEtsImport(plan([]), parseEtsCsv(buildEtsCsv(lights).csv), 'skip');
    if ('error' in imported) throw new Error(imported.error);
    const a = buildEtsCsv(lights).csv;
    const b = buildEtsCsv(imported.plan).csv;
    expect(b).toBe(a);
  });
});
