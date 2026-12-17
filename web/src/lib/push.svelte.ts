import { apiGet, apiPost } from './api';

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + '='.repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Web-Push auf diesem Gerät (Service Worker + Berechtigung) */
class PushState {
  supported = $state(false);
  /** iOS: Push nur, wenn die App zum Home-Bildschirm hinzugefügt wurde */
  needsInstall = $state(false);
  permission = $state<NotificationPermission>('default');
  subscribed = $state(false);
  busy = $state(false);

  async init(): Promise<void> {
    if (typeof window === 'undefined') return;
    const hasApi =
      'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone === true;
    this.needsInstall = ios && !standalone;
    this.supported = hasApi;
    if (!hasApi) return;
    this.permission = Notification.permission;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    this.subscribed = !!sub;
    // Abo dem aktuellen Konto zuordnen (z. B. nach Kontowechsel auf demselben Gerät)
    if (sub && this.permission === 'granted') {
      await apiPost('/api/push/subscribe', sub.toJSON()).catch(() => {});
    }
  }

  async enable(): Promise<void> {
    this.busy = true;
    try {
      const permission = await Notification.requestPermission();
      this.permission = permission;
      if (permission !== 'granted') throw new Error('push_denied');
      const reg = await navigator.serviceWorker.ready;
      const { publicKey } = await apiGet<{ publicKey: string }>('/api/push/key');
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        }));
      await apiPost('/api/push/subscribe', sub.toJSON());
      this.subscribed = true;
    } finally {
      this.busy = false;
    }
  }

  async disable(): Promise<void> {
    this.busy = true;
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await apiPost('/api/push/unsubscribe', { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe();
      }
      this.subscribed = false;
    } finally {
      this.busy = false;
    }
  }

  async test(): Promise<number> {
    const { sent } = await apiPost<{ sent: number }>('/api/push/test');
    return sent;
  }
}

export const push = new PushState();
