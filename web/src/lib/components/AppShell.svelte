<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { apiPost } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';
  import { supportBadge } from '#lib/support.svelte.ts';
  import HelpDialog from './HelpDialog.svelte';
  import Icon from './Icon.svelte';
  import ThemeSwitcher from './ThemeSwitcher.svelte';

  let { children }: { children: Snippet } = $props();

  type NavItem = { href: string; label: string; short?: string; icon: string };
  const nav = $derived<NavItem[]>([
    { href: '/projects', label: 'nav.projects', icon: 'folder' },
    { href: '/templates', label: 'nav.templates', icon: 'layers' },
    { href: '/catalog', label: 'nav.catalog', icon: 'chip' },
    ...(session.user?.companyRole === 'admin'
      ? [{ href: '/company', label: 'nav.company', icon: 'building' }]
      : []),
    ...(session.user?.role === 'superadmin'
      ? [{ href: '/admin', label: 'nav.admin', short: 'nav.adminShort', icon: 'shield' }]
      : []),
    { href: '/profile', label: 'nav.profile', icon: 'user' },
  ]);

  let helpOpen = $state(false);
  /** Abzeichen: ungelesene Antworten bzw. (Admin) wartende Anfragen */
  const badge = $derived(supportBadge.unread + supportBadge.pending);

  $effect(() => {
    void page.url.pathname;
    void supportBadge.refresh();
  });

  function isActive(href: string): boolean {
    const path = page.url.pathname;
    return href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
  }

  async function logout() {
    try {
      await apiPost('/api/auth/logout');
    } finally {
      session.setUser(null);
      await session.refresh();
      await goto('/login');
    }
  }
</script>

