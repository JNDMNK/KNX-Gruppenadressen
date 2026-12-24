<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { AdminBadges } from '@ga-planer/shared';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { apiGet } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';
  import { adminBadges } from '#lib/admin-badges.svelte.ts';

  let { children }: { children: Snippet } = $props();

  type Tab = { href: string; label: string; exact?: boolean; badge?: keyof AdminBadges };
  const groups: { label: string; tabs: Tab[] }[] = [
    { label: '', tabs: [{ href: '/admin', label: 'admin.overview', exact: true }] },
    {
      label: 'admin.groupCustomers',
      tabs: [
        { href: '/admin/companies', label: 'admin.companies' },
        { href: '/admin/users', label: 'admin.users' },
        { href: '/admin/licenses', label: 'license.adminTitle', badge: 'licenseRequests' },
        { href: '/admin/support', label: 'support.adminTitle', badge: 'supportPending' },
      ],
    },
    {
      label: 'admin.groupOperations',
      tabs: [
        { href: '/admin/email', label: 'admin.email' },
        { href: '/admin/backups', label: 'admin.backups' },
        { href: '/admin/audit', label: 'admin.audit' },
      ],
    },
  ];
  const all = groups.flatMap((g) => g.tabs);
  const active = (tab: Tab) =>
    tab.exact ? page.url.pathname === tab.href : page.url.pathname.startsWith(tab.href);
  const current = $derived(all.find(active)?.href ?? '');
  const count = (tab: Tab) => (tab.badge ? adminBadges.counts[tab.badge] : 0);

  // Zähler bei jedem Seitenwechsel im Admin-Bereich aktualisieren
  $effect(() => {
    void page.url.pathname;
    if (session.user?.role === 'superadmin') void adminBadges.refresh(apiGet);
  });
</script>

{#if session.user?.role === 'superadmin'}
  <div class="stack">
    <h1>{t('admin.title')}</h1>
    <nav class="tabs admintabs" aria-label={t('admin.title')}>
      {#each groups as g, gi (gi)}
        {#if g.label}<span class="glabel" aria-hidden="true">{t(g.label)}</span>{/if}
        {#each g.tabs as tab (tab.href)}
          <a
            href={tab.href}
            class={{ active: active(tab) }}
            aria-current={active(tab) ? 'page' : undefined}
          >
            {t(tab.label)}{#if count(tab)}<span
                class="count"
                title={t('admin.badgeOpen', { count: count(tab) })}
              >
                {count(tab)}
              </span>{/if}
          </a>
        {/each}
      {/each}
    </nav>
    <label class="mobilenav">
      <span class="sr-only">{t('admin.section')}</span>
      <select value={current} onchange={(e) => goto(e.currentTarget.value)}>
        {#each groups as g, gi (gi)}
          {#if g.label}
            <optgroup label={t(g.label)}>
              {#each g.tabs as tab (tab.href)}
                <option value={tab.href}>
                  {t(tab.label)}{count(tab) ? ` (${count(tab)})` : ''}
                </option>
              {/each}
            </optgroup>
          {:else}
            {#each g.tabs as tab (tab.href)}
              <option value={tab.href}>{t(tab.label)}</option>
            {/each}
          {/if}
        {/each}
      </select>
    </label>
    {@render children()}
  </div>
{:else}
  <div class="alert alert-error" role="alert">{t('errors.forbidden')}</div>
{/if}

<style>
  .admintabs {
    align-items: stretch;
  }
  .glabel {
    align-self: center;
    margin-left: 0.9rem;
    padding: 0 0.15rem 0 0.75rem;
    border-left: 1px solid var(--border);
    font-size: 0.72rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--text-muted);
    white-space: nowrap;
  }
  .count {
    display: inline-block;
    min-width: 1.25rem;
    margin-left: 0.35rem;
    padding: 0 0.35rem;
    border-radius: 999px;
    background: var(--danger);
    color: #fff;
    font-size: 0.72rem;
    font-weight: 700;
    line-height: 1.25rem;
    text-align: center;
    vertical-align: 0.1em;
  }
  .mobilenav {
    display: none;
  }
  @media (max-width: 760px) {
    .admintabs {
      display: none;
    }
    .mobilenav {
      display: block;
      margin-bottom: 0.25rem;
    }
  }
</style>
