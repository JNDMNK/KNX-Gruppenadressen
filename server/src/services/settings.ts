import { eq } from 'drizzle-orm';
import type { LicenseSettings, SmtpSecurity } from '@ga-planer/shared';
import type { Db } from '../db/index.js';
import { settings } from '../db/schema.js';
import type { StoredVapid } from './push.js';

/** Gespeicherte SMTP-Konfiguration; das Passwort liegt nur verschlüsselt vor. */
export interface StoredSmtp {
  host: string;
  port: number;
  security: SmtpSecurity;
  username: string;
  passwordEnc: string | null;
  fromName: string;
  fromEmail: string;
}

export interface SettingsMap {
  smtp: StoredSmtp;
  license: LicenseSettings;
  /** Einmalige Umstellung: jeder Nutzer bekommt eine Firma (Bestand: unbegrenzt) */
  personalCompaniesDone: boolean;
  /** Schlüssel für Web-Push (wird beim ersten Abruf erzeugt) */
  vapid: StoredVapid;
}

export function createSettings(db: Db) {
  return {
    get<K extends keyof SettingsMap>(key: K): SettingsMap[K] | null {
      const row = db.select().from(settings).where(eq(settings.key, key)).get();
      return row ? (row.value as SettingsMap[K]) : null;
    },
    set<K extends keyof SettingsMap>(key: K, value: SettingsMap[K]): void {
      db.insert(settings)
        .values({ key, value, updatedAt: Date.now() })
        .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: Date.now() } })
        .run();
    },
    delete(key: keyof SettingsMap): void {
      db.delete(settings).where(eq(settings.key, key)).run();
    },
  };
}

export type Settings = ReturnType<typeof createSettings>;
