import { SUPPORT_IMAGE_MAX_BYTES, type SupportImageInput } from '@ga-planer/shared';
import { ApiFailure, apiGet, errorMessage } from './api';
import { has, t } from './i18n';
import { session } from './session.svelte';

/** Ungelesene Antworten (Nutzer) bzw. wartende Anfragen (Admin) für das Abzeichen */
class SupportBadge {
  unread = $state(0);
  pending = $state(0);
  private last = 0;

  async refresh(force = false): Promise<void> {
    if (!session.user) return;
    if (!force && Date.now() - this.last < 60_000) return;
    this.last = Date.now();
    try {
      this.unread = (await apiGet<{ unread: number }>('/api/support/unread')).unread;
      this.pending =
        session.user.role === 'superadmin'
          ? (await apiGet<{ pending: number }>('/api/admin/support/pending')).pending
          : 0;
    } catch {
      // Abzeichen ist nur ein Hinweis
    }
  }
}

export const supportBadge = new SupportBadge();

/**
 * Screenshot im Browser verkleinern (max. 1600 px, JPEG), damit er unter 1,5 MB bleibt.
 * Liefert base64 ohne data:-Präfix.
 */
export async function prepareImage(file: File): Promise<SupportImageInput> {
  if (!/^image\//.test(file.type)) throw new Error('support_image_invalid');
  const bitmap = await createImageBitmap(file);
  let max = 1600;
  for (let i = 0; i < 4; i++) {
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.82);
    const data = url.slice(url.indexOf(',') + 1);
    if ((data.length * 3) / 4 <= SUPPORT_IMAGE_MAX_BYTES) {
      bitmap.close();
      return { type: 'image/jpeg', data };
    }
    max = Math.round(max * 0.7);
  }
  bitmap.close();
  throw new Error('support_image_invalid');
}

/** Fehlermeldung auch für lokale Fehler (z. B. Bild, Push-Berechtigung) */
export function localErrorMessage(e: unknown): string {
  if (!(e instanceof ApiFailure) && e instanceof Error && has(`errors.${e.message}`)) {
    return t(`errors.${e.message}`);
  }
  return errorMessage(e);
}

export function statusClass(status: string): string {
  return status === 'open' ? 'badge-red' : status === 'in_progress' ? 'badge-warn' : 'badge-green';
}
