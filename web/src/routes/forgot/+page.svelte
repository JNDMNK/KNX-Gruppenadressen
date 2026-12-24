<script lang="ts">
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let email = $state('');
  let sent = $state(false);
  let error = $state('');
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      await apiPost('/api/auth/forgot', { email });
      sent = true;
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('forgot.title')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('forgot.title')}>
  <div class="stack">
    {#if !session.mailConfigured}
      <div class="alert alert-warning">{t('forgot.noMail')}</div>
    {:else if sent}
      <div class="alert alert-success" role="status">{t('forgot.sent')}</div>
    {:else}
      <form class="stack" onsubmit={submit}>
        <p class="muted">{t('forgot.intro')}</p>
        {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
        <label>
          {t('fields.email')}
          <input bind:value={email} type="email" autocomplete="email" required />
        </label>
        <button class="btn btn-primary btn-block" type="submit" disabled={busy}>
          {t('forgot.submit')}
        </button>
      </form>
    {/if}
    <a href="/login">{t('forgot.backToLogin')}</a>
  </div>
</AuthCard>
