<script lang="ts">
  import { page } from '$app/state';
  import { roleLabel } from '$lib/format';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  const user = $derived(session.user!);
  const welcome = $derived(page.url.searchParams.has('welcome'));
</script>

<svelte:head><title>{t('nav.home')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <h1>{t('home.greeting', { name: user.name })}</h1>
  {#if welcome}<div class="alert alert-success" role="status">{t('invite.welcome')}</div>{/if}
  <section class="card stack">
    <p>{t('home.intro')}</p>
    <dl>
      <dt>{t('fields.email')}</dt>
      <dd>{user.email}</dd>
      <dt>{t('home.company')}</dt>
      <dd>{user.companyName ?? t('home.noCompany')}</dd>
      <dt>{t('roles.role')}</dt>
      <dd>{roleLabel(user.role, user.companyRole)}</dd>
    </dl>
  </section>
</div>

<style>
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.4rem 1rem;
    margin: 0;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
  }
</style>
