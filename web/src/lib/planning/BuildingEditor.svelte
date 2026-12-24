<script lang="ts">
  import { newId } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let { editor }: { editor: PlanEditor } = $props();
  const plan = $derived(editor.plan);
  const ro = $derived(editor.readOnly);

  const floorUsed = (id: string) =>
    plan.positions.some((p) => p.floorId === id) || plan.rooms.some((r) => r.floorId === id);
  const roomUsed = (id: string) => plan.positions.some((p) => p.roomId === id);

  function addFloor() {
    const n = plan.floors.length;
    const defaults = [
      ['Untergeschoss', 'UG'],
      ['Erdgeschoss', 'EG'],
      ['Obergeschoss', 'OG'],
      ['Dachgeschoss', 'DG'],
    ];
    const [name, short] = defaults.find(([nm]) => !plan.floors.some((f) => f.name === nm)) ?? [
      `Geschoss ${n + 1}`,
      '',
    ];
    editor.change((d) => {
      d.floors.push({ id: newId(), name: name!, short: short!, middleGroup: Math.min(7, n) });
    });
  }

  function addRoom() {
    const floorId = plan.floors.at(-1)?.id ?? null;
    editor.change((d) => {
      d.rooms.push({
        id: newId(),
        floorId,
        name: `Raum ${d.rooms.length + 1}`,
        short: '',
        middleGroup: Math.min(7, d.rooms.length),
      });
    });
  }

  function moveFloor(i: number, delta: number) {
    editor.change((d) => {
      const [f] = d.floors.splice(i, 1);
      d.floors.splice(i + delta, 0, f!);
    });
  }

  function moveRoom(i: number, delta: number) {
    editor.change((d) => {
      const [r] = d.rooms.splice(i, 1);
      d.rooms.splice(i + delta, 0, r!);
    });
  }

  function setName(list: 'floors' | 'rooms', i: number, value: string, key: string) {
    const v = value.trim();
    if (v) editor.change((d) => (d[list][i]!.name = v), key);
  }

  const num = (v: string) => Math.max(0, Math.min(7, Number(v) || 0));
</script>

<div class="stack">
  <section class="stack">
    <h3>{t('plan.floors')}</h3>
    <span class="hint">{t('plan.mgHint')}</span>
    {#if plan.floors.length === 0}<p class="empty">{t('plan.noFloors')}</p>{/if}
    {#each plan.floors as f, i (f.id)}
      <div class="brow">
        <label class="grow">
          <span class="sr-only">{t('fields.name')}</span>
          <input
            value={f.name}
            disabled={ro}
            maxlength="60"
            aria-label={t('fields.name')}
            oninput={(e) => setName('floors', i, e.currentTarget.value, `floor-name-${f.id}`)}
          />
        </label>
        <input
          class="short"
          value={f.short}
          disabled={ro}
          maxlength="12"
          placeholder={t('plan.short')}
          aria-label={t('plan.short')}
          oninput={(e) =>
            editor.change(
              (d) => (d.floors[i]!.short = e.currentTarget.value),
              `floor-short-${f.id}`,
            )}
        />
        <label class="mgl">
          <span>{t('plan.mg')}</span>
          <input
            class="mg mono"
            type="number"
            min="0"
            max="7"
            value={f.middleGroup}
            disabled={ro}
            oninput={(e) =>
              editor.change(
                (d) => (d.floors[i]!.middleGroup = num(e.currentTarget.value)),
                `floor-mg-${f.id}`,
              )}
          />
        </label>
        {#if !ro}
          <span class="acts">
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('plan.moveUp')}
              disabled={i === 0}
              onclick={() => moveFloor(i, -1)}
            >
              ↑
            </button>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('plan.moveDown')}
              disabled={i === plan.floors.length - 1}
              onclick={() => moveFloor(i, 1)}
            >
              ↓
            </button>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('common.delete')}
              title={floorUsed(f.id) ? t('plan.inUse') : t('common.delete')}
              disabled={floorUsed(f.id)}
              onclick={() =>
                editor.change((d) => (d.floors = d.floors.filter((x) => x.id !== f.id)))}
            >
              ✕
            </button>
          </span>
        {/if}
      </div>
    {/each}
    {#if !ro}<div>
        <button class="btn btn-sm" type="button" onclick={addFloor}>+ {t('plan.addFloor')}</button>
      </div>{/if}
  </section>

  <section class="stack">
    <h3>{t('plan.rooms')}</h3>
    {#if plan.rooms.length === 0}<p class="empty">{t('plan.noRooms')}</p>{/if}
    {#each plan.rooms as r, i (r.id)}
      <div class="brow">
        <input
          class="grow"
          value={r.name}
          disabled={ro}
          maxlength="60"
          aria-label={t('fields.name')}
          oninput={(e) => setName('rooms', i, e.currentTarget.value, `room-name-${r.id}`)}
        />
        <input
          class="short"
          value={r.short}
          disabled={ro}
          maxlength="12"
          placeholder={t('plan.short')}
          aria-label={t('plan.short')}
          oninput={(e) =>
            editor.change((d) => (d.rooms[i]!.short = e.currentTarget.value), `room-short-${r.id}`)}
        />
        {#if plan.floors.length}
          <select
            class="floor"
            value={r.floorId ?? ''}
            disabled={ro}
            aria-label={t('plan.floor')}
            onchange={(e) =>
              editor.change((d) => (d.rooms[i]!.floorId = e.currentTarget.value || null))}
          >
            <option value="">{t('plan.noFloor')}</option>
            {#each plan.floors as f (f.id)}<option value={f.id}>{f.short || f.name}</option>{/each}
          </select>
        {/if}
        <label class="mgl">
          <span>{t('plan.mg')}</span>
          <input
            class="mg mono"
            type="number"
            min="0"
            max="7"
            value={r.middleGroup}
            disabled={ro}
            oninput={(e) =>
              editor.change(
                (d) => (d.rooms[i]!.middleGroup = num(e.currentTarget.value)),
                `room-mg-${r.id}`,
              )}
          />
        </label>
        {#if !ro}
          <span class="acts">
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('plan.moveUp')}
              disabled={i === 0}
              onclick={() => moveRoom(i, -1)}
            >
              ↑
            </button>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('plan.moveDown')}
              disabled={i === plan.rooms.length - 1}
              onclick={() => moveRoom(i, 1)}
            >
              ↓
            </button>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              aria-label={t('common.delete')}
              title={roomUsed(r.id) ? t('plan.inUse') : t('common.delete')}
              disabled={roomUsed(r.id)}
              onclick={() => editor.change((d) => (d.rooms = d.rooms.filter((x) => x.id !== r.id)))}
            >
              ✕
            </button>
          </span>
        {/if}
      </div>
    {/each}
    {#if !ro}<div>
        <button class="btn btn-sm" type="button" onclick={addRoom}>+ {t('plan.addRoom')}</button>
      </div>{/if}
  </section>
</div>

<style>
  .brow {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .grow {
    flex: 2 1 9rem;
    min-width: 0;
  }
  label.grow {
    display: block;
  }
  label.grow input {
    width: 100%;
  }
  .short {
    flex: 0 1 5rem;
    min-width: 0;
  }
  .floor {
    flex: 0 1 7rem;
    min-width: 0;
  }
  .mgl {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 0.3rem;
    font-weight: 400;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .mg {
    width: 3.6rem;
    text-align: right;
  }
  .acts {
    display: inline-flex;
    gap: 0.1rem;
  }
</style>
