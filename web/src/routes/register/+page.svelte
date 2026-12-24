<script lang="ts">
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let name = $state('');
  let email = $state('');
  let sent = $state(false);
  let error = $state('');
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      await apiPost('/api/auth/register', { name, email });
      sent = true;
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('register.title')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('register.title')}>
  <div class="stack">
    {#if !session.registrationOpen}
      <div class="alert alert-warning">{t('errors.registration_closed')}</div>
    {:else if sent}
      <div class="alert alert-success" role="status">{t('register.done')}</div>
    {:else}
      <form class="stack" onsubmit={submit}>
        <p class="muted">{t('register.intro', { days: session.trialDays })}</p>
        {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
        <label>
          {t('fields.name')}
          <input bind:value={name} autocomplete="name" required maxlength="100" />
        </label>
        <label>
          {t('fields.email')}
          <input bind:value={email} type="email" autocomplete="email" required />
        </label>
        <button class="btn btn-primary btn-block" type="submit" disabled={busy}>
          {t('register.submit')}
        </button>
      </form>
    {/if}
    <a href="/login">{t('register.back')}</a>
  </div>
</AuthCard>
