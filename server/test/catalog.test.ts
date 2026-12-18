import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let a: CompanyFixture;
let b: CompanyFixture;
let superadmin: Awaited<ReturnType<typeof setupAdmin>>;

beforeEach(async () => {
  t = await createTestApp();
  superadmin = await setupAdmin(t.app);
  a = await createCompanyFixture(t.app, superadmin, 'Firma A');
  b = await createCompanyFixture(t.app, superadmin, 'Firma B');
});
afterEach(async () => {
  await t.close();
});

const ITEM = {
  manufacturer: 'Muster',
  name: 'Schaltaktor 8fach 16 A',
  article: 'SA-8.16',
  type: 'switch',
  channels: 8,
  te: 4,
  priceBuy: 199.999,
  priceList: 289.5,
  description: 'mit Handbedienung',
};

describe('Aktoren-Katalog', () => {
  it('persönlich anlegen, ändern, löschen; Preise auf Cent gerundet', async () => {
    const res = await a.member.post('/api/catalog', ITEM);
    expect(res.statusCode, res.body).toBe(201);
    const item = res.json();
    expect(item).toMatchObject({ scope: 'personal', editable: true, priceBuy: 200, te: 4 });

    const upd = await a.member.request('PUT', `/api/catalog/${item.id}`, {
      ...ITEM,
      te: 4.5,
      priceBuy: null,
    });
    expect(upd.json()).toMatchObject({ te: 4.5, priceBuy: null });

    // anderer Nutzer sieht persönliche Einträge nicht
    expect((await a.admin.get('/api/catalog')).json().items).toHaveLength(0);
    expect((await a.admin.delete(`/api/catalog/${item.id}`)).statusCode).toBe(404);

    await a.member.delete(`/api/catalog/${item.id}`);
    expect((await a.member.get('/api/catalog')).json().items).toHaveLength(0);
  });

  it('Firmenkatalog: nur Admins pflegen, Mitglieder lesen, andere Firmen sehen nichts', async () => {
    expect((await a.member.post('/api/catalog', { ...ITEM, scope: 'company' })).statusCode).toBe(
      403,
    );
    const item = (await a.admin.post('/api/catalog', { ...ITEM, scope: 'company' })).json();
    const seen = (await a.member.get('/api/catalog')).json();
    expect(seen.items[0]).toMatchObject({ id: item.id, scope: 'company', editable: false });
    expect(seen.canEditCompany).toBe(false);
    expect((await a.member.request('PUT', `/api/catalog/${item.id}`, ITEM)).statusCode).toBe(403);
    expect((await b.admin.get('/api/catalog')).json().items).toHaveLength(0);
  });

  it('CSV-Import mit Vorschau, Aktualisieren und Export', async () => {
    const csv =
      'Hersteller;Bezeichnung;Artikelnummer;Typ;Kanäle;TE;EK;LP;Beschreibung\n' +
      'Muster;Schaltaktor 8fach;SA-8;Schaltaktor;8;4;150,00;220,00;\n' +
      'Muster;Dimmaktor 4fach;DA-4;Dimmaktor;4;4;;300;\n' +
      'Muster;Kaputt;K;Toaster;1;;;;\n';
    const dry = await a.admin.post('/api/catalog/import', { csv, scope: 'company', dryRun: true });
    expect(dry.json()).toMatchObject({ created: 2, updated: 0, errors: [{ line: 4 }] });
    expect((await a.admin.get('/api/catalog')).json().items).toHaveLength(0);

    await a.admin.post('/api/catalog/import', { csv, scope: 'company' });
    const again = await a.admin.post('/api/catalog/import', {
      csv: csv.replace('150,00', '140,00'),
      scope: 'company',
    });
    expect(again.json()).toMatchObject({ created: 0, updated: 2 });
    const items = (await a.member.get('/api/catalog')).json().items;
    expect(items.find((i: { article: string }) => i.article === 'SA-8').priceBuy).toBe(140);

    const exp = await a.member.get('/api/catalog/export.csv');
    expect(exp.headers['content-type']).toContain('text/csv');
    expect(exp.body).toContain('Muster;Schaltaktor 8fach;SA-8;Schaltaktor;8;4;140;220;');

    const skip = await a.admin.post('/api/catalog/import', { csv, scope: 'company', mode: 'skip' });
    expect(skip.json()).toMatchObject({ created: 0, skipped: 2 });
  });
});

