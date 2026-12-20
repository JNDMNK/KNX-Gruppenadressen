import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exampleGuideline, generatePlan, planSchema, type Plan } from '@ga-planer/shared';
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

async function createProject(c: TestClient, body: Record<string, unknown> = {}) {
  const res = await c.post('/api/projects', {
    name: 'EFH Muster',
    customer: 'Familie Muster',
    ...body,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}

function samplePlan(base: Plan): Plan {
  const ex = exampleGuideline();
  const fn = ex.functions.find((f) => f.name === 'Licht dimmbar')!;
  return planSchema.parse({
    ...base,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    positions: [
      {
        id: 'p1',
        template: { ...fn, sourceId: null },
        count: 3,
        labels: ['Licht Wohnen', 'Licht Essen', 'Licht Küche'],
        floorId: 'eg',
      },
    ],
  });
}

describe('Projekte', () => {
  it('übernimmt Gerätenummern-Bereiche aus der Richtlinie', async () => {
    const g = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    const ranges = [
      { label: 'Aktoren', types: ['switch', 'dimmer'], from: 10, to: 100 },
      { label: 'Sensoren', types: ['sensor'], from: 120, to: 200 },
    ];
    const res = await a.member.request('PATCH', `/api/templates/guidelines/${g.id}`, {
      addressRanges: ranges,
    });
    expect(res.statusCode, res.body).toBe(200);
    // Teil-Update lässt die übrigen Felder stehen
    expect(res.json()).toMatchObject({ name: 'Beispielrichtlinie', addressRanges: ranges });
    expect(res.json().mainGroups).toHaveLength(4);
    const bad = await a.member.request('PATCH', `/api/templates/guidelines/${g.id}`, {
      addressRanges: [{ types: ['sensor'], from: 50, to: 10 }],
    });
    expect(bad.statusCode).toBe(400);

    const p = await createProject(a.member, { guidelineId: g.id });
    expect(p.plan.addressRanges).toEqual(ranges);
    const fns = (await a.member.get(`/api/projects/${p.id}/functions`)).json();
    expect(fns.guideline.addressRanges).toEqual(ranges);
    const exp = await a.member.get(`/api/templates/guidelines/${g.id}/export`);
    expect(exp.json().guideline.addressRanges).toEqual(ranges);
  });

  it('anlegen mit Richtlinie, Plan speichern, Revision und Konflikt', async () => {
    const g = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    const p = await createProject(a.member, { guidelineId: g.id });
    expect(p).toMatchObject({
      access: 'owner',
      sharing: 'private',
      guidelineName: 'Beispielrichtlinie',
      revision: 0,
    });
    expect(p.plan.mainGroups).toHaveLength(4);

    const fns = (await a.member.get(`/api/projects/${p.id}/functions`)).json();
    expect(fns.functions).toHaveLength(5);

    const plan = samplePlan(p.plan);
    const saved = await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toMatchObject({ revision: 1, addressCount: 18 });
    expect(generatePlan(plan).addresses).toHaveLength(18);

    const stale = await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan,
    });
    expect(stale.statusCode).toBe(409);
    expect(stale.json().code).toBe('plan_conflict');

    // Abruf nach dem Speichern liefert den neuen Stand (Zwischenspeicher des Plans)
    const loaded = (await a.member.get(`/api/projects/${p.id}`)).json();
    expect(loaded.revision).toBe(1);
    expect(loaded.plan).toEqual(planSchema.parse(plan));
    // Umbenennen ändert updatedAt: der Plan bleibt, die Angaben sind aktuell
    await a.member.patch(`/api/projects/${p.id}`, { name: 'Neu' });
    const renamed = await a.member.get(`/api/projects/${p.id}`);
    expect(renamed.headers['content-type']).toContain('application/json');
    expect(renamed.json()).toMatchObject({ name: 'Neu', revision: 1 });
    expect(renamed.json().plan).toEqual(loaded.plan);
    // fremde Nutzer: kein Zugriff, auch nicht über den Zwischenspeicher
    expect((await solo.get(`/api/projects/${p.id}`)).statusCode).toBe(404);

    const list = (await a.member.get('/api/projects')).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ addressCount: 18 });
  });

  it('speichert nur geänderte Bestandteile (PATCH)', async () => {
    const p = await createProject(a.member, {});
    const plan = samplePlan(p.plan);
    await a.member.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan });
    // nur die Aufgaben ändern: der Rest bleibt vom gespeicherten Stand
    const tasks = [{ id: 'aaaaaaaa', roomId: null, text: 'Neu', done: false, createdAt: 1 }];
    const res = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 1,
      parts: { tasks },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ revision: 2, addressCount: 18 });
    const loaded = (await a.member.get(`/api/projects/${p.id}`)).json();
    expect(loaded.plan).toEqual(planSchema.parse({ ...plan, tasks }));

    // veralteter Stand, unbekannte Schlüssel und ungültige Inhalte werden abgelehnt
    const stale = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 1,
      parts: { tasks: [] },
    });
    expect(stale.statusCode).toBe(409);
    const unknown = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 2,
      parts: { evil: 1 },
    });
    expect(unknown.statusCode).toBe(400);
    const bad = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 2,
      parts: { rooms: 'x' },
    });
    expect(bad.statusCode).toBe(400);
    // einzelne Einträge: Aufgabe anhängen, Override setzen
    const t2 = { id: 'bbbbbbbb', roomId: null, text: 'Zwei', done: false, createdAt: 2 };
    const diff = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 2,
      diffs: {
        tasks: { length: 2, set: { 1: t2 } },
        overrides: { set: { 'x:1': { name: 'Eigen' } } },
      },
    });
    expect(diff.statusCode, diff.body).toBe(200);
    const after = (await a.member.get(`/api/projects/${p.id}`)).json();
    expect(after.plan.tasks.map((x: { text: string }) => x.text)).toEqual(['Neu', 'Zwei']);
    expect(after.plan.overrides['x:1']).toMatchObject({ name: 'Eigen' });
    expect(after.plan.rooms).toEqual(loaded.plan.rooms);
    const gap = await a.member.request('PATCH', `/api/projects/${p.id}/plan`, {
      revision: 3,
      diffs: { tasks: { length: 5, set: {} } },
    });
    expect(gap.statusCode).toBe(400);
    expect(
      (
        await solo.request('PATCH', `/api/projects/${p.id}/plan`, {
          revision: 2,
          parts: {},
        })
      ).statusCode,
    ).toBe(404);
  });

  it('übernimmt Geschosse und Räume beim Anlegen', async () => {
    const p = await createProject(solo, {
      floors: [
        { name: 'Erdgeschoss', short: 'EG', rooms: ['Wohnen', 'Küche'] },
        { name: 'Obergeschoss', short: 'OG', rooms: ['Bad'] },
      ],
    });
    expect(p.plan.floors.map((f: { name: string }) => f.name)).toEqual([
      'Erdgeschoss',
      'Obergeschoss',
    ]);
    expect(p.plan.rooms.map((r: { name: string }) => r.name)).toEqual(['Wohnen', 'Küche', 'Bad']);
    expect(p.plan.rooms[2].floorId).toBe(p.plan.floors[1].id);
  });

  it('exportiert die Gruppenadressen als ETS-CSV', async () => {
    const g = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    const p = await createProject(a.member, { guidelineId: g.id, name: 'EFH Müller' });
    await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan: samplePlan(p.plan),
    });
    const res = await a.member.get(`/api/projects/${p.id}/export/ets.csv`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('ga-efh-mueller.csv');
    const lines = res.body
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toContain('"Main";"Middle";"Sub";"Address"');
    expect(lines).toContain('"";"";"Licht Wohnen_S";"1/1/0";"";"";"Schalten";"DPST-1-1";"Auto"');
    expect(res.body).not.toContain('Reserve');

    const flat = await a.member.get(
      `/api/projects/${p.id}/export/ets.csv?format=1/1&delimiter=comma&reserves=1`,
    );
    expect(flat.body).toContain('"Group name","Address"');
    expect(flat.body).toContain('Reserve');
    expect((await a.member.get(`/api/projects/${p.id}/export/ets.csv?format=x`)).statusCode).toBe(
      400,
    );
    // Fremde sehen das Projekt nicht
    expect((await b.member.get(`/api/projects/${p.id}/export/ets.csv`)).statusCode).toBe(404);
  });

  it('validiert den Plan serverseitig', async () => {
    const p = await createProject(solo);
    const bad = await solo.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan: { ...p.plan, positions: [{ id: 'x', count: 0, template: {} }] },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('umbenennen, kopieren, archivieren, löschen', async () => {
    const p = await createProject(solo);
    await solo.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan: samplePlan(p.plan),
    });
    const renamed = (
      await solo.patch(`/api/projects/${p.id}`, { name: 'EFH Neu', notes: 'Hinweis' })
    ).json();
    expect(renamed).toMatchObject({ name: 'EFH Neu', notes: 'Hinweis' });

    const copy = (await solo.post(`/api/projects/${p.id}/copy`)).json();
    expect(copy.name).toBe('EFH Neu (Kopie)');
    expect(copy.plan.positions).toHaveLength(1);
    expect(copy.addressCount).toBe(18);
    expect(copy.notes).toBe('Hinweis');

    // Neues Projekt aus bestehendem: nur Gebäude, anderer Kunde, ohne Notizen
    const fresh = (
      await solo.post(`/api/projects/${p.id}/copy`, {
        name: 'EFH Schmidt',
        customer: 'Familie Schmidt',
        content: 'building',
        includeNotes: false,
      })
    ).json();
    expect(fresh).toMatchObject({ name: 'EFH Schmidt', customer: 'Familie Schmidt', notes: '' });
    expect(fresh.plan.positions).toEqual([]);
    expect(fresh.plan.floors).toEqual(copy.plan.floors);
    expect(fresh.addressCount).toBe(0);
    const fn = (
      await solo.post(`/api/projects/${p.id}/copy`, { name: 'EFH Meier', content: 'functions' })
    ).json();
    expect(fn.plan.positions).toHaveLength(1);
    expect(fn.plan.overrides).toEqual({});
    await solo.delete(`/api/projects/${fresh.id}`);
    await solo.delete(`/api/projects/${fn.id}`);

    await solo.patch(`/api/projects/${p.id}`, { archived: true });
    expect((await solo.get('/api/projects')).json().map((x: { id: string }) => x.id)).toEqual([
      copy.id,
    ]);
    expect(
      (await solo.get('/api/projects?archived=1')).json().map((x: { id: string }) => x.id),
    ).toEqual([p.id]);

    expect((await solo.delete(`/api/projects/${p.id}`)).statusCode).toBe(204);
    expect((await solo.get(`/api/projects/${p.id}`)).statusCode).toBe(404);
  });

  it('„Nur Firmenvorlagen“ verhindert persönliche Richtlinien in Projekten', async () => {
    const personal = (await a.member.post('/api/templates/example', { scope: 'personal' })).json();
    await a.admin.patch('/api/company/settings', { onlyCompanyTemplates: true });
    const res = await a.member.post('/api/projects', { name: 'X', guidelineId: personal.id });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('company_templates_only');
    const company = (await a.admin.post('/api/templates/example', { scope: 'company' })).json();
    await createProject(a.member, { guidelineId: company.id });
  });

  it('fremde Richtlinien können nicht verknüpft werden', async () => {
    const g = (await b.member.post('/api/templates/example', { scope: 'personal' })).json();
    const res = await a.member.post('/api/projects', { name: 'X', guidelineId: g.id });
    expect(res.statusCode).toBe(404);
  });
});

