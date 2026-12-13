import type { ApiError, MeResponse } from '@ga-planer/shared';
import { has, t } from './i18n';

let csrfToken = '';

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export class ApiFailure extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }

  /** Deutsche Fehlermeldung für das UI. */
  get userMessage(): string {
    if (this.code === 'validation_error' && Array.isArray(this.details)) {
      const first = (this.details as { message?: string }[]).find(
        (d) => d.message && has(`errors.${d.message}`),
      );
      if (first?.message) return t(`errors.${first.message}`);
    }
    // Werte aus den Details für Platzhalter, z. B. {max} oder {name}
    const d = this.details;
    const params = (
      d && typeof d === 'object' && !Array.isArray(d)
        ? Object.fromEntries(
            Object.entries(d as Record<string, unknown>).filter(
              ([, v]) => typeof v === 'string' || typeof v === 'number',
            ),
          )
        : {}
    ) as Record<string, string | number>;
    // Variante mit Details, z. B. errors.passkey_origin_mismatch_detail mit {actual} und {expected}
    if (Object.keys(params).length >= 2 && has(`errors.${this.code}_detail`)) {
      return t(`errors.${this.code}_detail`, params);
    }
    return has(`errors.${this.code}`) ? t(`errors.${this.code}`, params) : t('errors.generic');
  }
}

async function refreshCsrf(): Promise<void> {
  const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
  const data = (await res.json()) as MeResponse;
  csrfToken = data.csrfToken;
}

export async function api<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  retry = true,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(method !== 'GET' ? { 'x-csrf-token': csrfToken } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiFailure(0, 'network', t('errors.network'));
  }

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  let err: ApiError = { error: res.statusText, code: 'generic' };
  try {
    err = (await res.json()) as ApiError;
  } catch {
    /* keine JSON-Antwort */
  }
  if (err.code === 'csrf_invalid' && retry) {
    await refreshCsrf();
    return api<T>(method, path, body, false);
  }
  throw new ApiFailure(res.status, err.code, err.error, err.details);
}

/** Anfrage, die auch beim Schließen der Seite noch abgeschickt wird (Antwort egal) */
export function apiFireAndForget(method: 'POST' | 'DELETE', path: string): void {
  try {
    void fetch(path, {
      method,
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'x-csrf-token': csrfToken },
    }).catch(() => {});
  } catch {
    /* egal */
  }
}

export const apiGet = <T>(path: string) => api<T>('GET', path);
export const apiPost = <T>(path: string, body?: unknown) => api<T>('POST', path, body ?? {});
export const apiPatch = <T>(path: string, body?: unknown) => api<T>('PATCH', path, body ?? {});
export const apiPut = <T>(path: string, body?: unknown) => api<T>('PUT', path, body ?? {});
export const apiDelete = <T>(path: string) => api<T>('DELETE', path);

export function errorMessage(e: unknown): string {
  return e instanceof ApiFailure ? e.userMessage : t('errors.generic');
}

/** Datei als Rohdaten hochladen (application/octet-stream) */
export async function apiUpload<T>(path: string, data: Blob, retry = true): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/octet-stream',
        'x-csrf-token': csrfToken,
      },
      body: data,
    });
  } catch {
    throw new ApiFailure(0, 'network', t('errors.network'));
  }
  if (res.ok) return (await res.json()) as T;
  let err: ApiError = { error: res.statusText, code: 'generic' };
  try {
    err = (await res.json()) as ApiError;
  } catch {
    /* keine JSON-Antwort */
  }
  if (err.code === 'csrf_invalid' && retry) {
    await refreshCsrf();
    return apiUpload<T>(path, data, false);
  }
  throw new ApiFailure(res.status, err.code, err.error, err.details);
}

/** Datei hochladen und eine Datei zurückbekommen (z. B. Export mit Produktdateien) */
export async function apiUploadDownload(
  path: string,
  data: Blob,
  retry = true,
): Promise<{ blob: Blob; headers: Headers }> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/zip', 'x-csrf-token': csrfToken },
      body: data,
    });
  } catch {
    throw new ApiFailure(0, 'network', t('errors.network'));
  }
  if (res.ok) return { blob: await res.blob(), headers: res.headers };
  let err: ApiError = { error: res.statusText, code: 'generic' };
  try {
    err = (await res.json()) as ApiError;
  } catch {
    /* keine JSON-Antwort */
  }
  if (err.code === 'csrf_invalid' && retry) {
    await refreshCsrf();
    return apiUploadDownload(path, data, false);
  }
  throw new ApiFailure(res.status, err.code, err.error, err.details);
}
