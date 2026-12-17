import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptInvite,
  createTestApp,
  nextIp,
  setupAdmin,
  TestClient,
  tokenFromLink,
  type TestApp,
} from './helpers.js';

let t: TestApp;
let admin: TestClient;
beforeEach(async () => {
  t = await createTestApp();
  admin = await setupAdmin(t.app);
});
afterEach(async () => {
  await t.close();
});

describe('Einladungen (Server-Admin)', () => {
  it('lädt einen Einzelnutzer ein; der Link funktioniert genau einmal', async () => {
    const res = await admin.post('/api/admin/invitations', {
      email: 'Neu@Example.test',
      companyId: null,
      role: 'user',
    });
    expect(res.statusCode).toBe(201);
    const body = res.json();
    expect(body.mailSent).toBe(true);
    expect(body.link).toMatch(/^https:\/\/ga\.example\.test\/invite\//);
    expect(t.outbox).toHaveLength(1);
    expect(t.outbox[0]!.to).toBe('neu@example.test');
    expect(t.outbox[0]!.text).toContain(body.link);

    const token = tokenFromLink(body.link);
    const info = await t.app.inject({
      method: 'GET',
      url: `/api/invitations/${token}`,
      remoteAddress: nextIp(),
    });
    expect(info.json()).toMatchObject({ email: 'neu@example.test', companyName: null });

    const user = await acceptInvite(t.app, body.link, 'Neu');
    const me = (await user.get('/api/auth/me')).json().user;
    // Einzelnutzer bekommen eine eigene Firma mit Testversion
    expect(me).toMatchObject({
      email: 'neu@example.test',
      role: 'user',
      companyName: 'Neu',
      companyRole: 'admin',
      license: { plan: 'trial', expired: false, daysLeft: 14, exempt: false },
    });

    const again = await new TestClient(t.app, nextIp()).init();
    const res2 = await again.post(`/api/invitations/${token}/accept`, {
      name: 'X',
      password: 'nochmal-passwort',
    });
    expect(res2.statusCode).toBe(404);
    expect(res2.json().code).toBe('invitation_invalid');
  });

  it('liefert den Link auch ohne SMTP (zum Kopieren)', async () => {
    await t.close();
    t = await createTestApp({}, { mailConfigured: false });
    admin = await setupAdmin(t.app);
    const res = await admin.post('/api/admin/invitations', { email: 'a@example.test' });
    expect(res.json()).toMatchObject({ mailSent: false, mailError: 'smtp_not_configured' });
    expect(res.json().link).toContain('/invite/');
  });

  it('abgelaufene Einladungen lassen sich nicht annehmen', async () => {
    const res = await admin.post('/api/admin/invitations', { email: 'alt@example.test' });
    t.ctx.db.$client.prepare('update invitations set expires_at = ?').run(Date.now() - 1000);
    const list = (await admin.get('/api/admin/invitations')).json();
    expect(list[0].status).toBe('expired');
    const c = await new TestClient(t.app, nextIp()).init();
    const acc = await c.post(`/api/invitations/${tokenFromLink(res.json().link)}/accept`, {
      name: 'X',
      password: 'passwort-123456',
    });
    expect(acc.statusCode).toBe(404);
  });

  it('widerrufen und erneut senden (neuer Link, alter ungültig)', async () => {
    const first = (await admin.post('/api/admin/invitations', { email: 'r@example.test' })).json();
    const resent = (
      await admin.post(`/api/admin/invitations/${first.invitation.id}/resend`)
    ).json();
    expect(resent.link).not.toBe(first.link);
    const c = await new TestClient(t.app, nextIp()).init();
    expect((await c.get(`/api/invitations/${tokenFromLink(first.link)}`)).statusCode).toBe(404);
    expect((await c.get(`/api/invitations/${tokenFromLink(resent.link)}`)).statusCode).toBe(200);

    expect((await admin.delete(`/api/admin/invitations/${first.invitation.id}`)).statusCode).toBe(
      200,
    );
    expect((await c.get(`/api/invitations/${tokenFromLink(resent.link)}`)).statusCode).toBe(404);
    const list = (await admin.get('/api/admin/invitations')).json();
    expect(list[0].status).toBe('revoked');
  });

  it('lehnt Einladungen für bestehende Konten ab', async () => {
    const res = await admin.post('/api/admin/invitations', { email: 'admin@example.test' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('user_exists');
  });

  it('kann einen weiteren Server-Admin einladen', async () => {
    const inv = (
      await admin.post('/api/admin/invitations', { email: 'sa2@example.test', role: 'superadmin' })
    ).json();
    const sa2 = await acceptInvite(t.app, inv.link);
    expect((await sa2.get('/api/auth/me')).json().user.role).toBe('superadmin');
  });
});

describe('Firmen (Server-Admin)', () => {
  it('legt eine Firma an und lädt den ersten Firmen-Admin ein', async () => {
    const res = await admin.post('/api/admin/companies', {
      name: 'Firma XY',
      adminEmail: 'chef@xy.test',
    });
    expect(res.statusCode).toBe(201);
    const { company, invitation } = res.json();
    expect(invitation.invitation.companyRole).toBe('admin');
    const chef = await acceptInvite(t.app, invitation.link, 'Chef');
    expect((await chef.get('/api/auth/me')).json().user).toMatchObject({
      companyId: company.id,
      companyRole: 'admin',
      companyName: 'Firma XY',
    });

    const detail = (await admin.get(`/api/admin/companies/${company.id}`)).json();
    expect(detail.company).toMatchObject({ memberCount: 1, adminCount: 1 });
  });

  it('ordnet einen bestehenden Einzelnutzer direkt als Firmen-Admin zu', async () => {
    const inv = (await admin.post('/api/admin/invitations', { email: 'solo@example.test' })).json();
    const solo = await acceptInvite(t.app, inv.link);
    const res = await admin.post('/api/admin/companies', {
      name: 'Solo GmbH',
      adminEmail: 'solo@example.test',
    });
    expect(res.json().invitation).toBeNull();
    expect((await solo.get('/api/auth/me')).json().user.companyRole).toBe('admin');
  });

  it('umbenennen und löschen; Mitglieder werden zu Einzelnutzern', async () => {
    const { company, invitation } = (
      await admin.post('/api/admin/companies', { name: 'Alt', adminEmail: 'x@alt.test' })
    ).json();
    const x = await acceptInvite(t.app, invitation.link);
    expect(
      (await admin.patch(`/api/admin/companies/${company.id}`, { name: 'Neu' })).json().name,
    ).toBe('Neu');
    expect((await admin.delete(`/api/admin/companies/${company.id}`)).statusCode).toBe(200);
    const xMe = (await x.get('/api/auth/me')).json().user;
    expect(xMe).toMatchObject({ companyRole: 'admin', license: { plan: 'trial' } });
    expect(xMe.companyId).not.toBe(company.id);
    expect((await admin.get(`/api/admin/companies/${company.id}`)).statusCode).toBe(404);
  });
});

describe('Nutzerverwaltung (Server-Admin)', () => {
  it('sperrt Nutzer und beendet deren Sitzungen', async () => {
    const inv = (await admin.post('/api/admin/invitations', { email: 'u@example.test' })).json();
    const u = await acceptInvite(t.app, inv.link);
    const id = (await u.get('/api/auth/me')).json().user.id;
    const res = await admin.patch(`/api/admin/users/${id}`, { disabled: true });
    expect(res.json().disabled).toBe(true);
    expect((await u.get('/api/auth/me')).json().user).toBeNull();
    const login = await u.post('/api/auth/login', {
      email: 'u@example.test',
      password: 'nutzer-passwort-1',
    });
    expect(login.json().code).toBe('account_disabled');
  });

  it('schützt den letzten Server-Admin und das eigene Konto', async () => {
    const me = (await admin.get('/api/auth/me')).json().user;
    expect((await admin.patch(`/api/admin/users/${me.id}`, { role: 'user' })).json().code).toBe(
      'cannot_modify_self',
    );
    expect((await admin.delete(`/api/admin/users/${me.id}`)).json().code).toBe(
      'cannot_modify_self',
    );
  });

  it('verhindert, dass eine Firma ihren letzten Admin verliert', async () => {
    const { company, invitation } = (
      await admin.post('/api/admin/companies', { name: 'F', adminEmail: 'a@f.test' })
    ).json();
    const a = await acceptInvite(t.app, invitation.link);
    const aId = (await a.get('/api/auth/me')).json().user.id;
    const inv = (await a.post('/api/company/invitations', { email: 'm@f.test' })).json();
    const m = await acceptInvite(t.app, inv.link);
    const mId = (await m.get('/api/auth/me')).json().user.id;

    const res = await admin.patch(`/api/admin/users/${aId}`, { companyRole: 'member' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('last_company_admin');

    // Erst das Mitglied zum Admin machen, dann geht es
    expect(
      (await admin.patch(`/api/admin/users/${mId}`, { companyRole: 'admin' })).statusCode,
    ).toBe(200);
    // „Keine Firma“: das Konto bekommt eine eigene
    const moved = (await admin.patch(`/api/admin/users/${aId}`, { companyId: null })).json();
    expect(moved.companyRole).toBe('admin');
    expect(moved.companyId).not.toBe(company.id);
    expect((await admin.get(`/api/admin/companies/${company.id}`)).json().company.adminCount).toBe(
      1,
    );
  });
});

describe('SMTP-Einstellungen', () => {
  it('speichert das Passwort verschlüsselt und gibt es nie heraus', async () => {
    const res = await admin.request('PUT', '/api/admin/settings/smtp', {
      host: 'smtp.example.test',
      port: 587,
      security: 'starttls',
      username: 'mailer',
      password: 'smtp-geheim',
      fromName: 'GA-Planer',
      fromEmail: 'noreply@example.test',
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ configured: true, passwordSet: true });
    expect(res.body).not.toContain('smtp-geheim');
    expect((await admin.get('/api/admin/settings/smtp')).body).not.toContain('smtp-geheim');
    const raw = JSON.stringify(
      t.ctx.db.$client.prepare("select value from settings where key='smtp'").get(),
    );
    expect(raw).not.toContain('smtp-geheim');
    expect(t.ctx.secretBox.decrypt(t.ctx.settings.get('smtp')!.passwordEnc!)).toBe('smtp-geheim');

    // Ohne Passwortfeld bleibt das Passwort erhalten
    await admin.request('PUT', '/api/admin/settings/smtp', {
      host: 'smtp2.example.test',
      port: 465,
      security: 'ssl',
      fromEmail: 'noreply@example.test',
    });
    expect((await admin.get('/api/admin/settings/smtp')).json()).toMatchObject({
      host: 'smtp2.example.test',
      passwordSet: true,
    });
  });

  it('sendet eine Testmail', async () => {
    const res = await admin.post('/api/admin/settings/smtp/test', { to: 'test@example.test' });
    expect(res.statusCode).toBe(200);
    expect(t.outbox.at(-1)!.subject).toContain('Testmail');
  });
});

describe('Passwort vergessen', () => {
  it('setzt das Passwort per Link zurück und meldet alle Sitzungen ab', async () => {
    const anon = await new TestClient(t.app, nextIp()).init();
    expect((await anon.post('/api/auth/forgot', { email: 'admin@example.test' })).statusCode).toBe(
      200,
    );
    const mail = t.outbox.at(-1)!;
    const link = mail.text.match(/https:\/\/ga\.example\.test\/reset\/\S+/)![0];
    const token = tokenFromLink(link);

    expect((await anon.get(`/api/auth/reset/${token}`)).statusCode).toBe(200);
    expect(
      (await anon.post(`/api/auth/reset/${token}`, { password: 'ganz-neues-pw-1' })).statusCode,
    ).toBe(200);
    expect((await admin.get('/api/auth/me')).json().user).toBeNull();
    expect(
      (await anon.post(`/api/auth/reset/${token}`, { password: 'nochmal-neu-123' })).statusCode,
    ).toBe(404);
    const login = await anon.post('/api/auth/login', {
      email: 'admin@example.test',
      password: 'ganz-neues-pw-1',
    });
    expect(login.statusCode).toBe(200);
  });

  it('verrät nicht, ob eine Adresse existiert', async () => {
    const anon = await new TestClient(t.app, nextIp()).init();
    const before = t.outbox.length;
    const res = await anon.post('/api/auth/forgot', { email: 'gibtsnicht@example.test' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(t.outbox.length).toBe(before);
  });
});
