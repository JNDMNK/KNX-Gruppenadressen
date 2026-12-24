<script lang="ts">
  import type { Attachment } from 'svelte/attachments';
  import {
    dptLabel,
    freezeAddresses,
    type PlanCheck,
    type PlannedAddress,
  } from '@ga-planer/shared';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import { SvelteSet } from 'svelte/reactivity';
  import AddressDialog from './AddressDialog.svelte';
  import BulkBar from './BulkBar.svelte';
  import type { PlanEditor } from './editor.svelte';

  let { editor, openChecks = 0 }: { editor: PlanEditor; openChecks?: number } = $props();
  let checksEl = $state<HTMLElement>();

  let view = $state<'tree' | 'table'>('tree');
  let query = $state('');
  let showReserves = $state(true);
  let showFilters = $state(false);
  let fMain = $state('');
  let fFloor = $state('');
  let fRoom = $state('');
  let fFunction = $state('');
  let onlyConflicts = $state(false);
  let onlyModified = $state(false);
  let onlyNoDpt = $state(false);
  let onlyFree = $state(false);
  let editing = $state<PlannedAddress | null | undefined>(undefined);
  /** Auswahl aus der Plausibilitätsprüfung („Anzeigen“) */
  let focus = $state<{ label: string; keys: Set<string> } | null>(null);
  let showChecks = $state(false);
  // Aus der Statuszeile im Projektkopf: Prüfung aufklappen und hinscrollen
  $effect(() => {
    if (openChecks > 0) {
      showChecks = true;
      requestAnimationFrame(() => checksEl?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  });
  /** Mehrfachauswahl für die Massenbearbeitung */
  let selecting = $state(false);
  const selected = new SvelteSet<string>();

  function toggleSelecting() {
    selecting = !selecting;
    selected.clear();
  }
  function toggleSelect(key: string) {
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
  }
  function selectAll() {
    for (const a of rows) selected.add(a.key);
  }
  let collapsed = $state<Record<string, boolean>>({});

  const r = $derived(editor.result);
  const ro = $derived(editor.readOnly);
  const conflictKeys = $derived(new Set(r.conflicts.flatMap((c) => c.keys)));
  const deleted = $derived(r.all.filter((a) => a.deleted));
  const checks = $derived(editor.checks);
  const warnings = $derived(checks.filter((c) => c.level === 'warning').length);

  function checkText(c: PlanCheck): string {
    return t(`plan.check_${c.type}`, c.params);
  }

  function showCheck(c: PlanCheck) {
    resetFilters();
    query = '';
    showReserves = true;
    focus = { label: checkText(c), keys: new Set(c.keys) };
  }

  // Auswahllisten für die Filter aus den vorhandenen Adressen
  const mains = $derived(
    r.tree.map((n) => ({ value: String(n.main), label: `${n.main} ${n.name}` })),
  );
  const floors = $derived([...new Set(r.addresses.map((a) => a.floor).filter(Boolean))]);
  const rooms = $derived([
    ...new Set(
      r.addresses
        .filter((a) => !fFloor || a.floor === fFloor)
        .map((a) => a.room)
        .filter(Boolean),
    ),
  ]);
  const functions = $derived(
    [...new Set(r.addresses.map((a) => a.functionName).filter(Boolean))].sort((x, y) =>
      x.localeCompare(y, 'de'),
    ),
  );
  const activeFilters = $derived(
    [fMain, fFloor, fRoom, fFunction].filter(Boolean).length +
      [onlyConflicts, onlyModified, onlyNoDpt, onlyFree].filter(Boolean).length,
  );

  function resetFilters() {
    fMain = fFloor = fRoom = fFunction = '';
    onlyConflicts = onlyModified = onlyNoDpt = onlyFree = false;
    focus = null;
  }

  function match(a: PlannedAddress): boolean {
    if (focus && !focus.keys.has(a.key)) return false;
    if (!showReserves && a.kind === 'reserve') return false;
    if (fMain && String(a.address.main) !== fMain) return false;
    if (fFloor && a.floor !== fFloor) return false;
    if (fRoom && (fRoom === '-' ? a.room !== '' : a.room !== fRoom)) return false;
    if (fFunction && a.functionName !== fFunction) return false;
    if (onlyConflicts && !conflictKeys.has(a.key)) return false;
    if (onlyModified && !modified(a)) return false;
    if (onlyNoDpt && (a.dpt || a.kind === 'reserve')) return false;
    if (onlyFree && a.kind !== 'free') return false;
    // Mehrere Suchbegriffe: alle müssen vorkommen
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return true;
    const hay =
      `${a.text} ${a.name} ${a.dpt} ${dptLabel(a.dpt)} ${a.room} ${a.floor} ${a.functionName} ${a.description}`.toLowerCase();
    return terms.every((q) => hay.includes(q));
  }

  const rows = $derived(r.addresses.filter(match));
  const tree = $derived(
    r.tree
      .map((n) => ({
        ...n,
        addresses: n.addresses.filter(match),
        middles: n.middles
          .map((m) => ({ ...m, addresses: m.addresses.filter(match) }))
          .filter((m) => m.addresses.length),
      }))
      .filter((n) => n.addresses.length || n.middles.length),
  );

  // Große Projekte: nur die ersten Zeilen zeichnen, beim Scrollen nachladen
  const PAGE = 100;
  const STEP = 1500;
  let limit = $state(PAGE);
  $effect(() => {
    // bei geänderter Suche/Filter/Ansicht wieder oben anfangen
    // (nicht bei jeder Bearbeitung, sonst springt die Liste beim Ändern einer Adresse)
    void [query, view, showReserves, fMain, fFloor, fRoom, fFunction, focus];
    void [onlyConflicts, onlyModified, onlyNoDpt, onlyFree];
    limit = PAGE;
  });
  const shownRows = $derived(rows.length > limit ? rows.slice(0, limit) : rows);
  /** Baum mit höchstens `limit` Adressen (zugeklappte Gruppen zählen nicht) */
  const shownTree = $derived.by(() => {
    let budget = limit;
    let hidden = 0;
    const out: typeof tree = [];
    for (const n of tree) {
      const nk = `${n.main}`;
      if (collapsed[nk]) {
        if (budget > 0) out.push(n);
        else hidden += n.addresses.length + n.middles.reduce((x, m) => x + m.addresses.length, 0);
        continue;
      }
      if (budget <= 0) {
        hidden += n.addresses.length + n.middles.reduce((x, m) => x + m.addresses.length, 0);
        continue;
      }
      const addresses = n.addresses.slice(0, budget);
      hidden += n.addresses.length - addresses.length;
      budget -= addresses.length;
      const middles: typeof n.middles = [];
      for (const m of n.middles) {
        if (collapsed[`${n.main}/${m.middle}`]) {
          if (budget > 0) middles.push(m);
          else hidden += m.addresses.length;
          continue;
        }
        if (budget <= 0) {
          hidden += m.addresses.length;
          continue;
        }
        const list = m.addresses.slice(0, budget);
        hidden += m.addresses.length - list.length;
        budget -= list.length;
        middles.push(list.length === m.addresses.length ? m : { ...m, addresses: list });
      }
      out.push({ ...n, addresses, middles });
    }
    return { nodes: out, hidden };
  });
  const midTotals = $derived(
    new Map(
      tree.flatMap((n) => n.middles.map((m) => [`${n.main}/${m.middle}`, m.addresses.length])),
    ),
  );
  const hiddenCount = $derived(
    view === 'table' ? rows.length - shownRows.length : shownTree.hidden,
  );
  /** Lädt weitere Zeilen, sobald das Listenende in die Nähe kommt */
  const more: Attachment<HTMLElement> = (el) => {
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) limit += STEP;
      },
      { rootMargin: '800px' },
    );
    io.observe(el);
    return () => io.disconnect();
  };

  const modified = (a: PlannedAddress) =>
    a.overridden.name || a.overridden.address || a.overridden.dpt;

  function open(a: PlannedAddress | null) {
    if (ro) return;
    editing = a;
  }

  async function freeze() {
    const ok = await confirmDialog({
      title: t('plan.freezeTitle'),
      message: t('plan.freezeConfirm'),
      confirmLabel: t('plan.freeze'),
    });
    if (!ok) return;
    editor.change((d) => {
      d.overrides = freezeAddresses($state.snapshot(d)).overrides;
    });
  }

  function discardOrphans() {
    editor.change((d) => {
      for (const k of r.orphans) delete d.overrides[k];
    });
  }

  function restore(a: PlannedAddress) {
    editor.change((d) => {
      const o = { ...(d.overrides[a.key] ?? {}) };
      delete o.deleted;
      if (Object.keys(o).length) d.overrides[a.key] = o;
      else delete d.overrides[a.key];
    });
  }

  function conflictText(c: (typeof r.conflicts)[number]): string {
    return t(`plan.conflict_${c.type}`, { text: c.text });
  }

  function toggle(key: string) {
    collapsed[key] = !collapsed[key];
  }
