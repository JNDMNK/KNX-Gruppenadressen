<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type { SessionUser } from '@ga-planer/shared';
  import AuthCard from '$lib/components/AuthCard.svelte';
  import { apiPost, errorMessage } from '$lib/api';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);

  function safeNext(): string {
    const next = page.url.searchParams.get('next') ?? '/';
    // Nur relative Pfade innerhalb der App zulassen (kein Open Redirect)
    return next.startsWith('/') && !next.startsWith('//') ? next : '/';
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      const res = await apiPost<{ user: SessionUser }>('/api/auth/login', { email, password });
      await session.refresh();
      session.setUser(res.user);
      await goto(safeNext(), { replaceState: true });
    } catch (err) {
      error = errorMessage(err);
      password = '';
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('login.title')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('login.title')}>
  <form class="stack" onsubmit={submit}>
    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
    <label>
      {t('fields.email')}
      <input bind:value={email} type="email" autocomplete="username webauthn" required />
    </label>
    <label>
      {t('fields.password')}
      <input bind:value={password} type="password" autocomplete="current-password" required />
    </label>
    <button class="btn btn-primary btn-block" type="submit" disabled={busy}
      >{t('login.submit')}</button
    >
    <a class="forgot" href="/forgot">{t('login.forgot')}</a>
  </form>
</AuthCard>

<style>
  .forgot {
    text-align: center;
    font-size: 0.9rem;
  }
</style>
