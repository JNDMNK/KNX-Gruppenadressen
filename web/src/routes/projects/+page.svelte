<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import {
    COPY_CONTENTS,
    type CopyContent,
    type GuidelineSummary,
    type ProjectDetail,
    type ProjectSummary,
    type TemplatesOverview,
  } from '@ga-planer/shared';
  import { apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  let projects = $state<ProjectSummary[] | null>(null);
  let templates = $state<TemplatesOverview | null>(null);
  let archived = $state(false);
  let error = $state('');
  let showNew = $state(false);
  let busy = $state(false);
  let name = $state('');
  let customer = $state('');
  let guidelineId = $state('');
  /** Startpunkt: leer oder ein bestehendes Projekt als Vorlage */
  let sourceId = $state('');
  let copyContent = $state<CopyContent>('functions');

  interface FloorDraft {
    name: string;
    short: string;
    rooms: string;
  }
  const FLOOR_PRESETS: [string, string][] = [
    ['Kellergeschoss', 'KG'],
    ['Erdgeschoss', 'EG'],
    ['Obergeschoss', 'OG'],
    ['Dachgeschoss', 'DG'],
    ['Außen', 'AU'],
  ];
  const ROOM_SUGGESTIONS = [
    'Wohnen',
    'Essen',
    'Küche',
    'Flur',
    'Bad',
    'WC',
    'Schlafen',
    'Kind',
    'Büro',
    'Hauswirtschaft',
    'Technik',
    'Garage',
    'Terrasse',
  ];
  let floors = $state<FloorDraft[]>([{ name: 'Erdgeschoss', short: 'EG', rooms: '' }]);

  const splitRooms = (v: string) =>
    v
      .split(/[,\n;]/)
      .map((x) => x.trim())
      .filter(Boolean);

  function addFloor() {
    const preset = FLOOR_PRESETS.find(([n]) => !floors.some((f) => f.name === n)) ?? [
      `Geschoss ${floors.length + 1}`,
      '',
    ];
    floors = [...floors, { name: preset[0], short: preset[1], rooms: '' }];
  }

  function suggest(f: FloorDraft, room: string) {
    const list = splitRooms(f.rooms);
    if (list.includes(room)) return;
    f.rooms = [...list, room].join(', ');
  }

  const welcome = $derived(page.url.searchParams.has('welcome'));
  let query = $state('');
  let onlyConflicts = $state(false);
  const totals = $derived({
    addresses: (projects ?? []).reduce((n, p) => n + p.addressCount, 0),
    conflicts: (projects ?? []).filter((p) => p.conflictCount > 0).length,
  });
  const shown = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return (projects ?? []).filter(
      (p) =>
        (!onlyConflicts || p.conflictCount > 0) &&
        (!q ||
          [p.name, p.customer, p.guidelineName ?? '', p.ownerName].some((v) =>
            v.toLowerCase().includes(q),
          )),
    );
  });
  const usable = $derived<GuidelineSummary[]>(templates?.guidelines.filter((g) => g.usable) ?? []);
  const companyGl = $derived(usable.filter((g) => g.scope === 'company'));
  const personalGl = $derived(usable.filter((g) => g.scope === 'personal'));

  async function load() {
    try {
      projects = await apiGet<ProjectSummary[]>(`/api/projects?archived=${archived ? 1 : 0}`);
    } catch (e) {
      error = errorMessage(e);
    }
  }

  onMount(async () => {
    await load();
    try {
      templates = await apiGet<TemplatesOverview>('/api/templates');
      // Firmenvorlagen haben Vorrang und sind vorausgewählt
      guidelineId = (companyGl[0] ?? personalGl[0])?.id ?? '';
    } catch {
      /* Vorlagen optional */
    }
  });

  async function create(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      if (sourceId) {
        const c = await apiPost<ProjectDetail>(`/api/projects/${sourceId}/copy`, {
          name,
          customer,
          content: copyContent,
          includeNotes: false,
        });
        await goto(`/projects/${c.id}`);
        return;
      }
      const p = await apiPost<ProjectDetail>('/api/projects', {
        name,
        customer,
        guidelineId: guidelineId || null,
        floors: floors
          .filter((f) => f.name.trim())
          .map((f) => ({
            name: f.name.trim(),
            short: f.short.trim(),
            rooms: [
              ...new Set(
                f.rooms
                  .split(/[,\n;]/)
                  .map((r) => r.trim())
                  .filter(Boolean),
              ),
            ],
          })),
      });
      await goto(`/projects/${p.id}`);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function toggleArchive() {
    archived = !archived;
    projects = null;
    await load();
  }
</script>

<svelte:head><title>{t('projects.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  {#if welcome}<div class="alert alert-success" role="status">{t('invite.welcome')}</div>{/if}
  <div class="page-head">
    <h1>{archived ? `${t('projects.title')} · ${t('projects.archived')}` : t('projects.title')}</h1>
    <div class="row">
      <button class="btn" type="button" onclick={toggleArchive}>
        {archived ? t('projects.showActive') : t('projects.showArchived')}
      </button>
      {#if !archived}
        <button class="btn btn-primary" type="button" onclick={() => (showNew = !showNew)}>
          {t('projects.new')}
        </button>
      {/if}
    </div>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if showNew}
    <form class="card stack" onsubmit={create}>
      <h2>{t('projects.new')}</h2>
      <div class="form-row">
        <label>
          {t('projects.name')}
          <input bind:value={name} required maxlength="120" placeholder="z. B. EFH Müller" />
        </label>
        <label>
          {t('projects.customer')}
          <input bind:value={customer} maxlength="120" />
        </label>
      </div>
      {#if projects && projects.length && !archived}
        <label>
          {t('projects.startFrom')}
          <select bind:value={sourceId}>
            <option value="">{t('projects.startEmpty')}</option>
            {#each projects as sp (sp.id)}
              <option value={sp.id}>{t('projects.startFromProject', { name: sp.name })}</option>
            {/each}
          </select>
          <span class="hint">{t('projects.startHint')}</span>
        </label>
      {/if}
      {#if sourceId}
        <fieldset class="opts">
          <legend>{t('projects.copyContent')}</legend>
          {#each COPY_CONTENTS as c (c)}
            <label class="check">
              <input type="radio" bind:group={copyContent} value={c} />
              <span>{t(`projects.copy_${c}`)}</span>
            </label>
          {/each}
        </fieldset>
      {:else}
        <label>
          {t('projects.guideline')}
          <select bind:value={guidelineId}>
            {#if companyGl.length}
              <optgroup label={t('projects.companyFirst')}>
                {#each companyGl as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
              </optgroup>
            {/if}
            {#if personalGl.length}
              <optgroup label={t('projects.personalGroup')}>
                {#each personalGl as g (g.id)}<option value={g.id}>
                    {g.name} ({t('templates.badgePersonal')})
                  </option>{/each}
              </optgroup>
            {/if}
            <option value="">{t('projects.noGuideline')}</option>
          </select>
          <span class="hint">{t('projects.guidelineHint')}</span>
        </label>
        <h3>{t('projects.building')}</h3>
        <span class="hint">{t('projects.buildingHint')}</span>
        {#each floors as f, i (i)}
          <div class="floor stack">
            <div class="form-row">
              <label class="fname">
                {t('projects.floorName')}
                <input bind:value={f.name} maxlength="60" />
              </label>
              <label class="fshort">
                {t('projects.floorShort')}
                <input bind:value={f.short} maxlength="12" />
              </label>
              {#if floors.length > 1}
                <button
                  class="btn btn-sm btn-ghost fdel"
                  type="button"
                  aria-label={t('projects.removeFloor')}
                  title={t('projects.removeFloor')}
                  onclick={() => (floors = floors.filter((_, j) => j !== i))}
                >
                  ✕
                </button>
              {/if}
            </div>
            <label>
              {t('projects.roomsLabel')}
              <textarea bind:value={f.rooms} rows="2" placeholder="Wohnen, Küche, Bad"></textarea>
            </label>
            <div class="sugg">
              <span class="hint">{t('projects.roomsHint')}</span>
              {#each ROOM_SUGGESTIONS as r (r)}
                <button
                  class={['chip', { on: splitRooms(f.rooms).includes(r) }]}
                  type="button"
                  onclick={() => suggest(f, r)}
                >
                  {r}
                </button>
              {/each}
            </div>
          </div>
        {/each}
        <div>
          <button class="btn btn-sm" type="button" onclick={addFloor}>
            + {t('projects.addFloor')}
          </button>
        </div>
      {/if}
      <div class="row">
        <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.create')}</button>
        <button class="btn" type="button" onclick={() => (showNew = false)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  {/if}

  {#if projects === null}
    <p class="muted">{t('common.loading')}</p>
  {:else if projects.length === 0}
    <p class="empty">{archived ? t('projects.noneArchived') : t('projects.none')}</p>
  {:else}
    <div class="toolbar">
      <span class="muted small">
        {t('projects.summary', {
          projects: projects.length,
          addresses: totals.addresses.toLocaleString('de-DE'),
        })}
        {#if totals.conflicts}·
          <button
            class="linkish warn"
            type="button"
            onclick={() => (onlyConflicts = !onlyConflicts)}
            aria-pressed={onlyConflicts}
          >
            {t('projects.summaryConflicts', { count: totals.conflicts })}
          </button>{/if}
      </span>
      {#if projects.length > 4 || onlyConflicts}
        <input
          class="search"
          type="search"
          bind:value={query}
          placeholder={t('projects.search')}
          aria-label={t('projects.search')}
        />
      {/if}
    </div>
    {#if onlyConflicts}
      <div>
        <button class="chip on" type="button" onclick={() => (onlyConflicts = false)}>
          {t('projects.onlyConflicts')} ✕
        </button>
      </div>
    {/if}
    {#if shown.length === 0}<p class="empty">{t('projects.noMatch')}</p>{/if}
    <div class="grid">
      {#each shown as p (p.id)}
        <a class={['card pcard', { conflict: p.conflictCount > 0 }]} href="/projects/{p.id}">
          <div class="row head">
            <strong>{p.name}</strong>
            {#if p.access !== 'owner'}<span class="badge">
                {t(`projects.access_${p.access}`)}
              </span>{/if}
            {#if p.access === 'owner' && p.sharing !== 'private'}
              <span class="badge badge-green">{t(`projects.sharing_${p.sharing}`)}</span>
            {/if}
            {#if p.conflictCount > 0}
              <span class="badge badge-warn">
                {t('projects.conflicts', { count: p.conflictCount })}
              </span>
            {/if}
          </div>
          {#if p.customer}<span>{p.customer}</span>{/if}
          <span class="muted small">
            {t('projects.addresses', { count: p.addressCount })}
            {#if p.guidelineName}· {p.guidelineName}{/if}
          </span>
          <span class="muted small">
            {t('projects.updated', { date: formatDateTime(p.updatedAt) })}
            {#if p.access !== 'owner' || p.ownerName !== session.user?.name}· {t('projects.owner', {
                name: p.ownerName,
              })}{/if}
          </span>
        </a>
      {/each}
    </div>
  {/if}
</div>

<style>
  .opts {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .opts legend {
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
  .floor {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.75rem;
    background: var(--surface-2);
  }
  .fname {
    flex: 3 1 10rem;
  }
  .fshort {
    flex: 1 1 5rem;
  }
  .fdel {
    align-self: flex-end;
  }
  .sugg {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .chip {
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    border-radius: 999px;
    padding: 0.3rem 0.75rem;
    font: inherit;
    font-size: 0.88rem;
    cursor: pointer;
    min-height: 2rem;
  }
  .chip.on {
    background: var(--primary);
    color: var(--on-primary);
    border-color: var(--primary);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(260px, 100%), 1fr));
    gap: 0.75rem;
  }
  .pcard {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    color: inherit;
    text-decoration: none;
    border-left: 4px solid var(--accent);
  }
  .pcard:hover {
    border-color: var(--accent);
  }
  .pcard.conflict {
    border-left-color: var(--warning-text);
  }
  .toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .search {
    flex: 0 1 18rem;
    width: auto;
  }
  .linkish {
    background: none;
    border: 0;
    padding: 0;
    font: inherit;
    cursor: pointer;
    text-decoration: underline;
  }
  .warn {
    color: var(--warning-text);
  }
  .head {
    gap: 0.4rem;
  }
  .small {
    font-size: 0.85rem;
  }
</style>
