import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';

const boolish = z
  .string()
  .optional()
  .transform((v) => ['1', 'true', 'yes', 'on'].includes((v ?? '').toLowerCase()));

const envSchema = z.object({
  PUBLIC_URL: z.string().url().default('http://localhost:8085'),
  APP_SECRET: z.string().optional(),
  TRUST_PROXY: boolish,
  PORT: z.coerce.number().int().min(1).max(65535).default(8085),
  HOST: z.string().default('0.0.0.0'),
  DATA_DIR: z.string().default('/data'),
  DATABASE_URL: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  NODE_ENV: z.string().default('production'),
  /** Anzahl automatischer Backups, die aufbewahrt werden (0 = keine automatischen Backups) */
  BACKUP_KEEP: z.coerce.number().int().min(0).max(365).default(14),
});

export interface AppConfig {
  publicUrl: string;
  /** Origin für WebAuthn und Links, z. B. https://ga.example.de */
  origin: string;
  /** WebAuthn Relying-Party-ID (Hostname von PUBLIC_URL) */
  rpId: string;
  appSecret: string;
  trustProxy: boolean;
  port: number;
  host: string;
  dataDir: string;
  databaseFile: string;
  logLevel: string;
  isProduction: boolean;
  /** argon2-Parameter; in Tests reduziert. */
  argon2: { memoryCost: number; timeCost: number; parallelism: number };
  /** Login-Sperre: Fehlversuche bis zur Sperre und Sperrdauer in ms */
  lockout: { maxAttempts: number; durationMs: number };
  sessionTtlMs: number;
  /** Verzeichnis für Datenbank-Backups */
  backupDir: string;
  /** Aufbewahrte automatische Backups (0 = aus) */
  backupKeep: number;
}

export interface SecretWarning {
  generated: boolean;
  file: string;
}

/** Liest APP_SECRET aus der Umgebung oder /data/app_secret; erzeugt es notfalls. */
export function resolveAppSecret(
  envSecret: string | undefined,
  dataDir: string,
): { secret: string; warning: SecretWarning | null } {
  if (envSecret && envSecret.length > 0) {
    if (envSecret.length < 32) {
      throw new Error('APP_SECRET muss mindestens 32 Zeichen lang sein.');
    }
    return { secret: envSecret, warning: null };
  }
  const file = join(dataDir, 'app_secret');
  if (existsSync(file)) {
    const secret = readFileSync(file, 'utf8').trim();
    if (secret.length >= 32) return { secret, warning: { generated: false, file } };
  }
  mkdirSync(dataDir, { recursive: true });
  const secret = randomBytes(48).toString('base64url');
  writeFileSync(file, secret + '\n', { mode: 0o600 });
  return { secret, warning: { generated: true, file } };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): {
  config: AppConfig;
  secretWarning: SecretWarning | null;
} {
  const parsed = envSchema.parse(env);
  if (parsed.DATABASE_URL && !parsed.DATABASE_URL.startsWith('sqlite:')) {
    throw new Error(
      'DATABASE_URL: Aktuell wird nur SQLite unterstützt (Datei unter DATA_DIR). PostgreSQL ist vorbereitet, aber noch nicht aktiviert.',
    );
  }
  const dataDir = resolve(parsed.DATA_DIR);
  const url = new URL(parsed.PUBLIC_URL);
  const { secret, warning } = resolveAppSecret(parsed.APP_SECRET, dataDir);
  const databaseFile = parsed.DATABASE_URL
    ? resolve(parsed.DATABASE_URL.replace(/^sqlite:(\/\/)?/, ''))
    : join(dataDir, 'ga-planer.db');

  return {
    config: {
      publicUrl: parsed.PUBLIC_URL.replace(/\/+$/, ''),
      origin: url.origin,
      rpId: url.hostname,
      appSecret: secret,
      trustProxy: parsed.TRUST_PROXY,
      port: parsed.PORT,
      host: parsed.HOST,
      dataDir,
      databaseFile,
      logLevel: parsed.LOG_LEVEL,
      isProduction: parsed.NODE_ENV === 'production',
      argon2: { memoryCost: 19456, timeCost: 2, parallelism: 1 },
      lockout: { maxAttempts: 5, durationMs: 15 * 60 * 1000 },
      sessionTtlMs: 14 * 24 * 60 * 60 * 1000,
      backupDir: join(dataDir, 'backups'),
      backupKeep: parsed.BACKUP_KEEP,
    },
    secretWarning: warning,
  };
}