describe('Projekte: Mandantentrennung und Freigabe', () => {
  it('private Projekte sind nur für den Eigentümer sichtbar', async () => {
    const p = await createProject(a.member);
    for (const c of [a.admin, b.admin, b.member, solo, superadmin]) {
      expect((await c.get(`/api/projects/${p.id}`)).statusCode).toBe(404);
      expect((await c.get(`/api/projects/${p.id}/functions`)).statusCode).toBe(404);
      expect((await c.patch(`/api/projects/${p.id}`, { name: 'x' })).statusCode).toBe(404);
      expect(
        (await c.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan: p.plan }))
          .statusCode,
      ).toBe(404);
      expect((await c.post(`/api/projects/${p.id}/copy`)).statusCode).toBe(404);
      expect((await c.delete(`/api/projects/${p.id}`)).statusCode).toBe(404);
      expect((await c.get('/api/projects')).json()).toEqual([]);
    }
  });

  it('Freigabe „lesen“: Firmenmitglieder sehen und kopieren, ändern nicht', async () => {
    const p = await createProject(a.member);
    expect(
      (await a.member.patch(`/api/projects/${p.id}`, { sharing: 'company_read' })).statusCode,
    ).toBe(200);
    const seen = (await a.admin.get(`/api/projects/${p.id}`)).json();
    expect(seen).toMatchObject({ access: 'read', ownerName: 'Mitglied Firma A' });
    expect((await a.admin.get('/api/projects')).json()).toHaveLength(1);
    expect((await a.admin.patch(`/api/projects/${p.id}`, { name: 'x' })).statusCode).toBe(403);
    expect(
      (await a.admin.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan: p.plan }))
        .statusCode,
    ).toBe(403);
    const copy = await a.admin.post(`/api/projects/${p.id}/copy`);
    expect(copy.statusCode).toBe(201);
    expect(copy.json().access).toBe('owner');
    // andere Firma, Einzelnutzer und Server-Admin weiterhin ausgeschlossen
    for (const c of [b.admin, b.member, solo, superadmin]) {
      expect((await c.get(`/api/projects/${p.id}`)).statusCode).toBe(404);
    }
  });

  it('Freigabe „bearbeiten“: Mitglieder speichern den Plan, Verwaltung bleibt beim Eigentümer', async () => {
    const p = await createProject(a.admin);
    await a.admin.patch(`/api/projects/${p.id}`, { sharing: 'company_write' });
    const saved = await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 0,
      plan: samplePlan(p.plan),
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect((await a.member.patch(`/api/projects/${p.id}`, { name: 'Umbenannt' })).statusCode).toBe(
      200,
    );
    for (const body of [{ sharing: 'private' }, { archived: true }, { guidelineId: null }]) {
      const r = await a.member.patch(`/api/projects/${p.id}`, body);
      expect(r.statusCode).toBe(403);
      expect(r.json().code).toBe('project_owner_only');
    }
    expect((await a.member.delete(`/api/projects/${p.id}`)).statusCode).toBe(403);
    expect(
      (await b.admin.request('PUT', `/api/projects/${p.id}/plan`, { revision: 1, plan: p.plan }))
        .statusCode,
    ).toBe(404);
  });

  it('Freigabe endet, wenn der Eigentümer die Firma verlässt', async () => {
    const p = await createProject(a.member);
    await a.member.patch(`/api/projects/${p.id}`, { sharing: 'company_write' });
    expect((await a.admin.get(`/api/projects/${p.id}`)).statusCode).toBe(200);
    await a.admin.delete(`/api/company/members/${a.memberId}`);
    expect((await a.admin.get(`/api/projects/${p.id}`)).statusCode).toBe(404);
    expect((await a.member.get(`/api/projects/${p.id}`)).statusCode).toBe(200);
  });

  it('Einzelnutzer haben eine eigene Firma; eine Freigabe erreicht niemanden sonst', async () => {
    const p = await createProject(solo);
    const r = await solo.patch(`/api/projects/${p.id}`, { sharing: 'company_read' });
    expect(r.statusCode).toBe(200);
    for (const other of [a.admin, a.member, b.admin]) {
      expect((await other.get(`/api/projects/${p.id}`)).statusCode).toBe(404);
    }
  });
});

