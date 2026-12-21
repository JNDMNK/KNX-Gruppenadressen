import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../src/config.js';
import { openDatabase, runMigrations } from '../src/db/index.js';
import { MIGRATIONS_DIR } from '../src/lib/paths.js';
import { applyPendingRestore, createBackupService } from '../src/services/backup.js';
import { createTestApp, nextIp, setupAdmin, TestClient, type TestApp } from './helpers.js';

let t: TestApp;
beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  await t.close();
});

describe('Admin-Übersicht', () => {
  it('liefert Kennzahlen und die letzten Ereignisse', async () => {
    const admin = await setupAdmin(t.app);
    await admin.post('/api/projects', { name: 'Test' });
    const bad = await new TestClient(t.app, nextIp()).init();
    await bad.post('/api/auth/login', { email: 'admin@example.test', password: 'falsch-falsch' });
    const res = await admin.get('/api/admin/dashboard');
    expect(res.statusCode).toBe(200);
    const d = res.json();
    expect(d).toMatchObject({
      users: { total: 1, disabled: 0, withMfa: 0, activeLast30d: 1 },
      projects: { total: 1, withConflicts: 0 },
      failedLogins24h: 1,
      // Der Server-Admin hat eine eigene Firma
      companies: 1,
      lastBackup: null,
    });
    expect(d.recent.length).toBeGreaterThan(0);
    expect(d.recent[0].action).toBe('auth.login_failed');
    expect(d.todo).toEqual({ licenseRequests: 0, supportPending: 0, openInvitations: 0 });
  });

  it('zählt offene Punkte für die Reiter', async () => {
    const admin = await setupAdmin(t.app);
    await admin.post('/api/admin/invitations', { email: 'neu@example.test' });
    const b = await admin.get('/api/admin/badges');
    expect(b.statusCode).toBe(200);
    expect(b.json()).toEqual({ licenseRequests: 0, supportPending: 0 });
    expect((await admin.get('/api/admin/dashboard')).json().todo.openInvitations).toBe(1);
  });

  it('ist nur für Server-Admins', async () => {
    const admin = await setupAdmin(t.app);
    const inv = await admin.post('/api/admin/invitations', { email: 'u@example.test' });
    const c = await new TestClient(t.app, nextIp()).init();
    await c.post(`/api/invitations/${inv.json().link.split('/').pop()}/accept`, {
      name: 'U',
      password: 'nutzer-passwort-1',
    });
    expect((await c.get('/api/admin/dashboard')).statusCode).toBe(403);
    expect((await c.get('/api/admin/backups')).statusCode).toBe(403);
    expect((await c.get('/api/admin/audit')).statusCode).toBe(403);
    expect((await c.get('/api/admin/badges')).statusCode).toBe(403);
  });
});

describe('Audit-Log', () => {
  it('blättert und filtert', async () => {
    const admin = await setupAdmin(t.app);
    for (let i = 0; i < 4; i++) await admin.post('/api/projects', { name: `P${i}` });
    const first = (await admin.get('/api/admin/audit?limit=3')).json();
    expect(first.entries).toHaveLength(3);
    expect(first.nextBefore).toBeTypeOf('number');
    const second = (await admin.get(`/api/admin/audit?limit=3&before=${first.nextBefore}`)).json();
    expect(second.entries[0].id).toBeLessThan(first.nextBefore);
    const filtered = (await admin.get('/api/admin/audit?action=project.')).json();
    expect(filtered.entries.every((e: { action: string }) => e.action.startsWith('project.'))).toBe(
      true,
    );
    expect(filtered.entries).toHaveLength(4);
    const again = await new TestClient(t.app, nextIp()).init();
    await again.post('/api/auth/login', {
      email: 'admin@example.test',
      password: 'admin-passwort-123',
    });
    const all = (await admin.get('/api/admin/audit')).json().entries;
    expect(all.some((e: { action: string }) => e.action === 'auth.login')).toBe(true);
    const noLogins = (await admin.get('/api/admin/audit?hideLogins=1')).json().entries;
    expect(noLogins.some((e: { action: string }) => e.action === 'auth.login')).toBe(false);
    expect(noLogins.length).toBeGreaterThanOrEqual(4);
  });
});

