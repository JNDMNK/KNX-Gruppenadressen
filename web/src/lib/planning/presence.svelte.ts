import type { PresenceResponse, PresenceView } from '@ga-planer/shared';
import { apiFireAndForget, apiPost } from '#lib/api.ts';

const INTERVAL_MS = 20_000;
const TAB_KEY = 'ga-planer.tab';

/** Zufällige ID dieses Browser-Tabs (bleibt beim Neuladen erhalten) */
function tabId(): string {
  let id = sessionStorage.getItem(TAB_KEY);
  if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = crypto.randomUUID().replace(/-/g, '');
    sessionStorage.setItem(TAB_KEY, id);
  }
  return id;
}

/**
 * Meldet die geöffnete Projektseite beim Server an und erfährt, wer das Projekt
 * sonst noch geöffnet hat und ob jemand anderes inzwischen gespeichert hat.
 */
export class ProjectPresence {
  others = $state<PresenceView[]>([]);
  remote = $state<Omit<PresenceResponse, 'others'> | null>(null);
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly tab = tabId();
  private readonly onVisible = () => {
    if (document.visibilityState === 'visible') void this.ping();
  };

  constructor(private readonly projectId: string) {}

  start(): void {
    void this.ping();
    this.timer = setInterval(() => void this.ping(), INTERVAL_MS);
    document.addEventListener('visibilitychange', this.onVisible);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    document.removeEventListener('visibilitychange', this.onVisible);
    apiFireAndForget('DELETE', `${this.base}?tabId=${this.tab}`);
  }

  private get base(): string {
    return `/api/projects/${this.projectId}/presence`;
  }

  async ping(): Promise<void> {
    try {
      const r = await apiPost<PresenceResponse>(this.base, { tabId: this.tab });
      this.others = r.others;
      this.remote = {
        revision: r.revision,
        updatedAt: r.updatedAt,
        updatedByName: r.updatedByName,
      };
    } catch {
      /* offline o. Ä.: beim nächsten Mal wieder */
    }
  }
}
