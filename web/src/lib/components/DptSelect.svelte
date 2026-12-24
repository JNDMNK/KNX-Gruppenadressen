<script lang="ts">
  import { tick } from 'svelte';
  import { DPT_GROUPS, findDpt, searchDpts, type DptInfo } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';

  let {
    value = $bindable(''),
    disabled = false,
    id,
    compact = false,
    onchange,
  }: {
    value: string;
    disabled?: boolean;
    id?: string;
    compact?: boolean;
    onchange?: (value: string) => void;
  } = $props();

  const uid = `dpt-${Math.random().toString(36).slice(2, 9)}`;
  let open = $state(false);
  let query = $state('');
  let active = $state(0);
  let root = $state<HTMLDivElement | null>(null);
  let input = $state<HTMLInputElement | null>(null);
  let listEl = $state<HTMLUListElement | null>(null);

  const current = $derived(findDpt(value));

  type Row =
    | { kind: 'head'; label: string; size: string }
    | { kind: 'item'; dpt: DptInfo | null; index: number };

  /** Flache Liste aus Gruppenköpfen und wählbaren Einträgen */
  const rows = $derived.by<Row[]>(() => {
    const out: Row[] = [];
    let index = 0;
    const q = query.trim();
    if (!q) {
      out.push({ kind: 'item', dpt: null, index: index++ });
      for (const g of DPT_GROUPS) {
        out.push({ kind: 'head', label: `${g.main}.xxx ${g.name}`, size: g.size });
        out.push({ kind: 'item', dpt: findDpt(`DPT-${g.main}`)!, index: index++ });
        for (const d of g.items) out.push({ kind: 'item', dpt: d, index: index++ });
      }
    } else {
      for (const d of searchDpts(q, true)) out.push({ kind: 'item', dpt: d, index: index++ });
    }
    return out;
  });
  const items = $derived(
    rows.filter((r): r is Extract<Row, { kind: 'item' }> => r.kind === 'item'),
  );

  async function show() {
    if (disabled) return;
    open = true;
    query = '';
    await tick();
    const i = items.findIndex((r) => (r.dpt?.id ?? '') === value);
    active = Math.max(0, i);
    input?.focus();
    scrollToActive('center');
  }

  function close(focusButton = true) {
    open = false;
    if (focusButton) root?.querySelector<HTMLButtonElement>('button.trigger')?.focus();
  }

  function choose(d: DptInfo | null) {
    value = d?.id ?? '';
    onchange?.(value);
    close();
  }

  function scrollToActive(block: 'nearest' | 'center' = 'nearest') {
    void tick().then(() =>
      listEl?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block }),
    );
  }

  function onkey(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      active = Math.min(items.length - 1, active + 1);
      scrollToActive();
    } else if (e.key === 'ArrowUp') {
      active = Math.max(0, active - 1);
      scrollToActive();
    } else if (e.key === 'PageDown') {
      active = Math.min(items.length - 1, active + 10);
      scrollToActive();
    } else if (e.key === 'PageUp') {
      active = Math.max(0, active - 10);
      scrollToActive();
    } else if (e.key === 'Enter') {
      const r = items[active];
      if (r) choose(r.dpt);
    } else if (e.key === 'Escape') {
      close();
    } else if (e.key === 'Tab') {
      close(false);
      return;
    } else return;
    e.preventDefault();
  }

  function onfocusout(e: FocusEvent) {
    if (open && root && !root.contains(e.relatedTarget as Node | null)) close(false);
  }

  $effect(() => {
    void query;
    active = 0;
  });
</script>

