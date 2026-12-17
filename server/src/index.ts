import { loadConfig } from './config.js';
import { createContext } from './context.js';
import { openDatabase, runMigrations } from './db/index.js';
import { buildApp } from './app.js';
import { APP_VERSION } from './lib/version.js';
import { MIGRATIONS_DIR } from './lib/paths.js';
import { applyPendingRestore } from './services/backup.js';
import { backfillProjectStats } from './services/projects.js';
import { ensurePersonalCompanies, runLicenseReminders } from './services/license.js';

async function main() {
  const { config, secretWarning } = loadConfig();
  const restoredFrom = applyPendingRestore(config);
  const { db, close } = openDatabase(config.databaseFile);
  runMigrations(db, MIGRATIONS_DIR);
  const backfilled = backfillProjectStats(db);

  const ctx = createContext(config, db);
  const app = await buildApp(ctx, {
    logger: {
      level: config.logLevel,
      redact: [
        'req.headers.cookie',
        'req.headers.authorization',
        'req.headers["x-csrf-token"]',
        'res.headers["set-cookie"]',
      ],
      ...(config.isProduction ? {} : { transport: { target: 'pino-pretty' } }),
    },
  });

  if (secretWarning?.generated) {
    app.log.warn(
      { file: secretWarning.file },
      'APP_SECRET ist nicht gesetzt – es wurde ein zufälliges Secret erzeugt und gespeichert. Bitte sichern oder APP_SECRET setzen.',
    );
  } else if (secretWarning) {
    app.log.info({ file: secretWarning.file }, 'APP_SECRET aus Datei geladen');
  }

  if (restoredFrom) {
    app.log.warn(
      { previous: restoredFrom },
      'Backup wiederhergestellt; bisherige Datenbank gesichert',
    );
  }
  if (backfilled > 0) app.log.info({ projects: backfilled }, 'Projekt-Kennzahlen nachberechnet');

  const personal = ensurePersonalCompanies(ctx);
  if (personal > 0) app.log.info({ users: personal }, 'Eigene Firmen für Einzelnutzer angelegt');
  const runReminders = () =>
    runLicenseReminders(ctx, (err) => app.log.warn({ err }, 'Lizenz-Erinnerung fehlgeschlagen'))
      .then((n) => n > 0 && app.log.info({ mails: n }, 'Lizenz-Erinnerungen verschickt'))
      .catch((err) => app.log.error({ err }, 'Lizenz-Erinnerungen fehlgeschlagen'));

  const runBackup = () =>
    ctx.backups
      .autoBackupIfDue()
      .then((b) => b && app.log.info({ backup: b.name }, 'Automatisches Backup erstellt'))
      .catch((err) => app.log.error({ err }, 'Automatisches Backup fehlgeschlagen'));
  const firstBackup = setTimeout(() => {
    void runBackup();
    void runReminders();
  }, 60 * 1000);
  firstBackup.unref();

  const maintenance = setInterval(
    () => {
      const purged = ctx.sessions.purgeExpired();
      if (purged > 0) app.log.debug({ purged }, 'Abgelaufene Sessions entfernt');
      void runBackup();
      void runReminders();
    },
    60 * 60 * 1000,
  );
  maintenance.unref();

  const shutdown = async (signal: string) => {
    app.log.info({ signal }, 'Fahre herunter …');
    clearInterval(maintenance);
    clearTimeout(firstBackup);
    await app.close();
    close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    {
      version: APP_VERSION,
      node: process.version,
      publicUrl: config.publicUrl,
      trustProxy: config.trustProxy,
    },
    'GA-Planer gestartet',
  );
}

main().catch((err) => {
  console.error(
    JSON.stringify({ level: 'fatal', msg: 'Start fehlgeschlagen', err: String(err?.stack ?? err) }),
  );
  process.exit(1);
});
