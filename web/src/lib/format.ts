import type { CompanyRole, InvitationStatus, SystemRole, UserView } from '@ga-planer/shared';
import { has, t } from './i18n';

const dtf = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
const df = new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium' });

export const formatDateTime = (ms: number | null | undefined) => (ms ? dtf.format(ms) : '–');
export const formatDate = (ms: number | null | undefined) => (ms ? df.format(ms) : '–');

export function roleLabel(role: SystemRole, companyRole: CompanyRole | null): string {
  if (role === 'superadmin') return t('roles.superadmin');
  if (companyRole === 'admin') return t('roles.companyAdmin');
  if (companyRole === 'member') return t('roles.member');
  return t('roles.user');
}

export function invitationStatusClass(s: InvitationStatus): string {
  return { open: 'badge-green', expired: 'badge-warn', accepted: '', revoked: 'badge-red' }[s];
}

/** Kurzbeschreibung der eingerichteten Zwei-Faktor-Methoden */
export function mfaLabel(u: Pick<UserView, 'totpEnabled' | 'passkeyCount'>): string {
  const parts: string[] = [];
  if (u.totpEnabled) parts.push(t('security.mfaTotp'));
  if (u.passkeyCount > 0) parts.push(t('security.mfaPasskeys', { count: u.passkeyCount }));
  return parts.length ? parts.join(', ') : t('security.mfaNone');
}

/** Lesbare Bezeichnung einer Audit-Aktion (unbekannte Aktionen unverändert) */
export function auditLabel(action: string): string {
  const key = `audit.${action.replace(/\./g, '_')}`;
  return has(key) ? t(key) : action;
}

/** Dateigröße lesbar (KB/MB) */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024)
    return `${(n / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} KB`;
  return `${(n / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;
}

const money = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
/** Betrag in Euro, z. B. „1.234,50 €“; leer → „–“ */
export const formatMoney = (v: number | null | undefined) =>
  v === null || v === undefined ? '–' : money.format(v);