<div class="shell">
  <aside class="sidebar">
    <a class="brand" href="/">
      <img src="/icons/icon.svg" alt="" width="32" height="32" />
      <span>{t('app.name')}</span>
    </a>
    <nav aria-label={t('nav.menu')}>
      {#each nav as item (item.href)}
        <a
          href={item.href}
          class={{ active: isActive(item.href) }}
          aria-current={isActive(item.href) ? 'page' : undefined}
        >
          <Icon name={item.icon} />
          <span>{t(item.label)}</span>
        </a>
      {/each}
    </nav>
    <div class="sidebar-footer">
      {#if session.user}
        <div class="who">
          <strong>{session.user.name}</strong>
          <span>{session.user.email}</span>
        </div>
      {/if}
      <ThemeSwitcher />
      <button class="logout" type="button" onclick={() => (helpOpen = true)}>
        <Icon name="help" size={18} />
        {t('help.button')}
        {#if badge}<span class="badge badge-warn">{badge}</span>{/if}
      </button>
      <button class="logout" type="button" onclick={logout}>
        <Icon name="logout" size={18} />
        {t('nav.logout')}
      </button>
      <small class="version mono">{t('app.version', { version: __APP_VERSION__ })}</small>
    </div>
  </aside>

  <header class="topbar">
    <a class="brand" href="/">
      <img src="/icons/icon.svg" alt="" width="28" height="28" />
      <span>{t('app.name')}</span>
    </a>
    <div class="top-actions">
      <ThemeSwitcher />
      <button
        class="top-logout help"
        type="button"
        onclick={() => (helpOpen = true)}
        title={t('help.button')}
        aria-label={badge ? `${t('help.button')} (${badge})` : t('help.button')}
      >
        <Icon name="help" size={20} />
        {#if badge}<span class="dot" aria-hidden="true">{badge}</span>{/if}
      </button>
      <button
        class="top-logout"
        type="button"
        onclick={logout}
        title={t('nav.logout')}
        aria-label={t('nav.logout')}
      >
        <Icon name="logout" size={20} />
      </button>
    </div>
  </header>

  <main class="content">
    {@render children()}
    <footer class="footer muted mono">
      {t('app.name')} · {t('app.version', { version: __APP_VERSION__ })}
    </footer>
  </main>

  <nav class="bottomnav" aria-label={t('nav.menu')}>
    {#each nav as item (item.href)}
      <a
        href={item.href}
        class={{ active: isActive(item.href) }}
        aria-current={isActive(item.href) ? 'page' : undefined}
      >
        <Icon name={item.icon} />
        <span class="lbl">{t(item.short ?? item.label)}</span>
      </a>
    {/each}
  </nav>
</div>

<HelpDialog bind:open={helpOpen} />

<style>
  .shell {
    min-height: 100dvh;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    font-weight: 700;
    font-size: 1.1rem;
    color: inherit;
    text-decoration: none;
  }

  /* Mobile zuerst */
  .sidebar {
    display: none;
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 10;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: calc(0.5rem + env(safe-area-inset-top)) 1rem 0.5rem;
    background: var(--nav-bg);
    color: var(--nav-text);
  }
  .content {
    padding: 1rem 1rem calc(var(--bottomnav-h) + var(--bottomnav-pad) + 1.5rem);
    max-width: 1400px;
    margin: 0 auto;
  }
  /* Arbeitsseiten (z. B. Projekt) nutzen auf großen Monitoren die ganze Breite */
  :global(body.wide-content) .content {
    max-width: none;
  }
  .footer {
    margin-top: 2rem;
    font-size: 0.8rem;
    text-align: center;
  }
  .bottomnav {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    z-index: 10;
    display: flex;
    background: var(--nav-bg);
    color: var(--nav-text);
    padding-bottom: var(--bottomnav-pad);
    border-top: 1px solid color-mix(in srgb, var(--nav-text) 15%, transparent);
  }
  .bottomnav a {
    /* gleich breit, dürfen unter ihre Textbreite schrumpfen */
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-height: var(--bottomnav-h);
    padding: 4px 2px;
    font-size: 0.72rem;
    line-height: 1.1;
    color: inherit;
    opacity: 0.8;
    text-decoration: none;
    -webkit-tap-highlight-color: transparent;
  }
  .bottomnav .lbl {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .bottomnav .active {
    color: var(--nav-active);
    font-weight: 600;
    opacity: 1;
  }
  .brand span {
    white-space: nowrap;
  }
  /* sehr schmale Geräte: nur das Logo */
  @media (max-width: 360px) {
    .topbar .brand span {
      display: none;
    }
  }
  .top-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .top-logout {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 42px;
    height: 42px;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .help {
    position: relative;
  }
  .dot {
    position: absolute;
    top: -4px;
    right: -4px;
    min-width: 18px;
    height: 18px;
    padding: 0 4px;
    border-radius: 999px;
    background: var(--warning-bg);
    color: var(--warning-text);
    font-size: 0.7rem;
    font-weight: 700;
    line-height: 18px;
    text-align: center;
  }
  .content {
    min-width: 0;
  }

  @media (min-width: 900px) {
    .topbar,
    .bottomnav {
      display: none;
    }
    .sidebar {
      display: flex;
      flex-direction: column;
      position: fixed;
      inset: 0 auto 0 0;
      width: var(--sidebar-w);
      background: var(--nav-bg);
      color: var(--nav-text);
      padding: 1.25rem 0.9rem;
      gap: 1.5rem;
    }
    .sidebar nav {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }
    .sidebar nav a {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.6rem 0.75rem;
      border-radius: var(--radius-sm);
      color: inherit;
      text-decoration: none;
    }
    .sidebar nav a:hover {
      background: color-mix(in srgb, var(--nav-text) 10%, transparent);
    }
    .sidebar nav a.active {
      background: color-mix(in srgb, var(--nav-active) 18%, transparent);
      color: var(--nav-active);
      font-weight: 600;
    }
    .sidebar-footer {
      margin-top: auto;
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      font-size: 0.85rem;
    }
    .who {
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .who span {
      opacity: 0.75;
      text-overflow: ellipsis;
      overflow: hidden;
    }
    .logout {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      background: none;
      border: 1px solid color-mix(in srgb, var(--nav-text) 30%, transparent);
      color: inherit;
      border-radius: var(--radius-sm);
      padding: 0.5rem 0.75rem;
      font: inherit;
      cursor: pointer;
      min-height: var(--touch);
    }
    .version {
      opacity: 0.6;
    }
    .content {
      margin-left: var(--sidebar-w);
      padding: 2rem 2rem 2rem;
    }
  }
</style>
