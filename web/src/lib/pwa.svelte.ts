import type { StatusResponse } from '@ga-planer/shared';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** PWA-Zustand: online/offline, neue Version verfügbar, Installation */
class PwaState {
  online = $state(true);
  updateAvailable = $state(false);
  installable = $state(false);
  standalone = $state(false);
  isIos = $state(false);
  private deferred: BeforeInstallPromptEvent | null = null;
  private started = false;

  init(): void {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.online = navigator.onLine;
    window.addEventListener('online', () => {
      this.online = true;
      void this.checkVersion();
    });
    window.addEventListener('offline', () => (this.online = false));
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferred = e as BeforeInstallPromptEvent;
      this.installable = true;
    });
    window.addEventListener('appinstalled', () => {
      this.deferred = null;
      this.installable = false;
      this.standalone = true;
    });
    this.standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as { standalone?: boolean }).standalone === true;
    this.isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void this.checkVersion();
    });
  }

  /** Läuft auf dem Server eine neuere Version als im Browser geladen? */
  async checkVersion(): Promise<void> {
    try {
      const res = await fetch('/api/status', { cache: 'no-store' });
      if (!res.ok) return;
      const s = (await res.json()) as StatusResponse;
      this.updateAvailable = s.version !== __APP_VERSION__;
    } catch {
      /* offline */
    }
  }

  setServerVersion(version: string): void {
    if (version) this.updateAvailable = version !== __APP_VERSION__;
  }

  async install(): Promise<boolean> {
    if (!this.deferred) return false;
    await this.deferred.prompt();
    const choice = await this.deferred.userChoice;
    this.deferred = null;
    this.installable = false;
    return choice.outcome === 'accepted';
  }

  /** Neue Version laden: Service Worker aktualisieren und Seite neu laden */
  async reload(): Promise<void> {
    try {
      const reg = await navigator.serviceWorker?.getRegistration();
      await reg?.update();
    } catch {
      /* egal */
    }
    location.reload();
  }
}

export const pwa = new PwaState();
