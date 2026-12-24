<script lang="ts">
  import { onMount } from 'svelte';
  import type { BackupView, BackupsOverview } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPost, apiUpload, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatBytes, formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';

  let data = $state<BackupsOverview | null>(null);
  let error = $state('');
  let msg = $state('');
  let busy = $state(false);
  let restarting = $state(false);

  async function load() {
    data = await apiGet<BackupsOverview>('/api/admin/backups');
  }
  onMount(() => load().catch((e) => (error = errorMessage(e))));

  async function run(fn: () => Promise<void>) {
    error = msg = '';
    busy = true;
    try {
      await fn();
    } catch (e) {
      error = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  const createNow = () =>
    run(async () => {
      await apiPost('/api/admin/backups');
      await load();
      msg = t('admin.backupCreated');
    });

  function upload(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    void run(async () => {
      await apiUpload('/api/admin/backups/upload', file);
      await load();
      msg = t('admin.backupUploaded');
    });
  }

  async function remove(b: BackupView) {
    const ok = await confirmDialog({
      title: t('admin.backupDelete'),
      message: t('admin.backupDeleteConfirm', { name: b.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (ok)
      void run(async () => {
        data = await apiDelete<BackupsOverview>(`/api/admin/backups/${b.name}`);
      });
  }

  async function restore(b: BackupView) {
    const ok = await confirmDialog({
      title: t('admin.backupRestore'),
      message: t('admin.backupRestoreConfirm', { date: formatDateTime(b.createdAt) }),
      confirmLabel: t('admin.backupRestore'),
      danger: true,
    });
    if (!ok) return;
    await run(async () => {
      data = await apiPost<BackupsOverview>(`/api/admin/backups/${b.name}/restore`);
    });
    if (data?.restorePending) await restart();
  }

  const cancelRestore = () =>
    run(async () => {
      data = await apiDelete<BackupsOverview>('/api/admin/restore');
    });

  async function restart() {
    error = msg = '';
    restarting = true;
    try {
      await apiPost('/api/admin/restart');
    } catch {
      /* Verbindung bricht beim Neustart ab */
    }
    // Warten, bis der Server wieder antwortet (max. 2 Minuten)
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < 120; i++) {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (res.ok) {
          location.reload();
          return;
        }
      } catch {
        /* noch nicht erreichbar */
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
    restarting = false;
    error = t('admin.restartHint');
  }
</script>

<svelte:head><title>{t('admin.backups')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}
  {#if restarting}
    <div class="alert alert-warning" role="status" aria-live="polite">
      {t('admin.restarting')}
    </div>
  {/if}

  {#if data}
    {#if data.restorePending && !restarting}
      <div class="alert alert-warning stack" role="alert">
        <span>{t('admin.restorePending')}</span>
        <div class="row">
          <button class="btn btn-primary btn-sm" type="button" onclick={restart}>
            {t('admin.restartNow')}
          </button>
          <button class="btn btn-sm" type="button" onclick={cancelRestore}>
            {t('admin.restartCancel')}
          </button>
        </div>
        <span class="hint">{t('admin.restartHint')}</span>
      </div>
    {/if}

    <section class="card stack">
      <div class="page-head">
        <h2>{t('admin.backups')}</h2>
        <div class="row">
          <label class="btn upload">
            {t('admin.backupUpload')}
            <input
              type="file"
              accept=".db,.sqlite,.sqlite3,application/octet-stream"
              onchange={upload}
              disabled={busy}
            />
          </label>
          <button class="btn btn-primary" type="button" onclick={createNow} disabled={busy}>
            {t('admin.backupNow')}
          </button>
        </div>
      </div>
      <p class="hint">{t('admin.backupsIntro', { dir: data.directory })}</p>
      <p class="hint">
        {data.keep > 0 ? t('admin.autoBackupOn', { keep: data.keep }) : t('admin.autoBackupOff')}
      </p>

      {#if data.backups.length === 0}
        <p class="empty">{t('admin.noBackups')}</p>
      {:else}
        <div class="table-wrap">
          <table class="data">
            <thead>
              <tr>
                <th>{t('admin.colDate')}</th>
                <th>{t('admin.colKind')}</th>
                <th>{t('admin.colSize')}</th>
                <th><span class="sr-only">{t('common.actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {#each data.backups as b (b.name)}
                <tr>
                  <td data-label={t('admin.colDate')}>
                    {formatDateTime(b.createdAt)}
                    <div class="hint mono name">{b.name}</div>
                  </td>
                  <td data-label={t('admin.colKind')}>
                    <span class="badge">{t(`admin.kind_${b.kind}`)}</span>
                  </td>
                  <td data-label={t('admin.colSize')}>{formatBytes(b.size)}</td>
                  <td class="actions">
                    <a
                      class="btn btn-sm"
                      href="/api/admin/backups/{b.name}"
                      download
                      data-sveltekit-preload-data="false"
                      data-sveltekit-reload
                    >
                      {t('admin.backupDownload')}
                    </a>
                    <button
                      class="btn btn-sm"
                      type="button"
                      disabled={busy || restarting}
                      onclick={() => restore(b)}
                    >
                      {t('admin.backupRestore')}
                    </button>
                    <button
                      class="btn btn-sm btn-danger"
                      type="button"
                      disabled={busy}
                      onclick={() => remove(b)}
                    >
                      {t('admin.backupDelete')}
                    </button>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .page-head h2 {
    margin: 0;
  }
  .hint {
    margin: 0;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .upload {
    position: relative;
    overflow: hidden;
  }
  .upload input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .upload:focus-within {
    outline: 3px solid var(--focus);
    outline-offset: 2px;
  }
</style>
