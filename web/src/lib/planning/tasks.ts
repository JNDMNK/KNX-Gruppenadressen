import { MAX_TASKS, newId, type PlanTask } from '@ga-planer/shared';
import type { PlanEditor } from './editor.svelte';

/** Offenen Punkt anlegen; liefert false, wenn das Limit erreicht ist */
export function addTask(
  editor: PlanEditor,
  roomId: string | null,
  text: string,
  source = '',
): boolean {
  const clean = text.trim().slice(0, 500);
  if (!clean || editor.plan.tasks.length >= MAX_TASKS) return false;
  editor.change((d) => {
    d.tasks.push({
      id: newId(),
      roomId,
      text: clean,
      done: false,
      createdAt: Date.now(),
      doneAt: null,
      source: source.slice(0, 80),
    });
  });
  return true;
}

export function toggleTask(editor: PlanEditor, id: string) {
  editor.change((d) => {
    const x = d.tasks.find((y) => y.id === id);
    if (!x) return;
    x.done = !x.done;
    x.doneAt = x.done ? Date.now() : null;
  });
}

export function removeTask(editor: PlanEditor, id: string) {
  editor.change((d) => {
    d.tasks = d.tasks.filter((x) => x.id !== id);
  });
}

export function updateTaskText(editor: PlanEditor, id: string, text: string) {
  const clean = text.trim().slice(0, 500);
  if (!clean) return;
  editor.change((d) => {
    const x = d.tasks.find((y) => y.id === id);
    if (x) x.text = clean;
  });
}

export type { PlanTask };
