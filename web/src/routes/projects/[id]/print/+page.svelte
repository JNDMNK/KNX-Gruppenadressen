<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import {
    billOfMaterials,
    buildLinkCsv,
    buildLinkList,
    deviceChannelLabel,
    formatDpt,
    dptLabel,
    functionInstances,
    generatePlan,
    groupByRoom,
    instanceKey,
    isSensor,
    type Device,
    type PlannedAddress,
    type PlanResult,
    type ProjectDetail,
  } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '$lib/api';
  import { formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';

  type Layout = 'rooms' | 'addresses' | 'cabinet' | 'labels' | 'links';
  const LAYOUTS: Layout[] = ['rooms', 'addresses', 'cabinet', 'labels', 'links'];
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
  let showTasks = $state(true);
  /** Breite eines Kanalfelds auf dem Etikett in mm */
  let labelWidth = $state(18);
  let ready = false;
  const printedAt = Date.now();

  onMount(async () => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? '{}');
      if (LAYOUTS.includes(saved.layout)) layout = saved.layout;
      if (typeof saved.labelWidth === 'number') labelWidth = saved.labelWidth;
      const flag = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
      reserves = flag(saved.reserves, reserves);
      showDpt = flag(saved.showDpt, showDpt);
      showDescription = flag(saved.showDescription, showDescription);
      showFunction = flag(saved.showFunction, showFunction);
      showNotes = flag(saved.showNotes, showNotes);
      showTasks = flag(saved.showTasks, showTasks);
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
    const v = {
      layout,
      reserves,
      showDpt,
      showDescription,
      showFunction,
      showNotes,
      showTasks,
      labelWidth,
    };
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

  // ---------- Verteiler / Aktoren ----------
  const hasDevices = $derived(!!project && project.plan.devices.length > 0);
  $effect(() => {
    if (project && !hasDevices && ['cabinet', 'labels', 'links'].includes(layout)) layout = 'rooms';
  });
  const deviceLayout = $derived(['cabinet', 'labels', 'links'].includes(layout));
  /** Verknüpfungsliste: nur Aktoren mit belegten Kanälen */
  const links = $derived(
    project && result ? buildLinkList(project.plan, result).filter((l) => l.rows.length) : [],
  );
  function downloadLinks() {
    if (!project) return;
    const blob = new Blob([buildLinkCsv(links)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const safe = project.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60) || 'projekt';
    a.download = `${safe}_verknuepfungen.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  const instances = $derived(
    project ? new Map(functionInstances(project.plan).map((f) => [f.key, f])) : new Map(),
  );
  /** Erste Gruppenadresse (z. B. Schalten) je Funktionsinstanz */
  const firstGa = $derived.by(() => {
    const m = new Map<string, string>();
    for (const a of result?.addresses ?? []) {
      if (a.kind !== 'object' || !a.positionId) continue;
      // Adress-Instanzen zählen ab 1, Funktionsinstanzen ab 0
      const k = instanceKey(a.positionId, a.instance - 1);
      if (!m.has(k)) m.set(k, a.text);
    }
    return m;
  });
  /** Verteiler, danach Sensoren / Taster je Raum */
  const cabinets = $derived.by(() => {
    const groups = new Map<string, Device[]>();
    const rooms = new Map((project?.plan.rooms ?? []).map((r) => [r.id, r.name]));
    const sensors = new Map<string, Device[]>();
    for (const d of project?.plan.devices ?? []) {
      const target = isSensor(d.type) ? sensors : groups;
      const k = isSensor(d.type)
        ? `${t('devices.sensorsInRoom')} · ${(d.roomId && rooms.get(d.roomId)) || t('devices.noRoom')}`
        : d.cabinet.trim();
      const list = target.get(k);
      if (list) list.push(d);
      else target.set(k, [d]);
    }
    return [...groups.entries(), ...sensors.entries()];
  });
  /** Beschriftungsstreifen nur für Geräte mit Kanälen im Verteiler */
  const labelDevices = $derived(
    (project?.plan.devices ?? []).filter((d) => !isSensor(d.type) && d.channels.length),
  );
  const bom = $derived(project ? billOfMaterials(project.plan) : []);
  function channelRows(d: Device) {
    return d.channels.map((c, i) => {
      const k = c ? instanceKey(c.positionId, c.instance) : '';
      const f = k ? instances.get(k) : undefined;
      return {
        label: deviceChannelLabel(d, i),
        text: f?.label ?? '',
        room: f ? [f.floor, f.room].filter(Boolean).join(' · ') : '',
        ga: k ? (firstGa.get(k) ?? '') : '',
        free: !f,
        ecg: d.type === 'dali' && d.daliMode === 'group' ? (d.daliEcg[i] ?? null) : null,
      };
    });
  }
  const typeLabel = (d: Device) => t(`devices.type_${d.type}`);

  // ---------- Offene Punkte ----------
  const openTasks = $derived.by(() => {
    if (!project) return [];
    const order = new Map(project.plan.rooms.map((r, i) => [r.id, i]));
    const rank = (id: string | null) => (id && order.has(id) ? order.get(id)! : -1);
    return project.plan.tasks
      .filter((x) => !x.done)
      .sort((a, b) => rank(a.roomId) - rank(b.roomId) || a.createdAt - b.createdAt);
  });
  function taskRoom(roomId: string | null): string {
    const r = roomId ? project?.plan.rooms.find((x) => x.id === roomId) : undefined;
    return r ? r.name : t('tasks.general');
  }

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
      <label class="check" class:disabled={!hasDevices}
        ><input type="radio" bind:group={layout} value="cabinet" disabled={!hasDevices} />
        <span>{t('print.layoutCabinet')}</span></label
      >
      <label class="check" class:disabled={!hasDevices}
        ><input type="radio" bind:group={layout} value="labels" disabled={!hasDevices} />
        <span>{t('print.layoutLabels')}</span></label
      >
      <label class="check" class:disabled={!hasDevices}
        ><input type="radio" bind:group={layout} value="links" disabled={!hasDevices} />
        <span>{t('print.layoutLinks')}</span></label
      >
      {#if project && !hasDevices}<span class="muted small">{t('print.noDevices')}</span>{/if}
    </fieldset>
    {#if layout === 'links'}
      <fieldset>
        <legend>{t('print.linksOptions')}</legend>
        <span class="muted small">{t('print.linksHint')}</span>
        <button class="btn btn-sm" type="button" onclick={downloadLinks} disabled={!links.length}
          >{t('links.csv')}</button
        >
      </fieldset>
    {:else if layout === 'labels'}
      <fieldset>
        <legend>{t('print.labelOptions')}</legend>
        <label
          >{t('print.labelWidth')}
          <input type="number" min="9" max="60" step="0.5" bind:value={labelWidth} /></label
        >
        <span class="muted small">{t('print.labelHint')}</span>
      </fieldset>
    {:else if layout === 'rooms' || layout === 'addresses'}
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
        <label class="check"
          ><input type="checkbox" bind:checked={showTasks} />
          <span>{t('print.tasks')}</span></label
        >
      </fieldset>
    {/if}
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
      <h1>
        {layout === 'links'
          ? t('print.docTitleLinks')
          : deviceLayout
            ? t('print.docTitleCabinet')
            : t('print.docTitle')} – {project.name}
      </h1>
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

    {#if layout === 'cabinet'}
      {#each cabinets as [cab, list] (cab)}
        <section class="group">
          <h2>{cab || t('devices.noCabinet')}</h2>
          {#each list as d (d.id)}
            <section class="device">
              <h3>
                {d.name}
                <small
                  >· {typeLabel(d)}{d.article ? ` · ${d.article}` : ''}{d.physicalAddress
                    ? ` · ${d.physicalAddress}`
                    : ''}</small
                >
              </h3>
              {#if d.channels.length}<table class="ptable">
                  <thead>
                    <tr>
                      <th class="c-ch">{t('print.colChannel')}</th>
                      <th>{t('print.colFunction')}</th>
                      <th>{t('print.colRoom')}</th>
                      <th class="c-ga">{t('print.colAddress')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each channelRows(d) as r (r.label)}
                      <tr class:reserve={r.free}>
                        <td class="c-ch mono">{r.label}</td>
                        <td
                          >{r.free ? t('print.channelFree') : r.text}{#if r.ecg !== null}
                            <span class="muted">· {r.ecg} {t('devices.ecg')}</span>{/if}</td
                        >
                        <td>{r.room}</td>
                        <td class="c-ga mono">{r.ga}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>{/if}
            </section>
          {/each}
        </section>
      {/each}
      {#if bom.length}
        <section class="group">
          <h2>{t('devices.bom')}</h2>
          <table class="ptable">
            <thead>
              <tr>
                <th>{t('devices.count')}</th>
                <th>{t('devices.type')}</th>
                <th>{t('devices.article')}</th>
                <th>{t('devices.channels')}</th>
                <th>{t('print.colDevices')}</th>
              </tr>
            </thead>
            <tbody>
              {#each bom as b (`${b.type}|${b.article}|${b.channels}`)}
                <tr>
                  <td>{b.count}×</td>
                  <td>{t(`devices.type_${b.type}`)}</td>
                  <td>{[b.manufacturer, b.article].filter(Boolean).join(' ') || '–'}</td>
                  <td>{b.channels || '–'}</td>
                  <td>{b.names.join(', ')}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
      {/if}
    {:else if layout === 'links'}
      {#if !links.length}<p class="muted">{t('print.linksEmpty')}</p>{/if}
      {#each links as l (l.device.id)}
        {@const d = l.device}
        <section class="device">
          <h3>
            {d.name}
            <small
              >{d.physicalAddress ? `· ${d.physicalAddress}` : ''}{d.cabinet
                ? ` · ${d.cabinet}`
                : ''} · {l.rows[0]?.product || typeLabel(d)}{d.profile?.application
                ? ` · ${d.profile.application}`
                : ''}</small
            >
          </h3>
          <table class="ptable links">
            <thead>
              <tr>
                <th class="c-ok"></th>
                <th class="c-ch">{t('print.colChannel')}</th>
                <th class="c-obj">{t('print.colObject')}</th>
                <th>{t('print.colObjectName')}</th>
                <th class="c-ga">{t('print.colAddress')}</th>
                <th>{t('print.colName')}</th>
                <th>DPT</th>
              </tr>
            </thead>
            <tbody>
              {#each l.rows as r (`${r.gaKey}|${r.object?.number ?? ''}|${r.channel}`)}
                <tr>
                  <td class="c-ok"><span class="box"></span></td>
                  <td class="c-ch mono">{r.channelLabel}</td>
                  <td class="c-obj mono">{r.object?.number ?? '–'}</td>
                  <td>
                    {#if r.object}{r.object.text} · {r.object.func}{/if}
                    {#if r.noProfile}<em class="muted">{t('links.noProfile')}</em
                      >{:else if !r.object}<em class="warn">{t('links.noMatch')}</em
                      >{:else if !r.object.visible}<em class="warn">
                        ({t('links.needsParam')})</em
                      >{/if}
                  </td>
                  <td class="c-ga mono">{r.ga}</td>
                  <td>{r.gaName}</td>
                  <td class="mono">{formatDpt(r.dpt)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </section>
      {/each}
    {:else if layout === 'labels'}
      <p class="muted small no-print">{t('print.labelScreenHint')}</p>
      {#each labelDevices as d (d.id)}
        <div class="strip-wrap">
          <div class="strip-title">
            <strong>{d.name}</strong>
            {d.cabinet ? `· ${d.cabinet}` : ''}
            {d.physicalAddress ? `· ${d.physicalAddress}` : ''}
          </div>
          <div class="strip" style="--w: {labelWidth}mm">
            {#each channelRows(d) as r (r.label)}
              <div class="cell" class:free={r.free}>
                <span class="cl">{r.label}</span>
                <span class="ct">{r.free ? t('print.labelReserve') : r.text}</span>
                {#if r.ga}<span class="cg">{r.ga}</span>{/if}
              </div>
            {/each}
          </div>
        </div>
      {/each}
    {:else if addresses.length === 0}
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
    {#if showTasks && (layout === 'rooms' || layout === 'addresses') && openTasks.length}
      <section class="group tasks">
        <h2>{t('tasks.title')} ({openTasks.length})</h2>
        <ul>
          {#each openTasks as task (task.id)}
            <li>
              <span class="box">☐</span>
              <strong>{taskRoom(task.roomId)}:</strong>
              {task.text}{task.source ? ` (${task.source})` : ''}
            </li>
          {/each}
        </ul>
      </section>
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
  .check.disabled {
    opacity: 0.55;
  }
  .opts input[type='number'] {
    max-width: 7rem;
  }
  .c-ok {
    width: 1.4rem;
  }
  .box {
    display: inline-block;
    width: 0.8rem;
    height: 0.8rem;
    border: 1px solid #555;
    border-radius: 2px;
  }
  .c-obj {
    width: 3.2rem;
    text-align: right;
  }
  .c-ch {
    width: 3.5rem;
    text-align: center !important;
    font-weight: 700;
  }
  .device {
    break-inside: avoid;
  }
  h3 small {
    font-weight: 400;
  }
  .strip-wrap {
    margin: 0 0 6mm;
    break-inside: avoid;
  }
  .strip-title {
    font-size: 8pt;
    margin-bottom: 1mm;
  }
  .strip {
    display: flex;
    flex-wrap: wrap;
    border-left: 0.3mm solid #000;
    width: max-content;
    max-width: 100%;
  }
  .cell {
    width: var(--w);
    height: 12mm;
    box-sizing: border-box;
    border: 0.3mm solid #000;
    border-left: 0;
    padding: 0.6mm 0.8mm;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-size: 6.5pt;
    line-height: 1.15;
    color: #000;
  }
  .cell .cl {
    font-weight: 700;
    font-size: 8pt;
  }
  .cell .ct {
    overflow: hidden;
    overflow-wrap: anywhere;
    flex: 1;
  }
  .cell .cg {
    font-family: var(--font-mono);
    font-size: 6pt;
  }
  .cell.free .ct {
    color: #777;
    font-style: italic;
  }
  .tasks ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .tasks li {
    padding: 0.2rem 0;
    break-inside: avoid;
  }
  .tasks .box {
    margin-right: 0.3rem;
  }
</style>
