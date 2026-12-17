import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { companies, pushSubscriptions } from '../src/db/schema.js';
import {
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

beforeEach(async () => {
  t = await createTestApp();
  superadmin = await setupAdmin(t.app);
  a = await createCompanyFixture(t.app, superadmin, 'Firma A');
  t.outbox.length = 0;
});
afterEach(async () => {
  await t.close();
});

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32, 1),
]);

const sub = (n: number) => ({
  endpoint: `https://push.example.test/sub/${n}`,
  keys: { p256dh: `p256dh-key-${n}-xxxxxxxx`, auth: `auth-key-${n}` },
});

describe('Support', () => {
  it('Nutzer schreibt, Admin bekommt Mail und Push, antwortet, Nutzer liest', async () => {
    expect((await superadmin.post('/api/push/subscribe', sub(1))).statusCode).toBe(200);
    expect((await a.member.post('/api/push/subscribe', sub(2))).statusCode).toBe(200);

    const res = await a.member.post('/api/support/tickets', {
      category: 'bug',
      subject: 'Export bricht ab',
      body: 'Beim CSV-Export passiert nichts.',
      context: { version: '0.2.0', path: '/projects/x', userAgent: 'Test', project: 'Haus' },
      image: { type: 'image/png', data: PNG.toString('base64') },
    });
    expect(res.statusCode, res.body).toBe(201);
    const ticket = res.json();
    expect(ticket).toMatchObject({
      category: 'bug',
      status: 'open',
      companyName: 'Firma A',
      context: { path: '/projects/x', project: 'Haus' },
    });
    expect(ticket.messages).toHaveLength(1);
    expect(ticket.messages[0].hasImage).toBe(true);

    await new Promise((r) => setTimeout(r, 20));
    const adminMail = t.outbox.find((m) => m.to === 'admin@example.test');
    expect(adminMail?.subject).toContain('Export bricht ab');
    expect(adminMail?.text).toContain(`/admin/support/${ticket.id}`);
    expect(t.pushes).toEqual([
      {
        endpoint: sub(1).endpoint,
        payload: expect.objectContaining({ url: `/admin/support/${ticket.id}` }),
      },
    ]);

    // Bild: nur Ersteller und Admin
    const img = await a.member.get(
      `/api/support/tickets/${ticket.id}/messages/${ticket.messages[0].id}/image`,
    );
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/png');
    expect(img.rawPayload.equals(PNG)).toBe(true);
    expect(
      (
        await a.admin.get(
          `/api/support/tickets/${ticket.id}/messages/${ticket.messages[0].id}/image`,
        )
      ).statusCode,
    ).toBe(404);
    expect((await a.admin.get(`/api/support/tickets/${ticket.id}`)).statusCode).toBe(404);
    expect((await a.member.get('/api/admin/support/tickets')).statusCode).toBe(403);

    // Admin-Postfach
    const list = (await superadmin.get('/api/admin/support/tickets?status=open')).json();
    expect(list.map((x: { id: string }) => x.id)).toEqual([ticket.id]);
    expect((await superadmin.get('/api/admin/support/pending')).json().pending).toBe(1);

    t.outbox.length = 0;
    t.pushes.length = 0;
    const answer = await superadmin.post(`/api/admin/support/tickets/${ticket.id}/messages`, {
      body: 'Danke, ist behoben.',
    });
    expect(answer.statusCode, answer.body).toBe(200);
    expect(answer.json()).toMatchObject({ status: 'in_progress', lastFromAdmin: true });
    await new Promise((r) => setTimeout(r, 20));
    expect(t.outbox.find((m) => m.to === 'member@firmaa.test')?.text).toContain(
      'Danke, ist behoben.',
    );
    expect(t.pushes.map((p) => p.endpoint)).toEqual([sub(2).endpoint]);
    expect((await superadmin.get('/api/admin/support/pending')).json().pending).toBe(0);

    // Ungelesen, bis der Nutzer die Anfrage öffnet
    expect((await a.member.get('/api/support/unread')).json().unread).toBe(1);
    const mine = (await a.member.get(`/api/support/tickets/${ticket.id}`)).json();
    expect(mine.messages.map((m: { fromAdmin: boolean }) => m.fromAdmin)).toEqual([false, true]);
    expect((await a.member.get('/api/support/unread')).json().unread).toBe(0);

    // Erledigt; eine neue Nachricht des Nutzers öffnet die Anfrage wieder
    expect(
      (
        await superadmin.request('PUT', `/api/admin/support/tickets/${ticket.id}/status`, {
          status: 'done',
        })
      ).json().status,
    ).toBe('done');
    const back = await a.member.post(`/api/support/tickets/${ticket.id}/messages`, {
      body: 'Tritt wieder auf.',
    });
    expect(back.json()).toMatchObject({ status: 'open', lastFromAdmin: false });
  });

  it('prüft Bilder anhand des Inhalts und erlaubt Support trotz abgelaufener Lizenz', async () => {
    const bad = await a.member.post('/api/support/tickets', {
      category: 'question',
      subject: 'Frage',
      body: 'Ein falsches Bild.',
      image: { type: 'image/png', data: Buffer.from('<svg onload=alert(1)>').toString('base64') },
    });
    expect(bad.json().code).toBe('support_image_invalid');

    t.ctx.db
      .update(companies)
      .set({ licensePlan: 'trial', licenseUntil: Date.now() - 1000 })
      .where(eq(companies.id, a.companyId))
      .run();
    const ok = await a.member.post('/api/support/tickets', {
      category: 'license',
      subject: 'Lizenz verlängern',
      body: 'Bitte verlängern.',
    });
    expect(ok.statusCode, ok.body).toBe(201);
  });

  it('löscht abgelaufene Push-Abos und versendet Testnachrichten', async () => {
    await superadmin.post('/api/push/subscribe', sub(1));
    await superadmin.post('/api/push/subscribe', sub(3));
    // erneutes Abo desselben Geräts ersetzt den Eintrag
    await superadmin.post('/api/push/subscribe', sub(3));
    expect(t.ctx.db.select().from(pushSubscriptions).all()).toHaveLength(2);

    t.pushStatus.set(sub(3).endpoint, 410);
    const res = await superadmin.post('/api/push/test');
    expect(res.json().sent).toBe(1);
    expect(
      t.ctx.db
        .select()
        .from(pushSubscriptions)
        .all()
        .map((s) => s.endpoint),
    ).toEqual([sub(1).endpoint]);

    const key = (await superadmin.get('/api/push/key')).json().publicKey;
    expect(key).toMatch(/^[A-Za-z0-9_-]{80,}$/);
    // Schlüssel bleibt gleich, privater Teil liegt verschlüsselt
    expect((await superadmin.get('/api/push/key')).json().publicKey).toBe(key);
    expect(t.ctx.settings.get('vapid')?.privateKeyEnc).toMatch(/^v1\./);

    expect((await superadmin.post('/api/push/unsubscribe', sub(1))).statusCode).toBe(200);
    expect(t.ctx.db.select().from(pushSubscriptions).all()).toHaveLength(0);
  });

  it('Lizenzanfragen lösen einen Push an die Admins aus', async () => {
    await superadmin.post('/api/push/subscribe', sub(1));
    const r = await a.admin.post('/api/company/license/requests', {
      plan: 'company',
      seats: 8,
      modules: ['csv'],
      message: '',
    });
    expect(r.statusCode, r.body).toBe(201);
    await new Promise((res) => setTimeout(res, 20));
    expect(t.pushes[0]?.payload).toMatchObject({
      title: 'Neue Lizenzanfrage',
      url: '/admin/licenses',
    });
  });
});
