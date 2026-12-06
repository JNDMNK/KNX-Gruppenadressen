<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { apiPost } from '$lib/api';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';
  import Icon from './Icon.svelte';
  import ThemeSwitcher from './ThemeSwitcher.svelte';

  let { children }: { children: Snippet } = $props();

  const nav = $derived([
    { href: '/projects', label: 'nav.projects', icon: 'folder' },
    { href: '/templates', label: 'nav.templates', icon: 'layers' },
    ...(session.user?.companyRole === 'admin'
      ? [{ href: '/company', label: 'nav.company', icon: 'building' }]
      : []),
    ...(session.user?.role === 'superadmin'
      ? [{ href: '/admin', label: 'nav.admin', icon: 'shield' }]
      : []),
    { href: '/profile', label: 'nav.profile', icon: 'user' },
  ]);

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
          class:active={isActive(item.href)}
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
    <ThemeSwitcher />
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
        class:active={isActive(item.href)}
        aria-current={isActive(item.href) ? 'page' : undefined}
      >
        <Icon name={item.icon} />
        <span>{t(item.label)}</span>
      </a>
    {/each}
    <button type="button" onclick={logout}>
      <Icon name="logout" />
      <span>{t('nav.logout')}</span>
    </button>
  </nav>
</div>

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
    padding: 1rem 1rem calc(var(--bottomnav-h) + 1.5rem + env(safe-area-inset-bottom));
    max-width: 1400px;
    margin: 0 auto;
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
    padding-bottom: env(safe-area-inset-bottom);
    border-top: 1px solid color-mix(in srgb, var(--nav-text) 15%, transparent);
  }
  .bottomnav a,
  .bottomnav button {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: var(--bottomnav-h);
    font: inherit;
    font-size: 0.75rem;
    color: inherit;
    text-decoration: none;
    background: none;
    border: 0;
    cursor: pointer;
  }
  .bottomnav .active {
    color: var(--nav-active);
    font-weight: 600;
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