describe('Katalog: Favoriten, Firmenpreise, Übernehmen, Standard-Quelle', () => {
  async function globalItem() {
    const res = await superadmin.post('/api/catalog', { ...ITEM, scope: 'global' });
    expect(res.statusCode, res.body).toBe(201);
    return res.json() as { id: string };
  }

  it('Favoriten gelten je Nutzer', async () => {
    const g = await globalItem();
    const r = await a.member.request('PUT', `/api/catalog/${g.id}/favorite`, { favorite: true });
    expect(r.statusCode, r.body).toBe(200);
    const mine = (await a.member.get('/api/catalog')).json().items;
    expect(mine[0]).toMatchObject({ id: g.id, favorite: true });
    expect((await a.admin.get('/api/catalog')).json().items[0].favorite).toBe(false);
    await a.member.request('PUT', `/api/catalog/${g.id}/favorite`, { favorite: false });
    expect((await a.member.get('/api/catalog')).json().items[0].favorite).toBe(false);
  });

  it('Firmenpreise für vorgefertigte Artikel: nur Firmen-Admin, nur die eigene Firma', async () => {
    const g = await globalItem();
    const body = { priceBuy: 150, priceList: 240 };
    expect((await a.member.request('PUT', `/api/catalog/${g.id}/prices`, body)).statusCode).toBe(
      403,
    );
    const r = await a.admin.request('PUT', `/api/catalog/${g.id}/prices`, body);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({
      priceBuy: 150,
      priceList: 240,
      ownPrices: true,
      basePriceBuy: 200,
      basePriceList: 289.5,
    });
    // Mitglieder derselben Firma sehen die Firmenpreise, andere Firmen nicht
    expect((await a.member.get('/api/catalog')).json().items[0]).toMatchObject({ priceList: 240 });
    expect((await b.member.get('/api/catalog')).json().items[0]).toMatchObject({
      priceList: 289.5,
      ownPrices: false,
    });
    // CSV-Export mit Firmenpreisen
    expect((await a.member.get('/api/catalog/export.csv')).body).toContain('240');
    // nur für vorgefertigte Artikel
    const own = (await a.admin.post('/api/catalog', { ...ITEM, scope: 'company' })).json();
    expect((await a.admin.request('PUT', `/api/catalog/${own.id}/prices`, body)).statusCode).toBe(
      400,
    );
    // entfernen
    const reset = await a.admin.request('PUT', `/api/catalog/${g.id}/prices`, {
      priceBuy: null,
      priceList: null,
    });
    expect(reset.json()).toMatchObject({ priceList: 289.5, ownPrices: false });
  });

  it('übernimmt einen vorgefertigten Artikel samt Firmenpreisen in den Firmenkatalog', async () => {
    const g = await globalItem();
    await a.admin.request('PUT', `/api/catalog/${g.id}/prices`, { priceBuy: 150, priceList: null });
    expect(
      (await a.member.post(`/api/catalog/${g.id}/copy`, { scope: 'company' })).statusCode,
    ).toBe(403);
    const c = await a.admin.post(`/api/catalog/${g.id}/copy`, { scope: 'company' });
    expect(c.statusCode, c.body).toBe(201);
    expect(c.json()).toMatchObject({
      scope: 'company',
      editable: true,
      name: ITEM.name,
      priceBuy: 150,
      priceList: null,
    });
    // zweimal geht nicht
    const again = await a.admin.post(`/api/catalog/${g.id}/copy`, { scope: 'company' });
    expect(again.statusCode).toBe(400);
    expect(again.json().code).toBe('catalog_copy_exists');
    // Mitglied: in den persönlichen Katalog
    expect(
      (await a.member.post(`/api/catalog/${g.id}/copy`, { scope: 'personal' })).statusCode,
    ).toBe(201);
  });

  it('Standard-Quelle legt der Firmen-Admin fest', async () => {
    expect((await a.member.get('/api/catalog')).json().defaultSource).toBeNull();
    expect(
      (await a.member.request('PUT', '/api/catalog/default-source', { source: 'company' }))
        .statusCode,
    ).toBe(403);
    const r = await a.admin.request('PUT', '/api/catalog/default-source', { source: 'company' });
    expect(r.statusCode, r.body).toBe(200);
    expect((await a.member.get('/api/catalog')).json().defaultSource).toBe('company');
    expect((await b.member.get('/api/catalog')).json().defaultSource).toBeNull();
    await a.admin.request('PUT', '/api/catalog/default-source', { source: null });
    expect((await a.member.get('/api/catalog')).json().defaultSource).toBeNull();
  });
});
