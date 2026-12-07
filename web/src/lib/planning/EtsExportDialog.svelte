<script lang="ts">
  import { onMount } from 'svelte';
  import {
    buildEtsCsv,
    csvFileName,
    type CsvDelimiterName,
    type EtsCsvFormat,
  } from '@ga-planer/shared';
  import { t } from '$lib/i18n';
  import type { PlanEditor } from './editor.svelte';

  let { editor, onclose }: { editor: PlanEditor; onclose: () => void } = $props();

  const PREF_KEY = 'ga-planer.csvExport';
  type Prefs = { format: EtsCsvFormat; delimiter: CsvDelimiterName; reserves: boolean };
  function loadPrefs(): Prefs {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Prefs>;
      return {
        format: p.format === '1/1' ? '1/1' : '3/1',
        delimiter: p.delimiter === 'comma' || p.delimiter === 'tab' ? p.delimiter : 'semicolon',
        reserves: p.reserves === true,
      };
    } catch {
      return { format: '3/1', delimiter: 'semicolon', reserves: false };
    }
  }
  const init = loadPrefs();
  let format = $state<EtsCsvFormat>(init.format);
  let delimiter = $state<CsvDelimiterName>(init.delimiter);
  let reserves = $state(init.reserves);
  let dialog = $state<HTMLDialogElement | null>(null);

  const out = $derived(buildEtsCsv(editor.plan, { format, delimiter, reserves }, editor.result));
  const conflicts = $derived(editor.result.conflicts.length);

  onMount(() => dialog?.showModal());

  function download() {
    localStorage.setItem(PREF_KEY, JSON.stringify({ format, delimiter, reserves }));
    const blob = new Blob([out.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvFileName(editor.project.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    dialog?.close();
  }
</script>

<dialog bind:this={dialog} class="dlg" {onclose} aria-labelledby="csv-exp-title">
  <form
    class="stack"
    method="dialog"
    onsubmit={(e) => {
      e.preventDefault();
      download();
    }}
  >
    <h2 id="csv-exp-title">{t('csv.exportTitle')}</h2>
    <p class="muted small">{t('csv.exportHint')}</p>

    <fieldset>
      <legend>{t('csv.format')}</legend>
      <label class="check"
        ><input type="radio" bind:group={format} value="3/1" />
        <span><strong>3/1</strong> – {t('csv.format31')}</span></label
      >
      <label class="check"
        ><input type="radio" bind:group={format} value="1/1" />
        <span><strong>1/1</strong> – {t('csv.format11')}</span></label
      >
    </fieldset>

    <label>
      {t('csv.delimiter')}
      <select bind:value={delimiter}>
        <option value="semicolon">{t('csv.delimiter_semicolon')}</option>
        <option value="comma">{t('csv.delimiter_comma')}</option>
        <option value="tab">{t('csv.delimiter_tab')}</option>
      </select>
    </label>

    <label class="check"
      ><input type="checkbox" bind:checked={reserves} /> {t('csv.includeReserves')}</label
    >

    <div class="col">
      <strong>{t('csv.exportCount', { count: out.count })}</strong>
    </div>
    {#if conflicts || out.duplicates.length || out.skipped.length}
      <div class="alert alert-warning" role="alert">
        {#if conflicts}<div>{t('csv.exportConflicts', { count: conflicts })}</div>{/if}
        {#if out.duplicates.length}<div>
            {t('csv.exportDuplicates', { list: out.duplicates.slice(0, 5).join(', ') })}
          </div>{/if}
        {#if out.skipped.length}<div>
            {t('csv.exportSkipped', { list: out.skipped.slice(0, 5).join(', ') })}
          </div>{/if}
      </div>
    {/if}

    <details class="howto">
      <summary>{t('csv.etsHowtoTitle')}</summary>
      <ol>
        <li>{t('csv.etsHowto1')}</li>
        <li>{t('csv.etsHowto2')}</li>
        <li>{t('csv.etsHowto3')}</li>
      </ol>
    </details>

    <div class="row buttons">
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={() => dialog?.close()}>{t('common.cancel')}</button
      >
      <button class="btn btn-primary" type="submit" disabled={out.count === 0}
        >{t('csv.download')}</button
      >
    </div>
  </form>
</dialog>

<style>
  .dlg {
    width: min(560px, calc(100vw - 2rem));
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
  .small {
    font-size: 0.88rem;
    margin: 0;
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
  .buttons {
    flex-wrap: wrap;
  }
  .spacer {
    flex: 1;
  }
</style>
