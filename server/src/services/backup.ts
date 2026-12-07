import Database from 'better-sqlite3';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { BackupKind, BackupView } from '@ga-planer/shared';
import type { AppConfig } from '../config.js';
import type { Db } from '../db/index.js';
import { badRequest, notFound } from '../lib/errors.js';
import { MIGRATIONS_DIR } from '../lib/paths.js';

/** Dateiname: ga-planer-2026-12-07_03-00-00-auto.db */
const NAME_RE =
  /^ga-planer-(\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2})-(auto|manual|pre-restore|upload)\.db$/;
export const RESTORE_PENDING = 'restore-pending.db';

function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

/** Anzahl der Migrationen, die diese Version kennt */
function knownMigrations(): number {
  const journal = JSON.parse(readFileSync(join(MIGRATIONS_DIR, 'meta', '_journal.json'), 'utf8'));
  return (journal.entries as unknown[]).length;
}

/**
 * Prüft eine Datenbankdatei: lesbar, unbeschädigt, vom GA-Planer und nicht aus einer
 * neueren Version. Wirft badRequest mit Fehlercode.
 */
export function validateBackupFile(file: string): { migrations: number; users: number } {
  let db: Database.Database | null = null;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
    const check = db.pragma('quick_check', { simple: true });
    if (check !== 'ok') throw badRequest('backup_corrupt');
    const tables = new Set(
      (
        db.prepare("select name from sqlite_master where type='table'").all() as { name: string }[]
      ).map((r) => r.name),
    );
    if (!tables.has('users') || !tables.has('__drizzle_migrations') || !tables.has('projects'))
      throw badRequest('backup_invalid');
    const migrations = (
      db.prepare('select count(*) as n from __drizzle_migrations').get() as {
        n: number;
      }
    ).n;
    if (migrations > knownMigrations()) throw badRequest('backup_newer_version');
    const users = (db.prepare('select count(*) as n from users').get() as { n: number }).n;
    return { migrations, users };
  } catch (err) {
    if (err instanceof Error && 'statusCode' in err) throw err;
    throw badRequest('backup_invalid');
  } finally {
    db?.close();
  }
}

/** Backup-Datei in den Rollback-Journal-Modus setzen, damit beim Lesen keine -wal/-shm-Dateien entstehen */
function toStandaloneFile(file: string): void {
  const db = new Database(file);
  try {
    db.pragma('journal_mode = DELETE');
  } finally {
    db.close();
  }
  for (const ext of ['-wal', '-shm']) {
    if (existsSync(file + ext)) unlinkSync(file + ext);
  }
}

/**
 * Wendet eine vorgemerkte Wiederherstellung an – vor dem Öffnen der Datenbank beim Start.
 * Die bisherige Datenbank wird als „pre-restore“-Backup aufgehoben.
 */
export function applyPendingRestore(config: AppConfig): string | null {
  const pending = join(config.dataDir, RESTORE_PENDING);
  if (!existsSync(pending) || config.databaseFile === ':memory:') return null;
  mkdirSync(config.backupDir, { recursive: true });
  const keep = join(config.backupDir, `ga-planer-${stamp()}-pre-restore.db`);
  if (existsSync(config.databaseFile)) {
    // Inhalt der WAL-Datei sicher in die Hauptdatei übernehmen, dann wegsichern
    const old = new Database(config.databaseFile);
    old.pragma('wal_checkpoint(TRUNCATE)');
    old.close();
    renameSync(config.databaseFile, keep);
  }
  for (const ext of ['-wal', '-shm']) {
    if (existsSync(config.databaseFile + ext)) unlinkSync(config.databaseFile + ext);
  }
  renameSync(pending, config.databaseFile);
  return keep;
}

export function createBackupService(config: AppConfig, db: Db) {
  const dir = config.backupDir;
  const ensureDir = () => mkdirSync(dir, { recursive: true });

  function fileFor(name: string): string {
    if (!NAME_RE.test(name)) throw notFound();
    const file = join(dir, name);
    if (!existsSync(file)) throw notFound();
    return file;
  }

  function list(): BackupView[] {
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .flatMap((name) => {
        const m = NAME_RE.exec(name);
        if (!m) return [];
        const st = statSync(join(dir, name));
        return [{ name, kind: m[2] as BackupKind, size: st.size, createdAt: st.mtimeMs }];
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  async function create(kind: Exclude<BackupKind, 'upload'>): Promise<BackupView> {
    ensureDir();
    let name = `ga-planer-${stamp()}-${kind}.db`;
    // Zwei Backups in derselben Sekunde: Zeitstempel weiterzählen
    for (let i = 1; existsSync(join(dir, name)); i++) {
      name = `ga-planer-${stamp(new Date(Date.now() + i * 1000))}-${kind}.db`;
    }
    // Online-Backup-API von SQLite: konsistent auch während des Betriebs (WAL)
    await db.$client.backup(join(dir, name));
    toStandaloneFile(join(dir, name));
    return list().find((b) => b.name === name)!;
  }

  /** Behält nur die neuesten automatischen Backups */
  function prune(): string[] {
    const autos = list().filter((b) => b.kind === 'auto');
    const remove = autos.slice(config.backupKeep);
    for (const b of remove) unlinkSync(join(dir, b.name));
    return remove.map((b) => b.name);
  }

  return {
    dir,
    list,
    create,
    prune,
    fileFor,

    /** Tägliches automatisches Backup, falls das letzte älter als ~23 h ist */
    async autoBackupIfDue(nowMs = Date.now()): Promise<BackupView | null> {
      if (config.backupKeep <= 0 || config.databaseFile === ':memory:') return null;
      const last = list().find((b) => b.kind === 'auto');
      if (last && nowMs - last.createdAt < 23 * 60 * 60 * 1000) return null;
      const b = await create('auto');
      prune();
      return b;
    },

    remove(name: string): void {
      const file = fileFor(name);
      for (const f of [file, file + '-wal', file + '-shm']) if (existsSync(f)) unlinkSync(f);
    },

    /** Speichert eine hochgeladene Datei als Backup (nach Prüfung). */
    saveUpload(buf: Buffer): BackupView {
      ensureDir();
      const name = `ga-planer-${stamp()}-upload.db`;
      const tmp = join(dir, `.upload-${process.pid}-${Date.now()}.tmp`);
      writeFileSync(tmp, buf);
      try {
        validateBackupFile(tmp);
        toStandaloneFile(tmp);
      } catch (err) {
        for (const f of [tmp, tmp + '-wal', tmp + '-shm']) if (existsSync(f)) unlinkSync(f);
        throw err;
      }
      renameSync(tmp, join(dir, name));
      return list().find((b) => b.name === name)!;
    },

    /** Merkt ein Backup zur Wiederherstellung beim nächsten Start vor. */
    stageRestore(name: string): void {
      const file = fileFor(name);
      validateBackupFile(file);
      copyFileSync(file, join(config.dataDir, RESTORE_PENDING));
    },

    pendingRestore(): boolean {
      return existsSync(join(config.dataDir, RESTORE_PENDING));
    },

    cancelRestore(): void {
      const f = join(config.dataDir, RESTORE_PENDING);
      if (existsSync(f)) unlinkSync(f);
    },
  };
}

export type BackupService = ReturnType<typeof createBackupService>;
