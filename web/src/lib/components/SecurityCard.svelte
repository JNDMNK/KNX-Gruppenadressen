<script lang="ts">
  import { onMount } from 'svelte';
  import type { RecoveryCodesResponse, SecurityOverview, TotpSetup } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDate } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { passkeysSupported, registerPasskey } from '#lib/passkey.ts';
  import { session } from '#lib/session.svelte.ts';

  let data = $state<SecurityOverview | null>(null);
  let msg = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  let busy = $state(false);
  let canPasskey = $state(false);

  // Authenticator-App einrichten
  let setup = $state<TotpSetup | null>(null);
  let setupCode = $state('');
  let copied = $state(false);

  // Passwortabfrage für sensible Aktionen
  let pwAction = $state<'disableTotp' | 'newCodes' | null>(null);
  let password = $state('');
  let pwInput = $state<HTMLInputElement | null>(null);
  $effect(() => {
    if (pwAction && pwInput) pwInput.focus();
  });

  // Neue Passkeys
  let passkeyName = $state('');
  let renaming = $state<string | null>(null);
  let renameValue = $state('');

  // Einmalig angezeigte Wiederherstellungscodes
  let codes = $state<string[] | null>(null);

  async function load() {
    data = await apiGet<SecurityOverview>('/api/profile/security');
  }

  onMount(() => {
    canPasskey = passkeysSupported();
    load().catch((e) => (msg = { kind: 'error', text: errorMessage(e) }));
  });

  async function run(fn: () => Promise<void>) {
    msg = null;
    busy = true;
    try {
      await fn();
      await load();
      // mfaEnabled / mfaSetupRequired im Session-Zustand aktualisieren
      await session.refresh();
    } catch (e) {
      msg = { kind: 'error', text: errorMessage(e) };
    } finally {
      busy = false;
    }
  }

  const startTotp = () =>
    run(async () => {
      setup = await apiPost<TotpSetup>('/api/profile/totp/setup');
      setupCode = '';
    });

  function enableTotp(e: SubmitEvent) {
    e.preventDefault();
    void run(async () => {
      const res = await apiPost<{ recoveryCodes?: string[] }>('/api/profile/totp/enable', {
        code: setupCode,
      });
      setup = null;
      if (res.recoveryCodes) codes = res.recoveryCodes;
      msg = { kind: 'success', text: t('security.totpEnabled') };
    });
  }

  function submitPassword(e: SubmitEvent) {
    e.preventDefault();
    const action = pwAction;
    void run(async () => {
      if (action === 'disableTotp') {
        await apiPost('/api/profile/totp/disable', { password });
        msg = { kind: 'success', text: t('security.totpDisabled') };
      } else if (action === 'newCodes') {
        const res = await apiPost<RecoveryCodesResponse>('/api/profile/recovery-codes', {
          password,
        });
        codes = res.recoveryCodes;
      }
      pwAction = null;
      password = '';
    });
  }

  async function askNewCodes() {
    const ok = await confirmDialog({
      title: t('security.recoveryNew'),
      message: t('security.recoveryNewConfirm'),
      confirmLabel: t('security.recoveryNew'),
    });
    if (ok) {
      pwAction = 'newCodes';
      password = '';
    }
  }

  function addPasskey(e: SubmitEvent) {
    e.preventDefault();
    void run(async () => {
      const res = await registerPasskey(passkeyName.trim() || undefined);
      passkeyName = '';
      if (res.recoveryCodes) codes = res.recoveryCodes;
      msg = { kind: 'success', text: t('security.passkeyAdded') };
    });
  }

  function saveRename(e: SubmitEvent, id: string) {
    e.preventDefault();
    void run(async () => {
      await apiPatch(`/api/profile/passkeys/${encodeURIComponent(id)}`, { name: renameValue });
      renaming = null;
    });
  }

  async function removePasskey(id: string, name: string) {
    const ok = await confirmDialog({
      title: t('security.passkeyDelete'),
      message: t('security.passkeyDeleteConfirm', { name }),
      confirmLabel: t('security.passkeyDelete'),
      danger: true,
    });
    if (ok) void run(() => apiDelete(`/api/profile/passkeys/${encodeURIComponent(id)}`));
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      /* Zwischenablage nicht verfügbar */
    }
  }

  function downloadCodes() {
    if (!codes) return;
    const text = [
      t('security.recoveryFileHeader', { email: session.user?.email ?? '' }),
      new Date().toLocaleString('de-DE'),
      '',
      ...codes,
      '',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ga-planer-wiederherstellungscodes.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // App wird nicht über die Adresse aus PUBLIC_URL aufgerufen → Passkeys gehen hier nicht
  const wrongHost = $derived(
    !!data && typeof location !== 'undefined' && location.hostname !== data.passkeyRpId,
  );
  const mfaOn = $derived(!!data && (data.totpEnabled || data.passkeys.length > 0));
</script>

<section class="card stack" id="security" aria-labelledby="security-title">
  <div class="head">
    <h2 id="security-title">{t('security.title')}</h2>
    {#if data}
      <span class="badge {mfaOn ? 'badge-green' : data.mfaRequired ? 'badge-red' : ''}">
        {mfaOn ? t('security.statusOn') : t('security.statusOff')}
      </span>
    {/if}
  </div>

  {#if data?.mfaRequired && !mfaOn}
    <div class="alert alert-warning" role="alert">{t('security.required')}</div>
  {:else}
    <p class="muted intro">{t('security.intro')}</p>
  {/if}
  {#if msg}<div class="alert alert-{msg.kind}" role="status">{msg.text}</div>{/if}

  {#if codes}
    <div class="codes-box stack" role="region" aria-labelledby="codes-title">
      <h3 id="codes-title">{t('security.recoveryShowTitle')}</h3>
      <p class="hint">{t('security.recoveryShowHint')}</p>
      <ol class="codes mono">
        {#each codes as c (c)}<li>{c}</li>{/each}
      </ol>
      <div class="row">
        <button class="btn btn-sm" type="button" onclick={() => copy(codes!.join('\n'))}>
          {copied ? t('security.copied') : t('security.copy')}
        </button>
        <button class="btn btn-sm" type="button" onclick={downloadCodes}>
          {t('security.recoveryDownload')}
        </button>
        <button class="btn btn-sm btn-primary" type="button" onclick={() => (codes = null)}>
          {t('security.recoveryDone')}
        </button>
      </div>
    </div>
  {/if}

  {#if pwAction}
    <form class="pw stack" onsubmit={submitPassword}>
      <label>
        {t('security.passwordConfirm')}
        <input
          type="password"
          bind:value={password}
          bind:this={pwInput}
          autocomplete="current-password"
          required
        />
      </label>
      <div class="row">
        <button class="btn btn-primary btn-sm" type="submit" disabled={busy}>
          {pwAction === 'disableTotp' ? t('security.totpDisable') : t('security.recoveryNew')}
        </button>
        <button class="btn btn-sm" type="button" onclick={() => (pwAction = null)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  {/if}

  {#if data}
    <!-- Authenticator-App -->
    <div class="block">
      <div class="block-head">
        <div>
          <h3>{t('security.totpTitle')}</h3>
          <p class="hint">{t('security.totpHint')}</p>
        </div>
        {#if data.totpEnabled}
          <div class="row">
            <span class="badge badge-green">{t('security.totpOn')}</span>
            <button
              class="btn btn-sm btn-danger"
              type="button"
              disabled={busy}
              onclick={() => ((pwAction = 'disableTotp'), (password = ''))}
            >
              {t('security.totpDisable')}
            </button>
          </div>
        {:else if !setup}
          <button class="btn btn-sm btn-primary" type="button" disabled={busy} onclick={startTotp}>
            {t('security.totpSetup')}
          </button>
        {/if}
      </div>

      {#if setup}
        <form class="setup" onsubmit={enableTotp}>
          <div class="qr-col">
            <p>{t('security.totpScan')}</p>
            <!-- QR-Code wird serverseitig als SVG erzeugt -->
            <img
              class="qr"
              src={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(setup.qrSvg)}
              alt={t('security.totpQrAlt')}
              width="200"
              height="200"
            />
          </div>
          <div class="stack">
            <div>
              <p class="hint">{t('security.totpManual')}</p>
              <div class="secret-row">
                <code class="secret">{setup.secret.match(/.{1,4}/g)?.join(' ')}</code>
                <button class="btn btn-sm" type="button" onclick={() => copy(setup!.secret)}>
                  {copied ? t('security.copied') : t('security.copy')}
                </button>
              </div>
            </div>
            <label>
              {t('security.totpEnter')}
              <input
                bind:value={setupCode}
                class="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                pattern="[0-9 ]*"
                maxlength="7"
                required
              />
            </label>
            <div class="row">
              <button class="btn btn-primary" type="submit" disabled={busy}>
                {t('security.totpConfirm')}
              </button>
              <button class="btn" type="button" onclick={() => (setup = null)}>
                {t('common.cancel')}
              </button>
            </div>
          </div>
        </form>
      {/if}
    </div>

    <!-- Passkeys -->
    <div class="block">
      <div>
        <h3>{t('security.passkeysTitle')}</h3>
        <p class="hint">{t('security.passkeysHint')}</p>
      </div>
      {#if data.passkeys.length === 0}
        <p class="empty">{t('security.passkeysNone')}</p>
      {:else}
        <ul class="passkeys">
          {#each data.passkeys as pk (pk.id)}
            <li>
              {#if renaming === pk.id}
                <form class="rename" onsubmit={(e) => saveRename(e, pk.id)}>
                  <input
                    bind:value={renameValue}
                    maxlength="60"
                    required
                    aria-label={t('security.passkeyName')}
                  />
                  <button class="btn btn-sm btn-primary" type="submit">{t('common.save')}</button>
                  <button class="btn btn-sm" type="button" onclick={() => (renaming = null)}>
                    {t('common.cancel')}
                  </button>
                </form>
              {:else}
                <div class="pk-main">
                  <strong>{pk.name}</strong>
                  {#if pk.backedUp}<span class="badge">{t('security.passkeySynced')}</span>{/if}
                  <div class="hint">
                    {t('security.created', { date: formatDate(pk.createdAt) })} ·
                    {pk.lastUsedAt
                      ? t('security.lastUsed', { date: formatDate(pk.lastUsedAt) })
                      : t('security.neverUsed')}
                  </div>
                </div>
                <div class="row pk-actions">
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    onclick={() => ((renaming = pk.id), (renameValue = pk.name))}
                  >
                    {t('security.passkeyRename')}
                  </button>
                  <button
                    class="btn btn-sm btn-danger"
                    type="button"
                    disabled={busy}
                    onclick={() => removePasskey(pk.id, pk.name)}
                  >
                    {t('security.passkeyDelete')}
                  </button>
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if canPasskey && wrongHost && data}
        <div class="alert alert-warning">
          {t('security.passkeyWrongHost', {
            origin: data.passkeyOrigin,
            current: location.origin,
          })}
        </div>
      {/if}
      {#if canPasskey}
        <form class="add" onsubmit={addPasskey}>
          <input
            bind:value={passkeyName}
            maxlength="60"
            placeholder={t('security.passkeyName')}
            aria-label={t('security.passkeyName')}
          />
          <button class="btn btn-primary" type="submit" disabled={busy}>
            {t('security.passkeyAdd')}
          </button>
        </form>
      {:else}
        <p class="hint">{t('errors.passkey_unsupported')}</p>
      {/if}
    </div>

    <!-- Wiederherstellungscodes -->
    {#if mfaOn}
      <div class="block">
        <div class="block-head">
          <div>
            <h3>{t('security.recoveryTitle')}</h3>
            <p class="hint">{t('security.recoveryHint')}</p>
          </div>
          <button class="btn btn-sm" type="button" disabled={busy} onclick={askNewCodes}>
            {t('security.recoveryNew')}
          </button>
        </div>
        <p class={data.recoveryCodesLeft <= 3 ? 'warn' : 'muted'}>
          {t('security.recoveryLeft', { count: data.recoveryCodesLeft })}
          {#if data.recoveryCodesLeft <= 3}– {t('security.recoveryLow')}{/if}
        </p>
      </div>
    {/if}
  {/if}
</section>

<style>
  .head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .head h2 {
    margin: 0;
  }
  .head .badge {
    white-space: normal;
    text-align: left;
  }
  .intro {
    margin: 0;
  }
  h3 {
    font-size: 1rem;
    margin: 0 0 0.15rem;
  }
  .block {
    border-top: 1px solid var(--border);
    padding-top: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .block-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .hint {
    margin: 0;
  }
  .setup {
    display: grid;
    gap: 1rem;
  }
  @media (min-width: 600px) {
    .setup {
      grid-template-columns: auto 1fr;
      align-items: start;
    }
  }
  .qr-col p {
    margin: 0 0 0.5rem;
  }
  .qr {
    display: block;
    width: 200px;
    height: auto;
    max-width: 100%;
    background: #fff;
    padding: 0.5rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
  }
  .secret-row {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .secret {
    background: var(--surface-2);
    padding: 0.35rem 0.55rem;
    border-radius: var(--radius-sm);
    overflow-wrap: anywhere;
  }
  .code {
    font-family: var(--font-mono);
    font-size: 1.2rem;
    letter-spacing: 0.2em;
    max-width: 12rem;
  }
  .passkeys {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .passkeys li {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.6rem 0.75rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .pk-main {
    min-width: 0;
  }
  .pk-main strong {
    margin-right: 0.4rem;
  }
  .pk-actions {
    gap: 0.25rem;
  }
  .rename,
  .add {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    width: 100%;
  }
  .rename input,
  .add input {
    flex: 1 1 12rem;
    width: auto;
    min-width: 0;
  }
  .codes-box {
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 1rem;
    gap: 0.6rem;
  }
  .codes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
    gap: 0.35rem 1rem;
    margin: 0;
    padding-left: 1.5rem;
    font-size: 1.05rem;
  }
  .pw {
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 1rem;
    gap: 0.6rem;
  }
  .warn {
    color: var(--warning-text);
    margin: 0;
  }
  .muted {
    margin: 0;
  }
</style>
