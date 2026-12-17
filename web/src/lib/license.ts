import { hasModule, type LicenseData, type LicenseModule } from '@ga-planer/shared';
import { formatDate } from './format';
import { t } from './i18n';
import { session } from './session.svelte';

/** Darf der angemeldete Nutzer das Modul nutzen? */
export const canUse = (m: LicenseModule): boolean => hasModule(session.user?.license, m);

export const planLabel = (plan: LicenseData['plan']) => t(`license.plan_${plan}`);

export const untilLabel = (until: number | null) =>
  until === null ? t('license.unlimited') : formatDate(until);

/** "2026-12-31" ↔ ms (Ende des Tages, lokale Zeit) */
export const dateInput = (ms: number | null) => {
  if (ms === null) return '';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};
export const fromDateInput = (v: string): number | null => {
  if (!v) return null;
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 23, 59, 59).getTime();
};
