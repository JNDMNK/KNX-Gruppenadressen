import { describe, expect, it } from 'vitest';
import { normalizeDpt, searchDpts } from './dpt.js';
import { exampleGuideline } from './example-guideline.js';
import { renderName, unknownPlaceholders } from './naming.js';
import { functionTemplateDataSchema, guidelineBaseSchema } from './schemas/templates.js';
import { buildGuidelineExport, templateExportSchema } from './templates-export.js';

describe('DPT', () => {
  it('normalisiert gängige Schreibweisen', () => {
    expect(normalizeDpt('1.001')).toBe('DPST-1-1');
    expect(normalizeDpt('9.1')).toBe('DPST-9-1');
    expect(normalizeDpt('dpst-5-1')).toBe('DPST-5-1');
    expect(normalizeDpt('DPT 3.007')).toBe('DPST-3-7');
    expect(normalizeDpt('5')).toBe('DPT-5');
    expect(normalizeDpt('')).toBe('');
  });

  it('sucht in ID und Bezeichnung', () => {
    expect(searchDpts('temp').map((d) => d.id)).toContain('DPST-9-1');
    expect(searchDpts('dimm').map((d) => d.id)).toContain('DPST-3-7');
    expect(searchDpts('9.001').map((d) => d.id)).toContain('DPST-9-1');
  });
});

describe('Namensmuster', () => {
  it('setzt Platzhalter ein', () => {
    expect(renderName('{name}{suffix}', { name: 'Licht Wohnen', suffix: '_S' })).toBe(
      'Licht Wohnen_S',
    );
    expect(
      renderName('{geschoss} {raum} {kuerzel}{nr}{suffix}', {
        geschoss: 'EG',
        raum: 'Küche',
        kuerzel: 'LD',
        nr: 2,
        suffix: '_W',
      }),
    ).toBe('EG Küche LD2_W');
    expect(renderName('{raum} {name}', { name: 'Licht' })).toBe('Licht');
  });

  it('erkennt unbekannte Platzhalter', () => {
    expect(unknownPlaceholders('{name}{suffix}')).toEqual([]);
    expect(unknownPlaceholders('{name}{foo}')).toEqual(['foo']);
  });
});

describe('Vorlagen-Schemas', () => {
  const base = {
    name: 'Licht dimmbar',
    mainGroup: 1,
    middleGroupMode: 'fixed',
    middleGroup: 1,
    objects: [{ description: 'Schalten', suffix: '_S', dpt: '1.001' }],
  };

  it('setzt Standardwerte und normalisiert DPTs', () => {
    const f = functionTemplateDataSchema.parse(base);
    expect(f.namePattern).toBe('{name}{suffix}');
    expect(f.objects[0]!.dpt).toBe('DPST-1-1');
    expect(f.reservePerInstance).toBe(0);
  });

  it('erlaubt bis zu 255 Objekte je Funktion', () => {
    const objs = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ description: `Objekt ${i}`, dpt: '1.001' }));
    expect(functionTemplateDataSchema.safeParse({ ...base, objects: objs(255) }).success).toBe(
      true,
    );
    expect(functionTemplateDataSchema.safeParse({ ...base, objects: objs(256) }).success).toBe(
      false,
    );
  });

  it('verlangt eine Mittelgruppe bei fester MG-Regel', () => {
    expect(functionTemplateDataSchema.safeParse({ ...base, middleGroup: null }).success).toBe(
      false,
    );
    expect(
      functionTemplateDataSchema.safeParse({
        ...base,
        middleGroupMode: 'per_floor',
        middleGroup: null,
      }).success,
    ).toBe(true);
  });

  it('lehnt ungültige Werte ab', () => {
    expect(functionTemplateDataSchema.safeParse({ ...base, mainGroup: 32 }).success).toBe(false);
    expect(functionTemplateDataSchema.safeParse({ ...base, objects: [] }).success).toBe(false);
    expect(
      functionTemplateDataSchema.safeParse({ ...base, namePattern: '{name}{xyz}' }).success,
    ).toBe(false);
    expect(
      functionTemplateDataSchema.safeParse({ ...base, objects: [{ description: 'X', dpt: 'abc' }] })
        .success,
    ).toBe(false);
  });

  it('lehnt doppelte Hauptgruppen ab', () => {
    const r = guidelineBaseSchema.safeParse({
      name: 'X',
      mainGroups: [
        { number: 1, name: 'A' },
        { number: 1, name: 'B' },
      ],
    });
    expect(r.success).toBe(false);
  });
});

describe('Export-Format', () => {
  it('die Beispielrichtlinie ist ein gültiger Export', () => {
    const exp = buildGuidelineExport(exampleGuideline(), '0.0.0');
    const parsed = templateExportSchema.parse(JSON.parse(JSON.stringify(exp)));
    expect(parsed.format).toBe('ga-planer/guideline');
    if (parsed.format === 'ga-planer/guideline') expect(parsed.guideline.functions).toHaveLength(5);
  });

  it('lehnt neuere Schema-Versionen und fremde Formate ab', () => {
    const exp = buildGuidelineExport(exampleGuideline(), '0.0.0');
    expect(templateExportSchema.safeParse({ ...exp, schemaVersion: 99 }).success).toBe(false);
    expect(templateExportSchema.safeParse({ ...exp, format: 'etwas-anderes' }).success).toBe(false);
    expect(templateExportSchema.safeParse({ foo: 1 }).success).toBe(false);
  });
});

describe('DPT-Stammdaten', () => {
  it('enthält die Stammdaten mit deutschen Namen', async () => {
    const { DPT_LIST, DPT_GROUPS, findDpt, dptLabel } = await import('./dpt.js');
    expect(DPT_LIST.length).toBeGreaterThan(330);
    expect(new Set(DPT_LIST.map((d) => d.id)).size).toBe(DPT_LIST.length);
    expect(findDpt('DPST-1-1')).toMatchObject({
      number: '1.001',
      name: 'Schalten',
      knxName: 'DPT_Switch',
      size: '1 Bit',
    });
    expect(findDpt('DPST-9-1')).toMatchObject({ unit: '°C', size: '2 Byte' });
    expect(findDpt('DPST-13-13')?.name).toBe('Wirkenergie (kWh)');
    expect(findDpt('DPT-5')).toMatchObject({ number: '5.xxx', sub: null });
    expect(dptLabel('DPST-3-7')).toBe('3.007 Dimmen (relativ)');
    expect(DPT_GROUPS.every((g) => g.items.every((d) => d.main === g.main))).toBe(true);
  });

  it('sucht nach Nummer, Name, Einheit und KNX-Name', async () => {
    const { searchDpts } = await import('./dpt.js');
    expect(searchDpts('1.001')[0]?.id).toBe('DPST-1-1');
    expect(searchDpts('kwh').map((d) => d.id)).toContain('DPST-13-13');
    expect(searchDpts('DPT_Scaling').map((d) => d.id)).toEqual(['DPST-5-1']);
    expect(searchDpts('temperatur °C').map((d) => d.id)).toContain('DPST-9-1');
    expect(searchDpts('schliessen').map((d) => d.id)).toContain('DPST-1-9');
    expect(searchDpts('9.xxx', true)[0]?.id).toBe('DPT-9');
  });

  it('normalisiert 9.xxx zum Haupttyp', () => {
    expect(normalizeDpt('9.xxx')).toBe('DPT-9');
  });
});
