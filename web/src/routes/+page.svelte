<script lang="ts">
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  const user = $derived(session.user!);
  const roleLabel = $derived(
    user.role === 'superadmin'
      ? t('home.roleSuperadmin')
      : user.companyRole === 'admin'
        ? t('home.roleCompanyAdmin')
        : t('home.roleUser'),
  );
</script>

<svelte:head><title>{t('nav.home')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <h1>{t('home.greeting', { name: user.name })}</h1>
  <section class="card stack">
    <p>{t('home.intro')}</p>
    <dl>
      <dt>{t('fields.email')}</dt>
      <dd>{user.email}</dd>
      <dt>{t('home.company')}</dt>
      <dd>{user.companyName ?? t('home.noCompany')}</dd>
      <dt>Rolle</dt>
      <dd>{roleLabel}</dd>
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
