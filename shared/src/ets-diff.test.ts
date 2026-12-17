import { describe, expect, it } from 'vitest';
import { diffEtsProject, sameDpt } from './ets-diff.js';
import { generatePlan } from './planning.js';
import { planSchema } from './schemas/projects.js';

const free = (id: string, main: number, middle: number, sub: number, name: string, dpt = '') => ({
  id,
  address: { main, middle, sub },
  name,
  dpt,
});
const ets = (main: number, middle: number, sub: number, name: string, dpt = '') => ({
  address: { main, middle, sub },
  text: `${main}/${middle}/${sub}`,
  name,
  dpt,
  description: '',
  line: 1,
});

describe('Abgleich ETS-Projekt ↔ Planung', () => {
  it('vergleicht DPT tolerant beim Haupttyp', () => {
    expect(sameDpt('DPST-1-1', '1.001')).toBe(true);
    expect(sameDpt('DPT-1', 'DPST-1-1')).toBe(true);
    expect(sameDpt('DPST-1-1', 'DPST-1-8')).toBe(false);
    expect(sameDpt('', 'DPST-1-1')).toBe(false);
  });

  it('findet neue, fehlende, umbenannte Adressen und geänderte DPT', () => {
    const plan = planSchema.parse({
      freeAddresses: [
        free('a', 1, 0, 1, 'Licht', 'DPST-1-1'),
        free('b', 1, 0, 2, 'Status', 'DPST-1-1'),
        free('c', 1, 0, 3, 'Wert', 'DPST-5-1'),
        free('d', 1, 0, 4, 'Weg'),
      ],
    });
    const d = diffEtsProject(
      {
        scheme: 'three_level',
        addresses: [
          ets(1, 0, 1, 'Licht', 'DPT-1'),
          ets(1, 0, 2, 'Status neu', 'DPST-1-1'),
          ets(1, 0, 3, 'Wert', 'DPST-5-4'),
          ets(2, 0, 1, 'Neu aus ETS'),
        ],
      },
      plan.addressScheme,
      generatePlan(plan),
    );
    expect(d.same).toBe(1);
    expect(d.onlyEts.map((x) => x.text)).toEqual(['2/0/1']);
    expect(d.onlyPlan.map((x) => x.text)).toEqual(['1/0/4']);
    expect(d.renamed.map((x) => [x.planName, x.etsName])).toEqual([['Status', 'Status neu']]);
    expect(d.dptChanged.map((x) => x.text)).toEqual(['1/0/3']);
  });

  it('meldet abweichende Adressdarstellung', () => {
    const plan = planSchema.parse({});
    const d = diffEtsProject(
      { scheme: 'two_level', addresses: [] },
      'three_level',
      generatePlan(plan),
    );
    expect(d.schemeMismatch).toBe(true);
  });
});
