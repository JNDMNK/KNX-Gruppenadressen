import type { AppConfig } from './config.js';
import type { Db } from './db/index.js';
import { createPasswordHasher, type PasswordHasher } from './auth/password.js';
import { createSessionStore, type SessionStore } from './auth/session.js';
import { createAudit, type Audit } from './services/audit.js';
import { SecretBox } from './lib/crypto.js';
import { createSmtpMailer, type Mailer } from './services/mail.js';
import { createSettings, type Settings } from './services/settings.js';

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
  startedAt: number;
}

export function createContext(
  config: AppConfig,
  db: Db,
  overrides: Partial<Pick<AppContext, 'mailer'>> = {},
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
    startedAt: Date.now(),
  };
}