describe('Backups', () => {
  it('erstellt, listet, lädt herunter und löscht Backups', async () => {
    const admin = await setupAdmin(t.app);
    const created = await admin.post('/api/admin/backups');
    expect(created.statusCode).toBe(201);
    const b = created.json();
    expect(b.name).toMatch(/^ga-planer-.*-manual\.db$/);
    const list = (await admin.get('/api/admin/backups')).json();
    expect(list.backups.map((x: { name: string }) => x.name)).toEqual([b.name]);
    expect(list.restorePending).toBe(false);

    const dl = await admin.get(`/api/admin/backups/${b.name}`);
    expect(dl.statusCode).toBe(200);
    expect(dl.rawPayload.subarray(0, 15).toString()).toBe('SQLite format 3');

    expect((await admin.get('/api/admin/backups/..%2Fapp_secret')).statusCode).toBe(404);
    expect((await admin.get('/api/admin/backups/ga-planer.db')).statusCode).toBe(404);

    const del = await admin.delete(`/api/admin/backups/${b.name}`);
    expect(del.json().backups).toEqual([]);
  });

  it('nimmt hochgeladene Datenbanken an und lehnt fremde Dateien ab', async () => {
    const admin = await setupAdmin(t.app);
    const b = (await admin.post('/api/admin/backups')).json();
    const bytes = (await admin.get(`/api/admin/backups/${b.name}`)).rawPayload;
    const up = await admin.request('POST', '/api/admin/backups/upload', bytes, {
      'content-type': 'application/octet-stream',
    });
    expect(up.statusCode).toBe(201);
    expect(up.json().kind).toBe('upload');

    const junk = await admin.request(
      'POST',
      '/api/admin/backups/upload',
      Buffer.from('kein sqlite'),
      {
        'content-type': 'application/octet-stream',
      },
    );
    expect(junk.statusCode).toBe(400);
    expect(junk.json().code).toBe('backup_invalid');
  });

  it('merkt eine Wiederherstellung vor und startet neu', async () => {
    let restarted = 0;
    await t.close();
    t = await createTestApp({}, {}, { restart: () => restarted++ });
    const admin = await setupAdmin(t.app);
    const b = (await admin.post('/api/admin/backups')).json();
    const r = await admin.post(`/api/admin/backups/${b.name}/restore`);
    expect(r.json().restorePending).toBe(true);
    expect(existsSync(join(t.ctx.config.dataDir, 'restore-pending.db'))).toBe(true);
    expect((await admin.delete('/api/admin/restore')).json().restorePending).toBe(false);
    await admin.post(`/api/admin/backups/${b.name}/restore`);
    expect((await admin.post('/api/admin/restart')).statusCode).toBe(200);
    expect(restarted).toBe(1);
  });
});

describe('Backup-Dienst mit Datei-Datenbank', () => {
  function fileSetup(keep = 2) {
    const dataDir = mkdtempSync(join(tmpdir(), 'ga-planer-bk-'));
    const { config } = loadConfig({
      NODE_ENV: 'test',
      DATA_DIR: dataDir,
      APP_SECRET: 'test-secret-test-secret-test-secret-1234',
      BACKUP_KEEP: String(keep),
    });
    const handle = openDatabase(config.databaseFile);
    runMigrations(handle.db, MIGRATIONS_DIR);
    return { config, ...handle };
  }

  it('automatische Backups: einmal täglich, ältere werden entfernt', async () => {
    const { config, db, close } = fileSetup(2);
    const svc = createBackupService(config, db);
    const day = 24 * 60 * 60 * 1000;
    expect(await svc.autoBackupIfDue()).not.toBeNull();
    // Gleich danach nicht noch einmal
    expect(await svc.autoBackupIfDue()).toBeNull();
    expect(await svc.autoBackupIfDue(Date.now() + day)).not.toBeNull();
    expect(await svc.autoBackupIfDue(Date.now() + 2 * day)).not.toBeNull();
    expect(svc.list().filter((b) => b.kind === 'auto')).toHaveLength(2);
    close();
  });

  it('wendet eine vorgemerkte Wiederherstellung beim Start an', async () => {
    const { config, db, close } = fileSetup();
    const svc = createBackupService(config, db);
    db.$client.prepare("insert into settings (key, value) values ('marker', '\"alt\"')").run();
    const b = await svc.create('manual');
    svc.stageRestore(b.name);
    svc.cancelRestore();
    // Backups sind eigenständige Dateien ohne -wal/-shm
    expect(existsSync(join(config.backupDir, b.name + '-wal'))).toBe(false);
    expect(existsSync(join(config.backupDir, b.name + '-shm'))).toBe(false);
    db.$client.prepare("update settings set value = '\"neu\"' where key = 'marker'").run();
    svc.stageRestore(b.name);
    close();

    const previous = applyPendingRestore(config);
    expect(previous).toMatch(/-pre-restore\.db$/);
    expect(existsSync(join(config.dataDir, 'restore-pending.db'))).toBe(false);
    const check = new Database(config.databaseFile, { readonly: true });
    expect(check.prepare("select value from settings where key = 'marker'").get()).toEqual({
      value: '"alt"',
    });
    check.close();
    const old = new Database(previous!, { readonly: true });
    expect(old.prepare("select value from settings where key = 'marker'").get()).toEqual({
      value: '"neu"',
    });
    old.close();
  });

  it('lehnt Backups aus neueren Versionen ab', async () => {
    const { config, db, close } = fileSetup();
    const svc = createBackupService(config, db);
    db.$client
      .prepare("insert into __drizzle_migrations (hash, created_at) values ('zukunft', 1)")
      .run();
    const b = await svc.create('manual');
    expect(() => svc.stageRestore(b.name)).toThrow(/backup_newer_version/);
    close();
  });
});
