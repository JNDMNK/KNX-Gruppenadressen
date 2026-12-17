import { totpCode, totpStep } from '../src/auth/totp.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptInvite,
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  TestClient,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

/**
 * Mandantentrennung: Firma A darf weder lesend noch schreibend auf Firma B zugreifen,
 * normale Nutzer und Einzelnutzer kommen nicht an Admin-Routen.
 */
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

const ADMIN_ROUTES: [method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string][] = [
  ['GET', '/api/admin/companies'],
  ['POST', '/api/admin/companies'],
  ['GET', '/api/admin/companies/x'],
  ['PATCH', '/api/admin/companies/x'],
  ['DELETE', '/api/admin/companies/x'],
  ['GET', '/api/admin/users'],
  ['PATCH', '/api/admin/users/x'],
  ['POST', '/api/admin/users/x/unlock'],
  ['DELETE', '/api/admin/users/x'],
  ['GET', '/api/admin/invitations'],
  ['POST', '/api/admin/invitations'],
  ['POST', '/api/admin/invitations/x/resend'],
  ['DELETE', '/api/admin/invitations/x'],
  ['GET', '/api/admin/settings/smtp'],
  ['PUT', '/api/admin/settings/smtp'],
  ['DELETE', '/api/admin/settings/smtp'],
  ['POST', '/api/admin/settings/smtp/test'],
];

const COMPANY_ROUTES: [method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string][] = [
  ['GET', '/api/company'],
  ['PATCH', '/api/company/settings'],
  ['POST', '/api/company/invitations'],
  ['POST', '/api/company/invitations/x/resend'],
  ['DELETE', '/api/company/invitations/x'],
  ['PATCH', '/api/company/members/x'],
  ['DELETE', '/api/company/members/x'],
];

describe('Admin-Routen', () => {
  it('sind ohne Anmeldung gesperrt (401)', async () => {
    const anon = await new TestClient(t.app, '10.9.9.1').init();
    for (const [m, url] of ADMIN_ROUTES) {
      const res = await anon.request(m, url, m === 'GET' ? undefined : {});
      expect(res.statusCode, `${m} ${url}`).toBe(401);
    }
  });

  it('sind für Firmen-Admins, Mitglieder und Einzelnutzer gesperrt (403)', async () => {
    for (const client of [a.admin, a.member, solo]) {
      for (const [m, url] of ADMIN_ROUTES) {
        const res = await client.request(m, url, m === 'GET' ? undefined : {});
        expect(res.statusCode, `${m} ${url}`).toBe(403);
      }
    }
  });
});

