import type { AdminBadges } from '@ga-planer/shared';

/** Zähler an den Admin-Reitern (offene Lizenzanfragen, wartende Support-Anfragen) */
class AdminBadgeStore {
  counts = $state<AdminBadges>({ licenseRequests: 0, supportPending: 0 });

  async refresh(get: <T>(url: string) => Promise<T>): Promise<void> {
    try {
      this.counts = await get<AdminBadges>('/api/admin/badges');
    } catch {
      // nur ein Hinweis
    }
  }
}

export const adminBadges = new AdminBadgeStore();
