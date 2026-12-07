<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import {
    dptLabel,
    generatePlan,
    groupByRoom,
    type PlannedAddress,
    type PlanResult,
    type ProjectDetail,
  } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '$lib/api';
  import { formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';

  type Layout = 'rooms' | 'addresses';
  const STORE = 'ga-planer.print';

  const id = $derived(page.params.id ?? '');
  let project = $state<ProjectDetail | null>(null);
  let error = $state('');

  let layout = $state<Layout>('rooms');
  let reserves = $state(false);
  let showDpt = $state(true);
  let showDescription = $state(true);
  let showFunction = $state(true);
  let showNotes = $state(false);
  let ready = false;
  const printedAt = Date.now();

  onMount(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      if (saved.layout === 'rooms' || saved.layout === 'addresses') layout = saved.layout;
      const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
      reserves = flag(saved.reserves, reserves);
      showDpt = flag(saved.showDpt, showDpt);
      showDescription = flag(saved.showDescription, showDescription);
      showFunction = flag(saved.showFunction, showFunction);
      showNotes = flag(saved.showNotes, showNotes);
    } catch {
      /* Standardwerte */
    }
    ready = true;
    try {
      project = await apiGet<ProjectDetail>(`/api/projects/${id}`);
    } catch (e) {
      error = errorMessage(e);
    }
  });

  $effect(() => {
    const v = { layout, reserves, showDpt, showDescription, showFunction, showNotes };
    if (ready) localStorage.setItem(STORE, JSON.stringify(v));
  });

  const result = $derived<PlanResult | null>(project ? generatePlan(project.plan) : null);
  const visible = (a: PlannedAddress) => reserves || a.kind !== 'reserve';
  const addresses = $derived(result ? result.addresses.filter(visible) : []);
  const byRoom = $derived(project ? groupByRoom(project.plan, addresses) : []);
  const byAddress = $derived(
    result
      ? result.tree
          .map((m) => ({
            ...m,
            addresses: m.addresses.filter(visible),
            middles: m.middles
              .map((g) => ({ ...g, addresses: g.addresses.filter(visible) }))
              .filter((g) => g.addresses.length),
          }))
          .filter((m) => m.addresses.length || m.middles.length)
      : [],
  );

  const roomTitle = (floor: string, room: string) =>
    !floor && !room ? t('print.central') : [floor, room || t('print.floorGeneral')].join(' · ');

  const dptText = (d: string) => (d ? dptLabel(d) : '');
</script>

<svelte:head>
  <title>{project ? `${t('print.docTitle')} – ${project.name}` : t('print.title')}</title>
</svelte:head>

