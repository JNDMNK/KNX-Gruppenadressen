<script lang="ts">
  import { onMount } from 'svelte';
  import {
    buildEtsAppExport,
    buildEtsCsv,
    buildHomeAssistantYaml,
    buildLinkList,
    linkHints,
    csvFileName,
    etsAppFileName,
    haFileName,
    type CsvDelimiterName,
    type EtsCsvFormat,
  } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import { canUse } from '#lib/license.ts';
  import type { PlanEditor } from './editor.svelte';

  let { editor, onclose }: { editor: PlanEditor; onclose: () => void } = $props();

  const PREF_KEY = 'ga-planer.csvExport';
  type Target = 'ets' | 'ha' | 'etsapp';
  type Prefs = {
    format: EtsCsvFormat;
    delimiter: CsvDelimiterName;
    reserves: boolean;
    target: Target;
    appendRoom: boolean;
    deviceHints: boolean;
  };
  function loadPrefs(): Prefs {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Prefs>;
      return {
        format: p.format === '1/1' ? '1/1' : '3/1',
        delimiter: p.delimiter === 'comma' || p.delimiter === 'tab' ? p.delimiter : 'semicolon',
        reserves: p.reserves === true,
        target: p.target === 'ha' || p.target === 'etsapp' ? p.target : 'ets',
        appendRoom: p.appendRoom === true,
        deviceHints: p.deviceHints !== false,
      };
    } catch {
      return {
        format: '3/1',
        delimiter: 'semicolon',
        reserves: false,
        target: 'ets',
        appendRoom: false,
        deviceHints: true,
      };
    }
  }
  const init = loadPrefs();
  let format = $state<EtsCsvFormat>(init.format);
  let delimiter = $state<CsvDelimiterName>(init.delimiter);
  let reserves = $state(init.reserves);
  let target = $state<Target>(init.target);
  let appendRoom = $state(init.appendRoom);
  let deviceHints = $state(init.deviceHints);
  const hints = $derived(linkHints(buildLinkList(editor.readPlan, editor.result)));
  let copied = $state(false);
  let dialog = $state<HTMLDialogElement | null>(null);

  const out = $derived(
    buildEtsCsv(
      editor.plan,
      { format, delimiter, reserves, hints: deviceHints ? hints : undefined },
      editor.result,
    ),
  );
  const ha = $derived(
    target === 'ha'
      ? buildHomeAssistantYaml(editor.readPlan, editor.result, {
          appendRoom,
          projectName: editor.project.name,
        })
      : null,
  );
  const app = $derived(
    target === 'etsapp'
      ? buildEtsAppExport(
          editor.plan,
          {
            projectName: editor.project.name,
            customer: editor.project.customer ?? '',
            generator: `GA-Planer ${__APP_VERSION__}`,
            reserves,
          },
          editor.result,
        )
      : null,
  );
  const haCounts = $derived.by(() => {
    const m = new Map<string, number>();
    for (const e of ha?.entities ?? []) m.set(e.platform, (m.get(e.platform) ?? 0) + 1);
    return [...m.entries()];
  });
  const conflicts = $derived(editor.result.conflicts.length);

  onMount(() => dialog?.showModal());

  // Lizenzmodule: ETS-App-Export bzw. Exporte (CSV, Home Assistant)
  const allowed = $derived(target === 'etsapp' ? canUse('ets') : canUse('csv'));

  function download() {
    if (!allowed) return;
    localStorage.setItem(
      PREF_KEY,
      JSON.stringify({ format, delimiter, reserves, target, appendRoom, deviceHints }),
    );
    const blob =
      target === 'ha' && ha
        ? new Blob([ha.yaml], { type: 'text/yaml;charset=utf-8' })
        : target === 'etsapp' && app
          ? new Blob([app.json], { type: 'application/json;charset=utf-8' })
          : new Blob([out.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      target === 'ha'
        ? haFileName(editor.project.name)
        : target === 'etsapp'
          ? etsAppFileName(editor.project.name)
          : csvFileName(editor.project.name);
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    dialog?.close();
  }

  async function copy() {
    if (!ha) return;
    try {
      await navigator.clipboard.writeText(ha.yaml);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      copied = false;
    }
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
    <h2 id="csv-exp-title">{t('csv.exportDialogTitle')}</h2>
    {#if !allowed}
      <div class="alert alert-warning" role="status">{t('license.notIncluded')}</div>
    {/if}
    <div class="seg" role="radiogroup" aria-label={t('csv.target')}>
      <label class={{ on: target === 'ets' }}>
        <input type="radio" bind:group={target} value="ets" />{t('csv.targetEts')}
      </label>
      <label class={{ on: target === 'etsapp' }}>
        <input type="radio" bind:group={target} value="etsapp" />{t('etsApp.target')}
      </label>
      <label class={{ on: target === 'ha' }}>
        <input type="radio" bind:group={target} value="ha" />{t('ha.target')}
      </label>
    </div>
    {#if target === 'etsapp' && app}
      <p class="muted small">{t('etsApp.hint')}</p>
      <label class="check">
        <input type="checkbox" bind:checked={reserves} />
        {t('csv.includeReserves')}
      </label>
      <div class="col">
        <strong>
          {t('etsApp.count', {
            addresses: app.counts.addresses,
            devices: app.counts.devices,
            links: app.counts.links,
          })}
        </strong>
        {#if app.counts.unlinked}
          <span class="muted small">{t('etsApp.unlinked', { count: app.counts.unlinked })}</span>
        {/if}
      </div>
      {#if conflicts || app.duplicates.length || app.skipped.length || app.noAddress.length}
        <div class="alert alert-warning" role="alert">
          {#if conflicts}<div>{t('csv.exportConflicts', { count: conflicts })}</div>{/if}
          {#if app.duplicates.length}<div>
              {t('csv.exportDuplicates', { list: app.duplicates.slice(0, 5).join(', ') })}
            </div>{/if}
          {#if app.skipped.length}<div>
              {t('csv.exportSkipped', { list: app.skipped.slice(0, 5).join(', ') })}
            </div>{/if}
          {#if app.noAddress.length}<div>
              {t('etsApp.noAddress', { list: app.noAddress.slice(0, 5).join(', ') })}
            </div>{/if}
        </div>
      {/if}
      <details class="howto">
        <summary>{t('etsApp.howtoTitle')}</summary>
        <ol>
          <li>{t('etsApp.howto1')}</li>
          <li>{t('etsApp.howto2')}</li>
          <li>{t('etsApp.howto3')}</li>
        </ol>
      </details>
      <div class="row buttons">
        <span class="spacer"></span>
        <button class="btn" type="button" onclick={() => dialog?.close()}>
          {t('common.cancel')}
        </button>
        <button class="btn btn-primary" type="submit" disabled={!app.counts.addresses || !allowed}>
          {t('etsApp.download')}
        </button>
      </div>
    {:else if target === 'ha' && ha}
      <p class="muted small">{t('ha.hint')}</p>
      <label class="check">
        <input type="checkbox" bind:checked={appendRoom} />
        {t('ha.appendRoom')}
      </label>
      <div class="col">
        <strong>{t('ha.count', { count: ha.entities.length })}</strong>
        {#if haCounts.length}
          <span class="muted small">
            {haCounts.map(([p, n]) => `${n}× ${t(`ha.platform_${p}`)}`).join(' · ')}
          </span>
        {/if}
      </div>
      {#if ha.skipped.length}
        <div class="alert alert-warning" role="alert">
          {t('ha.skipped', {
            count: ha.skipped.length,
            list: ha.skipped.slice(0, 5).join(', ') + (ha.skipped.length > 5 ? ' …' : ''),
          })}
        </div>
      {/if}
      <details class="howto">
        <summary>{t('ha.preview')}</summary>
        <pre class="yaml">{ha.yaml}</pre>
      </details>
      <details class="howto">
        <summary>{t('ha.howtoTitle')}</summary>
        <ol>
          <li>{t('ha.howto1')}</li>
          <li>{t('ha.howto2')}</li>
          <li>{t('ha.howto3')}</li>
        </ol>
      </details>
      <div class="row buttons">
        <button class="btn" type="button" onclick={copy} disabled={!ha.entities.length || !allowed}>
          {copied ? t('ha.copied') : t('ha.copy')}
        </button>
        <span class="spacer"></span>
        <button class="btn" type="button" onclick={() => dialog?.close()}>
          {t('common.cancel')}
        </button>
        <button class="btn btn-primary" type="submit" disabled={!ha.entities.length || !allowed}>
          {t('ha.download')}
        </button>
      </div>
    {:else}
      <p class="muted small">{t('csv.exportHint')}</p>

      <fieldset>
        <legend>{t('csv.format')}</legend>
        <label class="check">
          <input type="radio" bind:group={format} value="3/1" />
          <span><strong>3/1</strong> – {t('csv.format31')}</span>
        </label>
        <label class="check">
          <input type="radio" bind:group={format} value="1/1" />
          <span><strong>1/1</strong> – {t('csv.format11')}</span>
        </label>
      </fieldset>

      <label>
        {t('csv.delimiter')}
        <select bind:value={delimiter}>
          <option value="semicolon">{t('csv.delimiter_semicolon')}</option>
          <option value="comma">{t('csv.delimiter_comma')}</option>
          <option value="tab">{t('csv.delimiter_tab')}</option>
        </select>
      </label>

      <label class="check">
        <input type="checkbox" bind:checked={reserves} />
        {t('csv.includeReserves')}
      </label>
      {#if hints.size}
        <label class="check">
          <input type="checkbox" bind:checked={deviceHints} />
          {t('links.hintEts')}
        </label>
      {/if}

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
        <button class="btn" type="button" onclick={() => dialog?.close()}>
          {t('common.cancel')}
        </button>
        <button class="btn btn-primary" type="submit" disabled={out.count === 0 || !allowed}>
          {t('csv.download')}
        </button>
      </div>
    {/if}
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
  .seg {
    display: flex;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .seg label {
    flex: 1;
    text-align: center;
    padding: 0.45rem 0.5rem;
    cursor: pointer;
    font-weight: 500;
    font-size: 0.92rem;
  }
  .seg label + label {
    border-left: 1px solid var(--border);
  }
  .seg label.on {
    background: var(--primary);
    color: var(--on-primary);
  }
  .seg input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .seg label:has(input:focus-visible) {
    outline: 2px solid var(--primary);
    outline-offset: -3px;
  }
  .yaml {
    margin: 0.5rem 0 0;
    max-height: 16rem;
    overflow: auto;
    font-family: var(--font-mono);
    font-size: 0.8rem;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.5rem;
    white-space: pre;
  }
</style>
