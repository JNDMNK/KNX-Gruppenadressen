import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DAY_MS } from '@ga-planer/shared';
import { companies, users } from '../src/db/schema.js';
import { ensurePersonalCompanies, runLicenseReminders } from '../src/services/license.js';
import {
  acceptInvite,
  createCompanyFixture,
  createTestApp,
  nextIp,
  setupAdmin,
  TestClient,
  tokenFromLink,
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

const setLicense = (companyId: string, body: Record<string, unknown>) =>
  superadmin.request('PUT', `/api/admin/companies/${companyId}/license`, {
    plan: 'company',
    seats: 5,
    until: null,
    modules: ['csv', 'print', 'catalogs', 'ets'],
    ...body,
  });

describe('Lizenzen', () => {
  it('Testversion selbst registrieren: nur wenn freigeschaltet, mit eigener Firma', async () => {
    const guest = await new TestClient(t.app, nextIp()).init();
    const closed = await guest.post('/api/auth/register', { email: 'neu@test.de', name: 'Neu' });
    expect(closed.json().code).toBe('registration_closed');
    expect((await guest.get('/api/status')).json().registrationOpen).toBe(false);

    const s = await superadmin.request('PUT', '/api/admin/license-settings', {
      trialDays: 10,
      registrationOpen: true,
    });
    expect(s.statusCode, s.body).toBe(200);
    expect((await guest.get('/api/status')).json().registrationOpen).toBe(true);

    expect(
      (await guest.post('/api/auth/register', { email: 'neu@test.de', name: 'Neu' })).statusCode,
    ).toBe(200);
    const mail = t.outbox.find((m) => m.to === 'neu@test.de')!;
    expect(mail.subject).toContain('Testversion');
    expect(t.outbox.some((m) => m.to === 'admin@example.test')).toBe(true);
    // Bestehende Adresse: gleiche Antwort, keine Mail
    const before = t.outbox.length;
    expect(
      (await guest.post('/api/auth/register', { email: 'member@firmaa.test', name: 'X' }))
        .statusCode,
    ).toBe(200);
    expect(t.outbox.length).toBe(before);

    const link = /https:\/\/\S+\/invite\/\S+/.exec(mail.text)![0];
    const user = await acceptInvite(t.app, `x/${tokenFromLink(link)}`, 'Neu Nutzer');
    const me = (await user.get('/api/auth/me')).json().user;
    expect(me).toMatchObject({
      companyName: 'Neu Nutzer',
      companyRole: 'admin',
      license: { plan: 'trial', daysLeft: 10, expired: false, seats: 5 },
    });
  });

  it('Plätze begrenzen Einladungen', async () => {
    expect((await setLicense(a.companyId, { plan: 'solo', seats: 2 })).statusCode).toBe(200);
    const res = await a.admin.post('/api/company/invitations', { email: 'drei@firmaa.test' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('license_seats');
    const overview = (await a.admin.get('/api/company/license')).json();
    expect(overview).toMatchObject({ used: 2, license: { plan: 'solo', seats: 2 } });
    // Der Server-Admin kann auch nicht über die Plätze hinaus einladen
    const adminInv = await superadmin.post('/api/admin/invitations', {
      email: 'vier@firmaa.test',
      companyId: a.companyId,
    });
    expect(adminInv.json().code).toBe('license_seats');
    expect((await setLicense(a.companyId, { seats: 3 })).statusCode).toBe(200);
    expect(
      (await a.admin.post('/api/company/invitations', { email: 'drei@firmaa.test' })).statusCode,
    ).toBe(201);
  });

  it('abgelaufen: nur noch lesen; Anfrage stellen, Admin gibt frei', async () => {
    const p = await a.member.post('/api/projects', { name: 'Vorher' });
    expect(p.statusCode).toBe(201);
    expect(
      (await setLicense(a.companyId, { plan: 'trial', until: Date.now() - 1000 })).statusCode,
    ).toBe(200);

    const me = (await a.member.get('/api/auth/me')).json().user;
    expect(me.license).toMatchObject({ expired: true, daysLeft: 0 });
    const blocked = await a.member.post('/api/projects', { name: 'Neu' });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('license_expired');
    expect((await a.member.get(`/api/projects/${p.json().id}`)).statusCode).toBe(200);
    // Profil bleibt änderbar
    expect((await a.member.patch('/api/profile', { name: 'Mitglied neu' })).statusCode).toBe(200);

    // Anfrage nur durch Firmen-Admins
    expect(
      (
        await a.member.post('/api/company/license/requests', {
          plan: 'company',
          seats: 5,
          modules: ['csv'],
        })
      ).statusCode,
    ).toBe(403);
    const req = await a.admin.post('/api/company/license/requests', {
      plan: 'company',
      seats: 8,
      modules: ['print', 'csv', 'csv'],
      message: 'Bitte freischalten',
    });
    expect(req.statusCode, req.body).toBe(201);
    expect(req.json()).toMatchObject({ status: 'open', seats: 8, modules: ['csv', 'print'] });
    expect(t.outbox.find((m) => m.to === 'admin@example.test')?.subject).toContain('Lizenzanfrage');

    const list = (await superadmin.get('/api/admin/license-requests?status=open')).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ companyName: 'Firma A', current: { plan: 'trial' } });
    // Andere dürfen die Liste nicht sehen
    expect((await a.admin.get('/api/admin/license-requests')).statusCode).toBe(403);

    const until = Date.now() + 365 * DAY_MS;
    const applied = await superadmin.post(`/api/admin/license-requests/${list[0].id}/apply`, {
      until,
    });
    expect(applied.statusCode, applied.body).toBe(200);
    expect(applied.json().status).toBe('done');
    expect(
      (await superadmin.post(`/api/admin/license-requests/${list[0].id}/reject`)).statusCode,
    ).toBe(409);

    expect((await a.member.get('/api/auth/me')).json().user.license).toMatchObject({
      plan: 'company',
      seats: 8,
      until,
      modules: ['csv', 'print'],
      expired: false,
    });
    expect((await a.member.post('/api/projects', { name: 'Neu' })).statusCode).toBe(201);
  });

  it('vorgefertigte Kataloge: nur Server-Admins pflegen, sichtbar mit Modul „Kataloge“', async () => {
    expect(
      (
        await a.admin.post('/api/catalog', {
          manufacturer: 'X',
          name: 'Y',
          channels: 1,
          scope: 'global',
        })
      ).statusCode,
    ).toBe(403);
    const item = await superadmin.post('/api/catalog', {
      manufacturer: 'Hersteller',
      name: 'Schaltaktor 8fach',
      channels: 8,
      scope: 'global',
    });
    expect(item.statusCode, item.body).toBe(201);
    expect(item.json()).toMatchObject({ scope: 'global', editable: true });

    const seen = (await a.member.get('/api/catalog')).json();
    expect(seen.items.map((i: { name: string }) => i.name)).toContain('Schaltaktor 8fach');
    expect(seen.items[0]).toMatchObject({ scope: 'global', editable: false });
    expect(
      (
        await a.admin.request('PUT', `/api/catalog/${item.json().id}`, {
          manufacturer: 'X',
          name: 'Y',
          channels: 1,
        })
      ).statusCode,
    ).toBe(403);

    await setLicense(a.companyId, { modules: ['csv'] });
    expect((await a.member.get('/api/catalog')).json().items).toHaveLength(0);
    expect((await a.member.get(`/api/catalog/${item.json().id}/profile`)).statusCode).toBe(404);
  });

  it('erinnert 7 Tage und 1 Tag vor Ablauf, jeweils einmal', async () => {
    const now = Date.now();
    await setLicense(a.companyId, { plan: 'trial', until: now + 5 * DAY_MS });
    const log = () => {};
    expect(await runLicenseReminders(t.ctx, log, now)).toBe(1);
    expect(t.outbox.at(-1)).toMatchObject({ to: 'admin@firmaa.test' });
    expect(t.outbox.at(-1)!.text).toContain('Testversion');
    expect(await runLicenseReminders(t.ctx, log, now)).toBe(0);
    expect(await runLicenseReminders(t.ctx, log, now + 4.5 * DAY_MS)).toBe(1);
    expect(await runLicenseReminders(t.ctx, log, now + 4.6 * DAY_MS)).toBe(0);
  });

  it('Umstellung: Bestandsnutzer ohne Firma bekommen eine eigene, unbegrenzt', () => {
    const id = randomUUID();
    t.ctx.db
      .insert(users)
      .values({ id, email: 'alt@test.de', name: 'Altbestand', passwordHash: null })
      .run();
    expect(ensurePersonalCompanies(t.ctx)).toBe(0); // nach dem Setup schon erledigt
    t.ctx.settings.delete('personalCompaniesDone');
    expect(ensurePersonalCompanies(t.ctx)).toBe(1);
    const u = t.ctx.db.select().from(users).where(eq(users.id, id)).get()!;
    expect(u.companyRole).toBe('admin');
    const c = t.ctx.db.select().from(companies).where(eq(companies.id, u.companyId!)).get()!;
    expect(c).toMatchObject({ name: 'Altbestand', licensePlan: 'solo', licenseUntil: null });
  });

  it('Einzelnutzer kann einer Firma zugeordnet werden; die leere eigene Firma verschwindet', async () => {
    const inv = (
      await superadmin.post('/api/admin/invitations', { email: 'einzel@test.de' })
    ).json();
    const einzel = await acceptInvite(t.app, inv.link, 'Einzel');
    const me = (await einzel.get('/api/auth/me')).json().user;
    const old = me.companyId;
    const res = await superadmin.post('/api/admin/companies', {
      name: 'Neue Firma',
      adminEmail: 'einzel@test.de',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect((await einzel.get('/api/auth/me')).json().user.companyName).toBe('Neue Firma');
    expect((await superadmin.get(`/api/admin/companies/${old}`)).statusCode).toBe(404);
    // Mitglied einer echten Firma: nicht ohne Weiteres
    const busy = await superadmin.post('/api/admin/companies', {
      name: 'Noch eine',
      adminEmail: 'member@firmaa.test',
    });
    expect(busy.json().code).toBe('user_in_company');
  });
});
