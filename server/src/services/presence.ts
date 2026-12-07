/** Wie lange ein Eintrag ohne neues Lebenszeichen gültig bleibt */
export const PRESENCE_TTL_MS = 45_000;

export interface PresenceEntry {
  tabId: string;
  userId: string;
  name: string;
  /** Darf bearbeiten (sonst nur Ansicht) */
  editing: boolean;
  since: number;
  lastSeen: number;
}

/**
 * Wer hat ein Projekt gerade geöffnet? Nur im Speicher: nach einem Neustart melden
 * sich offene Seiten beim nächsten Lebenszeichen wieder an.
 */
export function createPresence(ttlMs = PRESENCE_TTL_MS) {
  const projects = new Map<string, Map<string, PresenceEntry>>();

  function prune(projectId: string, now: number) {
    const m = projects.get(projectId);
    if (!m) return;
    for (const [k, e] of m) if (now - e.lastSeen > ttlMs) m.delete(k);
    if (m.size === 0) projects.delete(projectId);
  }

  return {
    /** Lebenszeichen eines Tabs; liefert alle anderen Tabs im Projekt */
    touch(
      projectId: string,
      entry: Omit<PresenceEntry, 'since' | 'lastSeen'>,
      now = Date.now(),
    ): PresenceEntry[] {
      prune(projectId, now);
      let m = projects.get(projectId);
      if (!m) {
        m = new Map();
        projects.set(projectId, m);
      }
      const prev = m.get(entry.tabId);
      // Eine Tab-ID gehört immer demselben Nutzer
      if (prev && prev.userId !== entry.userId) return this.others(projectId, entry.tabId, now);
      m.set(entry.tabId, { ...entry, since: prev?.since ?? now, lastSeen: now });
      return this.others(projectId, entry.tabId, now);
    },

    others(projectId: string, tabId: string, now = Date.now()): PresenceEntry[] {
      prune(projectId, now);
      const m = projects.get(projectId);
      if (!m) return [];
      return [...m.values()].filter((e) => e.tabId !== tabId).sort((a, b) => a.since - b.since);
    },

    leave(projectId: string, tabId: string, userId: string): void {
      const m = projects.get(projectId);
      if (m?.get(tabId)?.userId === userId) m.delete(tabId);
      if (m && m.size === 0) projects.delete(projectId);
    },

    /** Projekt gelöscht: Einträge entfernen */
    drop(projectId: string): void {
      projects.delete(projectId);
    },
  };
}

export type Presence = ReturnType<typeof createPresence>;