describe('Projekt-Versionen', () => {
  it('speichert, listet, benennt um, stellt wieder her und löscht', async () => {
    const p = await createProject(a.member);
    const plan = samplePlan(p.plan);
    await a.member.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan });

    const created = await a.member.post(`/api/projects/${p.id}/versions`, {
      name: 'Angebot',
      note: 'an Kunde geschickt',
    });
    expect(created.statusCode, created.body).toBe(201);
    const v = created.json();
    expect(v).toMatchObject({ name: 'Angebot', addressCount: 18, revision: 1, auto: false });
    expect(v.createdByName).toBe('Mitglied Firma A');

    // Projekt weiter bearbeiten: eine Position entfernen
    await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      revision: 1,
      plan: { ...plan, positions: [] },
    });

    const full = (await a.member.get(`/api/projects/${p.id}/versions/${v.id}`)).json();
    expect(full.plan.positions).toHaveLength(1);

    const renamed = await a.member.patch(`/api/projects/${p.id}/versions/${v.id}`, {
      name: 'Angebot v1',
    });
    expect(renamed.json()).toMatchObject({ name: 'Angebot v1', note: 'an Kunde geschickt' });

    const stale = await a.member.post(`/api/projects/${p.id}/versions/${v.id}/restore`, {
      revision: 0,
    });
    expect(stale.statusCode).toBe(409);

    const restored = await a.member.post(`/api/projects/${p.id}/versions/${v.id}/restore`, {
      revision: 2,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    const r = restored.json();
    expect(r.project).toMatchObject({ revision: 3, addressCount: 18 });
    expect(r.project.plan.positions).toHaveLength(1);
    expect(r.backup).toMatchObject({ auto: true, addressCount: 0 });
    expect(r.backup.name).toContain('Angebot v1');

    const list = (await a.member.get(`/api/projects/${p.id}/versions`)).json();
    expect(list.map((x: { name: string }) => x.name)).toHaveLength(2);

    const after = await a.member.delete(`/api/projects/${p.id}/versions/${v.id}`);
    expect(after.json()).toHaveLength(1);
  });

  it('beachtet die Projektrechte', async () => {
    const p = await createProject(a.member);
    const v = (await a.member.post(`/api/projects/${p.id}/versions`, { name: 'A' })).json();
    // Fremde sehen nichts
    expect((await b.member.get(`/api/projects/${p.id}/versions`)).statusCode).toBe(404);
    expect((await b.member.get(`/api/projects/${p.id}/versions/${v.id}`)).statusCode).toBe(404);
    // Nur-Lesen-Freigabe: ansehen ja, speichern nein
    await a.member.patch(`/api/projects/${p.id}`, { sharing: 'company_read' });
    expect((await a.admin.get(`/api/projects/${p.id}/versions`)).json()).toHaveLength(1);
    expect((await a.admin.post(`/api/projects/${p.id}/versions`, { name: 'B' })).statusCode).toBe(
      403,
    );
    expect(
      (await a.admin.post(`/api/projects/${p.id}/versions/${v.id}/restore`, { revision: 0 }))
        .statusCode,
    ).toBe(403);
    // Version aus anderem Projekt nicht über fremde Projekt-ID erreichbar
    const other = await createProject(a.member, { name: 'Anderes' });
    expect((await a.member.get(`/api/projects/${other.id}/versions/${v.id}`)).statusCode).toBe(404);
  });

  it('löscht Versionen mit dem Projekt', async () => {
    const p = await createProject(solo);
    await solo.post(`/api/projects/${p.id}/versions`, { name: 'A' });
    await solo.delete(`/api/projects/${p.id}`);
    const n = t.ctx.db.$client.prepare('select count(*) as n from project_versions').get() as {
      n: number;
    };
    expect(n.n).toBe(0);
  });
});

