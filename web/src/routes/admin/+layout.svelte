<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  let { children }: { children: Snippet } = $props();
  const tabs = [
    { href: '/admin', label: 'admin.overview', exact: true },
    { href: '/admin/companies', label: 'admin.companies' },
    { href: '/admin/licenses', label: 'license.adminTitle' },
    { href: '/admin/support', label: 'support.adminTitle' },
    { href: '/admin/users', label: 'admin.users' },
    { href: '/admin/invitations', label: 'admin.invitations' },
    { href: '/admin/email', label: 'admin.email' },
    { href: '/admin/backups', label: 'admin.backups' },
    { href: '/admin/audit', label: 'admin.audit' },
  ];
  const active = (tab: { href: string; exact?: boolean }) =>
    tab.exact ? page.url.pathname === tab.href : page.url.pathname.startsWith(tab.href);
</script>

{#if session.user?.role === 'superadmin'}
  <div class="stack">
    <h1>{t('admin.title')}</h1>
    <nav class="tabs" aria-label={t('admin.title')}>
      {#each tabs as tab (tab.href)}
        <a
          href={tab.href}
          class:active={active(tab)}
          aria-current={active(tab) ? 'page' : undefined}>{t(tab.label)}</a
        >
      {/each}
    </nav>
    {@render children()}
  </div>
{:else}
  <div class="alert alert-error" role="alert">{t('errors.forbidden')}</div>
{/if}
