<script lang="ts">
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import { PASSWORD_MIN_LENGTH } from '@ga-planer/shared';
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { ApiFailure, apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';

  const token = $derived(page.params.token ?? '');
  let view = $state<'loading' | 'form' | 'invalid' | 'done'>('loading');
  let password = $state('');
  let password2 = $state('');
  let error = $state('');
  let busy = $state(false);

  onMount(async () => {
    try {
      await apiGet(`/api/auth/reset/${encodeURIComponent(token)}`);
      view = 'form';
    } catch (e) {
      view = e instanceof ApiFailure && e.status === 404 ? 'invalid' : 'form';
      if (view === 'form') error = errorMessage(e);
    }
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (password !== password2) {
      error = t('errors.password_mismatch');
      return;
    }
    busy = true;
    try {
      await apiPost(`/api/auth/reset/${encodeURIComponent(token)}`, { password });
      view = 'done';
    } catch (err) {
      if (err instanceof ApiFailure && err.status === 404) view = 'invalid';
      else error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('reset.title')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('reset.title')}>
  <div class="stack">
    {#if view === 'loading'}
      <p class="muted">{t('common.loading')}</p>
    {:else if view === 'invalid'}
      <div class="alert alert-error" role="alert">{t('reset.invalid')}</div>
      <a href="/forgot">{t('forgot.title')}</a>
    {:else if view === 'done'}
      <div class="alert alert-success" role="status">{t('reset.done')}</div>
      <a class="btn btn-primary btn-block" href="/login">{t('login.submit')}</a>
    {:else}
      <form class="stack" onsubmit={submit}>
        {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
        <label>
          {t('fields.newPassword')}
          <input
            bind:value={password}
            type="password"
            autocomplete="new-password"
            required
            minlength={PASSWORD_MIN_LENGTH}
          />
          <span class="hint">{t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}</span>
        </label>
        <label>
          {t('fields.passwordRepeat')}
          <input bind:value={password2} type="password" autocomplete="new-password" required />
        </label>
        <button class="btn btn-primary btn-block" type="submit" disabled={busy}
          >{t('reset.submit')}</button
        >
      </form>
    {/if}
  </div>
</AuthCard>
