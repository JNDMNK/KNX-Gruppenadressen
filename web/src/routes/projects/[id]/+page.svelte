<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { beforeNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import type { ProjectDetail, ProjectFunctions } from '@ga-planer/shared';
  import Icon from '#lib/components/Icon.svelte';
  import { apiGet, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import AddressView from '#lib/planning/AddressView.svelte';
  import BuildingEditor from '#lib/planning/BuildingEditor.svelte';
  import { PlanEditor } from '#lib/planning/editor.svelte.ts';
  import { ProjectPresence } from '#lib/planning/presence.svelte.ts';
  import RoomConfigurator from '#lib/planning/RoomConfigurator.svelte';
  import TasksOverview from '#lib/planning/TasksOverview.svelte';
  import ProjectPanel from '#lib/planning/ProjectPanel.svelte';
  import VersionsPanel from '#lib/planning/VersionsPanel.svelte';
  import SharesPanel from '#lib/planning/SharesPanel.svelte';
  import TopologyPanel from '#lib/planning/TopologyPanel.svelte';
  import DevicesPanel from '#lib/planning/DevicesPanel.svelte';
  import EtsExportDialog from '#lib/planning/EtsExportDialog.svelte';
  import EtsProjectImport from '#lib/planning/EtsProjectImport.svelte';
  import EtsImportDialog from '#lib/planning/EtsImportDialog.svelte';
  import type { CsvImportSummary } from '@ga-planer/shared';

  type Tab = 'rooms' | 'addresses' | 'building' | 'devices' | 'topology' | 'versions' | 'project';

  const id = $derived(page.params.id ?? '');
  let editor = $state<PlanEditor | null>(null);
  const NO_FNS: ProjectFunctions = {
    guideline: null,
    functions: [],
    roomTemplates: [],
    guidelineEditable: false,
  };
  let fns = $state<ProjectFunctions>(NO_FNS);
  let error = $state('');
  let tab = $state<Tab>('rooms');
  let csvDialog = $state<'export' | 'import' | 'ets' | null>(null);
  let importMsg = $state('');
  let presence = $state<ProjectPresence | null>(null);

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
      fns = NO_FNS;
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
      if (!presence) {
        presence = new ProjectPresence(id);
        presence.start();
      } else void presence.ping();
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);
  onMount(() => {
    document.body.classList.add('wide-content');
    return () => document.body.classList.remove('wide-content');
  });
  onDestroy(() => presence?.stop());

  const timeFmt = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
  function joinNames(names: string[]): string {
    const u = [...new Set(names)];
    return u.length > 1
      ? `${u.slice(0, -1).join(', ')} ${t('presence.and')} ${u.at(-1)}`
      : (u[0] ?? '');
  }
  const editors = $derived(presence?.others.filter((o) => !o.self && o.editing) ?? []);
  const viewers = $derived(presence?.others.filter((o) => !o.self && !o.editing) ?? []);
  const selfElsewhere = $derived(presence?.others.some((o) => o.self) ?? false);
  // Jemand anderes hat gespeichert, während hier nichts Ungespeichertes ansteht
  const remoteChanged = $derived(
    !!editor &&
      !!presence?.remote &&
      presence.remote.revision > editor.revision &&
      editor.saveState === 'saved',
  );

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

  beforeNavigate(({ shallow, type }) => {
    if (shallow && type === 'goto') return;
    if (editor?.dirty) void editor.flush();
  });

  const stateLabel = $derived(editor ? t(`plan.${editor.saveState}`) : '');
  const tabs: Tab[] = [
    'rooms',
    'addresses',
    'building',
    'devices',
    'topology',
    'versions',
    'project',
  ];
  const tabLabel = (x: Tab) => t(`plan.tab${x[0]!.toUpperCase()}${x.slice(1)}`);
  const leftTab = $derived<Tab>(tab === 'addresses' ? 'rooms' : tab);

  // Stand des Projekts für die Statuszeile im Kopf
  const status = $derived.by(() => {
    if (!editor) return null;
    const checks = editor.checks;
    return {
      conflicts: editor.result.conflicts.length,
      warnings: checks.filter((c) => c.level === 'warning').length,
      infos: checks.filter((c) => c.level === 'info' && c.type !== 'no_channel').length,
      noChannel: Number(checks.find((c) => c.type === 'no_channel')?.params.count ?? 0),
      tasks: editor.plan.tasks.filter((x) => !x.done).length,
    };
  });
  let checksSignal = $state(0);
  // Handy: Reiter in einer wischbaren Zeile, der aktive bleibt sichtbar
  let tabsEl = $state<HTMLElement>();
  $effect(() => {
    void tab;
    // nur auf schmalen Bildschirmen: erzwingt sonst bei jedem Wechsel ein Layout der ganzen Seite
    if (!tabsEl || !matchMedia('(max-width: 900px)').matches) return;
    tabsEl
      .querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  function showChecks() {
    tab = 'addresses';
    checksSignal++;
  }

  // PC: Adressliste nur neben den Räumen (abschaltbar); andere Reiter nutzen die volle Breite
  const SIDE_KEY = 'ga-planer.sideAddresses';
  let sideAddresses = $state(true);
  onMount(() => {
    sideAddresses = localStorage.getItem(SIDE_KEY) !== '0';
  });
  function toggleSide() {
    sideAddresses = !sideAddresses;
    localStorage.setItem(SIDE_KEY, sideAddresses ? '1' : '0');
  }
</script>

<svelte:window {onkeydown} {onbeforeunload} />

<svelte:head>
  <title>{editor?.project.name ?? t('projects.title')} · {t('app.name')}</title>
</svelte:head>

<div class="stack">
  <a class="back" href="/projects">← {t('projects.back')}</a>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if editor}
    {const p = $derived(editor.project)}
    <div class="page-head">
      <div class="titles">
        <div class="trow">
          <a
            class="back-icon"
            href="/projects"
            aria-label={t('projects.back')}
            title={t('projects.back')}
          >
            ←
          </a>
          <h1>{p.name}</h1>
        </div>
        <div class="row sub">
          {#if p.customer}<span class="muted">{p.customer}</span>{/if}
          {#if p.access !== 'owner'}<span class="badge">
              {t(`projects.access_${p.access}`)}
            </span>{/if}
          {#if p.access === 'owner' && p.sharing !== 'private'}<span class="badge badge-green">
              {t(`projects.sharing_${p.sharing}`)}
            </span>{/if}
          {#if p.archived}<span class="badge">{t('projects.archived')}</span>{/if}
          <span class="muted small">
            {t('projects.addresses', { count: editor.result.addresses.length })}
          </span>
          {#if status && editor.result.addresses.length}
            {#if status.conflicts}
              <button class="stat bad" type="button" onclick={() => (tab = 'addresses')}>
                ⚠ {t('plan.statConflicts', { count: status.conflicts })}
              </button>
            {/if}
            {#if status.warnings || status.infos}
              <button
                class={['stat', { warnc: status.warnings > 0 }]}
                type="button"
                onclick={showChecks}
              >
                {t('plan.statChecks', { count: status.warnings + status.infos })}
              </button>
            {/if}
            {#if status.noChannel}
              <button class="stat" type="button" onclick={() => (tab = 'devices')}>
                {t('plan.statNoChannel', { count: status.noChannel })}
              </button>
            {/if}
            {#if status.tasks}
              <button class="stat" type="button" onclick={() => (tab = 'rooms')}>
                {t('plan.statTasks', { count: status.tasks })}
              </button>
            {/if}
            {#if !status.conflicts && !status.warnings && !status.infos && !status.noChannel && !status.tasks}
              <span class="stat ok">✓ {t('plan.statOk')}</span>
            {/if}
          {/if}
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

        <button class="btn btn-sm" type="button" onclick={() => (importMsg = '')}>
          {t('common.close')}
        </button>
      </div>
    {/if}
    {#if csvDialog === 'export'}
      <EtsExportDialog {editor} onclose={() => (csvDialog = null)} />
    {:else if csvDialog === 'import'}
      <EtsImportDialog
        {editor}
        onclose={() => csvDialog === 'import' && (csvDialog = null)}
        ondone={imported}
        onets={() => (csvDialog = 'ets')}
      />
    {:else if csvDialog === 'ets'}
      <EtsProjectImport
        {editor}
        onclose={() => (csvDialog = null)}
        ondone={(m) => {
          importMsg = m;
          tab = 'addresses';
        }}
      />
    {/if}

    {#if remoteChanged && presence?.remote}
      <div class="alert alert-warning row" role="status">
        <span>
          {presence.remote.updatedByName
            ? t('presence.changed', {
                name: presence.remote.updatedByName,
                time: timeFmt.format(presence.remote.updatedAt),
              })
            : t('presence.changedUnknown', {
                time: timeFmt.format(presence.remote.updatedAt),
              })}
        </span>
        <button class="btn btn-sm" type="button" onclick={load}>{t('presence.reload')}</button>
      </div>
    {/if}
    {#if editors.length || (selfElsewhere && !editor.readOnly)}
      <div class="presence alert alert-warning" role="status">
        <span class="dot" aria-hidden="true"></span>
        <div>
          {#if editors.length}
            <strong>
              {t(editors.length > 1 ? 'presence.editingMany' : 'presence.editing', {
                names: joinNames(editors.map((o) => o.name)),
              })}
            </strong>
            <span class="muted">
              ({t('presence.since', { time: timeFmt.format(editors[0]!.since) })})
            </span>
          {:else}
            <strong>{t('presence.self')}</strong>
          {/if}
          {#if !editor.readOnly}<div class="small phint">{t('presence.hint')}</div>{/if}
        </div>
      </div>
    {/if}
    {#if viewers.length}
      <p class="muted small viewers">
        {t(viewers.length > 1 ? 'presence.viewingMany' : 'presence.viewing', {
          names: joinNames(viewers.map((o) => o.name)),
        })}
      </p>
    {/if}

    {#if editor.saveState === 'conflict'}
      <div class="alert alert-error row" role="alert">
        <span>{t('plan.conflict')}</span>
        <button class="btn btn-sm" type="button" onclick={load}>{t('plan.reload')}</button>
      </div>
    {/if}

    {#if editor.readOnly}
      <div class="alert alert-warning">{t('plan.readOnly')}</div>
    {/if}

    <div class="tabs ptabs" role="tablist" bind:this={tabsEl}>
      {#each tabs as x (x)}
        <button
          type="button"
          role="tab"
          class={{ active: tab === x }}
          aria-selected={tab === x}
          onclick={() => (tab = x)}
        >
          {tabLabel(x)}
          {#if x === 'addresses' && editor.result.conflicts.length}<span class="warn">⚠</span>{/if}
        </button>
      {/each}
      {#if tab === 'rooms'}
        <button
          type="button"
          class="side-toggle"
          aria-pressed={sideAddresses}
          title={t('plan.sideToggleHint')}
          onclick={toggleSide}
        >
          {sideAddresses ? t('plan.sideHide') : t('plan.sideShow')}
        </button>
      {/if}
    </div>

    <div
      class={[
        'layout',
        { 'show-addresses': tab === 'addresses', split: tab === 'rooms' && sideAddresses },
      ]}
    >
      <div class="left">
        {#if leftTab === 'rooms'}
          {#if !editor.readOnly && fns.functions.length === 0}
            <div class="alert alert-warning row">
              <span>{t('plan.noFunctions')}</span>

              <button class="btn btn-sm" type="button" onclick={() => (tab = 'project')}>
                {t('plan.chooseGuideline')}
              </button>
            </div>
          {/if}
          <TasksOverview {editor} />
          <RoomConfigurator
            {editor}
            functions={fns.functions}
            roomTemplates={fns.roomTemplates}
            guidelineId={fns.guideline?.id ?? null}
            guidelineEditable={fns.guidelineEditable}
            onroomtemplates={(list) => (fns.roomTemplates = list)}
          />
        {:else if leftTab === 'building'}
          <section class="card narrow"><BuildingEditor {editor} /></section>
        {:else if leftTab === 'devices'}
          <section class="card"><DevicesPanel {editor} /></section>
        {:else if leftTab === 'topology'}
          <section class="card">
            <TopologyPanel
              {editor}
              guideline={fns.guideline
                ? { name: fns.guideline.name, ranges: fns.guideline.addressRanges ?? [] }
                : null}
            />
          </section>
        {:else if leftTab === 'versions'}
          <section class="card"><VersionsPanel {editor} /></section>
          <section class="card"><SharesPanel {editor} /></section>
        {:else}
          <section class="card">
            <ProjectPanel {editor} onguideline={loadFunctions} />
          </section>
        {/if}
      </div>
      <div class="right">
        <section class="card">
          <h2 class="ahead">{t('plan.tabAddresses')}</h2>
          <AddressView {editor} openChecks={checksSignal} />
        </section>
      </div>
    </div>
  {:else if !error}
    <p class="muted">{t('common.loading')}</p>
  {/if}
</div>

<style>
  .presence {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
  }
  .presence .dot {
    flex: none;
    width: 0.6rem;
    height: 0.6rem;
    margin-top: 0.45rem;
    border-radius: 50%;
    background: var(--warning-text);
    animation: pulse 2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.35;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .presence .dot {
      animation: none;
    }
  }
  .viewers {
    margin: 0;
  }
  /* Handy: Hinweis auf gleichzeitige Bearbeitung kompakt */
  @media (max-width: 600px) {
    .presence {
      padding: 0.5rem 0.75rem;
      font-size: 0.88rem;
    }
    .presence .dot {
      margin-top: 0.35rem;
    }
    .phint {
      display: none;
    }
  }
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
  .stat {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    border-radius: 999px;
    padding: 0.1rem 0.55rem;
    font: inherit;
    font-size: 0.8rem;
    cursor: pointer;
  }
  button.stat:hover {
    border-color: var(--accent);
  }
  .stat.warnc {
    color: var(--warning-text);
    border-color: color-mix(in srgb, var(--warning-text) 40%, var(--border));
  }
  .stat.bad {
    color: var(--danger);
    border-color: color-mix(in srgb, var(--danger) 40%, var(--border));
  }
  .stat.ok {
    color: var(--accent);
    cursor: default;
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
  .trow {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-width: 0;
  }
  .trow h1 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .back-icon {
    display: none;
  }
  /* Handy: kompakter Kopf (Zurück-Pfeil neben dem Titel), Reiter in einer wischbaren Zeile */
  @media (max-width: 600px) {
    .back {
      display: none;
    }
    .back-icon {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex: none;
      width: 2.2rem;
      height: 2.2rem;
      border-radius: 50%;
      font-size: 1.25rem;
      text-decoration: none;
      background: var(--surface-2);
      color: var(--text);
    }
    .trow h1 {
      font-size: 1.35rem;
    }
    .ptabs {
      gap: 0;
      scrollbar-width: none;
    }
    .ptabs::-webkit-scrollbar {
      display: none;
    }
    .ptabs button {
      padding: 0.55rem 0.65rem;
      font-size: 0.9rem;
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
  /* Gebäude: Eingabefelder nicht über die ganze Bildschirmbreite ziehen */
  .narrow {
    width: 100%;
    max-width: 58rem;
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
  .ptabs {
    margin-bottom: 0;
  }
  .side-toggle {
    display: none;
  }
  /* PC: Reiter bleiben beim Scrollen sichtbar; Räume links, Adressliste rechts,
     alle anderen Reiter in voller Breite */
  @media (min-width: 1100px) {
    .ptabs {
      position: sticky;
      top: 0;
      z-index: 5;
      background: var(--bg);
      padding-top: 0.25rem;
    }
    .side-toggle {
      display: inline-block;
      margin-left: auto;
      font-size: 0.85rem !important;
    }
    .layout.split {
      grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
    }
    /* großer Monitor: mehr Platz für die Räume (zwei Spalten), Adressliste daneben */
    @media (min-width: 1800px) {
      .layout.split {
        grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
      }
    }
    .layout.split .right {
      display: block;
      position: sticky;
      top: 4rem;
      max-height: calc(100dvh - 5rem);
      overflow: auto;
    }
  }
</style>
