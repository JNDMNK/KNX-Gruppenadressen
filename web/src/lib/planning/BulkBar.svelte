<script lang="ts">
  import { applyBulk, parseAddress, replaceInName, type BulkOp } from '@ga-planer/shared';
  import DptSelect from '#lib/components/DptSelect.svelte';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let {
    editor,
    keys,
    onselectall,
    onclear,
  }: {
    editor: PlanEditor;
    keys: string[];
    onselectall: () => void;
    onclear: () => void;
  } = $props();

  type Action = 'dpt' | 'replace' | 'renumber' | null;
  let action = $state<Action>(null);
  let dpt = $state('');
  let search = $state('');
  let replace = $state('');
  let caseSensitive = $state(false);
  let startText = $state('');
  let message = $state<{ kind: 'success' | 'error'; text: string } | null>(null);

  const selected = $derived.by(() => {
    const k = new Set(keys);
    return editor.result.addresses.filter((a) => k.has(a.key));
  });
  const matches = $derived(
    search
      ? selected.filter((a) => replaceInName(a.name, search, replace, caseSensitive) !== null)
      : [],
  );
  const preview = $derived(
    matches.slice(0, 3).map((a) => ({
      before: a.name,
      after: replaceInName(a.name, search, replace, caseSensitive) ?? a.name,
    })),
  );
  const start = $derived(parseAddress(startText, editor.plan.addressScheme));

  function open(a: Action) {
    message = null;
    action = action === a ? null : a;
    if (a === 'renumber' && !startText && selected[0]) startText = selected[0].text;
  }

  function run(op: BulkOp) {
    const r = applyBulk($state.snapshot(editor.plan), keys, op);
    if (r.error) {
      message = { kind: 'error', text: t(`bulk.error_${r.error}`) };
      return;
    }
    if (r.changed) {
      editor.change((d) => {
        d.overrides = r.plan.overrides;
        d.freeAddresses = r.plan.freeAddresses;
      });
    }
    message = { kind: 'success', text: t('bulk.done', { count: r.changed }) };
    action = null;
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (action === 'dpt') run({ type: 'dpt', dpt });
    else if (action === 'replace' && search)
      run({ type: 'replace', search, replace, caseSensitive });
    else if (action === 'renumber' && start) run({ type: 'renumber', start });
  }

  async function remove() {
    const ok = await confirmDialog({
      title: t('bulk.deleteTitle'),
      message: t('bulk.deleteMessage', { count: keys.length }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    run({ type: 'delete' });
    onclear();
  }
</script>

<div class="bulk" role="region" aria-label={t('bulk.title')}>
  <div class="row head">
    <strong>{t('bulk.selected', { count: keys.length })}</strong>
    <button class="btn btn-sm btn-ghost" type="button" onclick={onselectall}>
      {t('bulk.selectAll')}
    </button>
    {#if keys.length}
      <button class="btn btn-sm btn-ghost" type="button" onclick={onclear}>
        {t('bulk.clear')}
      </button>
    {/if}
  </div>
  {#if keys.length}
    <div class="row actions">
      <button
        class={['btn btn-sm', { 'btn-primary': action === 'dpt' }]}
        type="button"
        onclick={() => open('dpt')}
      >
        {t('bulk.dpt')}
      </button>
      <button
        class={['btn btn-sm', { 'btn-primary': action === 'replace' }]}
        type="button"
        onclick={() => open('replace')}
      >
        {t('bulk.replace')}
      </button>
      <button
        class={['btn btn-sm', { 'btn-primary': action === 'renumber' }]}
        type="button"
        onclick={() => open('renumber')}
      >
        {t('bulk.renumber')}
      </button>
      <button class="btn btn-sm" type="button" onclick={() => run({ type: 'reset' })}>
        {t('bulk.reset')}
      </button>
      <button class="btn btn-sm btn-ghost danger" type="button" onclick={remove}>
        {t('common.delete')}
      </button>
    </div>
  {/if}

  {#if action && keys.length}
    <form class="form" onsubmit={submit}>
      {#if action === 'dpt'}
        <div class="field">
          <span class="lbl">{t('bulk.dptLabel')}</span>
          <DptSelect bind:value={dpt} />
        </div>
        <p class="hint">{t('bulk.dptHint')}</p>
      {:else if action === 'replace'}
        <div class="grid2">
          <label>{t('bulk.search')} <input bind:value={search} maxlength="120" required /></label>
          <label>{t('bulk.replaceWith')} <input bind:value={replace} maxlength="120" /></label>
        </div>
        <label class="check">
          <input type="checkbox" bind:checked={caseSensitive} />
          <span>{t('bulk.caseSensitive')}</span>
        </label>
        {#if search}
          <p class="hint">{t('bulk.matches', { count: matches.length })}</p>
          {#if preview.length}
            <ul class="preview">
              {#each preview as p, i (i)}
                <li><s>{p.before}</s> → {p.after}</li>
              {/each}
            </ul>
          {/if}
        {/if}
      {:else if action === 'renumber'}
        <label>
          {t('bulk.start')}
          <input
            class="mono"
            bind:value={startText}
            required
            aria-invalid={!!startText && !start}
          />
        </label>
        <p class="hint">{t('bulk.renumberHint')}</p>
      {/if}
      <div class="row">
        <button
          class="btn btn-sm btn-primary"
          type="submit"
          disabled={(action === 'replace' && !matches.length) || (action === 'renumber' && !start)}
        >
          {t('bulk.apply')}
        </button>
        <button class="btn btn-sm" type="button" onclick={() => (action = null)}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  {/if}
  {#if message}
    <div class="alert alert-{message.kind} small" role="status">{message.text}</div>
  {/if}
</div>

<style>
  .bulk {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.6rem 0.75rem;
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow);
  }
  /* Desktop: bleibt in der scrollenden Adressspalte oben stehen */
  @media (min-width: 1100px) {
    .bulk {
      position: sticky;
      top: 0;
      z-index: 3;
    }
  }
  .head,
  .actions {
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .head strong {
    margin-right: auto;
  }
  .danger {
    color: var(--danger);
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top: 1px solid var(--border);
    padding-top: 0.5rem;
  }
  .grid2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }
  @media (max-width: 480px) {
    .grid2 {
      grid-template-columns: 1fr;
    }
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    font-weight: 500;
    font-size: 0.95rem;
  }
  .check {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .hint {
    font-size: 0.85rem;
    color: var(--text-muted);
    margin: 0;
  }
  .preview {
    margin: 0;
    padding-left: 1.1rem;
    font-size: 0.85rem;
  }
  .preview s {
    color: var(--text-muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
