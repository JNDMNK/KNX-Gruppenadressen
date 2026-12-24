<script lang="ts">
  import { PASSWORD_MIN_LENGTH, type SessionUser } from '@ga-planer/shared';
  import { apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import PushToggle from '#lib/components/PushToggle.svelte';
  import SecurityCard from '#lib/components/SecurityCard.svelte';
  import { pwa } from '#lib/pwa.svelte.ts';
  import { session } from '#lib/session.svelte.ts';

  let name = $state(session.user?.name ?? '');
  let profileMsg = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  let currentPassword = $state('');
  let newPassword = $state('');
  let newPassword2 = $state('');
  let pwMsg = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  let busy = $state(false);

  async function saveProfile(e: SubmitEvent) {
    e.preventDefault();
    profileMsg = null;
    try {
      const res = await apiPatch<{ user: SessionUser }>('/api/profile', { name });
      session.setUser(res.user);
      profileMsg = { kind: 'success', text: t('profile.saved') };
    } catch (err) {
      profileMsg = { kind: 'error', text: errorMessage(err) };
    }
  }

  async function changePassword(e: SubmitEvent) {
    e.preventDefault();
    pwMsg = null;
    if (newPassword !== newPassword2) {
      pwMsg = { kind: 'error', text: t('errors.password_mismatch') };
      return;
    }
    busy = true;
    try {
      await apiPost('/api/profile/password', { currentPassword, newPassword });
      currentPassword = newPassword = newPassword2 = '';
      pwMsg = { kind: 'success', text: t('profile.passwordChanged') };
    } catch (err) {
      pwMsg = { kind: 'error', text: errorMessage(err) };
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('profile.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <h1>{t('profile.title')}</h1>
  <div class="grid">
    <form class="card stack" onsubmit={saveProfile}>
      <h2>{t('profile.personal')}</h2>
      {#if profileMsg}<div class="alert alert-{profileMsg.kind}" role="status">
          {profileMsg.text}
        </div>{/if}
      <label>
        {t('fields.name')}
        <input bind:value={name} autocomplete="name" required maxlength="100" />
      </label>
      <label>
        {t('fields.email')}
        <input value={session.user?.email ?? ''} disabled />
      </label>
      <div><button class="btn btn-primary" type="submit">{t('profile.save')}</button></div>
    </form>

    <form class="card stack" onsubmit={changePassword}>
      <h2>{t('profile.passwordTitle')}</h2>
      {#if pwMsg}<div class="alert alert-{pwMsg.kind}" role="status">{pwMsg.text}</div>{/if}
      <input
        type="text"
        autocomplete="username"
        value={session.user?.email ?? ''}
        hidden
        readonly
      />
      <label>
        {t('fields.currentPassword')}
        <input
          bind:value={currentPassword}
          type="password"
          autocomplete="current-password"
          required
        />
      </label>
      <label>
        {t('fields.newPassword')}
        <input
          bind:value={newPassword}
          type="password"
          autocomplete="new-password"
          required
          minlength={PASSWORD_MIN_LENGTH}
        />
        <span class="hint">{t('fields.passwordHint', { min: PASSWORD_MIN_LENGTH })}</span>
      </label>
      <label>
        {t('fields.passwordRepeat')}
        <input bind:value={newPassword2} type="password" autocomplete="new-password" required />
      </label>
      <div>
        <button class="btn btn-primary" type="submit" disabled={busy}
          >{t('profile.passwordSubmit')}</button
        >
      </div>
    </form>
  </div>
  <SecurityCard />
  <PushToggle collapsible />

  <details class="card fold">
    <summary
      ><h2>{t('pwa.installTitle')}</h2>
      {#if pwa.standalone}<span class="badge badge-green">{t('pwa.installedShort')}</span
        >{/if}</summary
    >
    <div class="stack foldbody">
      {#if pwa.standalone}
        <p class="muted m0">{t('pwa.installed')}</p>
      {:else}
        <p class="muted m0">{t('pwa.installHint')}</p>
        {#if pwa.installable}
          <div>
            <button class="btn btn-primary" type="button" onclick={() => pwa.install()}
              >{t('pwa.install')}</button
            >
          </div>
        {:else}
          <p class="hint m0">{pwa.isIos ? t('pwa.iosHint') : t('pwa.otherHint')}</p>
        {/if}
      {/if}
    </div>
  </details>
</div>

<style>
  .m0 {
    margin: 0;
  }
  .grid {
    display: grid;
    gap: 1rem;
  }
  @media (min-width: 1100px) {
    .grid {
      grid-template-columns: 1fr 1fr;
      align-items: start;
    }
  }
</style>
