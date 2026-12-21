import { formatBytes } from './format';
import { has, t } from './i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Schlüssel mit internen IDs: für Menschen ohne Aussage */
const HIDDEN = new Set(['request', 'from', 'functionId', 'id', 'userId', 'companyId', 'projectId']);

const date = (ms: number) =>
  new Date(ms).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });

function value(key: string, v: unknown): string | null {
  if (v === null || v === undefined || v === '') {
    return key === 'until' ? t('auditDetail.unlimited') : null;
  }
  if (typeof v === 'string' && UUID.test(v)) return null;
  if (typeof v === 'boolean') return v ? t('common.yes') : t('common.no');
  if (Array.isArray(v)) {
    if (!v.length) return key === 'modules' ? t('auditDetail.none') : null;
    return v
      .map((x) => value(key, x) ?? '')
      .filter(Boolean)
      .join(', ');
  }
  if (typeof v === 'object') return JSON.stringify(v);
  const s = String(v);
  if ((key === 'until' || key.endsWith('At')) && typeof v === 'number') return date(v);
  if (key === 'size' && typeof v === 'number') return formatBytes(v);
  const lookups: Record<string, string> = {
    plan: `license.plan_${s}`,
    modules: `license.moduleShort_${s}`,
    role: `roles.${s}`,
    companyRole: s === 'admin' ? 'roles.companyAdmin' : `roles.${s}`,
    scope: `auditDetail.scope_${s}`,
    method: `auditDetail.method_${s}`,
    sharing: `auditDetail.sharing_${s}`,
    content: `auditDetail.content_${s}`,
    source: `auditDetail.source_${s}`,
  };
  const k = lookups[key];
  return k && has(k) ? t(k) : s;
}

/** Details eines Protokolleintrags lesbar, z. B. „Lizenz: Firma · Plätze: 5 · gültig bis: 31.12.2027“ */
export function auditDetails(d: unknown): string {
  if (!d || typeof d !== 'object') return '';
  const parts: string[] = [];
  for (const [key, raw] of Object.entries(d as Record<string, unknown>)) {
    if (HIDDEN.has(key)) continue;
    const v = value(key, raw);
    if (v === null) continue;
    const label = has(`auditDetail.${key}`) ? t(`auditDetail.${key}`) : key;
    parts.push(`${label}: ${v}`);
  }
  return parts.join(' · ');
}
