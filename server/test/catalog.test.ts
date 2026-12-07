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

beforeEach(async () => {
  t = await createTestApp();
  const superadmin = await setupAdmin(t.app);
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
