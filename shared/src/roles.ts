/** Globale Rolle eines Kontos. */
export const SYSTEM_ROLES = ['superadmin', 'user'] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/** Rolle innerhalb einer Firma (nur relevant, wenn companyId gesetzt ist). */
export const COMPANY_ROLES = ['admin', 'member'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];
