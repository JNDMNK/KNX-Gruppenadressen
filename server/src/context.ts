import type { AppConfig } from './config.js';
import type { Db } from './db/index.js';
import { createPasswordHasher, type PasswordHasher } from './auth/password.js';
import { createSessionStore, type SessionStore } from './auth/session.js';
import { createAudit, type Audit } from './services/audit.js';
import { SecretBox } from './lib/crypto.js';
import { createSmtpMailer, type Mailer } from './services/mail.js';
import { createSettings, type Settings } from './services/settings.js';
import { createBackupService, type BackupService } from './services/backup.js';
import { createPresence, type Presence } from './services/presence.js';
import { webPushSender, type PushSender } from './services/push.js';

/** Gemeinsame Abhängigkeiten aller Routen. */
export interface AppContext {
  config: AppConfig;
  db: Db;
  hasher: PasswordHasher;
  sessions: SessionStore;
  audit: Audit;
  secretBox: SecretBox;
  settings: Settings;
  mailer: Mailer;
  /** Versand von Web-Push (in Tests ersetzt) */
  pushSender: PushSender;
  backups: BackupService;
  /** Wer hat welches Projekt gerade geöffnet (nur im Speicher) */
  presence: Presence;
  /** Beendet den Prozess für einen Neustart (Docker startet ihn neu) */
  restart: () => void;
  startedAt: number;
}

export function createContext(
  config: AppConfig,
  db: Db,
  overrides: Partial<Pick<AppContext, 'mailer' | 'restart' | 'pushSender'>> = {},
): AppContext {
  const secretBox = new SecretBox(config.appSecret);
  const settings = createSettings(db);
  return {
    config,
    db,
    hasher: createPasswordHasher(config.argon2),
    sessions: createSessionStore(db, config.sessionTtlMs),
    audit: createAudit(db),
    secretBox,
    settings,
    mailer: overrides.mailer ?? createSmtpMailer(settings, secretBox),
    pushSender: overrides.pushSender ?? webPushSender,
    backups: createBackupService(config, db),
    presence: createPresence(),
    restart:
      overrides.restart ??
      (() => {
        // SIGTERM an sich selbst: sauber herunterfahren, Docker startet neu
        setTimeout(() => process.kill(process.pid, 'SIGTERM'), 300);
      }),
    startedAt: Date.now(),
  };
}