<div class={['dpt', { compact }]} bind:this={root} {onfocusout}>
  <button
    {id}
    type="button"
    class="trigger"
    {disabled}
    aria-haspopup="listbox"
    aria-expanded={open}
    onclick={() => (open ? close() : show())}
    onkeydown={(e) => {
      if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        void show();
      }
    }}
  >
    {#if current}
      <span class="num mono">{current.number}</span>
      <span class="name">{current.name}</span>
      {#if !compact}<span class="size">{current.size}</span>{/if}
    {:else if value}
      <span class="num mono">{value}</span>
    {:else}
      <span class="placeholder">{t('dpt.none')}</span>
    {/if}
    <span class="caret" aria-hidden="true">▾</span>
  </button>

  {#if open}
    <div class="backdrop" role="presentation" onclick={() => close()}></div>
    <div class="pop" role="dialog" aria-label={t('dpt.choose')}>
      <div class="search">
        <input
          bind:this={input}
          bind:value={query}
          type="search"
          placeholder={t('dpt.search')}
          autocomplete="off"
          spellcheck="false"
          role="combobox"
          aria-expanded="true"
          aria-controls="{uid}-list"
          aria-activedescendant="{uid}-{active}"
          onkeydown={onkey}
        />
        <button
          class="btn btn-sm btn-ghost close"
          type="button"
          aria-label={t('common.cancel')}
          onclick={() => close()}
        >
          ✕
        </button>
      </div>
      <ul id="{uid}-list" role="listbox" bind:this={listEl}>
        {#each rows as r, i (i)}
          {#if r.kind === 'head'}
            <li class="head" role="presentation">
              <span>{r.label}</span><span class="size">{r.size}</span>
            </li>
          {:else}
            <!-- Tastaturbedienung erfolgt über das Suchfeld (aria-activedescendant) -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <li
              id="{uid}-{r.index}"
              role="option"
              aria-selected={(r.dpt?.id ?? '') === value}
              data-index={r.index}
              class={[
                'opt',
                {
                  active: r.index === active,
                  selected: (r.dpt?.id ?? '') === value,
                  general: r.dpt?.sub === null,
                },
              ]}
              onmousedown={(e) => e.preventDefault()}
              onclick={() => choose(r.dpt)}
              onmousemove={() => (active = r.index)}
            >
              {#if r.dpt}
                <span class="num mono">{r.dpt.number}</span>
                <span class="name">
                  {r.dpt.sub === null ? t('dpt.general') : r.dpt.name}
                  <small>{r.dpt.knxName}{r.dpt.unit ? ` · ${r.dpt.unit}` : ''}</small>
                </span>
                {#if query}<span class="size">{r.dpt.size}</span>{/if}
              {:else}
                <span class="name placeholder">{t('dpt.none')}</span>
              {/if}
            </li>
          {/if}
        {:else}
          <li class="empty" role="presentation">{t('dpt.noResults')}</li>
        {/each}
      </ul>
    </div>
  {/if}
</div>

<style>
  .dpt {
    position: relative;
    min-width: 0;
  }
  .trigger {
    width: 100%;
    min-height: 2.5rem;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .compact .trigger {
    min-height: 2rem;
    padding: 0.2rem 0.45rem;
    font-size: 0.85rem;
  }
  .trigger:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .trigger:disabled {
    opacity: 0.7;
    cursor: default;
  }
  .trigger .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .num {
    color: var(--accent);
    font-weight: 600;
    white-space: nowrap;
  }
  .size {
    color: var(--text-muted);
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .placeholder {
    color: var(--text-muted);
    flex: 1;
  }
  .caret {
    color: var(--text-muted);
  }
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
  }
  .pop {
    position: absolute;
    z-index: 41;
    top: calc(100% + 4px);
    left: 0;
    width: max(100%, 26rem);
    max-width: calc(100vw - 2rem);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-shadow: 0 10px 30px rgb(0 0 0 / 0.2);
    display: flex;
    flex-direction: column;
  }
  .search {
    display: flex;
    gap: 0.25rem;
    padding: 0.5rem;
    border-bottom: 1px solid var(--border);
  }
  .search input {
    flex: 1;
  }
  .close {
    display: none;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0.25rem 0;
    max-height: min(22rem, 60vh);
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .head {
    position: sticky;
    top: -0.25rem;
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    padding: 0.4rem 0.75rem 0.25rem;
    font-size: 0.78rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.02em;
    color: var(--text-muted);
    background: var(--surface-2);
  }
  .opt {
    display: flex;
    align-items: baseline;
    gap: 0.6rem;
    padding: 0.4rem 0.75rem;
    cursor: pointer;
  }
  .opt .num {
    min-width: 4.2rem;
  }
  .opt .name {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .opt small {
    color: var(--text-muted);
    font-size: 0.75rem;
  }
  .opt.general .name {
    font-style: italic;
  }
  .opt.active {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
  }
  .opt.selected .name {
    font-weight: 600;
  }
  .empty {
    padding: 0.75rem;
    color: var(--text-muted);
  }
  @media (max-width: 640px) {
    .backdrop {
      background: rgb(0 0 0 / 0.4);
    }
    .pop {
      position: fixed;
      inset: auto 0 0 0;
      top: 10vh;
      width: auto;
      max-width: none;
      border-radius: 14px 14px 0 0;
    }
    ul {
      max-height: none;
      flex: 1;
      padding-bottom: env(safe-area-inset-bottom);
    }
    .opt {
      padding: 0.65rem 1rem;
    }
    .close {
      display: inline-flex;
    }
  }
</style>