describe('Gleichzeitige Bearbeitung', () => {
  it('meldet andere Nutzer und Tabs im selben Projekt', async () => {
    const p = await createProject(a.member);
    await a.member.patch(`/api/projects/${p.id}`, { sharing: 'company_read' });
    const url = `/api/projects/${p.id}/presence`;

    const first = (await a.member.post(url, { tabId: 'tab-member-1' })).json();
    expect(first.others).toEqual([]);
    expect(first.revision).toBe(0);

    const viewer = (await a.admin.post(url, { tabId: 'tab-admin-1' })).json();
    expect(viewer.others).toEqual([
      expect.objectContaining({ name: 'Mitglied Firma A', self: false, editing: true }),
    ]);

    // Zweiter Tab desselben Nutzers
    const again = (await a.member.post(url, { tabId: 'tab-member-2' })).json();
    expect(again.others).toEqual([
      expect.objectContaining({ self: true, editing: true }),
      expect.objectContaining({ name: 'Admin Firma A', self: false, editing: false }),
    ]);

    // Fremde Änderung wird über die Revision sichtbar
    await a.member.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan: p.plan });
    const seen = (await a.admin.post(url, { tabId: 'tab-admin-1' })).json();
    expect(seen).toMatchObject({ revision: 1, updatedByName: 'Mitglied Firma A' });

    expect((await a.member.delete(`${url}?tabId=tab-member-2`)).statusCode).toBe(204);
    expect((await a.admin.post(url, { tabId: 'tab-admin-1' })).json().others).toHaveLength(1);

    // Ohne Zugriff: 404, ungültige Tab-ID: 400
    expect((await b.member.post(url, { tabId: 'tab-fremd-1' })).statusCode).toBe(404);
    expect((await a.member.post(url, { tabId: 'x' })).statusCode).toBe(400);
  });

  it('vergisst Tabs ohne Lebenszeichen', async () => {
    const { createPresence } = await import('../src/services/presence.js');
    const pr = createPresence(1000);
    pr.touch('p', { tabId: 'a', userId: 'u1', name: 'A', editing: true }, 0);
    expect(pr.touch('p', { tabId: 'b', userId: 'u2', name: 'B', editing: true }, 500)).toHaveLength(
      1,
    );
    expect(pr.others('p', 'b', 1800)).toHaveLength(0);
    // Fremde Tab-ID kann nicht übernommen werden
    pr.touch('p', { tabId: 'c', userId: 'u1', name: 'A', editing: true }, 2000);
    pr.touch('p', { tabId: 'c', userId: 'u2', name: 'B', editing: false }, 2100);
    expect(pr.others('p', 'x', 2200)[0]).toMatchObject({ userId: 'u1', name: 'A' });
  });
});
