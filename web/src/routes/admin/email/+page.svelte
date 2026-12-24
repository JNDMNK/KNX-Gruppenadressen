<script lang="ts">
  import { onMount } from 'svelte';
  import type { SmtpSettingsView } from '@ga-planer/shared';
  import { api, apiDelete, apiGet, apiPost, errorMessage, ApiFailure } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let view = $state<SmtpSettingsView | null>(null);
  let host = $state('');
  let port = $state(587);
  let security = $state<'none' | 'starttls' | 'ssl'>('starttls');
  let username = $state('');
  let password = $state('');
  let clearPassword = $state(false);
  let fromName = $state('GA-Planer');
  let fromEmail = $state('');
  let error = $state('');
  let msg = $state('');
  let busy = $state(false);

  let testTo = $state(session.user?.email ?? '');
  let testMsg = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  let testing = $state(false);

  function apply(v: SmtpSettingsView) {
    view = v;
    host = v.host;
    port = v.port;
    security = v.security;
    username = v.username;
    fromName = v.fromName;
    fromEmail = v.fromEmail;
    password = '';
    clearPassword = false;
  }

  onMount(async () => {
    try {
      apply(await apiGet<SmtpSettingsView>('/api/admin/settings/smtp'));
    } catch (e) {
      error = errorMessage(e);
    }
  });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = msg = '';
    busy = true;
    try {
      const body: Record<string, unknown> = { host, port, security, username, fromName, fromEmail };
      if (password) body.password = password;
      else if (clearPassword) body.password = '';
      apply(await api<SmtpSettingsView>('PUT', '/api/admin/settings/smtp', body));
      await session.refresh();
      msg = t('common.saved');
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function sendTest(e: SubmitEvent) {
    e.preventDefault();
    testMsg = null;
    testing = true;
    try {
      await apiPost('/api/admin/settings/smtp/test', { to: testTo });
      testMsg = { kind: 'success', text: t('admin.testSent') };
    } catch (err) {
      const detail =
        err instanceof ApiFailure &&
        err.details &&
        typeof err.details === 'object' &&
        'message' in err.details
          ? ` (${String((err.details as { message: unknown }).message)})`
          : '';
      testMsg = { kind: 'error', text: errorMessage(err) + detail };
    } finally {
      testing = false;
    }
  }

  async function removeSmtp() {
    const ok = await confirmDialog({
      title: t('admin.smtpRemove'),
      message: t('admin.smtpRemoveConfirm'),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      apply(await apiDelete<SmtpSettingsView>('/api/admin/settings/smtp'));
      await session.refresh();
    } catch (e) {
      error = errorMessage(e);
    }
  }

  function onSecurityChange() {
    if (security === 'ssl' && port === 587) port = 465;
    if (security === 'starttls' && port === 465) port = 587;
  }
</script>

<svelte:head><title>{t('admin.email')} · {t('app.name')}</title></svelte:head>

{#if view && !view.configured}<div class="alert alert-warning">{t('admin.notConfigured')}</div>{/if}

<div class="grid-2">
  <form class="card stack" onsubmit={save}>
    <h2>{t('admin.smtpTitle')}</h2>
    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
    {#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}
    <div class="form-row">
      <label>
        {t('admin.smtpHost')}
        <input bind:value={host} required placeholder="smtp.example.de" autocomplete="off" />
      </label>
      <label>
        {t('admin.smtpSecurity')}
        <select bind:value={security} onchange={onSecurityChange}>
          <option value="starttls">{t('admin.securityStarttls')}</option>
          <option value="ssl">{t('admin.securitySsl')}</option>
          <option value="none">{t('admin.securityNone')}</option>
        </select>
      </label>
      <label>
        {t('admin.smtpPort')}
        <input bind:value={port} type="number" min="1" max="65535" required />
      </label>
    </div>
    <span class="hint">{t('admin.portHint')}</span>
    <div class="form-row">
      <label>
        {t('admin.smtpUser')}
        <input bind:value={username} autocomplete="off" />
      </label>
      <label>
        {t('admin.smtpPassword')}
        <input
          bind:value={password}
          type="password"
          autocomplete="new-password"
          disabled={clearPassword}
        />
      </label>
    </div>
    {#if view?.passwordSet}
      <span class="hint">{t('admin.smtpPasswordSet')}</span>
      <label class="switch-row">
        <input type="checkbox" bind:checked={clearPassword} />
        <span>{t('admin.smtpPasswordClear')}</span>
      </label>
    {/if}
    <div class="form-row">
      <label>
        {t('admin.fromName')}
        <input bind:value={fromName} maxlength="120" />
      </label>
      <label>
        {t('admin.fromEmail')}
        <input bind:value={fromEmail} type="email" required />
      </label>
    </div>
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.save')}</button>
      {#if view?.configured}
        <button class="btn btn-danger" type="button" onclick={removeSmtp}>
          {t('admin.smtpRemove')}
        </button>
      {/if}
    </div>
  </form>

  <form class="card stack" onsubmit={sendTest}>
    <h2>{t('admin.testTitle')}</h2>
    {#if testMsg}<div class="alert alert-{testMsg.kind}" role="status">{testMsg.text}</div>{/if}
    <label>
      {t('admin.testTo')}
      <input bind:value={testTo} type="email" required />
    </label>
    <div>
      <button class="btn" type="submit" disabled={testing || !view?.configured}>
        {t('admin.testSend')}
      </button>
    </div>
  </form>
</div>
