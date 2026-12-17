import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { exampleGuideline } from '@ga-planer/shared';
import { functionTemplates } from '../src/db/schema.js';
import {
  acceptInvite,
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  TestClient,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let superadmin: TestClient;
let a: CompanyFixture;
let b: CompanyFixture;
let solo: TestClient;

const FN = {
  name: 'Licht dimmbar',
  abbreviation: 'LD',
  mainGroup: 1,
  middleGroupMode: 'per_floor',
  objects: [
    { suffix: '_S', description: 'Schalten', dpt: 'DPST-1-1' },
    { suffix: '_RM_S', description: 'Rückmeldung Schalten', dpt: '1.001' },
  ],
  reservePerInstance: 1,
};

beforeEach(async () => {
  t = await createTestApp();
  superadmin = await setupAdmin(t.app);
  a = await createCompanyFixture(t.app, superadmin, 'Firma A');
  b = await createCompanyFixture(t.app, superadmin, 'Firma B');
  const inv = (
    await superadmin.post('/api/admin/invitations', { email: 'solo@example.test' })
  ).json();
  solo = await acceptInvite(t.app, inv.link, 'Solo');
});
afterEach(async () => {
  await t.close();
});

async function createGuideline(
  c: TestClient,
  name: string,
  scope: 'personal' | 'company' = 'personal',
) {
  const res = await c.post('/api/templates/guidelines', {
    name,
    scope,
    mainGroups: [{ number: 1, name: 'Licht' }],
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

describe('Richtlinien und Funktionsvorlagen', () => {
  it('anlegen, Funktion hinzufügen, bearbeiten, sortieren, löschen', async () => {
    const g = await createGuideline(solo, 'Meine Richtlinie');
    expect(g).toMatchObject({ scope: 'personal', editable: true, usable: true, functionCount: 0 });

    const f1 = (await solo.post(`/api/templates/guidelines/${g.id}/functions`, FN)).json();
    expect(f1.objects[1].dpt).toBe('DPST-1-1');
    expect(f1.namePattern).toBe('{name}{suffix}');
    const f2 = (
      await solo.post(`/api/templates/guidelines/${g.id}/functions`, {
        ...FN,
        name: 'Jalousie',
        mainGroup: 2,
      })
    ).json();

    // Hauptgruppe 2 wurde automatisch ergänzt
    let detail = (await solo.get(`/api/templates/guidelines/${g.id}`)).json();
    expect(detail.mainGroups.map((m: { number: number }) => m.number)).toEqual([1, 2]);
    expect(detail.functions.map((f: { name: string }) => f.name)).toEqual([
      'Licht dimmbar',
      'Jalousie',
    ]);

    // Doppelter Name
    expect((await solo.post(`/api/templates/guidelines/${g.id}/functions`, FN)).json().code).toBe(
      'function_name_exists',
    );

    // Bearbeiten: Altformat (Reserven je Instanz) wird in Reserve-Zeilen umgewandelt
    const reserveRows = (f: { objects: { kind: string; description: string }[] }) =>
      f.objects.map((o) => `${o.kind}:${o.description}`);
    const upd = await solo.request('PUT', `/api/templates/functions/${f1.id}`, {
      ...FN,
      reservePerInstance: 2,
      reserveNames: ['Reserve Szene', ''],
      reserveAtEnd: 1,
      reserveEndNames: ['Erweiterung'],
      namePattern: '{raum} {name}{suffix}',
    });
    expect(upd.json()).toMatchObject({
      reservePerInstance: 0,
      reserveNames: [],
      reserveEndNames: ['Erweiterung'],
      namePattern: '{raum} {name}{suffix}',
    });
    expect(reserveRows(upd.json())).toEqual([
      'object:Schalten',
      'object:Rückmeldung Schalten',
      'reserve:Reserve Szene',
      'reserve:',
    ]);

    // Neues Format: Reserve zwischen zwei Objekten
    const mid = await solo.request('PUT', `/api/templates/functions/${f1.id}`, {
      ...FN,
      reservePerInstance: 0,
      objects: [
        FN.objects[0],
        { kind: 'reserve', description: 'Reserve Szene' },
        FN.objects[1],
        { kind: 'reserve' },
      ],
      reserveAtEnd: 1,
      reserveEndNames: ['Erweiterung'],
      namePattern: '{raum} {name}{suffix}',
    });
    expect(mid.statusCode, mid.body).toBe(200);
    expect(reserveRows(mid.json())).toEqual([
      'object:Schalten',
      'reserve:Reserve Szene',
      'object:Rückmeldung Schalten',
      'reserve:',
    ]);
    // Objekte brauchen weiter eine Beschreibung, eine Vorlage nur aus Reserven ist ungültig
    expect(
      (
        await solo.request('PUT', `/api/templates/functions/${f1.id}`, {
          ...FN,
          objects: [{ kind: 'object', suffix: '_S' }],
        })
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await solo.request('PUT', `/api/templates/functions/${f1.id}`, {
          ...FN,
          objects: [{ kind: 'reserve' }],
        })
      ).statusCode,
    ).toBe(400);

    // Export enthält die Reserven, Kopie übernimmt sie
    const exp = (await solo.get(`/api/templates/guidelines/${g.id}/export`)).json();
    const expFn = exp.guideline.functions.find((f: { name: string }) => f.name === 'Licht dimmbar');
    expect(expFn.reserveEndNames).toEqual(['Erweiterung']);
    expect(reserveRows(expFn)[1]).toBe('reserve:Reserve Szene');
    const copy = (await solo.post(`/api/templates/functions/${f1.id}/copy`)).json();
    expect(reserveRows(copy)).toEqual(reserveRows(mid.json()));
    await solo.delete(`/api/templates/functions/${copy.id}`);

    // Sortieren
    detail = (
      await solo.post(`/api/templates/guidelines/${g.id}/reorder`, { ids: [f2.id, f1.id] })
    ).json();
    expect(detail.functions.map((f: { name: string }) => f.name)).toEqual([
      'Jalousie',
      'Licht dimmbar',
    ]);
    expect(
      (await solo.post(`/api/templates/guidelines/${g.id}/reorder`, { ids: [f1.id] })).json().code,
    ).toBe('reorder_mismatch');

    // Duplizieren
    const dup = (await solo.post(`/api/templates/functions/${f1.id}/copy`)).json();
    expect(dup.name).toBe('Licht dimmbar (Kopie)');

    // Löschen
    expect((await solo.delete(`/api/templates/functions/${f2.id}`)).statusCode).toBe(200);
    expect((await solo.get(`/api/templates/guidelines/${g.id}`)).json().functions).toHaveLength(2);
    expect((await solo.delete(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(200);
    expect((await solo.get(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(404);
  });

  it('validiert Funktionsvorlagen', async () => {
    const g = await createGuideline(solo, 'X');
    const bad = [
      { ...FN, objects: [] },
      { ...FN, mainGroup: 40 },
      { ...FN, namePattern: '{name}{unbekannt}' },
      { ...FN, middleGroupMode: 'fixed', middleGroup: null },
      { ...FN, objects: [{ description: 'X', dpt: 'kein-dpt' }] },
    ];
    for (const body of bad) {
      const res = await solo.post(`/api/templates/guidelines/${g.id}/functions`, body);
      expect(res.statusCode, JSON.stringify(body)).toBe(400);
    }
  });

  it('liest Vorlagen aus älteren Versionen (Objekte ohne kind, Reserve je Instanz)', async () => {
    const g = (await solo.post('/api/templates/guidelines', { name: 'Alt' })).json();
    const f = (await solo.post(`/api/templates/guidelines/${g.id}/functions`, FN)).json();
    // Zustand wie vor 0.0.14 direkt in die Datenbank schreiben
    t.ctx.db
      .update(functionTemplates)
      .set({
        objects: [
          { suffix: '_S', description: 'Schalten', dpt: 'DPST-1-1', flags: null, note: '' },
        ] as never,
        reservePerInstance: 1,
        reserveNames: [],
      })
      .where(eq(functionTemplates.id, f.id))
      .run();
    const read = (await solo.get(`/api/templates/functions/${f.id}`)).json();
    expect(read.objects).toEqual([
      expect.objectContaining({ kind: 'object', suffix: '_S', description: 'Schalten' }),
      expect.objectContaining({ kind: 'reserve', description: '' }),
    ]);
    // unverändert zurückspeichern funktioniert
    const { id: _i, guidelineId: _g, sortOrder: _s, updatedAt: _u, ...data } = read;
    const saved = await solo.request('PUT', `/api/templates/functions/${f.id}`, data);
    expect(saved.statusCode, saved.body).toBe(200);
  });

  it('legt die Beispielrichtlinie an (Seed)', async () => {
    const res = await solo.post('/api/templates/example', {});
    expect(res.statusCode).toBe(201);
    const g = res.json();
    expect(g.functions.map((f: { name: string }) => f.name)).toEqual([
      'Licht schalten',
      'Licht dimmbar',
      'Jalousie',
      'Heizung',
      'Steckdose geschaltet',
    ]);
    // 5 Objekte + 1 Reserve (Altformat der Beispielrichtlinie, als Reserve-Zeile)
    expect(g.functions[1].objects).toHaveLength(6);
    expect(g.functions[1].objects[5]).toMatchObject({ kind: 'reserve', description: '' });
  });
});

describe('Raumvorlagen', () => {
  it('speichern, Funktion umbenennen, exportieren, im Projekt bereitstellen', async () => {
    const g = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    expect(g.roomTemplates.map((r: { name: string }) => r.name)).toEqual([
      'Wohnzimmer',
      'Schlafzimmer',
      'Bad',
    ]);

    const bad = await a.member.request('PUT', `/api/templates/guidelines/${g.id}/room-templates`, {
      roomTemplates: [{ name: 'Küche', items: [{ function: 'Gibt es nicht', count: 1 }] }],
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe('room_template_unknown_function');
    const dup = await a.member.request('PUT', `/api/templates/guidelines/${g.id}/room-templates`, {
      roomTemplates: [
        { name: 'Küche', items: [{ function: 'Heizung' }] },
        { name: 'küche', items: [{ function: 'Heizung' }] },
      ],
    });
    expect(dup.statusCode).toBe(400);

    const saved = await a.member.request(
      'PUT',
      `/api/templates/guidelines/${g.id}/room-templates`,
      {
        roomTemplates: [
          { name: 'Küche', items: [{ function: 'licht schalten', count: 2, labels: ['Decke'] }] },
        ],
      },
    );
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json().roomTemplates[0].items[0]).toMatchObject({ count: 2, labels: ['Decke'] });

    // Umbenennen der Funktion zieht die Raumvorlage mit
    const fn = g.functions.find((f: { name: string }) => f.name === 'Licht schalten');
    const { id: _id, guidelineId: _g, sortOrder: _s, updatedAt: _u, ...data } = fn;
    await a.member.request('PUT', `/api/templates/functions/${fn.id}`, {
      ...data,
      name: 'Licht EIN/AUS',
    });
    const detail = (await a.member.get(`/api/templates/guidelines/${g.id}`)).json();
    expect(detail.roomTemplates[0].items[0].function).toBe('Licht EIN/AUS');

    // Export enthält die Raumvorlagen, gelöschte Funktionen fallen heraus
    await a.member.delete(`/api/templates/functions/${fn.id}`);
    const exp = (await a.member.get(`/api/templates/guidelines/${g.id}/export`)).json();
    expect(exp.guideline.roomTemplates).toEqual([]);

    // Projekt erhält die Raumvorlagen seiner Richtlinie
    const g2 = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    const p = (await a.member.post('/api/projects', { name: 'P', guidelineId: g2.id })).json();
    const fns = (await a.member.get(`/api/projects/${p.id}/functions`)).json();
    expect(fns.roomTemplates).toHaveLength(3);
    expect(fns.guidelineEditable).toBe(true);

    // Andere Firma darf nicht speichern
    const foreign = await b.member.request(
      'PUT',
      `/api/templates/guidelines/${g.id}/room-templates`,
      { roomTemplates: [] },
    );
    expect(foreign.statusCode).toBe(404);
  });
});

describe('Sichtbarkeit und Rechte', () => {
  it('persönliche Vorlagen sieht nur der Eigentümer', async () => {
    const g = await createGuideline(a.member, 'Privat A');
    const f = (await a.member.post(`/api/templates/guidelines/${g.id}/functions`, FN)).json();
    for (const other of [a.admin, b.admin, b.member, solo, superadmin]) {
      expect((await other.get(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(404);
      expect((await other.get(`/api/templates/functions/${f.id}`)).statusCode).toBe(404);
      expect((await other.get(`/api/templates/guidelines/${g.id}/export`)).statusCode).toBe(404);
      expect(
        (await other.patch(`/api/templates/guidelines/${g.id}`, { name: 'x' })).statusCode,
      ).toBe(404);
      expect((await other.delete(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(404);
      expect((await other.request('PUT', `/api/templates/functions/${f.id}`, FN)).statusCode).toBe(
        404,
      );
      expect((await other.post(`/api/templates/functions/${f.id}/copy`)).statusCode).toBe(404);
      expect((await other.post(`/api/templates/guidelines/${g.id}/copy`)).statusCode).toBe(404);
      const list = (await other.get('/api/templates')).json().guidelines;
      expect(list.some((x: { id: string }) => x.id === g.id)).toBe(false);
    }
  });

  it('Firmenvorlagen: sichtbar für Mitglieder, änderbar nur für Firmen-Admins, unsichtbar für andere Firmen', async () => {
    const g = await createGuideline(a.admin, 'Standard Firma A 2026', 'company');
    expect(g).toMatchObject({ scope: 'company', companyName: 'Firma A', editable: true });
    const f = (await a.admin.post(`/api/templates/guidelines/${g.id}/functions`, FN)).json();

    // Mitglied: lesen ja, ändern nein
    const asMember = (await a.member.get(`/api/templates/guidelines/${g.id}`)).json();
    expect(asMember).toMatchObject({ editable: false, scope: 'company' });
    expect(
      (await a.member.patch(`/api/templates/guidelines/${g.id}`, { name: 'x' })).statusCode,
    ).toBe(403);
    expect((await a.member.delete(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(403);
    expect(
      (await a.member.post(`/api/templates/guidelines/${g.id}/functions`, { ...FN, name: 'Neu' }))
        .statusCode,
    ).toBe(403);
    expect((await a.member.request('PUT', `/api/templates/functions/${f.id}`, FN)).statusCode).toBe(
      403,
    );
    expect((await a.member.delete(`/api/templates/functions/${f.id}`)).statusCode).toBe(403);
    expect(
      (await a.member.post(`/api/templates/guidelines/${g.id}/reorder`, { ids: [f.id] }))
        .statusCode,
    ).toBe(403);
    // ... darf aber exportieren und als persönliche Kopie übernehmen
    expect((await a.member.get(`/api/templates/guidelines/${g.id}/export`)).statusCode).toBe(200);
    const copy = (
      await a.member.post(`/api/templates/guidelines/${g.id}/copy`, { scope: 'personal' })
    ).json();
    expect(copy).toMatchObject({
      scope: 'personal',
      editable: true,
      name: 'Standard Firma A 2026 (Kopie)',
      functionCount: 1,
    });

    // Mitglieder dürfen keine Firmenvorlagen anlegen
    expect(
      (await a.member.post('/api/templates/guidelines', { name: 'X', scope: 'company' })).json()
        .code,
    ).toBe('company_admin_required');
    // Einzelnutzer haben eine eigene Firma und pflegen dort ihre Firmenvorlagen
    expect(
      (await solo.post('/api/templates/guidelines', { name: 'X', scope: 'company' })).statusCode,
    ).toBe(201);

    // Andere Firma, Einzelnutzer, Server-Admin: nichts
    for (const other of [b.admin, b.member, solo, superadmin]) {
      expect((await other.get(`/api/templates/guidelines/${g.id}`)).statusCode).toBe(404);
      expect((await other.get(`/api/templates/functions/${f.id}`)).statusCode).toBe(404);
      expect((await other.post(`/api/templates/guidelines/${g.id}/copy`)).statusCode).toBe(404);
    }
  });

  it('Firmenvorlagen stehen vor persönlichen; „nur Firmenvorlagen“ markiert persönliche als nicht nutzbar', async () => {
    await createGuideline(a.member, 'AAA Persönlich');
    await createGuideline(a.admin, 'ZZZ Firma', 'company');
    let overview = (await a.member.get('/api/templates')).json();
    expect(overview.guidelines.map((g: { name: string }) => g.name)).toEqual([
      'ZZZ Firma',
      'AAA Persönlich',
    ]);
    expect(overview.guidelines.every((g: { usable: boolean }) => g.usable)).toBe(true);
    expect(overview.canEditCompany).toBe(false);

    await a.admin.patch('/api/company/settings', { onlyCompanyTemplates: true });
    overview = (await a.member.get('/api/templates')).json();
    expect(overview.onlyCompanyTemplates).toBe(true);
    expect(overview.guidelines.find((g: { scope: string }) => g.scope === 'personal').usable).toBe(
      false,
    );
    expect(overview.guidelines.find((g: { scope: string }) => g.scope === 'company').usable).toBe(
      true,
    );
  });

  it('ohne Anmeldung kein Zugriff', async () => {
    const anon = await new TestClient(t.app, '10.9.9.9').init();
    expect((await anon.get('/api/templates')).statusCode).toBe(401);
    expect((await anon.post('/api/templates/guidelines', { name: 'X' })).statusCode).toBe(401);
    expect((await anon.post('/api/templates/import', { data: {} })).statusCode).toBe(401);
  });

  it('Funktion in fremde Richtlinie kopieren ist nicht möglich', async () => {
    const mine = await createGuideline(solo, 'Solo');
    const f = (await solo.post(`/api/templates/guidelines/${mine.id}/functions`, FN)).json();
    const foreign = await createGuideline(b.member, 'Fremd');
    expect(
      (await solo.post(`/api/templates/functions/${f.id}/copy`, { targetGuidelineId: foreign.id }))
        .statusCode,
    ).toBe(404);
    const companyG = await createGuideline(a.admin, 'Firma', 'company');
    expect(
      (
        await a.member.post(`/api/templates/functions/${f.id}/copy`, {
          targetGuidelineId: companyG.id,
        })
      ).statusCode,
    ).toBe(404);
  });
});

describe('Export und Import', () => {
  it('Roundtrip: Export → Import ergibt dieselben Daten', async () => {
    const src = (await solo.post('/api/templates/example', {})).json();
    const exp = await solo.get(`/api/templates/guidelines/${src.id}/export`);
    expect(exp.headers['content-disposition']).toContain('richtlinie-beispielrichtlinie.json');
    const file = exp.json();
    expect(file).toMatchObject({ format: 'ga-planer/guideline', schemaVersion: 1 });
    expect(file.appVersion).toBeTruthy();
    expect(file.exportedAt).toBeTruthy();

    // In anderes Konto importieren
    const preview = (await b.member.post('/api/templates/import/preview', { data: file })).json();
    expect(preview).toMatchObject({
      kind: 'guideline',
      name: 'Beispielrichtlinie',
      functionCount: 5,
      conflicts: [],
    });
    const res = await b.member.post('/api/templates/import', { data: file });
    expect(res.statusCode).toBe(201);
    const imported = (
      await b.member.get(`/api/templates/guidelines/${res.json().guidelineId}`)
    ).json();

    const strip = (g: { functions: Record<string, unknown>[] }) =>
      g.functions.map(({ id: _i, guidelineId: _g, updatedAt: _u, ...rest }) => rest);
    expect(strip(imported)).toEqual(strip(src));
    expect(imported.mainGroups).toEqual(src.mainGroups);
    expect(imported.description).toBe(src.description);
  });

  it('Konflikte: kopieren, überschreiben, überspringen', async () => {
    const src = (await solo.post('/api/templates/example', {})).json();
    const file = (await solo.get(`/api/templates/guidelines/${src.id}/export`)).json();

    const preview = (await solo.post('/api/templates/import/preview', { data: file })).json();
    expect(preview.conflicts).toEqual([
      { type: 'guideline', name: 'Beispielrichtlinie', existingId: src.id },
    ]);

    const copy = (
      await solo.post('/api/templates/import', { data: file, conflict: 'copy' })
    ).json();
    expect(copy).toMatchObject({ status: 'created', name: 'Beispielrichtlinie (Kopie)' });

    const skip = (
      await solo.post('/api/templates/import', { data: file, conflict: 'skip' })
    ).json();
    expect(skip).toMatchObject({ status: 'skipped', guidelineId: src.id });

    const modified = structuredClone(file);
    modified.guideline.functions = modified.guideline.functions.slice(0, 2);
    modified.guideline.description = 'Neu';
    const over = (
      await solo.post('/api/templates/import', { data: modified, conflict: 'overwrite' })
    ).json();
    expect(over).toMatchObject({ status: 'overwritten', guidelineId: src.id });
    const after = (await solo.get(`/api/templates/guidelines/${src.id}`)).json();
    expect(after).toMatchObject({ description: 'Neu', functionCount: 2 });
  });

  it('einzelne Funktionsvorlage exportieren und in eine andere Richtlinie importieren', async () => {
    const src = (await solo.post('/api/templates/example', {})).json();
    const fn = src.functions[2];
    const file = (await solo.get(`/api/templates/functions/${fn.id}/export`)).json();
    expect(file).toMatchObject({
      format: 'ga-planer/function-template',
      functionTemplate: { name: 'Jalousie' },
    });

    const target = await createGuideline(solo, 'Ziel');
    expect((await solo.post('/api/templates/import', { data: file })).json().code).toBe(
      'import_target_required',
    );
    const res = (
      await solo.post('/api/templates/import', { data: file, targetGuidelineId: target.id })
    ).json();
    expect(res).toMatchObject({ status: 'created', kind: 'function', name: 'Jalousie' });
    const detail = (await solo.get(`/api/templates/guidelines/${target.id}`)).json();
    expect(detail.functions[0].objects).toEqual(fn.objects);
    expect(detail.mainGroups.map((m: { number: number }) => m.number)).toContain(2);

    const p = (
      await solo.post('/api/templates/import/preview', { data: file, targetGuidelineId: target.id })
    ).json();
    expect(p.conflicts).toHaveLength(1);
    // Mitglied darf nicht in Firmenrichtlinie importieren
    const cg = await createGuideline(a.admin, 'Firma', 'company');
    expect(
      (await a.member.post('/api/templates/import', { data: file, targetGuidelineId: cg.id }))
        .statusCode,
    ).toBe(403);
  });

  it('Firmen-Admin importiert als Firmenvorlage', async () => {
    const file = { format: 'ga-planer/guideline', schemaVersion: 1, guideline: exampleGuideline() };
    const res = (
      await a.admin.post('/api/templates/import', { data: file, scope: 'company' })
    ).json();
    const g = (await a.member.get(`/api/templates/guidelines/${res.guidelineId}`)).json();
    expect(g).toMatchObject({ scope: 'company', editable: false });
    expect(
      (await a.member.post('/api/templates/import', { data: file, scope: 'company' })).statusCode,
    ).toBe(403);
  });

  it('lehnt fehlerhafte Dateien sauber ab', async () => {
    const cases: [unknown, string][] = [
      [{ hallo: 'welt' }, 'import_unknown_format'],
      ['kein objekt', 'import_unknown_format'],
      [
        { format: 'ga-planer/guideline', schemaVersion: 2, guideline: exampleGuideline() },
        'schema_version_unsupported',
      ],
      [
        { format: 'ga-planer/guideline', schemaVersion: 1, guideline: { name: '' } },
        'import_invalid',
      ],
      [
        {
          format: 'ga-planer/guideline',
          schemaVersion: 1,
          guideline: {
            ...exampleGuideline(),
            functions: [{ name: 'X', mainGroup: 99, objects: [] }],
          },
        },
        'import_invalid',
      ],
    ];
    for (const [data, code] of cases) {
      const res = await solo.post('/api/templates/import/preview', { data });
      expect(res.statusCode).toBe(400);
      expect(res.json().code, JSON.stringify(data).slice(0, 80)).toBe(code);
      expect((await solo.post('/api/templates/import', { data })).statusCode).toBe(400);
    }
    expect((await solo.get('/api/templates')).json().guidelines).toHaveLength(0);
  });
});