{#snippet table(list: PlannedAddress[], withRoom: boolean)}
  <table class="ptable">
    <thead>
      <tr>
        <th class="c-ga">{t('print.colAddress')}</th>
        <th>{t('print.colName')}</th>
        {#if withRoom}<th>{t('print.colRoom')}</th>{/if}
        {#if showFunction && !withRoom}<th>{t('print.colFunction')}</th>{/if}
        {#if showDpt}<th class="c-dpt">{t('print.colDpt')}</th>{/if}
        {#if showDescription}<th>{t('print.colDescription')}</th>{/if}
      </tr>
    </thead>
    <tbody>
      {#each list as a (a.key)}
        <tr class:reserve={a.kind === 'reserve'}>
          <td class="c-ga mono">{a.text}</td>
          <td>{a.name}</td>
          {#if withRoom}<td>{[a.floor, a.room].filter(Boolean).join(' · ')}</td>{/if}
          {#if showFunction && !withRoom}<td>{a.label || a.functionName}</td>{/if}
          {#if showDpt}<td class="c-dpt">{dptText(a.dpt)}</td>{/if}
          {#if showDescription}<td>{a.description}</td>{/if}
        </tr>
      {/each}
    </tbody>
  </table>
{/snippet}

<div class="toolbar no-print stack">
  <a href={`/projects/${id}`}>← {t('print.back')}</a>
  <h1>{t('print.title')}</h1>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  <div class="opts card">
    <fieldset>
      <legend>{t('print.layout')}</legend>
      <label class="check"
        ><input type="radio" bind:group={layout} value="rooms" />
        <span>{t('print.layoutRooms')}</span></label
      >
      <label class="check"
        ><input type="radio" bind:group={layout} value="addresses" />
        <span>{t('print.layoutAddresses')}</span></label
      >
    </fieldset>
    <fieldset>
      <legend>{t('print.columns')}</legend>
      <label class="check"
        ><input type="checkbox" bind:checked={showFunction} disabled={layout === 'addresses'} />
        <span>{t('print.colFunction')}</span></label
      >
      <label class="check"
        ><input type="checkbox" bind:checked={showDpt} /> <span>{t('print.colDpt')}</span></label
      >
      <label class="check"
        ><input type="checkbox" bind:checked={showDescription} />
        <span>{t('print.colDescription')}</span></label
      >
    </fieldset>
    <fieldset>
      <legend>{t('print.content')}</legend>
      <label class="check"
        ><input type="checkbox" bind:checked={reserves} />
        <span>{t('print.reserves')}</span></label
      >
      <label class="check"
        ><input type="checkbox" bind:checked={showNotes} />
        <span>{t('print.notes')}</span></label
      >
    </fieldset>
    <div class="go">
      <button
        class="btn btn-primary"
        type="button"
        disabled={!project}
        onclick={() => window.print()}>{t('print.print')}</button
      >
      <p class="muted small">{t('print.pdfHint')}</p>
    </div>
  </div>
</div>

{#if project && result}
  <article class="doc">
    <header class="dhead">
      <h1>{t('print.docTitle')} – {project.name}</h1>
      <dl>
        {#if project.customer}<dt>{t('projects.customer')}</dt>
          <dd>{project.customer}</dd>{/if}
        <dt>{t('print.status')}</dt>
        <dd>{formatDateTime(project.updatedAt)}</dd>
        <dt>{t('print.printed')}</dt>
        <dd>{formatDateTime(printedAt)}</dd>
        <dt>{t('print.count')}</dt>
        <dd>
          {t('print.counts', {
            objects: result.count.objects + result.count.free,
            reserves: result.count.reserves,
          })}
        </dd>
        {#if project.guidelineName}<dt>{t('print.guideline')}</dt>
          <dd>{project.guidelineName}</dd>{/if}
      </dl>
      {#if result.conflicts.length}
        <p class="warn">{t('print.conflicts', { count: result.conflicts.length })}</p>
      {/if}
      {#if showNotes && project.notes}<p class="notes">{project.notes}</p>{/if}
    </header>

    {#if addresses.length === 0}
      <p class="muted">{t('print.empty')}</p>
    {:else if layout === 'rooms'}
      {#each byRoom as g (`${g.floor}|${g.room}`)}
        <section class="group">
          <h2>{roomTitle(g.floor, g.room)} <small>({g.addresses.length})</small></h2>
          {@render table(g.addresses, false)}
        </section>
      {/each}
    {:else}
      {#each byAddress as m (m.main)}
        <section class="main">
          <h2><span class="mono">{m.main}</span> {m.name}</h2>
          {#if m.addresses.length}{@render table(m.addresses, true)}{/if}
          {#each m.middles as g (g.middle)}
            <section class="group">
              <h3>
                <span class="mono">{m.main}/{g.middle}</span>
                {g.name} <small>({g.addresses.length})</small>
              </h3>
              {@render table(g.addresses, true)}
            </section>
          {/each}
        </section>
      {/each}
    {/if}
    <footer class="dfoot muted">
      {t('print.footer', { version: __APP_VERSION__ })}
    </footer>
  </article>
{:else if !error}
  <p class="muted">{t('common.loading')}</p>
{/if}

<style>
  .toolbar {
    margin-bottom: 1.5rem;
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem 2rem;
    align-items: flex-start;
  }
  .opts fieldset {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    border: 0;
    padding: 0;
    margin: 0;
  }
  .opts legend {
    font-weight: 600;
    margin-bottom: 0.25rem;
  }
  .check {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .go {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    max-width: 22rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .doc {
    background: #fff;
    color: #111;
    padding: 2rem;
    border-radius: var(--radius);
    box-shadow: var(--shadow);
    font-size: 0.9rem;
    max-width: 1100px;
  }
  .dhead h1 {
    font-size: 1.4rem;
    margin: 0 0 0.75rem;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.15rem 1rem;
    margin: 0 0 1rem;
  }
  dt {
    color: #555;
  }
  dd {
    margin: 0;
  }
  .warn {
    color: #b00020;
    font-weight: 600;
  }
  .notes {
    white-space: pre-wrap;
    border-left: 3px solid #ccc;
    padding-left: 0.75rem;
  }
  h2 {
    font-size: 1.1rem;
    margin: 1.5rem 0 0.4rem;
    break-after: avoid;
  }
  h3 {
    font-size: 1rem;
    margin: 1rem 0 0.3rem;
    break-after: avoid;
  }
  h2 small,
  h3 small {
    font-weight: 400;
    color: #666;
  }
  .ptable {
    width: 100%;
    border-collapse: collapse;
  }
  .ptable th,
  .ptable td {
    text-align: left;
    padding: 0.3rem 0.5rem;
    border-bottom: 1px solid #ddd;
    vertical-align: top;
    overflow-wrap: anywhere;
  }
  .ptable th {
    background: #f1f3f2;
    font-weight: 600;
    border-bottom: 1px solid #999;
  }
  .ptable tr {
    break-inside: avoid;
  }
  .c-ga {
    white-space: nowrap;
    width: 5.5rem;
  }
  .c-dpt {
    width: 11rem;
  }
  tr.reserve td {
    color: #777;
    font-style: italic;
  }
  .mono {
    font-family: var(--font-mono);
  }
  .dfoot {
    margin-top: 2rem;
    font-size: 0.75rem;
    color: #777;
  }
  @media (max-width: 700px) {
    .doc {
      padding: 1rem;
      overflow-x: auto;
    }
  }
  @media print {
    .doc {
      padding: 0;
      box-shadow: none;
      border-radius: 0;
      max-width: none;
      font-size: 9.5pt;
    }
    .dhead h1 {
      font-size: 15pt;
    }
  }
</style>
