<script lang="ts">
  import {
    instanceLabels,
    newId,
    type FunctionTemplateView,
    type Position,
  } from '@ga-planer/shared';
  import TemplateIcon from '$lib/components/TemplateIcon.svelte';
  import { confirmDialog } from '$lib/confirm.svelte';
  import { t } from '$lib/i18n';
  import type { PlanEditor } from './editor.svelte';
  import PositionForm, { type PositionData } from './PositionForm.svelte';

  let { editor, functions }: { editor: PlanEditor; functions: FunctionTemplateView[] } = $props();

  let editingId = $state<string | null>(null);
  let dragIndex = $state<number | null>(null);
  let overIndex = $state<number | null>(null);

  const plan = $derived(editor.plan);
  const ro = $derived(editor.readOnly);

  /** Adressbereich und Konflikte je Position */
  const stats = $derived.by(() => {
    const map = new Map<string, { from: string; to: string; count: number; conflict: boolean }>();
    const conflictKeys = new Set(editor.result.conflicts.flatMap((c) => c.keys));
    const conflictPos = new Set(editor.result.conflicts.map((c) => c.positionId).filter(Boolean));
    for (const a of editor.result.addresses) {
      if (!a.positionId) continue;
      const s = map.get(a.positionId);
      const conflict = conflictKeys.has(a.key) || conflictPos.has(a.positionId);
      if (!s) map.set(a.positionId, { from: a.text, to: a.text, count: 1, conflict });
      else {
        s.to = a.text;
        s.count++;
        s.conflict ||= conflict;
      }
    }
    for (const id of conflictPos) {
      if (id && !map.has(id)) map.set(id, { from: '', to: '', count: 0, conflict: true });
      else if (id) map.get(id)!.conflict = true;
    }
    return map;
  });

  const fnById = $derived(new Map(functions.map((f) => [f.id, f])));

  function place(p: Position): string {
    const floor = plan.floors.find((f) => f.id === p.floorId)?.name;
    const room = plan.rooms.find((r) => r.id === p.roomId)?.name;
    return [floor, room].filter(Boolean).join(' · ');
  }

  function outdated(p: Position): boolean {
    const f = p.template.sourceId ? fnById.get(p.template.sourceId) : undefined;
    if (!f) return false;
    const { id: _i, guidelineId: _g, sortOrder: _s, updatedAt: _u, ...cur } = f;
    const { sourceId: _src, ...snap } = p.template;
    return JSON.stringify(cur) !== JSON.stringify(snap);
  }

  function refresh(p: Position) {
    const f = p.template.sourceId ? fnById.get(p.template.sourceId) : undefined;
    if (!f) return;
    const { id, guidelineId: _g, sortOrder: _s, updatedAt: _u, ...cur } = f;
    editor.change((d) => {
      const target = d.positions.find((x) => x.id === p.id);
      if (target) target.template = { ...cur, sourceId: id };
    });
  }

  function update(id: string, data: PositionData) {
    editor.change((d) => {
      const i = d.positions.findIndex((x) => x.id === id);
      if (i >= 0) d.positions[i] = { ...data, id };
    });
    editingId = null;
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= plan.positions.length) return;
    editor.change((d) => {
      const [item] = d.positions.splice(index, 1);
      d.positions.splice(target, 0, item!);
    });
  }

  function drop(index: number) {
    const from = dragIndex;
    dragIndex = overIndex = null;
    if (from === null || from === index) return;
    editor.change((d) => {
      const [item] = d.positions.splice(from, 1);
      d.positions.splice(index, 0, item!);
    });
  }

  function duplicate(index: number) {
    editor.change((d) => {
      const src = d.positions[index]!;
      d.positions.splice(index + 1, 0, { ...$state.snapshot(src), id: newId() } as Position);
    });
  }

  async function remove(p: Position) {
    const ok = await confirmDialog({
      title: t('plan.delete'),
      message: `${p.template.name}: ${instanceLabels(p).slice(0, 3).join(', ')}${p.count > 3 ? ' …' : ''}`,
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    editor.change((d) => {
      d.positions = d.positions.filter((x) => x.id !== p.id);
    });
  }
</script>

{#if plan.positions.length === 0}
  <p class="empty">{t('plan.noPositions')}</p>
{:else}
  {#if !ro && plan.positions.length > 1}<span class="hint">{t('plan.dragHint')}</span>{/if}
  <ol class="plist">
    {#each plan.positions as p, i (p.id)}
      {@const s = stats.get(p.id)}
      {@const labels = instanceLabels(p)}
      <li
        class="pos"
        class:dragging={dragIndex === i}
        class:over={overIndex === i && dragIndex !== i}
        class:conflict={s?.conflict}
        style="--fn-color: {p.template.color}"
        draggable={!ro && editingId === null}
        ondragstart={(e) => {
          dragIndex = i;
          e.dataTransfer?.setData('text/plain', p.id);
        }}
        ondragover={(e) => {
          if (dragIndex === null) return;
          e.preventDefault();
          overIndex = i;
        }}
        ondragend={() => (dragIndex = overIndex = null)}
        ondrop={(e) => {
          e.preventDefault();
          drop(i);
        }}
      >
        {#if editingId === p.id}
          <PositionForm
            {functions}
            {plan}
            initial={p}
            submitLabel={t('plan.update')}
            onsubmit={(data) => update(p.id, data)}
            oncancel={() => (editingId = null)}
          />
        {:else}
          <div class="main">
            <span class="icon" style="color: {p.template.color}"
              ><TemplateIcon name={p.template.icon} size={22} /></span
            >
            <button class="info" type="button" disabled={ro} onclick={() => (editingId = p.id)}>
              <span class="title">
                <strong>{p.template.name}</strong>
                {#if p.count > 1}<span class="badge mono">×{p.count}</span>{/if}
                {#if place(p)}<span class="muted">· {place(p)}</span>{/if}
              </span>
              <span class="labels"
                >{labels.slice(0, 4).join(', ')}{labels.length > 4
                  ? ` … (+${labels.length - 4})`
                  : ''}</span
              >
              <span class="muted small mono">
                {#if s && s.count}{t('plan.range', { from: s.from, to: s.to })} · {t(
                    'plan.addresses',
                    { count: s.count },
                  )}{/if}
                {#if s?.conflict}<span class="warn">⚠ {t('plan.conflicts')}</span>{/if}
              </span>
              {#if p.note}<span class="muted small">{p.note}</span>{/if}
            </button>
          </div>
          {#if !ro}
            <div class="actions">
              {#if outdated(p)}
                <button
                  class="btn btn-sm"
                  type="button"
                  title={t('plan.refreshHint')}
                  onclick={() => refresh(p)}>↻ {t('plan.refreshTemplate')}</button
                >
              {/if}
              <button
                class="btn btn-sm btn-ghost"
                type="button"
                aria-label={t('plan.moveUp')}
                title={t('plan.moveUp')}
                disabled={i === 0}
                onclick={() => move(i, -1)}>↑</button
              >
              <button
                class="btn btn-sm btn-ghost"
                type="button"
                aria-label={t('plan.moveDown')}
                title={t('plan.moveDown')}
                disabled={i === plan.positions.length - 1}
                onclick={() => move(i, 1)}>↓</button
              >
              <button class="btn btn-sm" type="button" onclick={() => (editingId = p.id)}
                >{t('plan.edit')}</button
              >
              <button class="btn btn-sm" type="button" onclick={() => duplicate(i)}
                >{t('plan.duplicate')}</button
              >
              <button class="btn btn-sm btn-danger" type="button" onclick={() => remove(p)}
                >{t('plan.delete')}</button
              >
            </div>
          {/if}
        {/if}
      </li>
    {/each}
  </ol>
{/if}

<style>
  .plist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .pos {
    border: 1px solid var(--border);
    border-left: 5px solid var(--fn-color);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    background: var(--surface);
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .pos[draggable='true'] {
    cursor: grab;
  }
  .pos.dragging {
    opacity: 0.4;
  }
  .pos.over {
    outline: 2px dashed var(--accent);
  }
  .pos.conflict {
    border-color: var(--danger);
    border-left-color: var(--fn-color);
  }
  .main {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
  }
  .icon {
    padding-top: 0.15rem;
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    text-align: left;
    background: none;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .info:disabled {
    cursor: default;
  }
  .title {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
    align-items: baseline;
  }
  .labels {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .small {
    font-size: 0.82rem;
  }
  .warn {
    color: var(--danger);
    margin-left: 0.4rem;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    justify-content: flex-end;
  }
  @media (max-width: 640px) {
    .actions :global(.btn) {
      min-height: var(--touch);
      min-width: var(--touch);
    }
  }
</style>
