import type { CompanyRole, InvitationStatus, SystemRole } from '@ga-planer/shared';
import { t } from './i18n';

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
