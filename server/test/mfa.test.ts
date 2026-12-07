import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { totpCode, totpStep, verifyTotp, base32Decode, base32Encode } from '../src/auth/totp.js';
import {
  ADMIN,
  createCompanyFixture,
  createTestApp,
  nextIp,
  setupAdmin,
  TestClient,
  type TestApp,
} from './helpers.js';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  await t.close();
});

describe('TOTP', () => {
  it('entspricht den Testvektoren aus RFC 6238 (SHA-1)', () => {
    const secret = base32Encode(Buffer.from('12345678901234567890'));
    // T = 59 s → 94287082 (8 Stellen) → 6 Stellen: 287082
    expect(totpCode(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totpCode(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(base32Decode(secret).toString()).toBe('12345678901234567890');
  });

  it('akzeptiert ±1 Zeitschritt und keine Wiederverwendung', () => {
    const secret = base32Encode(Buffer.from('abcdefghijabcdefghij'));
    const now = Date.now();
    const step = totpStep(now);
    expect(verifyTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(verifyTotp(secret, totpCode(secret, step + 2), null, now)).toBeNull();
    expect(verifyTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(verifyTotp(secret, '12a456', null, now)).toBeNull();
  });
});

async function enableTotp(c: TestClient) {
  const setup = await c.post('/api/profile/totp/setup');
  expect(setup.statusCode).toBe(200);
  const { secret, uri, qrSvg } = setup.json();
  expect(uri).toContain('otpauth://totp/');
  expect(qrSvg).toContain('<svg');
  const wrong = await c.post('/api/profile/totp/enable', { code: '000000' });
  expect(wrong.statusCode).toBe(400);
  const res = await c.post('/api/profile/totp/enable', {
    code: totpCode(secret, totpStep() - 1),
  });
  expect(res.statusCode).toBe(200);
  const codes: string[] = res.json().recoveryCodes;
  expect(codes).toHaveLength(10);
  return { secret: secret as string, codes };
}

async function login(email: string, password: string) {
  const c = await new TestClient(t.app, nextIp()).init();
  const res = await c.post('/api/auth/login', { email, password });
  return { c, res };
}

describe('Zwei-Faktor-Anmeldung', () => {
  it('verlangt nach dem Passwort den Code der Authenticator-App', async () => {
    const admin = await setupAdmin(t.app);
    const { secret, codes } = await enableTotp(admin);
    expect((await admin.get('/api/auth/me')).json().user.mfaEnabled).toBe(true);

    const { c, res } = await login(ADMIN.email, ADMIN.password);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ mfaRequired: true, methods: ['totp', 'recovery'] });
    // Noch nicht angemeldet
    expect((await c.get('/api/auth/me')).json().user).toBeNull();

    expect((await c.post('/api/auth/mfa', { method: 'totp', code: '000000' })).statusCode).toBe(
      401,
    );
    const ok = await c.post('/api/auth/mfa', {
      method: 'totp',
      code: totpCode(secret, totpStep()),
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().user.email).toBe(ADMIN.email);

    // Derselbe Code ein zweites Mal: abgelehnt
    const second = await login(ADMIN.email, ADMIN.password);
    const reuse = await second.c.post('/api/auth/mfa', {
      method: 'totp',
      code: totpCode(secret, totpStep()),
    });
    expect(reuse.statusCode).toBe(401);

    // Wiederherstellungscode funktioniert genau einmal (Kleinschreibung/ohne Strich erlaubt)
    const rc = codes[0]!.toLowerCase().replace('-', '');
    expect(
      (await second.c.post('/api/auth/mfa', { method: 'recovery', code: rc })).statusCode,
    ).toBe(200);
    const third = await login(ADMIN.email, ADMIN.password);
    expect((await third.c.post('/api/auth/mfa', { method: 'recovery', code: rc })).statusCode).toBe(
      401,
    );
    const sec = (await admin.get('/api/profile/security')).json();
    expect(sec).toMatchObject({ totpEnabled: true, recoveryCodesLeft: 9, passkeys: [] });
  });

  it('ohne Zwischenschritt kein zweiter Faktor', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, nextIp()).init();
    const res = await c.post('/api/auth/mfa', { method: 'totp', code: '123456' });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('mfa_expired');
  });

  it('sperrt das Konto nach zu vielen falschen Codes', async () => {
    const admin = await setupAdmin(t.app);
    await enableTotp(admin);
    const { c } = await login(ADMIN.email, ADMIN.password);
    let last;
    for (let i = 0; i < 5; i++)
      last = await c.post('/api/auth/mfa', { method: 'totp', code: '000000' });
    expect(last!.statusCode).toBe(423);
  });

  it('Deaktivieren verlangt das Passwort und entfernt die Codes', async () => {
    const admin = await setupAdmin(t.app);
    await enableTotp(admin);
    expect((await admin.post('/api/profile/totp/disable', { password: 'falsch' })).statusCode).toBe(
      400,
    );
    expect(
      (await admin.post('/api/profile/totp/disable', { password: ADMIN.password })).statusCode,
    ).toBe(200);
    expect((await admin.get('/api/profile/security')).json()).toMatchObject({
      totpEnabled: false,
      recoveryCodesLeft: 0,
    });
    const { res } = await login(ADMIN.email, ADMIN.password);
    expect(res.json().user.email).toBe(ADMIN.email);
  });

  it('neue Wiederherstellungscodes ersetzen die alten', async () => {
    const admin = await setupAdmin(t.app);
    const { codes } = await enableTotp(admin);
    const res = await admin.post('/api/profile/recovery-codes', { password: ADMIN.password });
    expect(res.statusCode).toBe(200);
    const fresh: string[] = res.json().recoveryCodes;
    expect(fresh).toHaveLength(10);
    expect(fresh).not.toContain(codes[0]);
    const { c } = await login(ADMIN.email, ADMIN.password);
    expect((await c.post('/api/auth/mfa', { method: 'recovery', code: codes[0] })).statusCode).toBe(
      401,
    );
  });
});

describe('Passkeys', () => {
  it('liefert Optionen zur Registrierung und lehnt ungültige Antworten ab', async () => {
    const admin = await setupAdmin(t.app);
    const opts = await admin.post('/api/profile/passkeys/options');
    expect(opts.statusCode).toBe(200);
    expect(opts.json()).toMatchObject({
      rp: { id: 'ga.example.test', name: 'GA-Planer' },
      user: { name: ADMIN.email },
    });
    expect(opts.json().challenge).toBeTypeOf('string');
    const bad = await admin.post('/api/profile/passkeys', { response: { id: 'x' } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('passkey_invalid');
    // Challenge ist verbraucht
    const again = await admin.post('/api/profile/passkeys', { response: { id: 'x' } });
    expect(again.json().code).toBe('passkey_challenge_invalid');
  });

  it('erklärt eine abweichende Adresse (PUBLIC_URL) und akzeptiert anderen Port', async () => {
    const admin = await setupAdmin(t.app);
    const fake = (challenge: string, origin: string) => ({
      response: {
        id: 'AAAA',
        rawId: 'AAAA',
        type: 'public-key',
        clientExtensionResults: {},
        response: {
          clientDataJSON: Buffer.from(
            JSON.stringify({ type: 'webauthn.create', challenge, origin }),
          ).toString('base64url'),
          attestationObject: 'AAAA',
        },
      },
    });
    let opts = (await admin.post('/api/profile/passkeys/options')).json();
    const other = await admin.post(
      '/api/profile/passkeys',
      fake(opts.challenge, 'https://andere.example'),
    );
    expect(other.json()).toMatchObject({
      code: 'passkey_origin_mismatch',
      details: { actual: 'https://andere.example', expected: 'https://ga.example.test' },
    });
    // Gleicher Hostname mit anderem Port: Origin passt, scheitert erst an den Testdaten
    opts = (await admin.post('/api/profile/passkeys/options')).json();
    const port = await admin.post(
      '/api/profile/passkeys',
      fake(opts.challenge, 'https://ga.example.test:8443'),
    );
    expect(port.json().code).toBe('passkey_invalid');
    expect(port.json().details.reason).not.toMatch(/origin/i);
    // http auf fremdem Host wird nicht akzeptiert
    opts = (await admin.post('/api/profile/passkeys/options')).json();
    const http = await admin.post(
      '/api/profile/passkeys',
      fake(opts.challenge, 'http://ga.example.test'),
    );
    expect(http.json().code).toBe('passkey_origin_mismatch');
  });

  it('Login mit unbekanntem Passkey schlägt fehl', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, nextIp()).init();
    const opts = await c.post('/api/auth/passkey/options');
    expect(opts.json()).toMatchObject({ rpId: 'ga.example.test', userVerification: 'required' });
    const res = await c.post('/api/auth/passkey', { response: { id: 'unbekannt' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('passkey_unknown');
    // Ohne Challenge-Cookie
    const res2 = await c.post('/api/auth/passkey', { response: { id: 'unbekannt' } });
    expect(res2.json().code).toBe('passkey_challenge_invalid');
  });
});

describe('Firma schreibt 2FA vor', () => {
  it('sperrt alles außer Profil, bis 2FA eingerichtet ist', async () => {
    const admin = await setupAdmin(t.app);
    const f = await createCompanyFixture(t.app, admin, 'Elektro Muster');
    await enableTotp(f.admin);
    expect((await f.admin.patch('/api/company/settings', { enforce2fa: true })).statusCode).toBe(
      200,
    );

    const me = (await f.member.get('/api/auth/me')).json().user;
    expect(me).toMatchObject({ mfaRequired: true, mfaEnabled: false, mfaSetupRequired: true });
    const blocked = await f.member.get('/api/projects');
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().code).toBe('mfa_setup_required');
    expect((await f.member.get('/api/profile/security')).statusCode).toBe(200);

    await enableTotp(f.member);
    expect((await f.member.get('/api/projects')).statusCode).toBe(200);

    // Letzten Faktor darf man nicht entfernen
    const dis = await f.member.post('/api/profile/totp/disable', {
      password: 'nutzer-passwort-1',
    });
    expect(dis.statusCode).toBe(400);
    expect(dis.json().code).toBe('mfa_required_by_company');

    // Firmen-Admin setzt die 2FA zurück
    const reset = await f.admin.post(`/api/company/members/${f.memberId}/reset-2fa`);
    expect(reset.statusCode).toBe(200);
    expect(reset.json()).toMatchObject({ totpEnabled: false, passkeyCount: 0 });
    expect((await f.member.get('/api/projects')).statusCode).toBe(403);
  });

  it('Server-Admin kann die 2FA jedes Nutzers zurücksetzen', async () => {
    const admin = await setupAdmin(t.app);
    const f = await createCompanyFixture(t.app, admin, 'Firma B');
    await enableTotp(f.member);
    const res = await admin.post(`/api/admin/users/${f.memberId}/reset-2fa`);
    expect(res.statusCode).toBe(200);
    expect(res.json().totpEnabled).toBe(false);
    // Fremde Firma darf nicht zurücksetzen
    const other = await createCompanyFixture(t.app, admin, 'Firma C');
    expect(
      (await other.admin.post(`/api/company/members/${f.memberId}/reset-2fa`)).statusCode,
    ).toBe(404);
  });
});
