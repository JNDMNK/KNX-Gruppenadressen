import { and, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import {
  ALL_MODULES,
  DAY_MS,
  DEFAULT_LICENSE_SETTINGS,
  LICENSE_WARN_DAYS,
  licenseInfo,
  normalizeModules,
  PLAN_SEATS,
  type LicenseData,
  type LicenseInfo,
  type LicenseModule,
  type LicenseRequestView,
  type LicenseSettings,
} from '@ga-planer/shared';
import type { AppContext } from '../context.js';
import type { Db } from '../db/index.js';
import {
  companies,
  deviceCatalog,
  guidelines,
  invitations,
  users,
  type Company,
  type LicenseRequestRow,
} from '../db/schema.js';
import { AppError, conflict, forbidden } from '../lib/errors.js';
import type { Settings } from './settings.js';
import { adminNoticeMail, licenseReminderMail } from './mail-templates.js';
import type { MailMessage } from './mail.js';
import { pushToAdmins } from './push.js';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export function licenseSettings(settings: Settings): LicenseSettings {
  return { ...DEFAULT_LICENSE_SETTINGS, ...(settings.get('license') ?? {}) };
}

export function companyLicense(
  c: Pick<Company, 'licensePlan' | 'licenseSeats' | 'licenseUntil' | 'licenseModules'>,
): LicenseData {
  return {
    plan: c.licensePlan,
    seats: c.licenseSeats,
    until: c.licenseUntil,
    modules: normalizeModules(c.licenseModules),
  };
}

/** Lizenz für Nutzer ohne Firma (sollte nach der Umstellung nicht mehr vorkommen): gesperrt */
const NO_LICENSE: LicenseData = { plan: 'trial', seats: 1, until: 0, modules: [] };

export function userLicense(
  role: 'superadmin' | 'user',
  company: Company | null | undefined,
  now = Date.now(),
): LicenseInfo {
  return licenseInfo(company ? companyLicense(company) : NO_LICENSE, now, role === 'superadmin');
}

/**
 * Legt für einen Nutzer ohne Firma eine eigene an und macht ihn zum Firmen-Admin.
 * Neue Konten bekommen die Testversion, der Bestand bei der Umstellung „Solo“ unbegrenzt.
 */
export function createPersonalCompany(
  tx: Tx | Db,
  user: { id: string; name: string },
  plan: 'trial' | 'solo',
  trialDays: number,
  now = Date.now(),
): string {
  const id = randomUUID();
  tx.insert(companies)
    .values({
      id,
      name: user.name,
      licensePlan: plan,
      licenseSeats: PLAN_SEATS[plan],
      licenseUntil: plan === 'trial' ? now + trialDays * DAY_MS : null,
      licenseModules: ALL_MODULES,
    })
    .run();
  tx.update(users)
    .set({ companyId: id, companyRole: 'admin', updatedAt: now })
    .where(eq(users.id, user.id))
    .run();
  return id;
}

/** Einmalig beim Start: jeder bestehende Nutzer ohne Firma bekommt eine eigene (unbegrenzt). */
export function ensurePersonalCompanies(ctx: Pick<AppContext, 'db' | 'settings'>): number {
  const { db, settings } = ctx;
  if (settings.get('personalCompaniesDone')) return 0;
  const lonely = db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(isNull(users.companyId))
    .all();
  db.transaction((tx) => {
    for (const u of lonely) createPersonalCompany(tx, u, 'solo', 0);
  });
  settings.set('personalCompaniesDone', true);
  return lonely.length;
}

/** Ist der Nutzer das einzige Mitglied seiner Firma (Einzelnutzer)? */
export function isSoleMember(db: Db | Tx, companyId: string, userId: string): boolean {
  const members = db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.companyId, companyId))
    .all();
  return members.length === 1 && members[0]!.id === userId;
}

/**
 * Entfernt eine Firma ohne Mitglieder und ohne eigene Daten (Richtlinien, Katalog), z. B. die
 * eigene Firma eines Einzelnutzers, der einer anderen Firma zugeordnet wurde.
 */
export function dropEmptyCompany(tx: Tx | Db, companyId: string): boolean {
  const used =
    tx.select({ id: users.id }).from(users).where(eq(users.companyId, companyId)).get() ??
    tx
      .select({ id: guidelines.id })
      .from(guidelines)
      .where(eq(guidelines.ownerCompanyId, companyId))
      .get() ??
    tx
      .select({ id: deviceCatalog.id })
      .from(deviceCatalog)
      .where(eq(deviceCatalog.ownerCompanyId, companyId))
      .get();
  if (used) return false;
  tx.delete(companies).where(eq(companies.id, companyId)).run();
  return true;
}

/** Belegte Plätze: aktive Mitglieder und offene Einladungen */
export function seatsUsed(db: Db | Tx, companyId: string, now = Date.now()): number {
  const members = db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.companyId, companyId), eq(users.disabled, false)))
    .all().length;
  const open = db
    .select({ id: invitations.id })
    .from(invitations)
    .where(
      and(
        eq(invitations.companyId, companyId),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
        gt(invitations.expiresAt, now),
      ),
    )
    .all().length;
  return members + open;
}

