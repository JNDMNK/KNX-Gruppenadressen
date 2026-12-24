<script lang="ts">
  import type { GuidelineDetail, RoomTemplate } from '@ga-planer/shared';
  import { apiPut, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let {
    guideline,
    onsaved,
  }: { guideline: GuidelineDetail; onsaved: (g: GuidelineDetail) => void } = $props();

  interface DraftItem {
    function: string;
    count: number;
    labels: string;
  }
  interface Draft {
    name: string;
    items: DraftItem[];
  }

  const toDraft = (list: RoomTemplate[]): Draft[] =>
    list.map((r) => ({
      name: r.name,
      items: r.items.map((i) => ({ ...i, labels: i.labels.join(', ') })),
    }));

  let drafts = $state<Draft[]>([]);
  let saved = $state('');
  let busy = $state(false);
  let error = $state('');
  let message = $state('');
  let open = $state<number | null>(null);

  $effect(() => {
    const key = JSON.stringify(guideline.roomTemplates);
    if (key !== saved) {
      saved = key;
      drafts = toDraft(guideline.roomTemplates);
    }
  });

  const fnNames = $derived(guideline.functions.map((f) => f.name));
  const result = $derived<RoomTemplate[]>(
    drafts.map((d) => ({
      name: d.name.trim(),
      items: d.items
        .filter((i) => i.function)
        .map((i) => ({
          function: i.function,
          count: Math.max(1, Math.min(50, Math.round(Number(i.count) || 1))),
          labels: i.labels
            .split(',')
            .map((l) => l.trim())
            .filter(Boolean)
            .slice(0, 50),
        })),
    })),
  );
  const dirty = $derived(JSON.stringify(result) !== saved);
  const invalid = $derived(
    result.some((r) => !r.name || r.items.length === 0) ||
      new Set(result.map((r) => r.name.toLowerCase())).size !== result.length,
  );

  function add() {
    drafts.push({
      name: '',
      items: [{ function: fnNames[0] ?? '', count: 1, labels: '' }],
    });
    open = drafts.length - 1;
  }

  async function remove(i: number) {
    const d = drafts[i]!;
    if (d.name.trim()) {
      const ok = await confirmDialog({
        title: t('roomTpl.deleteTitle'),
        message: t('roomTpl.deleteMessage', { name: d.name }),
        confirmLabel: t('common.delete'),
        danger: true,
      });
      if (!ok) return;
    }
    drafts.splice(i, 1);
    open = null;
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    message = '';
    busy = true;
    try {
      const g = await apiPut<GuidelineDetail>(
        `/api/templates/guidelines/${guideline.id}/room-templates`,
        { roomTemplates: result },
      );
      onsaved(g);
      open = null;
      message = t('roomTpl.savedAll');
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="card stack" onsubmit={save}>
  <div class="page-head">
    <h2>{t('roomTpl.title')} ({drafts.length})</h2>
    {#if guideline.editable}
      <button class="btn" type="button" onclick={add} disabled={!fnNames.length}>
        + {t('roomTpl.add')}
      </button>
    {/if}
  </div>
  <p class="muted small">{t('roomTpl.hint')}</p>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message && !dirty}<div class="alert alert-success" role="status">{message}</div>{/if}
  {#if drafts.length === 0}<p class="muted">{t('roomTpl.empty')}</p>{/if}

  <ul class="rts">
    {#each drafts as d, i (i)}
      <li>
        {#if open === i && guideline.editable}
          <div class="stack">
            <label>
              {t('fields.name')}
              <input
                bind:value={d.name}
                required
                maxlength="60"
                placeholder={t('roomTpl.newName')}
              />
            </label>
            <div class="items">
              {#each d.items as it, j (j)}
                <div class="item">
                  <label class="fn">
                    {t('roomTpl.function')}
                    <select bind:value={it.function}>
                      {#if !fnNames.includes(it.function)}<option value={it.function}>
                          {it.function}
                        </option>{/if}
                      {#each fnNames as n (n)}<option value={n}>{n}</option>{/each}
                    </select>
                  </label>
                  <label class="cnt">
                    {t('roomTpl.count')}
                    <input type="number" min="1" max="50" bind:value={it.count} />
                  </label>
                  <label class="lbl">
                    {t('roomTpl.labels')}
                    <input bind:value={it.labels} maxlength="400" />
                  </label>
                  <button
                    class="btn btn-sm btn-ghost danger"
                    type="button"
                    aria-label={t('common.delete')}
                    disabled={d.items.length === 1}
                    onclick={() => d.items.splice(j, 1)}
                  >
                    ✕
                  </button>
                </div>
              {/each}
            </div>
            <div class="row">
              <button
                class="btn btn-sm"
                type="button"
                disabled={d.items.length >= 40}
                onclick={() => d.items.push({ function: fnNames[0] ?? '', count: 1, labels: '' })}
              >
                + {t('roomTpl.addItem')}
              </button>
              <span class="spacer"></span>
              <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(i)}>
                {t('common.delete')}
              </button>
              <button class="btn btn-sm" type="button" onclick={() => (open = null)}>
                {t('plan.done')}
              </button>
            </div>
          </div>
        {:else}
          <button
            class="summary"
            type="button"
            disabled={!guideline.editable}
            onclick={() => (open = i)}
          >
            <strong>{d.name || t('roomTpl.newName')}</strong>
            <span class="muted small">
              {d.items.map((x) => `${x.count}× ${x.function}`).join(' · ')}
            </span>
          </button>
        {/if}
      </li>
    {/each}
  </ul>

  {#if guideline.editable && (dirty || drafts.length)}
    <div class="row">
      <button class="btn btn-primary" type="submit" disabled={busy || !dirty || invalid}>
        {t('common.save')}
      </button>
      {#if dirty}
        <button
          class="btn"
          type="button"
          onclick={() => {
            drafts = toDraft(guideline.roomTemplates);
            open = null;
          }}
        >
          {t('common.cancel')}
        </button>
      {/if}
    </div>
  {/if}
</form>

<style>
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .rts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .rts > li {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
  }
  .summary {
    all: unset;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    width: 100%;
    cursor: pointer;
  }
  .summary:disabled {
    cursor: default;
  }
  .summary:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .items {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .item {
    display: grid;
    grid-template-columns: minmax(9rem, 2fr) 5rem minmax(9rem, 3fr) auto;
    gap: 0.5rem;
    align-items: end;
  }
  @media (max-width: 640px) {
    .item {
      grid-template-columns: 1fr 5rem auto;
    }
    .item .lbl {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
  .danger {
    color: var(--danger);
  }
  .spacer {
    flex: 1;
  }
</style>
