<script lang="ts">
  import { onMount } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import type { ProjectDetail, ProjectFunctions } from '@ga-planer/shared';
  import Icon from '$lib/components/Icon.svelte';
  import { apiGet, errorMessage } from '$lib/api';
  import { t } from '$lib/i18n';
  import AddressView from '$lib/planning/AddressView.svelte';
  import BuildingEditor from '$lib/planning/BuildingEditor.svelte';
  import { PlanEditor } from '$lib/planning/editor.svelte';
  import RoomConfigurator from '$lib/planning/RoomConfigurator.svelte';
  import ProjectPanel from '$lib/planning/ProjectPanel.svelte';
  import VersionsPanel from '$lib/planning/VersionsPanel.svelte';
  import EtsExportDialog from '$lib/planning/EtsExportDialog.svelte';
  import EtsImportDialog from '$lib/planning/EtsImportDialog.svelte';
  import type { CsvImportSummary } from '@ga-planer/shared';

  type Tab = 'rooms' | 'addresses' | 'building' | 'versions' | 'project';

  const id = $derived(page.params.id ?? '');
  let editor = $state<PlanEditor | null>(null);
  let fns = $state<ProjectFunctions>({ guideline: null, functions: [] });
  let error = $state('');
  let tab = $state<Tab>('rooms');
  let csvDialog = $state<'export' | 'import' | null>(null);
  let importMsg = $state('');

  function imported(s: CsvImportSummary) {
    importMsg = t('csv.importDone', {
      added: s.added,
      updated: s.updated,
      skipped: s.skipped,
    });
    tab = 'addresses';
  }

  async function loadFunctions() {
    try {
      fns = await apiGet<ProjectFunctions>(`/api/projects/${id}/functions`);
    } catch {
      fns = { guideline: null, functions: [] };
    }
  }

  async function load() {
    error = '';
    try {
      const [p] = await Promise.all([
        apiGet<ProjectDetail>(`/api/projects/${id}`),
        loadFunctions(),
      ]);
      editor = new PlanEditor(p);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  function isEditable(el: EventTarget | null): boolean {
    const e = el as HTMLElement | null;
    return !!e && (e.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName));
  }

  function onkeydown(e: KeyboardEvent) {
    if (!editor || !(e.ctrlKey || e.metaKey) || isEditable(e.target)) return;
    const k = e.key.toLowerCase();
    if (k === 'z' && !e.shiftKey) {
      e.preventDefault();
      editor.undo();
    } else if ((k === 'z' && e.shiftKey) || k === 'y') {
      e.preventDefault();
      editor.redo();
    }
  }

  function onbeforeunload(e: BeforeUnloadEvent) {
    if (editor?.dirty) {
      void editor.flush();
      e.preventDefault();
    }
  }

  beforeNavigate(() => {
    if (editor?.dirty) void editor.flush();
  });

  const stateLabel = $derived(editor ? t(`plan.${editor.saveState}`) : '');
  const tabs: Tab[] = ['rooms', 'addresses', 'building', 'versions', 'project'];
  const tabLabel = (x: Tab) => t(`plan.tab${x[0]!.toUpperCase()}${x.slice(1)}`);
  const leftTab = $derived<Tab>(tab === 'addresses' ? 'rooms' : tab);
</script>

<svelte:window {onkeydown} {onbeforeunload} />
<svelte:head
  ><title>{editor?.project.name ?? t('projects.title')} · {t('app.name')}</title></svelte:head
>

<div class="stack">
  <a href="/projects">← {t('projects.back')}</a>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if editor}
    {@const p = editor.project}
    <div class="page-head">
      <div class="titles">
        <h1>{p.name}</h1>
        <div class="row sub">
          {#if p.customer}<span class="muted">{p.customer}</span>{/if}
          {#if p.access !== 'owner'}<span class="badge">{t(`projects.access_${p.access}`)}</span
            >{/if}
          {#if p.access === 'owner' && p.sharing !== 'private'}<span class="badge badge-green"
              >{t(`projects.sharing_${p.sharing}`)}</span
            >{/if}
          {#if p.archived}<span class="badge">{t('projects.archived')}</span>{/if}
          <span class="muted small"
            >{t('projects.addresses', { count: editor.result.addresses.length })}</span
          >
        </div>
      </div>
      <div class="row tools">
        {#if !editor.readOnly}
          <button
            class="btn btn-sm"
            type="button"
            title={t('csv.importTitle')}
            onclick={() => (csvDialog = 'import')}
          >
            <Icon name="upload" size={18} /><span class="lbl">{t('csv.importShort')}</span>
          </button>
        {/if}
        <button
          class="btn btn-sm"
          type="button"
          title={t('csv.exportTitle')}
          disabled={editor.result.addresses.length === 0}
          onclick={() => (csvDialog = 'export')}
        >
          <Icon name="download" size={18} /><span class="lbl">{t('csv.exportShort')}</span>
        </button>
        <a
          class="btn btn-sm"
          href={`/projects/${p.id}/print`}
          title={t('print.title')}
          onclick={() => editor?.flush()}
        >
          <Icon name="print" size={18} /><span class="lbl">{t('print.button')}</span>
        </a>
        {#if !editor.readOnly}
          <span class="save {editor.saveState}" role="status" aria-live="polite">{stateLabel}</span>
          <button
            class="btn btn-sm"
            type="button"
            title={t('plan.undoHint')}
            aria-label={t('plan.undo')}
            disabled={!editor.canUndo}
            onclick={() => editor?.undo()}
          >
            <Icon name="undo" size={18} />
          </button>
          <button
            class="btn btn-sm"
            type="button"
            title={t('plan.redoHint')}
            aria-label={t('plan.redo')}
            disabled={!editor.canRedo}
            onclick={() => editor?.redo()}
          >
            <Icon name="redo" size={18} />
          </button>
        {/if}
      </div>
    </div>

    {#if importMsg}
      <div class="alert alert-success row" role="status">
        <span>{importMsg}</span>
        <span class="spacer"></span>
        <button class="btn btn-sm" type="button" onclick={() => (importMsg = '')}
          >{t('common.close')}</button
        >
      </div>
    {/if}
    {#if csvDialog === 'export'}
      <EtsExportDialog {editor} onclose={() => (csvDialog = null)} />
    {:else if csvDialog === 'import'}
      <EtsImportDialog {editor} onclose={() => (csvDialog = null)} ondone={imported} />
    {/if}

    {#if editor.saveState === 'conflict'}
      <div class="alert alert-error row" role="alert">
        <span>{t('plan.conflict')}</span>
        <button class="btn btn-sm" type="button" onclick={load}>{t('plan.reload')}</button>
      </div>
    {/if}
    {#if editor.readOnly}<div class="alert alert-warning">{t('plan.readOnly')}</div>{/if}

    <div class="tabs ptabs" role="tablist">
      {#each tabs as x (x)}
        <button
          type="button"
          role="tab"
          class:active={tab === x}
          class:addr-tab={x === 'addresses'}
          aria-selected={tab === x}
          onclick={() => (tab = x)}
        >
          {tabLabel(x)}
          {#if x === 'addresses' && editor.result.conflicts.length}<span class="warn">⚠</span>{/if}
        </button>
      {/each}
    </div>

    <div class="layout" class:show-addresses={tab === 'addresses'}>
      <div class="left">
        {#if leftTab === 'rooms'}
          {#if !editor.readOnly && fns.functions.length === 0}
            <div class="alert alert-warning row">
              <span>{t('plan.noFunctions')}</span>
              <button class="btn btn-sm" type="button" onclick={() => (tab = 'project')}
                >{t('plan.chooseGuideline')}</button
              >
            </div>
          {/if}
          <RoomConfigurator {editor} functions={fns.functions} />
        {:else if leftTab === 'building'}
          <section class="card"><BuildingEditor {editor} /></section>
        {:else if leftTab === 'versions'}
          <section class="card"><VersionsPanel {editor} /></section>
        {:else}
          <section class="card"><ProjectPanel {editor} onguideline={loadFunctions} /></section>
        {/if}
      </div>
      <div class="right">
        <section class="card">
          <h2 class="ahead">{t('plan.tabAddresses')}</h2>
          <AddressView {editor} />
        </section>
      </div>
    </div>
  {:else if !error}
    <p class="muted">{t('common.loading')}</p>
  {/if}
</div>

<style>
  .titles {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    min-width: 0;
  }
  .sub {
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .small {
    font-size: 0.85rem;
  }
  .tools {
    gap: 0.35rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  .tools .btn {
    gap: 0.35rem;
  }
  .spacer {
    flex: 1;
  }
  @media (max-width: 600px) {
    .tools .lbl {
      display: none;
    }
  }
  .save {
    font-size: 0.85rem;
    color: var(--text-muted);
    margin-right: 0.25rem;
  }
  .save.error,
  .save.conflict {
    color: var(--danger);
  }
  .warn {
    color: var(--danger);
    margin-left: 0.25rem;
  }
  @media (max-width: 480px) {
    .ptabs {
      gap: 0;
    }
    .ptabs button {
      padding: 0.6rem 0.4rem;
      font-size: 0.88rem;
      flex: 1 1 auto;
    }
  }
  .layout {
    display: grid;
    gap: 1rem;
    align-items: start;
  }
  .left {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    min-width: 0;
  }
  .right {
    min-width: 0;
  }
  .ahead {
    margin-bottom: 0.75rem;
  }
  /* Handy: nur der gewählte Tab */
  .layout .right {
    display: none;
  }
  .layout.show-addresses .left {
    display: none;
  }
  .layout.show-addresses .right {
    display: block;
  }
  /* Desktop: Positionen links, Adressvorschau rechts */
  @media (min-width: 1100px) {
    .layout {
      grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    }
    .layout .left,
    .layout.show-addresses .left {
      display: flex;
    }
    .layout .right {
      display: block;
      position: sticky;
      top: 1rem;
      max-height: calc(100dvh - 2rem);
      overflow: auto;
    }
    .addr-tab {
      display: none;
    }
  }
</style>
