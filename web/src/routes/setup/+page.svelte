<script lang="ts">
  import { goto } from '$app/navigation';
  import { PASSWORD_MIN_LENGTH, type SessionUser } from '@ga-planer/shared';
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let name = $state('');
  let email = $state('');
  let password = $state('');
  let password2 = $state('');
  let error = $state('');
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    if (password !== password2) {
      error = t('errors.password_mismatch');
      return;
    }
    busy = true;
    try {
      const res = await apiPost<{ user: SessionUser }>('/api/setup', { name, email, password });
      await session.refresh();
      session.setUser(res.user);
      await goto('/', { replace: true });
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('setup.title')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('setup.title')}>
  <form class="stack" onsubmit={submit}>
    <p class="muted">{t('setup.intro')}</p>
    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
    <label>
      {t('fields.name')}
      <input bind:value={name} autocomplete="name" required maxlength="100" />
    </label>
    <label>
      {t('fields.email')}
      <input bind:value={email} type="email" autocomplete="email" required />
    </label>
    <label>
      {t('fields.password')}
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
    <button class="btn btn-primary btn-block" type="submit" disabled={busy}>
      {t('setup.submit')}
    </button>
  </form>
</AuthCard>
