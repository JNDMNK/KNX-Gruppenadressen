import { describe, expect, it } from 'vitest';
import { applyPartDiff, diffPart, partDiffSchema, sameValue } from './plan-diff.js';

describe('Teil-Speichern (plan-diff)', () => {
  const a = { id: 'a', name: 'A' };
  const b = { id: 'b', name: 'B' };
  const many = Array.from({ length: 100 }, (_, i) => ({ id: String(i) }));

  it('erkennt geänderte Listeneinträge am Objekt und setzt sie wieder zusammen', () => {
    const prev = [a, b, ...many];
    const changed = { id: 'b', name: 'B2' };
    const cur = [a, changed, ...many, { id: 'neu' }];
    const d = diffPart(prev, cur)!;
    expect(d).toEqual({ length: 103, set: { 1: changed, 102: { id: 'neu' } }, del: [] });
    expect(applyPartDiff(prev, partDiffSchema.parse(d))).toEqual(cur);
    // kürzer
    const short = diffPart(prev, [a])!;
    expect(applyPartDiff(prev, short)).toEqual([a]);
  });

  it('Zuordnungen: geänderte und entfernte Schlüssel', () => {
    const prev = { x: a, y: b };
    const cur = { x: a, z: b };
    const d = diffPart(prev, cur)!;
    expect(d).toEqual({ set: { z: b }, del: ['y'] });
    expect(applyPartDiff(prev, d)).toEqual(cur);
  });

  it('zu viele Änderungen oder einfache Werte: ganzer Bestandteil', () => {
    expect(
      diffPart(
        many,
        many.map((x) => ({ ...x })),
      ),
    ).toBeNull();
    expect(diffPart('three_level', 'two_level')).toBeNull();
    expect(diffPart([a], { a })).toBeNull();
  });

  it('lehnt unsinnige Änderungen ab', () => {
    const bad = (base: unknown, d: object) => () => applyPartDiff(base, partDiffSchema.parse(d));
    expect(bad([a], { set: { 0: b } })).toThrow(); // ohne Länge
    expect(bad([a], { length: 3, set: { 2: b } })).toThrow(); // Lücke
    expect(bad([a], { length: 1, set: { '01': b } })).toThrow();
    expect(bad([a], { length: 1, set: { 5: b } })).toThrow();
    const proto = { set: JSON.parse('{"__proto__": {"polluted": 1}}'), del: [] };
    expect(() => applyPartDiff({ x: 1 }, proto)).toThrow();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(bad('x', { set: {} })).toThrow();
  });

  it('vergleicht Inhalte', () => {
    expect(sameValue({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    expect(sameValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
  });
});
