<script lang="ts">
  import type { PlanTask } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';
  import TaskList from './TaskList.svelte';
  import { addTask } from './tasks';

  let { editor }: { editor: PlanEditor } = $props();

  const KEY = 'ga-planer.tasksOpen';
  let open = $state(typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1');
  let showDone = $state(false);
  let text = $state('');
  let roomId = $state('');

  const plan = $derived(editor.plan);
  const rooms = $derived(new Map(plan.rooms.map((r) => [r.id, r])));
  const floors = $derived(new Map(plan.floors.map((f) => [f.id, f])));
  const openTasks = $derived(plan.tasks.filter((x) => !x.done));
  const doneCount = $derived(plan.tasks.length - openTasks.length);

  /** In Gebäudereihenfolge: allgemein zuerst, dann Räume wie im Plan */
  const order = $derived(new Map(plan.rooms.map((r, i) => [r.id, i])));
  const visible = $derived(
    [...(showDone ? plan.tasks : openTasks)].sort((a, b) => {
      const ra = a.roomId && rooms.has(a.roomId) ? order.get(a.roomId)! : -1;
      const rb = b.roomId && rooms.has(b.roomId) ? order.get(b.roomId)! : -1;
      return ra - rb || Number(a.done) - Number(b.done) || a.createdAt - b.createdAt;
    }),
  );
  function roomName(task: PlanTask): string {
    const r = task.roomId ? rooms.get(task.roomId) : undefined;
    if (!r) return task.roomId ? t('tasks.roomDeleted') : t('tasks.general');
    const f = r.floorId ? floors.get(r.floorId) : undefined;
    return f?.short ? `${f.short} · ${r.name}` : r.name;
  }

  function toggle(e: Event) {
    open = (e.currentTarget as HTMLDetailsElement).open;
    localStorage.setItem(KEY, open ? '1' : '0');
  }

  function submit(e: SubmitEvent) {
    e.preventDefault();
    if (addTask(editor, roomId || null, text)) text = '';
  }
</script>

{#if plan.tasks.length || !editor.readOnly}
  <details class="card overview" {open} ontoggle={toggle}>
    <summary>
      <strong>{t('tasks.title')}</strong>
      {#if openTasks.length}
        <span class="badge badge-warn">{t('tasks.openCount', { count: openTasks.length })}</span>
      {:else}
        <span class="muted small">{t('tasks.noneOpen')}</span>
      {/if}
    </summary>
    <div class="body">
      {#if visible.length}
        <TaskList {editor} tasks={visible} showRoom {roomName} />
      {:else}
        <p class="muted small">{t('tasks.empty')}</p>
      {/if}
      {#if doneCount}
        <label class="check small">
          <input type="checkbox" bind:checked={showDone} />
          <span>{t('tasks.showDone', { count: doneCount })}</span>
        </label>
      {/if}
      {#if !editor.readOnly}
        <form class="add" onsubmit={submit}>
          <select bind:value={roomId} aria-label={t('tasks.room')}>
            <option value="">{t('tasks.general')}</option>
            {#each plan.rooms as r (r.id)}<option value={r.id}>
                {roomName({ roomId: r.id } as PlanTask)}
              </option>{/each}
          </select>
          <input
            bind:value={text}
            maxlength="500"
            placeholder={t('tasks.placeholder')}
            aria-label={t('tasks.new')}
          />
          <button class="btn btn-sm" type="submit" disabled={!text.trim()}>
            + {t('tasks.add')}
          </button>
        </form>
      {/if}
    </div>
  </details>
{/if}

<style>
  .overview {
    padding: 0.75rem 1rem;
  }
  summary {
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    margin-top: 0.75rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.45rem;
    font-weight: 400;
  }
  .add {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .add select {
    width: auto;
    max-width: 12rem;
  }
  .add input {
    flex: 1;
    min-width: 12rem;
  }
</style>
