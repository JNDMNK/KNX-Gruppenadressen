<script lang="ts">
  import type { PlanTask } from '@ga-planer/shared';
  import { formatDate } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';
  import { removeTask, toggleTask } from './tasks';

  let {
    editor,
    tasks,
    showRoom = false,
    roomName = () => '',
  }: {
    editor: PlanEditor;
    tasks: PlanTask[];
    showRoom?: boolean;
    roomName?: (t: PlanTask) => string;
  } = $props();
  const ro = $derived(editor.readOnly);
</script>

<ul class="tasks">
  {#each tasks as task (task.id)}
    <li class={{ done: task.done }}>
      <label class="tcheck">
        <input
          type="checkbox"
          checked={task.done}
          disabled={ro}
          onchange={() => toggleTask(editor, task.id)}
        />
        <span class="ttext">
          {#if showRoom && roomName(task)}<span class="badge">{roomName(task)}</span>{/if}
          {task.text}
          <span class="muted tmeta">
            {task.source ? `${task.source} · ` : ''}{formatDate(task.createdAt)}{task.done &&
            task.doneAt
              ? ` · ${t('tasks.doneOn', { date: formatDate(task.doneAt) })}`
              : ''}
          </span>
        </span>
      </label>
      {#if !ro}
        <button
          class="btn btn-sm btn-ghost del"
          type="button"
          aria-label={t('common.delete')}
          title={t('common.delete')}
          onclick={() => removeTask(editor, task.id)}
        >
          ✕
        </button>
      {/if}
    </li>
  {/each}
</ul>

<style>
  .tasks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .tasks li {
    display: flex;
    align-items: flex-start;
    gap: 0.25rem;
  }
  .tcheck {
    display: flex;
    flex-direction: row;
    align-items: flex-start;
    gap: 0.5rem;
    flex: 1;
    min-width: 0;
    font-weight: 400;
    cursor: pointer;
  }
  .tcheck input {
    margin-top: 0.2rem;
    flex: none;
  }
  .ttext {
    overflow-wrap: anywhere;
    white-space: pre-wrap;
  }
  .tmeta {
    font-size: 0.78rem;
    margin-left: 0.3rem;
    white-space: nowrap;
  }
  li.done .ttext {
    color: var(--text-muted);
    text-decoration: line-through;
  }
  li.done .tmeta {
    text-decoration: none;
  }
  .del {
    color: var(--text-muted);
    padding-inline: 0.4rem;
  }
</style>
