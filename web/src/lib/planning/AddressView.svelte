<script lang="ts">
  import { dptLabel, freezeAddresses, type PlannedAddress } from '@ga-planer/shared';
  import { confirmDialog } from '$lib/confirm.svelte';
  import { t } from '$lib/i18n';
  import AddressDialog from './AddressDialog.svelte';
  import type { PlanEditor } from './editor.svelte';

  let { editor }: { editor: PlanEditor } = $props();

  let view = $state<'tree' | 'table'>('tree');
  let query = $state('');
  let showReserves = $state(true);
  let editing = $state<PlannedAddress | null | undefined>(undefined);
  let collapsed = $state<Record<string, boolean>>({});

  const r = $derived(editor.result);
  const ro = $derived(editor.readOnly);
  const conflictKeys = $derived(new Set(r.conflicts.flatMap((c) => c.keys)));
  const deleted = $derived(r.all.filter((a) => a.deleted));

  function match(a: PlannedAddress): boolean {
    if (!showReserves && a.kind === 'reserve') return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${a.text} ${a.name} ${a.dpt} ${dptLabel(a.dpt)} ${a.room} ${a.floor} ${a.functionName}`
      .toLowerCase()
      .includes(q);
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
    <button
      type="button"
      class="arow"
      class:reserve={a.kind === 'reserve'}
      class:bad={conflictKeys.has(a.key)}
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
  </li>
{/snippet}

<div class="stack">
  <div class="toolbar">
    <div class="seg" role="group" aria-label={t('plan.view')}>
      <button
        type="button"
        class:on={view === 'tree'}
        aria-pressed={view === 'tree'}
        onclick={() => (view = 'tree')}>{t('plan.viewTree')}</button
      >
      <button
        type="button"
        class:on={view === 'table'}
        aria-pressed={view === 'table'}
        onclick={() => (view = 'table')}>{t('plan.viewTable')}</button
      >
    </div>
    <input
      class="search"
      type="search"
      bind:value={query}
      placeholder={t('plan.search')}
      aria-label={t('plan.search')}
    />
    <label class="check"
      ><input type="checkbox" bind:checked={showReserves} /> {t('plan.showReserves')}</label
    >
  </div>

  <div class="row counts muted">
    <span>{t('plan.countObjects', { count: r.count.objects })}</span>
    <span>· {t('plan.countReserves', { count: r.count.reserves })}</span>
    {#if r.count.free}<span>· {t('plan.countFree', { count: r.count.free })}</span>{/if}
    <span class="spacer"></span>
    {#if !ro}
      <button class="btn btn-sm" type="button" onclick={() => open(null)}
        >+ {t('plan.addAddress')}</button
      >
      <button class="btn btn-sm" type="button" disabled={r.addresses.length === 0} onclick={freeze}
        >{t('plan.freeze')}</button
      >
    {/if}
  </div>

  {#if r.conflicts.length}
    <div class="alert alert-error" role="alert">
      <strong>{t('plan.conflicts')}</strong>
      <ul>
        {#each r.conflicts.slice(0, 8) as c, i (i)}<li>{conflictText(c)}</li>{/each}
        {#if r.conflicts.length > 8}<li>…</li>{/if}
      </ul>
    </div>
  {/if}
  {#if r.orphans.length}
    <div class="alert alert-warning row">
      <span>{t('plan.orphans', { count: r.orphans.length })}</span>
      {#if !ro}<button class="btn btn-sm" type="button" onclick={discardOrphans}
          >{t('plan.discardOrphans')}</button
        >{/if}
    </div>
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
              <th>{t('plan.address')}</th>
              <th>{t('plan.name')}</th>
              <th>{t('plan.dpt')}</th>
              <th>{t('plan.roomCol')}</th>
              <th>{t('plan.functionCol')}</th>
            </tr>
          </thead>
          <tbody>
            {#each rows as a (a.key)}
              <tr
                class:reserve={a.kind === 'reserve'}
                class:bad={conflictKeys.has(a.key)}
                class:clickable={!ro}
                tabindex={ro ? undefined : 0}
                onclick={() => open(a)}
                onkeydown={(e) => {
                  if (e.key === 'Enter') open(a);
                }}
              >
                <td class="mono" data-label={t('plan.address')}>{a.text}</td>
                <td data-label={t('plan.name')}>
                  <span
                    >{a.name}{#if modified(a)}<span class="mod" title={t('plan.modified')}>
                        ✎</span
                      >{/if}</span
                  >
                </td>
                <td class="mono" data-label={t('plan.dpt')}>{a.dpt ? dptLabel(a.dpt) : ''}</td>
                <td data-label={t('plan.roomCol')}
                  >{[a.floor, a.room].filter(Boolean).join(' · ')}</td
                >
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
      {#each tree as n (n.main)}
        {@const nk = `${n.main}`}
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
                {@const mk = `${n.main}/${m.middle}`}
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
                    <span class="muted small">({m.addresses.length})</span>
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

  {#if deleted.length && !ro}
    <details class="deleted">
      <summary>{t('plan.deletedCount', { count: deleted.length })}</summary>
      <ul>
        {#each deleted as a (a.key)}
          <li class="row">
            <span class="mono">{a.text}</span>
            <span>{a.name}</span>
            <button class="btn btn-sm" type="button" onclick={() => restore(a)}
              >{t('plan.restore')}</button
            >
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
    grid-template-columns: 5.2rem 1fr minmax(0, 13rem);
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
</style>
