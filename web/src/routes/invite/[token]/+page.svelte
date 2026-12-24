<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import {
    PASSWORD_MIN_LENGTH,
    type PublicInvitationInfo,
    type SessionUser,
  } from '@ga-planer/shared';
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { ApiFailure, apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  const token = $derived(page.params.token ?? '');
  let info = $state<PublicInvitationInfo | null>(null);
  let invalid = $state(false);
  let loadError = $state('');

  let name = $state('');
  let password = $state('');
  let password2 = $state('');
  let error = $state('');
  let busy = $state(false);

  onMount(async () => {
    try {
      info = await apiGet<PublicInvitationInfo>(`/api/invitations/${encodeURIComponent(token)}`);
    } catch (e) {
      if (e instanceof ApiFailure && e.status === 404) invalid = true;
      else loadError = errorMessage(e);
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
      const res = await apiPost<{ user: SessionUser }>(
        `/api/invitations/${encodeURIComponent(token)}/accept`,
        { name, password },
      );
      await session.refresh();
      session.setUser(res.user);
      await goto('/?welcome=1', { replace: true });
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('invite.acceptTitle')} · {t('app.name')}</title></svelte:head>

<AuthCard title={t('invite.acceptTitle')}>
  {#if invalid}
    <div class="alert alert-error" role="alert">{t('invite.invalid')}</div>
    <a href="/login">{t('forgot.backToLogin')}</a>
  {:else if loadError}
    <div class="alert alert-error" role="alert">{loadError}</div>
  {:else if !info}
    <p class="muted">{t('common.loading')}</p>
  {:else}
    <form class="stack" onsubmit={submit}>
      <p class="muted">
        {info.companyName
          ? t('invite.acceptIntroCompany', { company: info.companyName })
          : t('invite.acceptIntro')}
      </p>
      {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
      <label>
        {t('fields.email')}
        <input value={info.email} type="email" autocomplete="username" readonly />
      </label>
      <label>
        {t('fields.name')}
        <input bind:value={name} autocomplete="name" required maxlength="100" />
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
        {t('invite.accept')}
      </button>
      <small class="muted">{t('invite.expires')}: {formatDateTime(info.expiresAt)}</small>
    </form>
  {/if}
</AuthCard>
