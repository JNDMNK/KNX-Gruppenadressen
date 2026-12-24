<script lang="ts">
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import type { LoginResponse, MfaMethod, SessionUser } from '@ga-planer/shared';
  import AuthCard from '#lib/components/AuthCard.svelte';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { authenticateWithPasskey, passkeysSupported } from '#lib/passkey.ts';
  import { session } from '#lib/session.svelte.ts';

  let email = $state('');
  let password = $state('');
  let error = $state('');
  let busy = $state(false);
  let canPasskey = $state(false);

  /** Zweiter Schritt nach korrektem Passwort */
  let methods = $state<MfaMethod[] | null>(null);
  let mode = $state<'totp' | 'recovery' | 'passkey'>('totp');
  let code = $state('');
  let codeInput = $state<HTMLInputElement | null>(null);

  onMount(() => {
    canPasskey = passkeysSupported();
  });

  function safeNext(): string {
    const next = page.url.searchParams.get('next') ?? '/';
    // Nur relative Pfade innerhalb der App zulassen (kein Open Redirect)
    return next.startsWith('/') && !next.startsWith('//') ? next : '/';
  }

  async function done(user: SessionUser) {
    await session.refresh();
    session.setUser(user);
    const target = user.mfaSetupRequired ? '/profile' : safeNext();
    // goto() lehnt Pfade ab, hinter denen keine Seite der App liegt
    await goto(target, { replace: true }).catch(() => goto('/', { replace: true }));
  }

  async function run(fn: () => Promise<void>) {
    error = '';
    busy = true;
    try {
      await fn();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    void run(async () => {
      try {
        const res = await apiPost<LoginResponse>('/api/auth/login', { email, password });
        if (res.mfaRequired) {
          methods = res.methods;
          mode = res.methods.includes('totp') ? 'totp' : 'passkey';
          code = '';
          setTimeout(() => codeInput?.focus(), 0);
          return;
        }
        await done(res.user);
      } finally {
        password = '';
      }
    });
  }

  function submitCode(e: SubmitEvent) {
    e.preventDefault();
    void run(async () => {
      try {
        const res = await apiPost<{ user: SessionUser }>('/api/auth/mfa', {
          method: mode === 'recovery' ? 'recovery' : 'totp',
          code,
        });
        await done(res.user);
      } catch (err) {
        code = '';
        codeInput?.focus();
        if ((err as { code?: string }).code === 'mfa_expired') methods = null;
        throw err;
      }
    });
  }

  function confirmPasskey() {
    return run(async () => {
      const res = await authenticateWithPasskey<{ user: SessionUser }>(
        '/api/auth/mfa/passkey/options',
        '/api/auth/mfa/passkey',
      );
      await done(res.user);
    });
  }

  function loginWithPasskey() {
    return run(async () => {
      const res = await authenticateWithPasskey<{ user: SessionUser }>(
        '/api/auth/passkey/options',
        '/api/auth/passkey',
      );
      await done(res.user);
    });
  }

  function switchMode(m: typeof mode) {
    mode = m;
    code = '';
    error = '';
    setTimeout(() => codeInput?.focus(), 0);
  }
</script>

<svelte:head><title>{t('login.title')} · {t('app.name')}</title></svelte:head>

{#if !methods}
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
      <button class="btn btn-primary btn-block" type="submit" disabled={busy}>
        {t('login.submit')}
      </button>
      {#if canPasskey}
        <div class="or"><span>{t('login.or')}</span></div>
        <button class="btn btn-block" type="button" disabled={busy} onclick={loginWithPasskey}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3.3 0-7 1.6-7 4v2h11.1a6.5 6.5 0 0 1-.1-1c0-1.9.8-3.6 2.1-4.8-1.8-.2-4-.2-6.1-.2Zm10.5-1a3.5 3.5 0 0 0-1 6.9V22l1.5 1 1.5-1-1-1 1-1-1-1v-.1a3.5 3.5 0 0 0-1-6.9Zm0 2a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z"
            />
          </svg>
          {t('login.passkey')}
        </button>
      {/if}
      <a class="forgot" href="/forgot">{t('login.forgot')}</a>
      {#if session.registrationOpen}
        <a class="forgot" href="/register">{t('register.link')}</a>
      {/if}
    </form>
  </AuthCard>
{:else}
  <AuthCard title={t('login.mfaTitle')}>
    <div class="stack">
      {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
      {#if mode === 'passkey'}
        <p class="muted">{t('login.mfaPasskeyHint')}</p>
        <button
          class="btn btn-primary btn-block"
          type="button"
          disabled={busy}
          onclick={confirmPasskey}
        >
          {t('login.mfaUsePasskey')}
        </button>
      {:else}
        <form class="stack" onsubmit={submitCode}>
          <p class="muted">
            {mode === 'totp' ? t('login.mfaTotpHint') : t('login.mfaRecoveryHint')}
          </p>
          <label>
            {mode === 'totp' ? t('login.mfaCode') : t('login.mfaRecoveryCode')}
            {#if mode === 'totp'}
              <input
                bind:this={codeInput}
                bind:value={code}
                class="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                pattern="[0-9 ]*"
                maxlength="7"
                required
              />
            {:else}
              <input
                bind:this={codeInput}
                bind:value={code}
                class="code"
                autocomplete="off"
                autocapitalize="characters"
                spellcheck="false"
                maxlength="20"
                required
              />
            {/if}
          </label>
          <button class="btn btn-primary btn-block" type="submit" disabled={busy}>
            {t('login.mfaSubmit')}
          </button>
        </form>
      {/if}

      <div class="alt">
        {#if mode !== 'totp' && methods.includes('totp')}
          <button class="link" type="button" onclick={() => switchMode('totp')}>
            {t('login.mfaUseTotp')}
          </button>
        {/if}
        {#if mode !== 'passkey' && methods.includes('passkey') && canPasskey}
          <button class="link" type="button" onclick={() => switchMode('passkey')}>
            {t('login.mfaUsePasskey')}
          </button>
        {/if}
        {#if mode !== 'recovery' && methods.includes('recovery')}
          <button class="link" type="button" onclick={() => switchMode('recovery')}>
            {t('login.mfaUseRecovery')}
          </button>
        {/if}
        <button class="link" type="button" onclick={() => ((methods = null), (error = ''))}>
          {t('login.back')}
        </button>
      </div>
    </div>
  </AuthCard>
{/if}

<style>
  .forgot {
    text-align: center;
    font-size: 0.9rem;
  }
  .or {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    color: var(--text-muted);
    font-size: 0.85rem;
  }
  .or::before,
  .or::after {
    content: '';
    flex: 1;
    border-top: 1px solid var(--border);
  }
  .code {
    font-family: var(--font-mono);
    font-size: 1.4rem;
    letter-spacing: 0.25em;
    text-align: center;
  }
  .alt {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.4rem;
  }
  .link {
    background: none;
    border: 0;
    padding: 0.35rem;
    color: var(--link);
    font: inherit;
    font-size: 0.9rem;
    text-decoration: underline;
    cursor: pointer;
  }
</style>