describe('Firmen-Routen', () => {
  it('sind für Mitglieder ohne Admin-Rolle gesperrt', async () => {
    for (const [m, url] of COMPANY_ROUTES) {
      const res = await a.member.request(m, url, m === 'GET' ? undefined : {});
      expect(res.statusCode, `${m} ${url}`).toBe(403);
    }
  });

  it('Einzelnutzer verwalten nur ihre eigene Firma', async () => {
    for (const client of [solo, superadmin]) {
      const detail = (await client.get('/api/company')).json();
      expect(detail.company.id).not.toBe(a.companyId);
      expect(detail.company.id).not.toBe(b.companyId);
      expect(detail.members).toHaveLength(1);
    }
  });

  it('Firmen-Admin A sieht nur Firma A', async () => {
    const detail = (await a.admin.get('/api/company')).json();
    expect(detail.company.id).toBe(a.companyId);
    const emails = detail.members.map((m: { email: string }) => m.email);
    expect(emails).toEqual(expect.arrayContaining(['admin@firmaa.test', 'member@firmaa.test']));
    expect(emails.some((e: string) => e.includes('firmab') || e === 'solo@example.test')).toBe(
      false,
    );
    expect(
      detail.invitations.every((i: { companyId: string }) => i.companyId === a.companyId),
    ).toBe(true);
  });

  it('Firmen-Admin A kann Mitglieder von B weder ändern noch entfernen (404)', async () => {
    expect(
      (await a.admin.patch(`/api/company/members/${b.memberId}`, { companyRole: 'admin' }))
        .statusCode,
    ).toBe(404);
    expect((await a.admin.delete(`/api/company/members/${b.memberId}`)).statusCode).toBe(404);
    expect((await a.admin.delete(`/api/company/members/${b.adminId}`)).statusCode).toBe(404);
    const bDetail = (await b.admin.get('/api/company')).json();
    expect(bDetail.members).toHaveLength(2);
    expect(bDetail.members.find((m: { id: string }) => m.id === b.memberId).companyRole).toBe(
      'member',
    );
  });

  it('Firmen-Admin A kann Einladungen von B weder erneut senden noch widerrufen (404)', async () => {
    const inv = (
      await b.admin.post('/api/company/invitations', { email: 'neu@firmab.test' })
    ).json();
    expect(
      (await a.admin.post(`/api/company/invitations/${inv.invitation.id}/resend`)).statusCode,
    ).toBe(404);
    expect((await a.admin.delete(`/api/company/invitations/${inv.invitation.id}`)).statusCode).toBe(
      404,
    );
    const open = (await b.admin.get('/api/company'))
      .json()
      .invitations.find((i: { id: string }) => i.id === inv.invitation.id);
    expect(open.status).toBe('open');
  });

  it('Firmen-Admins laden immer in die eigene Firma ein – companyId/role im Body werden ignoriert', async () => {
    const res = await a.admin.post('/api/company/invitations', {
      email: 'trick@example.test',
      companyId: b.companyId,
      role: 'superadmin',
      companyRole: 'member',
    });
    expect(res.statusCode).toBe(201);
    const user = await acceptInvite(t.app, res.json().link);
    const me = (await user.get('/api/auth/me')).json().user;
    expect(me).toMatchObject({ role: 'user', companyId: a.companyId, companyRole: 'member' });
  });

  it('Firmen-Admin kann Mitglieder befördern, herabstufen und entfernen', async () => {
    expect(
      (await a.admin.patch(`/api/company/members/${a.memberId}`, { companyRole: 'admin' })).json()
        .companyRole,
    ).toBe('admin');
    expect((await a.member.get('/api/company')).statusCode).toBe(200);
    expect(
      (await a.member.patch(`/api/company/members/${a.adminId}`, { companyRole: 'member' }))
        .statusCode,
    ).toBe(200);
    // Letzten Admin nicht herabstufen
    const res = await a.member.patch(`/api/company/members/${a.memberId}`, {
      companyRole: 'member',
    });
    expect(res.json().code).toBe('last_company_admin');
    // Entfernen macht das Konto zum Einzelnutzer
    expect((await a.member.delete(`/api/company/members/${a.adminId}`)).statusCode).toBe(200);
    const me = (await a.admin.get('/api/auth/me')).json().user;
    expect(me).toMatchObject({ companyRole: 'admin', license: { plan: 'trial' } });
    expect(me.companyId).not.toBe(a.companyId);
    expect((await a.admin.get('/api/company')).json().members).toHaveLength(1);
  });

  it('Firmeneinstellungen gelten nur für die eigene Firma', async () => {
    // 2FA vorschreiben geht erst, wenn der Admin selbst 2FA nutzt
    const denied = await a.admin.patch('/api/company/settings', { enforce2fa: true });
    expect(denied.json().code).toBe('mfa_enable_self_first');
    const { secret } = (await a.admin.post('/api/profile/totp/setup')).json();
    await a.admin.post('/api/profile/totp/enable', { code: totpCode(secret, totpStep()) });
    await a.admin.patch('/api/company/settings', { enforce2fa: true, onlyCompanyTemplates: true });
    const bCompany = (await b.admin.get('/api/company')).json().company;
    expect(bCompany).toMatchObject({ enforce2fa: false, onlyCompanyTemplates: false });
    expect((await a.admin.get('/api/company')).json().company).toMatchObject({
      enforce2fa: true,
      onlyCompanyTemplates: true,
    });
  });
});
