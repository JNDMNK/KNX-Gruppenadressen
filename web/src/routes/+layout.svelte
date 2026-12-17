<script lang="ts">
  import '../app.css';
  import type { Snippet } from 'svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import AppShell from '$lib/components/AppShell.svelte';
  import ConfirmHost from '$lib/components/ConfirmHost.svelte';
  import LicenseBanner from '$lib/components/LicenseBanner.svelte';
  import { errorMessage } from '$lib/api';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';
  import { theme } from '$lib/theme.svelte';
  import { pwa } from '$lib/pwa.svelte';

  let { children }: { children: Snippet } = $props();
  let loadError = $state('');

  /** Seiten, die ohne Anmeldung erreichbar sind. */
  const PUBLIC_ROUTES = ['/login', '/register', '/setup', '/forgot', '/invite/', '/reset/', '/s/'];
  /** Davon: Seiten, von denen angemeldete Nutzer auf die Startseite geleitet werden. */
  const GUEST_ONLY = ['/login', '/register', '/setup', '/forgot'];
  const isPublic = $derived(PUBLIC_ROUTES.some((p) => page.url.pathname.startsWith(p)));
  const isGuestOnly = $derived(GUEST_ONLY.some((p) => page.url.pathname.startsWith(p)));

  onMount(async () => {
    theme.init();
    pwa.init();
    try {
      await session.refresh();
      pwa.setServerVersion(session.serverVersion);
    } catch (e) {
      loadError = errorMessage(e);
    }
  });

  // Weiterleitungen je nach Zustand: Setup nötig → /setup, nicht angemeldet → /login
  $effect(() => {
    if (!session.loaded) return;
    const path = page.url.pathname;
    if (session.setupRequired) {
      if (path !== '/setup') void goto('/setup', { replaceState: true });
    } else if (!session.user && !isPublic) {
      const next = path === '/' ? '' : `?next=${encodeURIComponent(path + page.url.search)}`;
      void goto(`/login${next}`, { replaceState: true });
    } else if (session.user?.mfaSetupRequired && path !== '/profile' && !isPublic) {
      // Firma verlangt 2FA: zuerst einrichten
      void goto('/profile', { replaceState: true });
    } else if (session.user && isGuestOnly) {
      void goto('/', { replaceState: true });
    } else if (!session.setupRequired && path === '/setup') {
      void goto('/login', { replaceState: true });
    }
  });
</script>

<ConfirmHost />

{#if !pwa.online || pwa.updateAvailable}
  <div class="netbar" class:offline={!pwa.online} role="status" aria-live="polite">
    {#if !pwa.online}
      {t('pwa.offline')}
    {:else}
      <span>{t('pwa.update')}</span>
      <button class="btn btn-sm btn-primary" type="button" onclick={() => pwa.reload()}
        >{t('pwa.reload')}</button
      >
    {/if}
  </div>
{/if}

{#if loadError}
  <div class="center"><div class="alert alert-error" role="alert">{loadError}</div></div>
{:else if !session.loaded}
  <div class="center muted" aria-live="polite">{t('app.loading')}</div>
{:else if isPublic}
  {@render children()}
{:else if session.user}
  <AppShell>
    <LicenseBanner />
    {@render children()}
  </AppShell>
{/if}

<style>
  .netbar {
    position: fixed;
    z-index: 50;
    left: 50%;
    transform: translateX(-50%);
    bottom: calc(var(--bottomnav-h) + var(--bottomnav-pad) + 0.75rem);
    width: max-content;
    max-width: calc(100vw - 1.5rem);
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.6rem 0.9rem;
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    box-shadow: 0 4px 20px rgb(0 0 0 / 0.18);
    font-size: 0.92rem;
  }
  .netbar.offline {
    background: var(--warning-bg);
    color: var(--warning-text);
    border-color: transparent;
  }
  @media (min-width: 900px) {
    .netbar {
      bottom: 1.25rem;
    }
  }
  .center {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 1rem;
  }
</style>
