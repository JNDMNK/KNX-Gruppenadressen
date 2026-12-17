import { z } from 'zod';
import { emailSchema, displayNameSchema } from './schemas/auth.js';

/**
 * Lizenzen hängen immer an einer Firma. Jeder Nutzer gehört zu genau einer Firma; ein
 * Einzelnutzer hat eine eigene Firma mit einem Platz.
 */
export const LICENSE_PLANS = ['trial', 'solo', 'company', 'custom'] as const;
export type LicensePlan = (typeof LICENSE_PLANS)[number];

/** Zubuchbare Module; die Planung selbst ist immer enthalten. */
export const LICENSE_MODULES = ['csv', 'print', 'catalogs', 'ets'] as const;
export type LicenseModule = (typeof LICENSE_MODULES)[number];

export const DEFAULT_TRIAL_DAYS = 14;
export const MAX_SEATS = 1000;
/** Ab so vielen Resttagen wird auf den Ablauf hingewiesen */
export const LICENSE_WARN_DAYS = 7;
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Vorgabe der Plätze je Lizenzart */
export const PLAN_SEATS: Record<LicensePlan, number> = {
  trial: 5,
  solo: 1,
  company: 5,
  custom: 5,
};

export interface LicenseData {
  plan: LicensePlan;
  seats: number;
  /** Ablauf (ms), null = unbegrenzt */
  until: number | null;
  modules: LicenseModule[];
}

export interface LicenseInfo extends LicenseData {
  expired: boolean;
  /** Volle Resttage (aufgerundet), null = unbegrenzt */
  daysLeft: number | null;
  /** Ausgenommen von allen Prüfungen (Server-Admin) */
  exempt: boolean;
}

export const ALL_MODULES: LicenseModule[] = [...LICENSE_MODULES];

/** Gültige Modulliste: nur bekannte, ohne Doppelte, in fester Reihenfolge */
export function normalizeModules(list: readonly string[] | null | undefined): LicenseModule[] {
  const set = new Set(list ?? []);
  return LICENSE_MODULES.filter((m) => set.has(m));
}

export function licenseInfo(data: LicenseData, now = Date.now(), exempt = false): LicenseInfo {
  if (exempt) {
    return { ...data, modules: ALL_MODULES, expired: false, daysLeft: null, exempt: true };
  }
  const expired = data.until !== null && data.until <= now;
  const daysLeft = data.until === null ? null : Math.max(0, Math.ceil((data.until - now) / DAY_MS));
  return { ...data, modules: normalizeModules(data.modules), expired, daysLeft, exempt: false };
}

/** Darf das Modul genutzt werden? Abgelaufene Lizenzen erlauben nur noch Lesen. */
export function hasModule(info: LicenseInfo | null | undefined, module: LicenseModule): boolean {
  if (!info) return false;
  if (info.exempt) return true;
  return !info.expired && info.modules.includes(module);
}

const modulesSchema = z
  .array(z.enum(LICENSE_MODULES))
  .max(LICENSE_MODULES.length)
  .transform((m) => normalizeModules(m));

/** Server-Admin setzt die Lizenz einer Firma */
export const licenseUpdateSchema = z.object({
  plan: z.enum(LICENSE_PLANS),
  seats: z.number().int().min(1).max(MAX_SEATS),
  until: z.number().int().min(0).nullable(),
  modules: modulesSchema,
});
export type LicenseUpdateInput = z.input<typeof licenseUpdateSchema>;

export const licenseSettingsSchema = z.object({
  trialDays: z.number().int().min(1).max(365),
  /** Selbst-Registrierung für die Testversion */
  registrationOpen: z.boolean(),
});
export type LicenseSettings = z.output<typeof licenseSettingsSchema>;
export const DEFAULT_LICENSE_SETTINGS: LicenseSettings = {
  trialDays: DEFAULT_TRIAL_DAYS,
  registrationOpen: false,
};

/** Lizenzanfrage einer Firma */
export const licenseRequestSchema = z.object({
  plan: z.enum(['solo', 'company', 'custom']),
  seats: z.number().int().min(1).max(MAX_SEATS),
  modules: modulesSchema,
  message: z.string().trim().max(2000).default(''),
});
export type LicenseRequestInput = z.input<typeof licenseRequestSchema>;

export const LICENSE_REQUEST_STATUS = ['open', 'done', 'rejected'] as const;
export type LicenseRequestStatus = (typeof LICENSE_REQUEST_STATUS)[number];

export interface LicenseRequestView {
  id: string;
  companyId: string;
  companyName: string;
  userName: string;
  userEmail: string;
  plan: LicensePlan;
  seats: number;
  modules: LicenseModule[];
  message: string;
  status: LicenseRequestStatus;
  createdAt: number;
  handledAt: number | null;
  /** Aktuelle Lizenz der Firma zum Vergleich */
  current: LicenseData;
}

/** Freigabe einer Anfrage durch den Server-Admin */
export const licenseRequestApplySchema = z.object({
  until: z.number().int().min(0).nullable(),
});

/** Lizenzübersicht für den Firmen-Admin */
export interface CompanyLicenseOverview {
  license: LicenseInfo;
  /** Belegte Plätze: Mitglieder und offene Einladungen */
  used: number;
  requests: LicenseRequestView[];
}

/** Selbst-Registrierung für die Testversion */
export const registerSchema = z.object({
  email: emailSchema,
  name: displayNameSchema,
});
export type RegisterInput = z.input<typeof registerSchema>;
