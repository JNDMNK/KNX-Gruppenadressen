<script lang="ts">
  import { zipSync } from 'fflate';
  import {
    KNXPROJ_REPORT_HEADER,
    knxprojFileName,
    MAX_KNXPROJ_FILES,
    MAX_KNXPROJ_UPLOAD_BYTES,
    type KnxprojReport,
    type KnxprojWarning,
  } from '@ga-planer/shared';
  import { apiUploadDownload, errorMessage } from '$lib/api';
  import { formatBytes } from '$lib/format';
  import { t } from '$lib/i18n';
  import type { PlanEditor } from './editor.svelte';

  let { editor, oncancel }: { editor: PlanEditor; oncancel: () => void } = $props();

  let mode = $state<'merge' | 'new'>('merge');
  let etsFile = $state<File | null>(null);
  let keepSignature = $state(false);
  let files = $state<File[]>([]);
  let busy = $state(false);
  let error = $state('');
  let report = $state<KnxprojReport | null>(null);

  /** Benötigte Produkte (Hersteller + Bestellnummer) aus den Aktoren mit Profil */
  const needed = $derived.by(() => {
    const m = new Map<string, { label: string; devices: string[] }>();
    for (const d of editor.plan.devices) {
      const p = d.profile;
      if (!p) continue;
      const key = `${p.manufacturer}|${p.orderNumber}`;
      const e = m.get(key) ?? {
        label: [p.manufacturer, p.product, p.orderNumber].filter(Boolean).join(' · '),
        devices: [],
      };
      e.devices.push(d.name);
      m.set(key, e);
    }
    return [...m.values()];
  });
  const withoutProfile = $derived(editor.plan.devices.filter((d) => !d.profile).length);
  const totalSize = $derived(files.reduce((n, f) => n + f.size, 0));
  const tooMany = $derived(files.length > MAX_KNXPROJ_FILES);
  const tooLarge = $derived(totalSize > MAX_KNXPROJ_UPLOAD_BYTES);

  function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    files = [...(input.files ?? [])];
    report = null;
    error = '';
  }

  function warningText(w: KnxprojWarning): string {
    return t(`knxproj.w_${w.code}`, {
      device: w.device ?? '',
      file: w.file ?? '',
      count: w.count ?? 0,
      detail: w.detail ?? '',
    });
  }

  function pickEts(e: Event) {
    etsFile = (e.currentTarget as HTMLInputElement).files?.[0] ?? null;
    report = null;
    error = '';
  }

  function save(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function readReport(headers: Headers): KnxprojReport {
    try {
      return JSON.parse(
        decodeURIComponent(headers.get(KNXPROJ_REPORT_HEADER) ?? ''),
      ) as KnxprojReport;
    } catch {
      return { addresses: 0, devices: 0, links: 0, warnings: [] };
    }
  }

  async function merge() {
    if (!etsFile) return;
    busy = true;
    error = '';
    report = null;
    try {
      await editor.flush();
      const { blob, headers } = await apiUploadDownload(
        `/api/projects/${editor.project.id}/export/ets-merge?keepSignature=${keepSignature ? 1 : 0}`,
        etsFile,
      );
      report = readReport(headers);
      save(blob, etsFile.name.replace(/\.knxproj$/i, '') + ' (GA-Planer).knxproj');
    } catch (e) {
      error = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  async function build() {
    busy = true;
    error = '';
    report = null;
    try {
      await editor.flush();
      const entries: Record<string, Uint8Array> = {};
      for (const f of files) {
        let name = f.name;
        for (let i = 2; entries[name]; i++) name = `${i}-${f.name}`;
        entries[name] = new Uint8Array(await f.arrayBuffer());
      }
      // ohne Komprimierung: Produktdateien sind bereits ZIP-Archive
      const zip = zipSync(entries, { level: 0 });
      const { blob, headers } = await apiUploadDownload(
        `/api/projects/${editor.project.id}/export/knxproj`,
        new Blob([zip], { type: 'application/zip' }),
      );
      report = readReport(headers);
      save(blob, knxprojFileName(editor.project.name));
    } catch (e) {
      error = errorMessage(e);
    } finally {
      busy = false;
    }
  }
</script>

<div class="alert alert-warning" role="note">
  <strong class="badge">{t('knxproj.badge')}</strong>
  {t('knxproj.warning')}
</div>
<fieldset class="modes">
  <label class="check"
    ><input type="radio" bind:group={mode} value="merge" onchange={() => (report = null)} />
    {t('knxproj.modeMerge')}</label
  >
  <label class="check"
    ><input type="radio" bind:group={mode} value="new" onchange={() => (report = null)} />
    {t('knxproj.modeNew')}</label
  >
</fieldset>

{#if mode === 'merge'}
  <p class="muted small">{t('knxproj.mergeHint')}</p>
  <label>
    {t('knxproj.mergeFile')}
    <input type="file" accept=".knxproj" onchange={pickEts} disabled={busy} />
  </label>
  <label class="check small"
    ><input type="checkbox" bind:checked={keepSignature} /> {t('knxproj.keepSignature')}</label
  >
{:else}
  <p class="muted small">{t('knxproj.contents')}</p>

  <div class="col">
    <strong>{t('knxproj.needed')}</strong>
    {#if needed.length}
      <ul class="needed">
        {#each needed as n (n.label)}
          <li>{n.label} <span class="muted">({n.devices.join(', ')})</span></li>
        {/each}
      </ul>
      <span class="muted small">{t('knxproj.neededHint')}</span>
    {:else}
      <span class="muted small">{t('knxproj.noDevices')}</span>
    {/if}
    {#if withoutProfile}
      <span class="muted small">{t('knxproj.noProfile', { count: withoutProfile })}</span>
    {/if}
  </div>

  {#if needed.length}
    <label>
      {t('knxproj.files')}
      <input type="file" accept=".knxprod,.zip" multiple onchange={pick} disabled={busy} />
    </label>
    {#if files.length}
      <span class="muted small"
        >{t('knxproj.selected', { count: files.length, size: formatBytes(totalSize) })}</span
      >
    {/if}
    {#if tooMany}
      <div class="alert alert-error" role="alert">{t('errors.knxproj_too_many_files')}</div>
    {:else if tooLarge}
      <div class="alert alert-error" role="alert">{t('errors.fst_err_ctp_body_too_large')}</div>
    {/if}
  {/if}
{/if}

<details class="howto">
  <summary>{t('knxproj.howtoTitle')}</summary>
  <p class="small">{t('knxproj.limits')}</p>
  <ol>
    <li>{t('knxproj.howto1')}</li>
    <li>{t('knxproj.howto2')}</li>
    <li>{t(mode === 'merge' ? 'knxproj.mergeHowto3' : 'knxproj.howto3')}</li>
  </ol>
</details>

{#if error}
  <div class="alert alert-error" role="alert">{error}</div>
{/if}
{#if report}
  <div class="alert alert-success" role="status">
    {t(mode === 'merge' ? 'knxproj.mergeDone' : 'knxproj.done', {
      addresses: report.addresses,
      devices: report.devices,
      links: report.links,
    })}
  </div>
  {#if report.warnings.length}
    <div class="col">
      <strong>{t('knxproj.warnings')}</strong>
      <ul class="warnings small">
        {#each report.warnings as w, i (i)}
          <li>{warningText(w)}</li>
        {/each}
      </ul>
    </div>
  {/if}
{/if}

<div class="row buttons">
  {#if editor.dirty}<span class="muted small">{t('knxproj.unsaved')}</span>{/if}
  <span class="spacer"></span>
  <button class="btn" type="button" onclick={oncancel}>{t('common.close')}</button>
  {#if mode === 'merge'}
    <button class="btn btn-primary" type="button" onclick={merge} disabled={busy || !etsFile}
      >{busy ? t('knxproj.building') : t('knxproj.mergeBuild')}</button
    >
  {:else}
    <button
      class="btn btn-primary"
      type="button"
      onclick={build}
      disabled={busy || tooMany || tooLarge}
      >{busy ? t('knxproj.building') : t('knxproj.build')}</button
    >
  {/if}
</div>

<style>
  .modes {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 1.2rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .badge {
    display: inline-block;
    text-transform: uppercase;
    font-size: 0.72rem;
    letter-spacing: 0.04em;
    margin-right: 0.35rem;
  }
  .needed,
  .warnings {
    margin: 0;
    padding-left: 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .needed {
    font-size: 0.9rem;
  }
  .howto {
    font-size: 0.9rem;
  }
  .howto summary {
    cursor: pointer;
  }
  .howto ol {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
  }
  .howto p {
    margin: 0.5rem 0 0;
  }
  .buttons {
    flex-wrap: wrap;
    align-items: center;
  }
  .spacer {
    flex: 1;
  }
</style>