</script>

{#snippet addrRow(a: PlannedAddress)}
  <li>
    {#if selecting}
      <label class={['arow sel', { reserve: a.kind === 'reserve', picked: selected.has(a.key) }]}>
        <input type="checkbox" checked={selected.has(a.key)} onchange={() => toggleSelect(a.key)} />
        <span class="mono addr">{a.text}</span>
        <span class="aname">{a.name}</span>
        <span class="mono adpt" title={dptLabel(a.dpt)}>{a.dpt ? dptLabel(a.dpt) : ''}</span>
      </label>
    {:else}
      <button
        type="button"
        class={['arow', { reserve: a.kind === 'reserve', bad: conflictKeys.has(a.key) }]}
        disabled={ro}
        onclick={() => open(a)}
      >
        <span class="mono addr">{a.text}</span>
        <span class="aname">
          {a.name}
          {#if modified(a)}<span class="mod" title={t('plan.modified')}>✎</span>{/if}
          {#if a.kind === 'free'}<span class="badge">{t('plan.free')}</span>{/if}
        </span>
        <span class="mono adpt" title={dptLabel(a.dpt)}>{a.dpt ? dptLabel(a.dpt) : ''}</span>
      </button>
    {/if}
  </li>
{/snippet}

<div class="stack">
  <div class="toolbar">
    <div class="seg" role="group" aria-label={t('plan.view')}>
      <button
        type="button"
        class={{ on: view === 'tree' }}
        aria-pressed={view === 'tree'}
        onclick={() => (view = 'tree')}
      >
        {t('plan.viewTree')}
      </button>
      <button
        type="button"
        class={{ on: view === 'table' }}
        aria-pressed={view === 'table'}
        onclick={() => (view = 'table')}
      >
        {t('plan.viewTable')}
      </button>
    </div>
    <input
      class="search"
      type="search"
      bind:value={query}
      placeholder={t('plan.search')}
      aria-label={t('plan.search')}
    />
    <button
      class={['btn btn-sm', { 'btn-primary': activeFilters > 0 }]}
      type="button"
      aria-expanded={showFilters}
      onclick={() => (showFilters = !showFilters)}
    >
      {activeFilters ? t('plan.filtersActive', { count: activeFilters }) : t('plan.filters')}
    </button>
    {#if !ro}
      <button
        class={['btn btn-sm', { 'btn-primary': selecting }]}
        type="button"
        aria-pressed={selecting}
        onclick={toggleSelecting}
      >
        {selecting ? t('bulk.done_select') : t('bulk.select')}
      </button>
    {/if}
    <label class="check">
      <input type="checkbox" bind:checked={showReserves} />
      {t('plan.showReserves')}
    </label>
  </div>

  {#if showFilters}
    <div class="filters">
      <label>
        {t('plan.filterMain')}
        <select bind:value={fMain}>
          <option value="">{t('plan.filterAll')}</option>
          {#each mains as m (m.value)}<option value={m.value}>{m.label}</option>{/each}
        </select>
      </label>
      <label>
        {t('plan.filterFloor')}
        <select bind:value={fFloor} onchange={() => (fRoom = '')}>
          <option value="">{t('plan.filterAll')}</option>
          {#each floors as f (f)}<option value={f}>{f}</option>{/each}
        </select>
      </label>
      <label>
        {t('plan.filterRoom')}
        <select bind:value={fRoom}>
          <option value="">{t('plan.filterAll')}</option>
          <option value="-">{t('plan.filterNoRoom')}</option>
          {#each rooms as rm (rm)}<option value={rm}>{rm}</option>{/each}
        </select>
      </label>
      <label>
        {t('plan.filterFunction')}
        <select bind:value={fFunction}>
          <option value="">{t('plan.filterAll')}</option>
          {#each functions as fn (fn)}<option value={fn}>{fn}</option>{/each}
        </select>
      </label>
      <div class="flags">
        <label class="check">
          <input type="checkbox" bind:checked={onlyConflicts} />
          {t('plan.filterConflicts')}
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={onlyModified} />
          {t('plan.filterModified')}
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={onlyNoDpt} />
          {t('plan.filterNoDpt')}
        </label>
        <label class="check">
          <input type="checkbox" bind:checked={onlyFree} />
          {t('plan.filterFree')}
        </label>
        {#if activeFilters}
          <button class="btn btn-sm btn-ghost" type="button" onclick={resetFilters}>
            {t('plan.filterReset')}
          </button>
        {/if}
      </div>
    </div>
  {/if}

  <div class="row counts muted">
    <span>{t('plan.countObjects', { count: r.count.objects })}</span>
    <span>· {t('plan.countReserves', { count: r.count.reserves })}</span>
    {#if r.count.free}<span>· {t('plan.countFree', { count: r.count.free })}</span>{/if}
    {#if activeFilters || query.trim() || !showReserves || focus}
      <span>
        · <strong>{t('plan.hits', { shown: rows.length, total: r.addresses.length })}</strong>
      </span>
    {/if}
    <span class="spacer"></span>
    {#if !ro}
      <button class="btn btn-sm" type="button" onclick={() => open(null)}>
        + {t('plan.addAddress')}
      </button>
      <button class="btn btn-sm" type="button" disabled={r.addresses.length === 0} onclick={freeze}>
        {t('plan.freeze')}
      </button>
    {/if}
  </div>

  {#if r.conflicts.length}
    <div class="alert alert-error" role="alert">
      <strong>{t('plan.conflicts')}</strong>
      <ul>
        {#each r.conflicts.slice(0, 8) as c, i (i)}<li>{conflictText(c)}</li>{/each}
        {#if r.conflicts.length > 8}<li>…</li>{/if}
      </ul>
      {#if !onlyConflicts}
        <button
          class="btn btn-sm"
          type="button"
          onclick={() => ((onlyConflicts = true), (showFilters = true))}
        >
          {t('plan.showConflicts')}
        </button>
      {/if}
    </div>
  {/if}
  {#if r.addresses.length}
    <div class={['checks', { ok: checks.length === 0 }]} bind:this={checksEl}>
      {#if checks.length === 0}
        <span>✓ {t('plan.checksOk')}</span>
      {:else}
        <button
          class="checks-head"
          type="button"
          aria-expanded={showChecks}
          onclick={() => (showChecks = !showChecks)}
        >
          <span class={['chev', { open: showChecks }]} aria-hidden="true">▸</span>
          <strong>{t('plan.checksTitle')}</strong>
          <span class="muted">
            {warnings
              ? t('plan.checksCount', { count: checks.length })
              : t('plan.checksInfo', { count: checks.length })}
          </span>
        </button>
        {#if showChecks}
          <ul>
            {#each checks as c, i (i)}
              <li class={c.level}>
                <span class="icon" aria-hidden="true">{c.level === 'warning' ? '⚠' : 'ℹ'}</span>
                <span class="txt">{checkText(c)}</span>
                {#if c.keys.length}
                  <button class="btn btn-sm btn-ghost" type="button" onclick={() => showCheck(c)}>
                    {t('plan.checkShow')}
                  </button>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      {/if}
    </div>
  {/if}
  {#if focus}
    <div class="focus row">
      <span>{t('plan.focus', { label: focus.label })}</span>
      <button class="btn btn-sm" type="button" onclick={() => (focus = null)}>
        {t('plan.focusClear')}
      </button>
    </div>
  {/if}
  {#if r.orphans.length}
    <div class="alert alert-warning row">
      <span>{t('plan.orphans', { count: r.orphans.length })}</span>
      {#if !ro}<button class="btn btn-sm" type="button" onclick={discardOrphans}>
          {t('plan.discardOrphans')}
        </button>{/if}
    </div>
  {/if}

  {#if selecting}
    <BulkBar
      {editor}
      keys={[...selected]}
      onselectall={selectAll}
      onclear={() => selected.clear()}
    />
  {/if}

  {#if r.addresses.length === 0}
    <p class="empty">{t('plan.noAddresses')}</p>
  {:else if view === 'table'}
    {#if rows.length === 0}
      <p class="empty">{t('plan.noMatches')}</p>
    {:else}
      <div class="table-wrap">
        <table class="data atable">
          <thead>
            <tr>
              {#if selecting}<th class="selcol">
                  <span class="sr-only">{t('bulk.select')}</span>
                </th>{/if}
              <th>{t('plan.address')}</th>
              <th>{t('plan.name')}</th>
              <th>{t('plan.dpt')}</th>
              <th>{t('plan.roomCol')}</th>
              <th>{t('plan.functionCol')}</th>
            </tr>
          </thead>
          <tbody>
            {#each shownRows as a (a.key)}
              <tr
                class={{
                  reserve: a.kind === 'reserve',
                  bad: conflictKeys.has(a.key),
                  clickable: !ro,
                  picked: selecting && selected.has(a.key),
                }}
                tabindex={ro ? undefined : 0}
                onclick={() => {
                  if (selecting) toggleSelect(a.key);
                  else open(a);
                }}
                onkeydown={(e) => {
                  if (e.key !== 'Enter') return;
                  if (selecting) toggleSelect(a.key);
                  else open(a);
                }}
              >
                {#if selecting}
                  <td class="selcol">
                    <input
                      type="checkbox"
                      checked={selected.has(a.key)}
                      aria-label={a.text}
                      onclick={(e) => e.stopPropagation()}
                      onchange={() => toggleSelect(a.key)}
                    />
                  </td>
                {/if}
                <td class="mono" data-label={t('plan.address')}>{a.text}</td>
                <td data-label={t('plan.name')}>
                  <span>
                    {a.name}{#if modified(a)}<span class="mod" title={t('plan.modified')}>
                        ✎
                      </span>{/if}
                  </span>
                </td>
                <td class="mono" data-label={t('plan.dpt')}>{a.dpt ? dptLabel(a.dpt) : ''}</td>
                <td data-label={t('plan.roomCol')}>
                  {[a.floor, a.room].filter(Boolean).join(' · ')}
                </td>
                <td data-label={t('plan.functionCol')}>
                  {#if a.color}<span class="dot" style="background: {a.color}"
                    ></span>{/if}{a.functionName || (a.kind === 'free' ? t('plan.free') : '')}
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {:else if tree.length === 0}
    <p class="empty">{t('plan.noMatches')}</p>
  {:else}
    <ul class="tree">
      {#each shownTree.nodes as n (n.main)}
        {const nk = $derived(`${n.main}`)}
        <li>
          <button
            class="node hg"
            type="button"
            aria-expanded={!collapsed[nk]}
            onclick={() => toggle(nk)}
          >
            <span class="caret">{collapsed[nk] ? '▸' : '▾'}</span>
            <span class="mono">{n.main}</span>
            <strong>{n.name || '–'}</strong>
          </button>
          {#if !collapsed[nk]}
            {#if n.addresses.length}
              <ul class="leaf">
                {#each n.addresses as a (a.key)}{@render addrRow(a)}{/each}
              </ul>
            {/if}
            <ul class="mids">
              {#each n.middles as m (m.middle)}
                {const mk = $derived(`${n.main}/${m.middle}`)}
                <li>
                  <button
                    class="node mg"
                    type="button"
                    aria-expanded={!collapsed[mk]}
                    onclick={() => toggle(mk)}
                  >
                    <span class="caret">{collapsed[mk] ? '▸' : '▾'}</span>
                    <span class="mono">{n.main}/{m.middle}</span>
                    <span>{m.name || '–'}</span>
                    <span class="muted small">({midTotals.get(mk) ?? m.addresses.length})</span>
                  </button>
                  {#if !collapsed[mk]}
                    <ul class="leaf">
                      {#each m.addresses as a (a.key)}{@render addrRow(a)}{/each}
                    </ul>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if hiddenCount > 0 && r.addresses.length}
    <div class="more" {@attach more}>
      <button class="btn btn-sm" type="button" onclick={() => (limit += STEP)}>
        {t('plan.showMore', { count: hiddenCount })}
      </button>
    </div>
  {/if}

  {#if deleted.length && !ro}
    <details class="deleted">
      <summary>{t('plan.deletedCount', { count: deleted.length })}</summary>
      <ul>
        {#each deleted as a (a.key)}
          <li class="row">
            <span class="mono">{a.text}</span>
            <span>{a.name}</span>
            <button class="btn btn-sm" type="button" onclick={() => restore(a)}>
              {t('plan.restore')}
            </button>
          </li>
        {/each}
      </ul>
    </details>
  {/if}
</div>

{#if editing !== undefined}
  <AddressDialog {editor} address={editing} onclose={() => (editing = undefined)} />
{/if}

<style>
  .more {
    display: flex;
    justify-content: center;
    padding: 0.5rem 0;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .search {
    flex: 1 1 10rem;
    min-width: 0;
  }
  .filters {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(11rem, 100%), 1fr));
    gap: 0.6rem 0.75rem;
    padding: 0.75rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .filters label {
    font-size: 0.85rem;
  }
  .flags {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .seg button {
    border: 0;
    background: var(--surface);
    color: var(--text);
    padding: 0.45rem 0.8rem;
    font: inherit;
    cursor: pointer;
  }
  .seg button.on {
    background: var(--primary);
    color: var(--on-primary);
  }
  .check {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 0.35rem;
    font-weight: 400;
  }
  .counts {
    font-size: 0.9rem;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .spacer {
    flex: 1;
  }
  .alert ul {
    margin: 0.25rem 0 0;
    padding-left: 1.2rem;
  }
  .tree,
  .tree ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .mids {
    padding-left: 1rem !important;
  }
  .leaf {
    padding-left: 1.4rem !important;
  }
  .node {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    width: 100%;
    background: none;
    border: 0;
    padding: 0.35rem 0.25rem;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    border-radius: var(--radius-sm);
  }
  .node:hover {
    background: var(--surface-2);
  }
  .hg {
    font-size: 1rem;
    border-bottom: 1px solid var(--border);
  }
  .caret {
    width: 1rem;
    color: var(--text-muted);
  }
  .small {
    font-size: 0.82rem;
  }
  .arow {
    display: grid;
    grid-template-columns: 5.2rem minmax(0, 1fr) minmax(0, 13rem);
    gap: 0.5rem;
    width: 100%;
    background: none;
    border: 0;
    border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
    padding: 0.3rem 0.25rem;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    align-items: baseline;
  }
  .arow:hover:not(:disabled) {
    background: var(--surface-2);
  }
  .arow:disabled {
    cursor: default;
  }
  .addr {
    color: var(--accent);
    font-weight: 600;
  }
  .aname {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (max-width: 480px) {
    .arow {
      grid-template-columns: 4.6rem minmax(0, 1fr) minmax(0, 6rem);
    }
  }
  .adpt {
    color: var(--text-muted);
    font-size: 0.8rem;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .reserve {
    color: var(--text-muted);
    font-style: italic;
  }
  .bad {
    background: var(--danger-bg) !important;
  }
  .mod {
    color: var(--accent);
    margin-left: 0.25rem;
  }
  .clickable {
    cursor: pointer;
  }
  .atable td:first-child {
    color: var(--accent);
    font-weight: 600;
    white-space: nowrap;
  }
  .dot {
    display: inline-block;
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    margin-right: 0.35rem;
  }
  @media (max-width: 640px) {
    .arow {
      grid-template-columns: 4.6rem 1fr;
    }
    .adpt {
      grid-column: 2;
    }
  }
  .deleted ul {
    list-style: none;
    padding: 0.5rem 0 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .checks {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.75rem;
    font-size: 0.9rem;
  }
  .checks.ok {
    color: var(--success-text);
    background: var(--success-bg);
    border-color: transparent;
  }
  .checks-head {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
    flex-wrap: wrap;
    width: 100%;
    background: none;
    border: 0;
    padding: 0;
    font: inherit;
    color: inherit;
    cursor: pointer;
    text-align: left;
  }
  .chev {
    display: inline-block;
    transition: transform 0.15s;
  }
  .chev.open {
    transform: rotate(90deg);
  }
  .checks ul {
    list-style: none;
    margin: 0.5rem 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .checks li {
    display: flex;
    gap: 0.5rem;
    align-items: baseline;
  }
  .checks li .txt {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .checks li.warning .icon {
    color: var(--warning-text);
  }
  .checks li.info .icon {
    color: var(--text-muted);
  }
  .focus {
    gap: 0.5rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 0.4rem 0.75rem;
    font-size: 0.9rem;
    flex-wrap: wrap;
  }
  .focus span {
    flex: 1;
    min-width: 0;
  }
  .arow.sel {
    grid-template-columns: 1.4rem 5.2rem 1fr minmax(0, 13rem);
    font-weight: 400;
    font-size: inherit;
    flex-direction: initial;
  }
  .picked {
    background: color-mix(in srgb, var(--accent) 12%, transparent) !important;
  }
  .selcol {
    width: 2rem;
  }
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
  }
</style>
