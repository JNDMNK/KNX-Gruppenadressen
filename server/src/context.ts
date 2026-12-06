import type { AppConfig } from './config.js';
import type { Db } from './db/index.js';
import { createPasswordHasher, type PasswordHasher } from './auth/password.js';
import { createSessionStore, type SessionStore } from './auth/session.js';
import { createAudit, type Audit } from './services/audit.js';
import { SecretBox } from './lib/crypto.js';

/** Gemeinsame Abhängigkeiten aller Routen. */
export interface AppContext {
  config: AppConfig;
  db: Db;
  hasher: PasswordHasher;
  sessions: SessionStore;
  audit: Audit;
  secretBox: SecretBox;
  startedAt: number;
}

export function createContext(config: AppConfig, db: Db): AppContext {
  return {
    config,
    db,
    hasher: createPasswordHasher(config.argon2),
    sessions: createSessionStore(db, config.sessionTtlMs),
    audit: createAudit(db),
    secretBox: new SecretBox(config.appSecret),
    startedAt: Date.now(),
  };
}
