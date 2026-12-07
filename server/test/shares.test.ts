import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exampleGuideline, planSchema } from '@ga-planer/shared';
import {
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  TestClient,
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

async function projectWithRoom() {
  const p = (
    await a.member.post('/api/projects', { name: 'EFH Muster', notes: 'intern: Preis 12.000 €' })
  ).json();
  const fn = exampleGuideline().functions.find((f) => f.name === 'Licht schalten')!;
  const plan = planSchema.parse({
    ...p.plan,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 1 }],
    positions: [{ id: 'p1', template: { ...fn, sourceId: null }, count: 1, roomId: 'wz' }],
    tasks: [{ id: 't1', roomId: 'wz', text: 'intern: Kabelweg klären', createdAt: 1 }],
  });
  const saved = await a.member.request('PUT', `/api/projects/${p.id}/plan`, { revision: 0, plan });
  expect(saved.statusCode, saved.body).toBe(200);
  return p.id as string;
}

describe('Kunden-Links', () => {
  it('anlegen, ohne Anmeldung ansehen und kommentieren, erledigen, widerrufen', async () => {
    const id = await projectWithRoom();
    const created = await a.member.post(`/api/projects/${id}/shares`, { label: 'Familie Muster' });
    expect(created.statusCode, created.body).toBe(201);
    const share = created.json();
    expect(share).toMatchObject({ label: 'Familie Muster', allowComments: true, viewCount: 0 });
    expect(share.token).toMatch(/^[A-Za-z0-9_-]{32}$/);

    const guest = await new TestClient(t.app, '10.9.9.9').init();
    const view = await guest.get(`/api/share/${share.token}`);
    expect(view.statusCode, view.body).toBe(200);
    expect(view.headers['cache-control']).toBe('no-store');
    const v = view.json();
    expect(v).toMatchObject({ projectName: 'EFH Muster', versionName: null, allowComments: true });
    expect(v.plan.rooms).toHaveLength(1);
    expect(JSON.stringify(v)).not.toContain('Preis');
    expect(JSON.stringify(v)).not.toContain('Kabelweg');

    const c = await guest.post(`/api/share/${share.token}/comments`, {
      authorName: 'Frau Muster',
      roomId: 'wz',
      text: 'Bitte noch eine Steckdose am Fenster.',
    });
    expect(c.statusCode, c.body).toBe(201);
    expect(c.json()[0]).toMatchObject({ roomName: 'Wohnen', resolved: false });
    expect(
      (
        await guest.post(`/api/share/${share.token}/comments`, {
          authorName: 'X',
          roomId: 'gibt-es-nicht',
          text: 'x',
        })
      ).statusCode,
    ).toBe(400);

    const list = (await a.member.get(`/api/projects/${id}/shares`)).json();
    expect(list[0]).toMatchObject({ viewCount: 1, commentCount: 1, openComments: 1 });

    const comments = (await a.member.get(`/api/projects/${id}/share-comments`)).json();
    expect(comments[0]).toMatchObject({ shareLabel: 'Familie Muster', authorName: 'Frau Muster' });
    const resolved = await a.member.patch(`/api/projects/${id}/share-comments/${comments[0].id}`, {
      resolved: true,
    });
    expect(resolved.json()[0].resolvedAt).toBeTypeOf('number');
    expect((await guest.get(`/api/share/${share.token}`)).json().comments[0].resolved).toBe(true);

    // Kommentare abschalten
    await a.member.patch(`/api/projects/${id}/shares/${share.id}`, { allowComments: false });
    const off = await guest.post(`/api/share/${share.token}/comments`, {
      authorName: 'X',
      text: 'x',
    });
    expect(off.json().error).toBe('share_comments_disabled');

    // Andere Firma darf nicht verwalten
    expect((await b.member.get(`/api/projects/${id}/shares`)).statusCode).toBe(404);

    // Widerrufen
    await a.member.delete(`/api/projects/${id}/shares/${share.id}`);
    const gone = await guest.get(`/api/share/${share.token}`);
    expect(gone.statusCode).toBe(404);
    expect(gone.json().error).toBe('share_invalid');
    expect((await a.member.get(`/api/projects/${id}/share-comments`)).json()).toHaveLength(0);
  });

  it('zeigt eine feste Version und läuft ab', async () => {
    const id = await projectWithRoom();
    const version = (
      await a.member.post(`/api/projects/${id}/versions`, { name: 'Angebot' })
    ).json();
    const share = (
      await a.member.post(`/api/projects/${id}/shares`, {
        versionId: version.id,
        expiresInDays: 7,
      })
    ).json();
    expect(share.versionName).toBe('Angebot');
    const guest = await new TestClient(t.app, '10.9.9.8').init();
    expect((await guest.get(`/api/share/${share.token}`)).json().versionName).toBe('Angebot');

    t.ctx.db.$client.prepare('update project_shares set expires_at = 1').run();
    expect((await guest.get(`/api/share/${share.token}`)).statusCode).toBe(404);

    // Fremde Version wird abgelehnt
    const other = await a.member.post(`/api/projects/${id}/shares`, {
      versionId: '00000000-0000-4000-8000-000000000000',
    });
    expect(other.statusCode).toBe(404);
  });

  it('lehnt ungültige Tokens ab', async () => {
    const guest = await new TestClient(t.app, '10.9.9.7').init();
    expect((await guest.get('/api/share/kurz')).statusCode).toBe(400);
    expect((await guest.get(`/api/share/${'a'.repeat(32)}`)).statusCode).toBe(404);
  });
});