/** Wirft 409 license_seats, wenn kein Platz mehr frei ist */
export function assertSeatFree(db: Db | Tx, companyId: string, add = 1): void {
  const c = db.select().from(companies).where(eq(companies.id, companyId)).get();
  if (!c) return;
  if (seatsUsed(db, companyId) + add > c.licenseSeats) throw conflict('license_seats');
}

/** Modul der eigenen Lizenz nötig (Server-Admins sind ausgenommen) */
export function assertModule(license: LicenseInfo, module: LicenseModule): void {
  if (license.exempt) return;
  if (license.expired) throw new AppError(403, 'license_expired');
  if (!license.modules.includes(module)) throw forbidden('license_module');
}

export function toRequestView(db: Db, r: LicenseRequestRow): LicenseRequestView {
  const c = db.select().from(companies).where(eq(companies.id, r.companyId)).get();
  const u = r.userId
    ? db
        .select({ name: users.name, email: users.email })
        .from(users)
        .where(eq(users.id, r.userId))
        .get()
    : undefined;
  return {
    id: r.id,
    companyId: r.companyId,
    companyName: c?.name ?? '',
    userName: u?.name ?? '',
    userEmail: u?.email ?? '',
    plan: r.plan,
    seats: r.seats,
    modules: normalizeModules(r.modules),
    message: r.message,
    status: r.status,
    createdAt: r.createdAt,
    handledAt: r.handledAt,
    current: c ? companyLicense(c) : NO_LICENSE,
  };
}

/** E-Mail an alle aktiven Server-Admins (Fehler werden nur protokolliert). */
export async function notifyAdmins(
  ctx: AppContext,
  build: (to: string) => MailMessage,
  log: (err: unknown) => void,
): Promise<void> {
  if (!ctx.mailer.isConfigured()) return;
  const admins = ctx.db
    .select({ email: users.email })
    .from(users)
    .where(and(eq(users.role, 'superadmin'), eq(users.disabled, false)))
    .all();
  for (const a of admins) {
    try {
      await ctx.mailer.send(build(a.email));
    } catch (err) {
      log(err);
    }
  }
}

export function adminNotice(
  ctx: AppContext,
  subject: string,
  paragraphs: string[],
  path: string,
  linkLabel: string,
) {
  return (to: string) =>
    adminNoticeMail({
      to,
      subject,
      paragraphs,
      link: `${ctx.config.publicUrl}${path}`,
      linkLabel,
    });
}

/** Hinweis an alle Server-Admins: E-Mail und Push auf die abonnierten Geräte. */
export async function alertAdmins(
  ctx: AppContext,
  notice: { subject: string; paragraphs: string[]; path: string; linkLabel: string; tag: string },
  log: (err: unknown) => void,
): Promise<void> {
  await Promise.all([
    notifyAdmins(
      ctx,
      adminNotice(ctx, notice.subject, notice.paragraphs, notice.path, notice.linkLabel),
      log,
    ),
    pushToAdmins(
      ctx,
      {
        title: notice.subject,
        body: (notice.paragraphs[0] ?? '').slice(0, 180),
        url: notice.path,
        tag: notice.tag,
      },
      log,
    ),
  ]);
}

/**
 * Erinnert die Firmen-Admins 7 Tage und 1 Tag vor Ablauf. Je Ablaufdatum und Stufe nur einmal.
 */
export async function runLicenseReminders(
  ctx: AppContext,
  log: (err: unknown) => void,
  now = Date.now(),
): Promise<number> {
  if (!ctx.mailer.isConfigured()) return 0;
  const due = ctx.db
    .select()
    .from(companies)
    .where(and(isNotNull(companies.licenseUntil), gt(companies.licenseUntil, now)))
    .all();
  let sent = 0;
  for (const c of due) {
    const daysLeft = Math.ceil((c.licenseUntil! - now) / DAY_MS);
    const stage = daysLeft <= 1 ? 1 : daysLeft <= LICENSE_WARN_DAYS ? LICENSE_WARN_DAYS : 0;
    if (!stage) continue;
    const key = `${c.licenseUntil}:${stage}`;
    if (c.licenseReminder === key) continue;
    // Bei Stufe 1 auch dann nicht doppelt, wenn die 7-Tage-Mail ausgefallen ist
    ctx.db.update(companies).set({ licenseReminder: key }).where(eq(companies.id, c.id)).run();
    const admins = ctx.db
      .select({ email: users.email, name: users.name })
      .from(users)
      .where(
        and(eq(users.companyId, c.id), eq(users.companyRole, 'admin'), eq(users.disabled, false)),
      )
      .all();
    for (const a of admins) {
      try {
        await ctx.mailer.send(
          licenseReminderMail({
            to: a.email,
            name: a.name,
            companyName: c.name,
            trial: c.licensePlan === 'trial',
            until: c.licenseUntil!,
            daysLeft,
            link: `${ctx.config.publicUrl}/company`,
          }),
        );
        sent++;
      } catch (err) {
        log(err);
      }
    }
  }
  return sent;
}
