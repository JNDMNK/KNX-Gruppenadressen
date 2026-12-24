<script lang="ts">
  import { onMount } from 'svelte';
  import {
    applyEtsImport,
    CsvImportError,
    parseEtsCsv,
    planHasContent,
    type CsvCollisionMode,
    type CsvImportSummary,
    type EtsImportData,
  } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let {
    editor,
    onclose,
    ondone,
    onets,
  }: {
    editor: PlanEditor;
    onclose: () => void;
    ondone?: (summary: CsvImportSummary) => void;
    /** Wechsel zum Import eines ETS-Projekts (.knxproj) */
    onets?: () => void;
  } = $props();

  const MAX_BYTES = 10 * 1024 * 1024;

  let dialog = $state<HTMLDialogElement | null>(null);
  let fileName = $state('');
  let data = $state<EtsImportData | null>(null);
  let error = $state('');
  let mode = $state<CsvCollisionMode>('skip');

  onMount(() => dialog?.showModal());

  /** ETS exportiert UTF-8 (mit BOM) oder – je nach Einstellung – Windows-1252 */
  function decode(buf: ArrayBuffer): string {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      return new TextDecoder('windows-1252').decode(buf);
    }
  }

  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    error = '';
    data = null;
    if (!file) return;
    fileName = file.name;
    if (file.size > MAX_BYTES) {
      error = t('csv.err_csv_too_large');
      return;
    }
    try {
      data = parseEtsCsv(decode(await file.arrayBuffer()));
    } catch (err) {
      error =
        err instanceof CsvImportError ? t(`csv.err_${err.code}`) : t('csv.err_csv_unknown_format');
    }
  }

  // Vorschau: wie viele Adressen sind schon belegt?
  const preview = $derived.by(() => {
    if (!data) return null;
    return applyEtsImport($state.snapshot(editor.plan), data, 'skip');
  });
  const schemeChange = $derived(
    !!data && data.scheme !== editor.plan.addressScheme && !planHasContent(editor.plan),
  );

  function run() {
    if (!data) return;
    const res = applyEtsImport($state.snapshot(editor.plan), data, mode);
    if ('error' in res) {
      error = t(`csv.err_${res.error}`);
      return;
    }
    editor.change((d) => {
      d.addressScheme = res.plan.addressScheme;
      d.overrides = res.plan.overrides;
      d.freeAddresses = res.plan.freeAddresses;
      d.groupNames = res.plan.groupNames;
    });
    ondone?.(res.summary);
    dialog?.close();
  }

  const warnText = (w: EtsImportData['warnings'][number]) =>
    t('csv.warnLine', { line: w.line, text: t(`csv.warn_${w.code}`, { value: w.value }) });
</script>

<dialog bind:this={dialog} class="dlg" {onclose} aria-labelledby="csv-imp-title">
  <form
    class="stack"
    onsubmit={(e) => {
      e.preventDefault();
      run();
    }}
  >
    <h2 id="csv-imp-title">{t('csv.importTitle')}</h2>
    <p class="muted small">{t('csv.importHint')}</p>
    {#if onets}
      <p class="small ets-hint">
        {t('ets.fromCsvHint')}
        <button class="btn btn-sm" type="button" onclick={onets}>{t('ets.importButton')}</button>
      </p>
    {/if}

    <label class="file">
      <span class="btn">{t('csv.chooseFile')}</span>
      <input type="file" accept=".csv,text/csv,text/plain" onchange={pick} />
      <span class="muted fname">{fileName || t('csv.noFile')}</span>
    </label>

    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

    {#if data && preview}
      <div class="col">
        <div>
          <strong>{t('csv.found', { count: data.addresses.length })}</strong>
          <span class="muted"
            >· {t('csv.formatLabel', { format: data.format })} · {t(
              `csv.scheme_${data.scheme}`,
            )}</span
          >
        </div>
        {#if 'error' in preview}
          <div class="alert alert-error">{t(`csv.err_${preview.error}`)}</div>
        {:else}
          <ul class="facts">
            <li>{t('csv.willAdd', { count: preview.summary.added })}</li>
            {#if preview.summary.skipped}<li>
                {t('csv.occupied', { count: preview.summary.skipped })}
              </li>{/if}
            {#if preview.summary.groupNames}<li>
                {t('csv.groupNames', { count: preview.summary.groupNames })}
              </li>{/if}
            {#if schemeChange}<li>{t('csv.schemeChange')}</li>{/if}
          </ul>
        {/if}
      </div>

      {#if !('error' in preview) && preview.summary.skipped}
        <fieldset>
          <legend>{t('csv.collisionTitle')}</legend>
          <label class="check"
            ><input type="radio" bind:group={mode} value="skip" />
            <span>{t('csv.collision_skip')}</span></label
          >
          <label class="check"
            ><input type="radio" bind:group={mode} value="overwrite" />
            <span>{t('csv.collision_overwrite')}</span></label
          >
        </fieldset>
      {/if}

      {#if data.warnings.length}
        <details class="warnings" open={data.warnings.length <= 5}>
          <summary>{t('csv.warnings', { count: data.warnings.length })}</summary>
          <ul>
            {#each data.warnings.slice(0, 50) as w, i (i)}<li>{warnText(w)}</li>{/each}
            {#if data.warnings.length > 50}<li>…</li>{/if}
          </ul>
        </details>
      {/if}
    {/if}

    <div class="row buttons">
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={() => dialog?.close()}>{t('common.cancel')}</button
      >
      <button
        class="btn btn-primary"
        type="submit"
        disabled={!data || !preview || 'error' in preview}>{t('csv.import')}</button
      >
    </div>
  </form>
</dialog>

<style>
  .dlg {
    width: min(600px, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    max-height: calc(100dvh - 2rem);
    overflow: auto;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .dlg::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .file {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    position: relative;
  }
  .file input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }
  .file:focus-within .btn {
    outline: 2px solid var(--focus, var(--primary));
    outline-offset: 2px;
  }
  .fname {
    overflow-wrap: anywhere;
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  legend {
    font-weight: 500;
    margin-bottom: 0.4rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .facts {
    margin: 0;
    padding-left: 1.2rem;
  }
  .warnings {
    font-size: 0.9rem;
    max-height: 14rem;
    overflow: auto;
  }
  .warnings summary {
    cursor: pointer;
    color: var(--warning-text, inherit);
  }
  .warnings ul {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .ets-hint {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
  }
  .buttons {
    flex-wrap: wrap;
  }
  .spacer {
    flex: 1;
  }
</style>
