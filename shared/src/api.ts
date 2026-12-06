import type { CompanyRole, SystemRole } from './roles.js';

/** Fehlerantwort aller API-Routen. `code` wird im UI über i18n übersetzt. */
export interface ApiError {
  error: string;
  code: string;
  details?: unknown;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: SystemRole;
  companyId: string | null;
  companyName: string | null;
  companyRole: CompanyRole | null;
}

export interface MeResponse {
  user: SessionUser | null;
  csrfToken: string;
}

export interface StatusResponse {
  setupRequired: boolean;
  version: string;
}

export interface HealthResponse {
  status: 'ok';
  version: string;
  uptime: number;
}
