import { describe, expect, it } from 'vitest';
import { dedupeCatalog, sortCatalog, type CatalogItemView, type CatalogScope } from './catalog.js';

const item = (
  id: string,
  scope: CatalogScope,
  extra: Partial<CatalogItemView> = {},
): CatalogItemView => ({
  id,
  scope,
  manufacturer: 'Gira',
  name: `Artikel ${id}`,
  article: id,
  type: 'switch',
  channels: 4,
  te: null,
  busMa: null,
  priceBuy: null,
  priceList: null,
  description: '',
  editable: false,
  updatedAt: 0,
  profileInfo: null,
  favorite: false,
  ownPrices: false,
  basePriceBuy: null,
  basePriceList: null,
  ...extra,
});

describe('Katalog: Doppelte ausblenden', () => {
  it('behält Firma vor vorgefertigt vor persönlich', () => {
    const list = [
      item('p', 'personal', { article: '1000 00' }),
      item('g', 'global', { article: '1000 00' }),
      item('c', 'company', { article: ' 1000 00 ', manufacturer: 'GIRA' }),
      item('x', 'global', { article: '2000 00' }),
      item('y', 'personal', { article: '2000 00' }),
    ];
    const r = dedupeCatalog(list);
    expect(r.items.map((i) => i.id)).toEqual(['c', 'x']);
    expect(r.hidden).toBe(3);
  });

  it('lässt zwei Einträge derselben Ablage stehen', () => {
    const r = dedupeCatalog([item('a', 'personal'), item('b', 'personal', { article: 'a' })]);
    expect(r.items).toHaveLength(2);
  });
});

describe('Katalog: Sortieren', () => {
  const list = [
    item('1', 'global', {
      manufacturer: 'MDT',
      name: 'Schaltaktor 8',
      priceList: 300,
      type: 'switch',
    }),
    item('2', 'global', {
      manufacturer: 'ABB',
      name: 'Dimmaktor 4',
      priceList: null,
      type: 'dimmer',
    }),
    item('3', 'global', {
      manufacturer: 'Gira',
      name: 'Aktor 10',
      priceList: 99.5,
      type: 'switch',
    }),
    item('4', 'global', { manufacturer: 'Gira', name: 'Aktor 2', priceList: 120, type: 'blind' }),
  ];
  const ids = (l: CatalogItemView[]) => l.map((i) => i.id);
  it('nach Hersteller und Bezeichnung (natürliche Zahlen)', () => {
    expect(ids(sortCatalog(list, 'manufacturer'))).toEqual(['2', '4', '3', '1']);
    expect(ids(sortCatalog(list, 'manufacturer', 'desc'))).toEqual(['1', '3', '4', '2']);
  });
  it('nach Preis, leere Preise immer am Ende', () => {
    expect(ids(sortCatalog(list, 'priceList'))).toEqual(['3', '4', '1', '2']);
    expect(ids(sortCatalog(list, 'priceList', 'desc'))).toEqual(['1', '4', '3', '2']);
  });
  it('nach Bezeichnung und Typ', () => {
    expect(ids(sortCatalog(list, 'name'))).toEqual(['4', '3', '2', '1']);
    expect(ids(sortCatalog(list, 'type'))).toEqual(['3', '1', '2', '4']);
  });
});
