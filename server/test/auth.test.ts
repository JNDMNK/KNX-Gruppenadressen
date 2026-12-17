import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ADMIN, createTestApp, setupAdmin, TestClient, type TestApp } from './helpers.js';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  await t.close();
});

describe('System', () => {
  it('liefert /api/health', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok' });
  });

  it('meldet setupRequired, solange kein Nutzer existiert', async () => {
    let res = await t.app.inject({ method: 'GET', url: '/api/status' });
    expect(res.json().setupRequired).toBe(true);
    await setupAdmin(t.app);
    res = await t.app.inject({ method: 'GET', url: '/api/status' });
    expect(res.json().setupRequired).toBe(false);
  });
});

describe('Setup-Assistent', () => {
  it('legt den Server-Admin an und meldet ihn an', async () => {
    const c = await setupAdmin(t.app);
    const me = (await c.get('/api/auth/me')).json();
    expect(me.user).toMatchObject({
      email: ADMIN.email,
      role: 'superadmin',
      companyRole: 'admin',
      license: { exempt: true, expired: false },
    });
  });

  it('lässt sich nur einmal ausführen', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.2').init();
    const res = await c.post('/api/setup', { ...ADMIN, email: 'evil@example.test' });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('setup_already_done');
  });

  it('validiert die Eingaben', async () => {
    const c = await new TestClient(t.app).init();
    const res = await c.post('/api/setup', { name: '', email: 'kein-mail', password: 'kurz' });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('validation_error');
  });
});

describe('CSRF', () => {
  it('lehnt schreibende Anfragen ohne Token ab', async () => {
    const res = await t.app.inject({ method: 'POST', url: '/api/setup', payload: ADMIN });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('csrf_invalid');
  });

  it('lehnt ein falsches Token ab', async () => {
    const c = await new TestClient(t.app).init();
    c.csrf = 'x'.repeat(32);
    const res = await c.post('/api/setup', ADMIN);
    expect(res.statusCode).toBe(403);
  });
});

describe('Login', () => {
  it('meldet mit korrekten Daten an und wieder ab', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.3').init();
    const res = await c.post('/api/auth/login', {
      email: ADMIN.email.toUpperCase(),
      password: ADMIN.password,
    });
    expect(res.statusCode).toBe(200);
    const cookie = res.cookies.find((x) => x.name === 'gap_session');
    expect(cookie?.httpOnly).toBe(true);
    expect(cookie?.sameSite).toBe('Lax');
    expect((await c.get('/api/auth/me')).json().user.email).toBe(ADMIN.email);

    await c.post('/api/auth/logout');
    expect((await c.get('/api/auth/me')).json().user).toBeNull();
  });

  it('setzt Secure-Cookies hinter einem Proxy (TRUST_PROXY + X-Forwarded-Proto)', async () => {
    await t.close();
    t = await createTestApp({ TRUST_PROXY: 'true' });
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.3').init();
    const res = await c.request(
      'POST',
      '/api/auth/login',
      { email: ADMIN.email, password: ADMIN.password },
      { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.7' },
    );
    expect(res.cookies.find((x) => x.name === 'gap_session')?.secure).toBe(true);
  });

  it('lehnt falsche Passwörter und unbekannte Nutzer gleich ab', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.4').init();
    const wrong = await c.post('/api/auth/login', {
      email: ADMIN.email,
      password: 'falsch-falsch',
    });
    const unknown = await c.post('/api/auth/login', {
      email: 'nobody@example.test',
      password: 'falsch-falsch',
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json().code).toBe(unknown.json().code);
  });

  it('sperrt das Konto nach 5 Fehlversuchen', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.5').init();
    for (let i = 0; i < 4; i++) {
      expect(
        (await c.post('/api/auth/login', { email: ADMIN.email, password: 'falsch-falsch' }))
          .statusCode,
      ).toBe(401);
    }
    expect(
      (await c.post('/api/auth/login', { email: ADMIN.email, password: 'falsch-falsch' }))
        .statusCode,
    ).toBe(423);
    const res = await c.post('/api/auth/login', { email: ADMIN.email, password: ADMIN.password });
    expect(res.statusCode).toBe(423);
    expect(res.json().code).toBe('account_locked');
  });

  it('begrenzt Login-Versuche pro IP (Rate-Limit)', async () => {
    await setupAdmin(t.app);
    const c = await new TestClient(t.app, '10.0.0.6').init();
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) {
      codes.push(
        (
          await c.post('/api/auth/login', {
            email: `x${i}@example.test`,
            password: 'falsch-falsch',
          })
        ).statusCode,
      );
    }
    expect(codes).toContain(429);
  });
});

describe('Profil', () => {
  it('verlangt eine Anmeldung', async () => {
    const c = await new TestClient(t.app).init();
    expect((await c.patch('/api/profile', { name: 'X' })).statusCode).toBe(401);
  });

  it('ändert Namen und Passwort; andere Sessions werden abgemeldet', async () => {
    const a = await setupAdmin(t.app);
    const b = await new TestClient(t.app, '10.0.0.7').init();
    await b.post('/api/auth/login', { email: ADMIN.email, password: ADMIN.password });

    expect((await a.patch('/api/profile', { name: 'Neuer Name' })).json().user.name).toBe(
      'Neuer Name',
    );

    const wrong = await a.post('/api/profile/password', {
      currentPassword: 'falsch',
      newPassword: 'neues-passwort-123',
    });
    expect(wrong.json().code).toBe('wrong_current_password');

    const ok = await a.post('/api/profile/password', {
      currentPassword: ADMIN.password,
      newPassword: 'neues-passwort-123',
    });
    expect(ok.statusCode).toBe(200);
    expect((await a.get('/api/auth/me')).json().user).not.toBeNull();
    expect((await b.get('/api/auth/me')).json().user).toBeNull();
  });
});
