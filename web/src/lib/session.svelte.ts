import type { MeResponse, SessionUser, StatusResponse } from '@ga-planer/shared';
import { apiGet, setCsrfToken } from './api';

class SessionState {
  user = $state<SessionUser | null>(null);
  setupRequired = $state(false);
  serverVersion = $state('');
  mailConfigured = $state(false);
  loaded = $state(false);

  async refresh(): Promise<void> {
    const [status, me] = await Promise.all([
      apiGet<StatusResponse>('/api/status'),
      apiGet<MeResponse>('/api/auth/me'),
    ]);
    this.setupRequired = status.setupRequired;
    this.serverVersion = status.version;
    this.mailConfigured = status.mailConfigured;
    setCsrfToken(me.csrfToken);
    this.user = me.user;
    this.loaded = true;
  }

  setUser(user: SessionUser | null): void {
    this.user = user;
  }
}

export const session = new SessionState();
