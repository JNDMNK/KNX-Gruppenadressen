<script lang="ts">
  import { onMount } from 'svelte';
  import {
    channelAssignments,
    deviceChannelLabel,
    defaultLabel,
    instanceKey,
    newId,
    positionLabels,
    templateDiffers,
    type FunctionTemplateView,
    type PlannedAddress,
    type Position,
    type Room,
    type RoomTemplate,
  } from '@ga-planer/shared';
  import { apiPut, errorMessage } from '#lib/api.ts';
  import TemplateIcon from '#lib/components/TemplateIcon.svelte';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import AddressDialog from './AddressDialog.svelte';
  import type { PlanEditor } from './editor.svelte';
  import PositionForm, { type PositionData } from './PositionForm.svelte';
  import TaskList from './TaskList.svelte';
  import { addTask } from './tasks';

  let {
    editor,
    functions,
    roomTemplates = [],
    guidelineId = null,
    guidelineEditable = false,
    onroomtemplates,
  }: {
    editor: PlanEditor;
    functions: FunctionTemplateView[];
    roomTemplates?: RoomTemplate[];
    guidelineId?: string | null;
    guidelineEditable?: boolean;
    onroomtemplates?: (list: RoomTemplate[]) => void;
  } = $props();

  /** Raum mit geöffnetem Eingabefeld für einen offenen Punkt */
  let taskFor = $state<string | null>(null);
  let taskText = $state('');
  const tasksByRoom = $derived.by(() => {
    const m = new Map<string, typeof plan.tasks>();
    for (const x of plan.tasks) {
      if (!x.roomId) continue;
      m.set(x.roomId, [...(m.get(x.roomId) ?? []), x]);
    }
    return m;
  });
  function submitTask(e: SubmitEvent, roomId: string) {
    e.preventDefault();
    if (addTask(editor, roomId, taskText)) {
      taskText = '';
    }
  }

  /** Raum mit geöffnetem Vorlagen-Menü */
  let tplFor = $state<string | null>(null);
  let tplName = $state('');
  let tplMsg = $state<{ kind: 'success' | 'error'; text: string } | null>(null);
  /** Beim Anlegen eines Raums gewählte Vorlage je Geschoss */
  let newRoomTpl = $state<Record<string, string>>({});

  const CENTRAL = '__central__';
  let picker = $state<string | null>(null);
  let editingId = $state<string | null>(null);
  let collapsed = $state<Record<string, boolean>>({});
  let newRoom = $state<Record<string, string>>({});
  /** Adressdialog: undefined = zu, sonst Adresse (null = neu) mit Raum-Vorgabe */
  let dialog = $state<{ address: PlannedAddress | null; roomId: string | null } | undefined>(
    undefined,
  );

  const plan = $derived(editor.plan);
  const channels = $derived(channelAssignments(plan));
  /** Aktorkanäle einer Position, z. B. „SA1 A, SA1 B“ */
  function channelText(p: Position): string {
    const out: string[] = [];
    for (let i = 0; i < p.count; i++) {
      const c = channels.get(instanceKey(p.id, i));
      if (c) out.push(`${c.device.name} ${deviceChannelLabel(c.device, c.channel)}`);
    }
    if (out.length > 3) return `${out.slice(0, 3).join(', ')} … (+${out.length - 3})`;
    return out.join(', ');
  }
  const ro = $derived(editor.readOnly);

  const byRoom = $derived.by(() => {
    const m = new Map<string, Position[]>();
    for (const p of plan.positions) {
      const k = p.roomId ?? CENTRAL;
      const list = m.get(k);
      if (list) list.push(p);
      else m.set(k, [p]);
    }
    return m;
  });

  /** Eigene Adressen je Raum: bei großen Importen nur die ersten zeigen */
  const FREE_PAGE = 20;
  let freeLimit = $state<Record<string, number>>({});
  const freeByRoom = $derived.by(() => {
    const m = new Map<string, PlannedAddress[]>();
    // Raum je eigener Adresse einmal nachschlagen (bei großen Importen tausende Adressen)
    const roomOf = new Map(editor.readPlan.freeAddresses.map((x) => [`free:${x.id}`, x.roomId]));
    for (const a of editor.result.addresses) {
      if (a.kind !== 'free') continue;
      const k = roomOf.get(a.key) ?? CENTRAL;
      const list = m.get(k);
      if (list) list.push(a);
      else m.set(k, [a]);
    }
    return m;
  });

  /** Adressbereich, Anzahl und Konflikte je Position */
  const stats = $derived.by(() => {
    const map = new Map<string, { from: string; to: string; count: number; conflict: boolean }>();
    const conflictKeys = new Set(editor.result.conflicts.flatMap((c) => c.keys));
    const conflictPos = new Set(editor.result.conflicts.map((c) => c.positionId).filter(Boolean));
    for (const a of editor.result.addresses) {
      if (!a.positionId) continue;
      const s = map.get(a.positionId);
      const bad = conflictKeys.has(a.key) || conflictPos.has(a.positionId);
      if (!s) map.set(a.positionId, { from: a.text, to: a.text, count: 1, conflict: bad });
      else {
        s.to = a.text;
        s.count++;
        s.conflict ||= bad;
      }
    }
    for (const id of conflictPos) {
      if (!id) continue;
      const s = map.get(id);
      if (s) s.conflict = true;
      else map.set(id, { from: '', to: '', count: 0, conflict: true });
    }
    return map;
  });

  const roomCount = (key: string) =>
    (byRoom.get(key) ?? []).reduce((n, p) => n + (stats.get(p.id)?.count ?? 0), 0) +
    (freeByRoom.get(key)?.length ?? 0);

  const groups = $derived([
    ...plan.floors.map((f) => ({
      id: f.id,
      title: f.name,
      short: f.short,
      rooms: plan.rooms.filter((r) => r.floorId === f.id),
    })),
    ...(plan.rooms.some((r) => !r.floorId || !plan.floors.some((f) => f.id === r.floorId))
      ? [
          {
            id: '__nofloor__',
            title: t('plan.roomsWithoutFloor'),
            short: '',
            rooms: plan.rooms.filter(
              (r) => !r.floorId || !plan.floors.some((f) => f.id === r.floorId),
            ),
          },
        ]
      : []),
  ]);

  function templateOf(f: FunctionTemplateView) {
    const { id, guidelineId: _g, sortOrder: _s, updatedAt: _u, ...data } = f;
    return { ...data, sourceId: id };
  }

  /** Funktion zum Raum hinzufügen; gleiche Funktion ohne eigene Beschriftung → Anzahl erhöhen */
  function addFunction(roomKey: string, f: FunctionTemplateView) {
    const roomId = roomKey === CENTRAL ? null : roomKey;
    const room = plan.rooms.find((r) => r.id === roomId);
    editor.change((d) => {
      const existing = d.positions.find(
        (p) =>
          (p.roomId ?? null) === roomId && p.template.sourceId === f.id && p.labels.length === 0,
      );
      if (existing && existing.count < 200) {
        existing.count++;
        return;
      }
      const pos: Position = {
        id: newId(),
        template: templateOf(f),
        count: 1,
        labels: [],
        floorId: room?.floorId ?? null,
        roomId,
        middleGroup: null,
        note: '',
      };
      // hinter der letzten Position dieses Raums einfügen
      const lastIdx = d.positions.findLastIndex((p) => (p.roomId ?? null) === roomId);
      d.positions.splice(lastIdx >= 0 ? lastIdx + 1 : d.positions.length, 0, pos);
    });
  }

  function setCount(p: Position, count: number) {
    if (count < 1 || count > 200) return;
    editor.change((d) => {
      const x = d.positions.find((y) => y.id === p.id);
      if (x) x.count = count;
    });
  }

  function update(id: string, data: PositionData) {
    editor.change((d) => {
      const i = d.positions.findIndex((x) => x.id === id);
      if (i >= 0) d.positions[i] = { ...data, id };
    });
    editingId = null;
  }

  /** Verschiebt eine Position innerhalb ihres Raums */
  function move(p: Position, delta: number) {
    editor.change((d) => {
      const same = d.positions
        .map((x, i) => ({ x, i }))
        .filter(({ x }) => (x.roomId ?? null) === (p.roomId ?? null));
      const k = same.findIndex(({ x }) => x.id === p.id);
      const other = same[k + delta];
      if (!other) return;
      const a = same[k]!.i;
      const b = other.i;
      [d.positions[a], d.positions[b]] = [d.positions[b]!, d.positions[a]!];
    });
  }

  const fnById = $derived(new Map(functions.map((f) => [f.id, f])));
  /** Positionen, deren Funktionsvorlage in der Richtlinie seitdem geändert wurde */
  const outdated = $derived(
    new Set(
      plan.positions
        .filter((p) => {
          const src = p.template.sourceId ? fnById.get(p.template.sourceId) : undefined;
          return src && templateDiffers(p.template, src);
        })
        .map((p) => p.id),
    ),
  );

  function refresh(ids: string[]) {
    editor.change((d) => {
      for (const pos of d.positions) {
        if (!ids.includes(pos.id)) continue;
        const src = pos.template.sourceId ? fnById.get(pos.template.sourceId) : undefined;
        if (src) pos.template = templateOf($state.snapshot(src) as FunctionTemplateView);
      }
    });
  }

  function duplicate(p: Position) {
    editor.change((d) => {
      const i = d.positions.findIndex((x) => x.id === p.id);
      d.positions.splice(i + 1, 0, {
        ...($state.snapshot(d.positions[i]) as Position),
        id: newId(),
      });
    });
  }

  async function remove(p: Position) {
    const labels = positionLabels(plan, p);
    const ok = await confirmDialog({
      title: t('plan.delete'),
      message: `${p.template.name}: ${labels.slice(0, 3).join(', ')}${labels.length > 3 ? ' …' : ''}`,
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    editor.change((d) => {
      d.positions = d.positions.filter((x) => x.id !== p.id);
    });
  }

  /** Positionen einer Raumvorlage im Plan-Entwurf hinzufügen (ohne eigenen Undo-Schritt) */
  function insertTemplate(d: typeof editor.plan, room: Room, rt: RoomTemplate): number {
    let added = 0;
    for (const item of rt.items) {
      const f = functions.find((x) => x.name.toLowerCase() === item.function.toLowerCase());
      if (!f) continue;
      const template = templateOf($state.snapshot(f) as FunctionTemplateView);
      const base = defaultLabel({ rooms: [room] }, { roomId: room.id, template });
      const pos: Position = {
        id: newId(),
        template,
        count: item.count,
        labels: item.labels.filter((l) => l.trim()).map((l) => `${base} ${l.trim()}`),
        floorId: room.floorId,
        roomId: room.id,
        middleGroup: null,
        note: '',
      };
      const lastIdx = d.positions.findLastIndex((p) => p.roomId === room.id);
      d.positions.splice(lastIdx >= 0 ? lastIdx + 1 : d.positions.length, 0, pos);
      added++;
    }
    return added;
  }

  function applyTemplate(roomId: string, rt: RoomTemplate) {
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room) return;
    let added = 0;
    editor.change((d) => {
      added = insertTemplate(d, $state.snapshot(room) as Room, rt);
    });
    tplMsg = {
      kind: 'success',
      text: t('roomTpl.applied', { name: rt.name, count: added }),
    };
  }

  /** Funktionen eines Raums als Raumvorlage (Beschriftungen ohne Raum-Präfix) */
  function templateFromRoom(roomId: string, name: string): RoomTemplate | null {
    const room = plan.rooms.find((r) => r.id === roomId);
    if (!room) return null;
    const items = plan.positions
      .filter((p) => p.roomId === roomId && p.template.sourceId && fnById.has(p.template.sourceId))
      .map((p) => {
        const f = fnById.get(p.template.sourceId!)!;
        const base = defaultLabel(plan, p);
        const labels = p.labels
          .map((l) => l.trim())
          .filter(Boolean)
          .map((l) => (l.startsWith(`${base} `) ? l.slice(base.length + 1) : l))
          .slice(0, 50);
        return { function: f.name, count: Math.min(p.count, 50), labels };
      })
      .slice(0, 40);
    return items.length ? { name: name.trim(), items } : null;
  }

  async function saveAsTemplate(e: SubmitEvent, roomId: string) {
    e.preventDefault();
    if (!guidelineId) return;
    const rt = templateFromRoom(roomId, tplName);
    if (!rt) {
      tplMsg = { kind: 'error', text: t('roomTpl.nothingToSave') };
      return;
    }
    const exists = roomTemplates.some((r) => r.name.toLowerCase() === rt.name.toLowerCase());
    if (exists) {
      const ok = await confirmDialog({
        title: t('roomTpl.overwriteTitle'),
        message: t('roomTpl.overwriteMessage', { name: rt.name }),
        confirmLabel: t('roomTpl.overwrite'),
      });
      if (!ok) return;
    }
    const list = [
      ...roomTemplates.filter((r) => r.name.toLowerCase() !== rt.name.toLowerCase()),
      rt,
    ];
    try {
      const g = await apiPut<{ roomTemplates: RoomTemplate[] }>(
        `/api/templates/guidelines/${guidelineId}/room-templates`,
        { roomTemplates: list },
      );
      onroomtemplates?.(g.roomTemplates);
      tplMsg = { kind: 'success', text: t('roomTpl.saved', { name: rt.name }) };
      tplName = '';
    } catch (err) {
      tplMsg = { kind: 'error', text: errorMessage(err) };
    }
  }

  function openTemplates(key: string) {
    tplFor = tplFor === key ? null : key;
    tplMsg = null;
    picker = null;
    const room = plan.rooms.find((r) => r.id === key);
    tplName = room?.name ?? '';
  }

  function addRoom(floorId: string | null, key: string): string | null {
    const name = (newRoom[key] ?? '').trim();
    if (!name) return null;
    const id = newId();
    const rt = roomTemplates.find((r) => r.name === newRoomTpl[key]);
    editor.change((d) => {
      const inFloor = d.rooms.filter((r) => r.floorId === floorId).length;
      const lastIdx = d.rooms.findLastIndex((r) => r.floorId === floorId);
      const room: Room = {
        id,
        floorId,
        name,
        short: '',
        middleGroup: Math.min(7, inFloor),
      };
      d.rooms.splice(lastIdx >= 0 ? lastIdx + 1 : d.rooms.length, 0, room);
      if (rt) insertTemplate(d, room, rt);
    });
    newRoom[key] = '';
    return id;
  }

  // Ansicht: alle Räume untereinander oder ein Raum mit Raumauswahl (für große Projekte)
  const VIEW_KEY = 'ga-planer.roomView';
  const SINGLE_FROM = 8;
  let view = $state<'all' | 'single'>('all');
  onMount(() => {
    const v = localStorage.getItem(VIEW_KEY);
    view = v === 'all' || v === 'single' ? v : plan.rooms.length >= SINGLE_FROM ? 'single' : 'all';
  });
  function setView(v: 'all' | 'single') {
    view = v;
    localStorage.setItem(VIEW_KEY, v);
  }
  let selected = $state<string | null>(null);
  const selectedKey = $derived(
    selected && (selected === CENTRAL || plan.rooms.some((r) => r.id === selected))
      ? selected
      : (plan.rooms[0]?.id ?? CENTRAL),
  );
  const selectedRoom = $derived(plan.rooms.find((r) => r.id === selectedKey));
  const openTaskCount = (roomId: string) =>
    (tasksByRoom.get(roomId) ?? []).filter((x) => !x.done).length;
  const SINGLE_NEW = '__single__';
  let newRoomFloor = $state('');
  function addRoomSingle(e: SubmitEvent) {
    e.preventDefault();
    const floorId = newRoomFloor || plan.floors[0]?.id || null;
    const id = addRoom(floorId, SINGLE_NEW);
    if (id) selected = id;
  }

  function openPicker(key: string) {
    picker = picker === key ? null : key;
    tplFor = null;
    editingId = null;
  }
</script>

{#snippet positionRow(p: Position, list: Position[], i: number)}
  {const s = $derived(stats.get(p.id))}
  {const labels = $derived(positionLabels(plan, p))}
  <li class={['fn', { bad: s?.conflict }]} style="--fn-color: {p.template.color}">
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
      <div class="fnmain">
        <span class="icon" style="color: {p.template.color}">
          <TemplateIcon name={p.template.icon} size={20} />
        </span>
        <button
          class="info"
          type="button"
          disabled={ro}
          onclick={() => (editingId = p.id)}
          title={t('plan.edit')}
        >
          <strong>{p.template.name}</strong>
          <span class="labels">
            {labels.slice(0, 3).join(', ')}{labels.length > 3 ? ` … (+${labels.length - 3})` : ''}
          </span>
          <span class="muted small mono">
            {#if s?.count}{t('plan.range', { from: s.from, to: s.to })}{/if}
            {#if s?.conflict}<span class="warn">⚠ {t('plan.conflicts')}</span>{/if}
          </span>
          {#if plan.devices.length && channelText(p)}
            <span class="chan small mono">⚡ {channelText(p)}</span>
          {/if}
          {#if outdated.has(p.id)}
            <span class="changed small">⟳ {t('plan.templateChanged')}</span>
          {/if}
        </button>
        {#if ro}
          <span class="badge mono">×{p.count}</span>
        {:else}
          <span class="stepper" role="group" aria-label={t('plan.count')}>
            <button
              type="button"
              aria-label={t('plan.less')}
              disabled={p.count <= 1}
              onclick={() => setCount(p, p.count - 1)}
            >
              −
            </button>
            <span class="mono">{p.count}</span>
            <button
              type="button"
              aria-label={t('plan.more')}
              onclick={() => setCount(p, p.count + 1)}
            >
              +
            </button>
          </span>
        {/if}
      </div>
      {#if !ro}
        <div class="acts">
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-label={t('plan.moveUp')}
            title={t('plan.moveUp')}
            disabled={i === 0}
            onclick={() => move(p, -1)}
          >
            ↑
          </button>
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-label={t('plan.moveDown')}
            title={t('plan.moveDown')}
            disabled={i === list.length - 1}
            onclick={() => move(p, 1)}
          >
            ↓
          </button>
          <button class="btn btn-sm btn-ghost" type="button" onclick={() => (editingId = p.id)}>
            {t('plan.edit')}
          </button>
          {#if outdated.has(p.id)}
            <button
              class="btn btn-sm"
              type="button"
              title={t('plan.refreshHint')}
              onclick={() => refresh([p.id])}
            >
              {t('plan.refreshTemplate')}
            </button>
          {/if}
          <button class="btn btn-sm btn-ghost" type="button" onclick={() => duplicate(p)}>
            {t('plan.duplicate')}
          </button>
          <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(p)}>
            {t('plan.delete')}
          </button>
        </div>
      {/if}
    {/if}
  </li>
{/snippet}

{#snippet roomCard(key: string, title: string, sub: string)}
  {const list = $derived(byRoom.get(key) ?? [])}
  {const freeAll = $derived(freeByRoom.get(key) ?? [])}
  {const free = $derived(freeAll.slice(0, freeLimit[key] ?? FREE_PAGE))}
  <section class={['room', { central: key === CENTRAL }]}>
    <header class="rhead">
      <div class="rtitle">
        <strong>{title}</strong>
        {#if sub}<span class="muted small">{sub}</span>{/if}
        <span class="muted small">· {t('plan.addresses', { count: roomCount(key) })}</span>
      </div>
      {#if !ro}
        <div class="row rbtns">
          <button
            class={['btn btn-sm', { 'btn-primary': picker !== key }]}
            type="button"
            aria-expanded={picker === key}
            onclick={() => openPicker(key)}
          >
            {picker === key ? t('plan.done') : `+ ${t('plan.addFunction')}`}
          </button>
          <button
            class="btn btn-sm"
            type="button"
            onclick={() => (dialog = { address: null, roomId: key === CENTRAL ? null : key })}
          >
            + {t('plan.customAddress')}
          </button>
          {#if key !== CENTRAL && (roomTemplates.length || (guidelineEditable && guidelineId))}
            <button
              class="btn btn-sm"
              type="button"
              aria-expanded={tplFor === key}
              onclick={() => openTemplates(key)}
            >
              {tplFor === key ? t('plan.done') : t('roomTpl.button')}
            </button>
          {/if}
        </div>
      {/if}
    </header>

    {#if tplFor === key}
      <div class="tplbox">
        {#if roomTemplates.length}
          <span class="hint">{t('roomTpl.applyHint')}</span>
          <div class="chips" role="group" aria-label={t('roomTpl.apply')}>
            {#each roomTemplates as rt (rt.name)}
              <button
                class="chip"
                type="button"
                title={rt.items.map((i) => `${i.count}× ${i.function}`).join(', ')}
                onclick={() => applyTemplate(key, rt)}
              >
                <span>{rt.name}</span>
                <span class="muted small">
                  {t('roomTpl.fnCount', {
                    count: rt.items.reduce((n, i) => n + i.count, 0),
                  })}
                </span>
              </button>
            {/each}
          </div>
        {:else}
          <span class="hint">{t('roomTpl.none')}</span>
        {/if}
        {#if guidelineEditable && guidelineId && list.length}
          <form class="tplsave" onsubmit={(e) => saveAsTemplate(e, key)}>
            <input
              bind:value={tplName}
              maxlength="60"
              required
              aria-label={t('roomTpl.name')}
              placeholder={t('roomTpl.name')}
            />
            <button class="btn btn-sm" type="submit" disabled={!tplName.trim()}>
              {t('roomTpl.saveAs')}
            </button>
          </form>
        {/if}
        {#if tplMsg}
          <div class="alert alert-{tplMsg.kind} small" role="status">{tplMsg.text}</div>
        {/if}
      </div>
    {/if}

    {#if picker === key}
      {#if functions.length === 0}
        <p class="muted small">{t('plan.noFunctions')}</p>
      {:else}
        <div class="chips" role="group" aria-label={t('plan.addFunction')}>
          {#each functions as f (f.id)}
            <button
              class="chip"
              type="button"
              style="--fn-color: {f.color}"
              onclick={() => addFunction(key, f)}
            >
              <span style="color: {f.color}"><TemplateIcon name={f.icon} size={18} /></span>
              <span>{f.name}</span>
              <span class="muted mono small" title={t('plan.chipObjects', { n: f.objects.length })}>
                {f.objects.length} GA
              </span>
            </button>
          {/each}
        </div>
        <span class="hint">{t('plan.pickerHint')}</span>
      {/if}
    {/if}

    {#if list.length || freeAll.length}
      <ul class="fnlist">
        {#each list as p, i (p.id)}{@render positionRow(p, list, i)}{/each}
        {#each free as a (a.key)}
          <li class="fn free">
            <button
              class="info freerow"
              type="button"
              disabled={ro}
              onclick={() => (dialog = { address: a, roomId: null })}
            >
              <span class="mono addr">{a.text}</span>
              <span>{a.name}</span>
              <span class="badge">{t('plan.customBadge')}</span>
            </button>
          </li>
        {/each}
        {#if freeAll.length > free.length}
          <li class="fn more">
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              onclick={() => (freeLimit[key] = free.length + 1000)}
            >
              {t('plan.showMoreCustom', { count: freeAll.length - free.length })}
            </button>
          </li>
        {/if}
      </ul>
    {:else if picker !== key}
      <p class="muted small empty-room">
        {key === CENTRAL ? t('plan.centralEmpty') : t('plan.roomEmpty')}
      </p>
    {/if}

    {#if key !== CENTRAL}
      {const roomTasks = $derived((tasksByRoom.get(key) ?? []).filter((x) => !x.done))}
      {#if roomTasks.length || taskFor === key}
        <div class="rtasks">
          <span class="rtlabel small">{t('tasks.roomTitle')}</span>
          <TaskList {editor} tasks={roomTasks} />
          {#if taskFor === key}
            <form class="taskadd" onsubmit={(e) => submitTask(e, key)}>
              <!-- svelte-ignore a11y_autofocus -->
              <input
                bind:value={taskText}
                maxlength="500"
                autofocus
                placeholder={t('tasks.placeholder')}
                aria-label={t('tasks.new')}
              />
              <button class="btn btn-sm" type="submit" disabled={!taskText.trim()}>
                {t('tasks.add')}
              </button>
              <button class="btn btn-sm btn-ghost" type="button" onclick={() => (taskFor = null)}>
                {t('plan.done')}
              </button>
            </form>
          {/if}
        </div>
      {/if}
      {#if !ro && taskFor !== key}
        <button
          class="btn btn-sm btn-ghost addtask"
          type="button"
          onclick={() => {
            taskFor = key;
            taskText = '';
          }}
        >
          + {t('tasks.addRoom')}
        </button>
      {/if}
    {/if}
  </section>
{/snippet}

<div class="stack">
  {#if !ro && outdated.size}
    <div class="alert alert-warning row outdated">
      <span>{t('plan.templatesChanged', { count: outdated.size })}</span>
      <button class="btn btn-sm" type="button" onclick={() => refresh([...outdated])}>
        {t('plan.refreshAll')}
      </button>
    </div>
  {/if}
  {#if plan.floors.length === 0 && plan.rooms.length === 0}
    <div class="alert alert-warning">{t('plan.noBuilding')}</div>
  {/if}

  {#if plan.rooms.length}
    <div class="viewbar">
      <div class="seg" role="group" aria-label={t('plan.roomView')}>
        <button
          type="button"
          class={{ on: view === 'all' }}
          aria-pressed={view === 'all'}
          onclick={() => setView('all')}
        >
          {t('plan.roomViewAll')}
        </button>
        <button
          type="button"
          class={{ on: view === 'single' }}
          aria-pressed={view === 'single'}
          onclick={() => setView('single')}
        >
          {t('plan.roomViewSingle')}
        </button>
      </div>
    </div>
  {/if}

  {#if view === 'single' && plan.rooms.length}
    <nav class="roomnav" aria-label={t('plan.roomNav')}>
      {#each groups as g (g.id)}
        <div class="navrow">
          <span class="navfloor" title={g.title}>{g.short || g.title}</span>
          <div class="navrooms">
            {#each g.rooms as r (r.id)}
              {const n = $derived(openTaskCount(r.id))}
              <button
                type="button"
                class={['navroom', { active: selectedKey === r.id }]}
                aria-current={selectedKey === r.id ? 'true' : undefined}
                onclick={() => (selected = r.id)}
              >
                <span>{r.name}</span>
                <span class="cnt">{roomCount(r.id)}</span>
                {#if n}<span
                    class="tdot"
                    title={t('plan.roomOpenTasks', { count: n })}
                    aria-label={t('plan.roomOpenTasks', { count: n })}
                  ></span>{/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
      <div class="navrow">
        <span class="navfloor"></span>
        <div class="navrooms">
          <button
            type="button"
            class={['navroom', { active: selectedKey === CENTRAL }]}
            aria-current={selectedKey === CENTRAL ? 'true' : undefined}
            onclick={() => (selected = CENTRAL)}
          >
            <span>{t('plan.centralRoom')}</span>
            <span class="cnt">{roomCount(CENTRAL)}</span>
          </button>
        </div>
      </div>
      {#if !ro}
        <form class="addroom navadd" onsubmit={addRoomSingle}>
          <input
            bind:value={newRoom[SINGLE_NEW]}
            placeholder={t('plan.newRoomPlaceholder')}
            maxlength="60"
            aria-label={t('plan.addRoom')}
          />
          {#if plan.floors.length > 1}
            <select bind:value={newRoomFloor} aria-label={t('plan.floor')}>
              {#each plan.floors as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
            </select>
          {/if}
          {#if roomTemplates.length}
            <select bind:value={newRoomTpl[SINGLE_NEW]} aria-label={t('roomTpl.forNewRoom')}>
              <option value="">{t('roomTpl.noTemplate')}</option>
              {#each roomTemplates as rt (rt.name)}
                <option value={rt.name}>{rt.name}</option>
              {/each}
            </select>
          {/if}
          <button class="btn btn-sm" type="submit" disabled={!newRoom[SINGLE_NEW]?.trim()}>
            + {t('plan.addRoom')}
          </button>
        </form>
      {/if}
    </nav>
    <div class="rooms">
      {#if selectedKey === CENTRAL}
        {@render roomCard(CENTRAL, t('plan.centralRoom'), '')}
      {:else if selectedRoom}
        {@render roomCard(
          selectedRoom.id,
          selectedRoom.name,
          [plan.floors.find((f) => f.id === selectedRoom.floorId)?.name, selectedRoom.short]
            .filter(Boolean)
            .join(' · '),
        )}
      {/if}
    </div>
  {:else}
    {#each groups as g (g.id)}
      <section class="floor">
        <button
          class="fhead"
          type="button"
          aria-expanded={!collapsed[g.id]}
          onclick={() => (collapsed[g.id] = !collapsed[g.id])}
        >
          <span class="caret">{collapsed[g.id] ? '▸' : '▾'}</span>
          <h3>{g.title}</h3>
          {#if g.short}<span class="badge mono">{g.short}</span>{/if}
          <span class="muted small">{t('plan.roomCount', { count: g.rooms.length })}</span>
        </button>
        {#if !collapsed[g.id]}
          <div class="rooms">
            {#each g.rooms as r (r.id)}
              {@render roomCard(r.id, r.name, r.short)}
            {/each}
            {#if !ro && g.id !== '__nofloor__'}
              <form
                class="addroom"
                onsubmit={(e) => {
                  e.preventDefault();
                  addRoom(g.id, g.id);
                }}
              >
                <input
                  bind:value={newRoom[g.id]}
                  placeholder={t('plan.newRoomPlaceholder')}
                  maxlength="60"
                  aria-label={t('plan.addRoom')}
                />
                {#if roomTemplates.length}
                  <select bind:value={newRoomTpl[g.id]} aria-label={t('roomTpl.forNewRoom')}>
                    <option value="">{t('roomTpl.noTemplate')}</option>
                    {#each roomTemplates as rt (rt.name)}
                      <option value={rt.name}>{rt.name}</option>
                    {/each}
                  </select>
                {/if}
                <button class="btn btn-sm" type="submit" disabled={!newRoom[g.id]?.trim()}>
                  + {t('plan.addRoom')}
                </button>
              </form>
            {/if}
          </div>
        {/if}
      </section>
    {/each}

    <section class="floor">
      <div class="fhead static">
        <h3>{t('plan.central')}</h3>
        <span class="muted small">{t('plan.centralHint')}</span>
      </div>
      <div class="rooms">{@render roomCard(CENTRAL, t('plan.centralRoom'), '')}</div>
    </section>
  {/if}
</div>

{#if dialog}
  <AddressDialog
    {editor}
    address={dialog.address}
    roomId={dialog.roomId}
    onclose={() => (dialog = undefined)}
  />
{/if}

<style>
  .viewbar {
    display: flex;
    justify-content: flex-end;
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
    padding: 0.35rem 0.75rem;
    font: inherit;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .seg button.on {
    background: var(--primary);
    color: var(--on-primary);
  }
  .roomnav {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.6rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .navrow {
    display: flex;
    gap: 0.5rem;
    align-items: flex-start;
  }
  .navfloor {
    flex: none;
    width: 2.6rem;
    padding-top: 0.35rem;
    font-weight: 700;
    font-size: 0.85rem;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .navrooms {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    min-width: 0;
  }
  .navroom {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 0.88rem;
    cursor: pointer;
  }
  .navroom:hover {
    border-color: var(--accent);
  }
  .navroom.active {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  .navroom .cnt {
    font-size: 0.75rem;
    opacity: 0.75;
    font-variant-numeric: tabular-nums;
  }
  .tdot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
    background: var(--warning-text);
  }
  .navadd {
    margin-top: 0.2rem;
  }
  .floor {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .fhead {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: none;
    border: 0;
    border-bottom: 2px solid var(--border);
    padding: 0.3rem 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    flex-wrap: wrap;
  }
  .fhead.static {
    cursor: default;
  }
  .fhead h3 {
    margin: 0;
    font-size: 1.1rem;
  }
  .caret {
    width: 1rem;
    color: var(--text-muted);
  }
  /* Räume untereinander; auf breiten Monitoren mehrere Spalten */
  .rooms {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(28rem, 100%), 1fr));
    gap: 0.6rem;
    align-items: start;
  }
  .rooms > .addroom {
    grid-column: 1 / -1;
  }
  .room {
    /* außerhalb des Bildschirms kein Layout/Zeichnen (große Projekte) */
    content-visibility: auto;
    contain-intrinsic-size: auto 220px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 0.7rem 0.8rem;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .room.central {
    border-style: dashed;
  }
  .rhead {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .rtitle {
    display: flex;
    gap: 0.4rem;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .rtitle strong {
    font-size: 1.02rem;
  }
  .rbtns {
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .small {
    font-size: 0.84rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.5rem;
    padding: 0.35rem 0.7rem;
    border: 1px solid var(--border);
    border-left: 4px solid var(--fn-color);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .chip:hover {
    border-color: var(--accent);
    border-left-color: var(--fn-color);
  }
  .chip:active {
    transform: scale(0.97);
  }
  .fnlist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .fn {
    border-left: 4px solid var(--fn-color, var(--border));
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 0.45rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .fn.bad {
    outline: 1px solid var(--danger);
  }
  .fnmain {
    display: flex;
    gap: 0.55rem;
    align-items: center;
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    background: none;
    border: 0;
    padding: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .info:disabled {
    cursor: default;
  }
  .labels {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.92rem;
  }
  .warn {
    color: var(--danger);
    margin-left: 0.4rem;
  }
  .changed {
    color: var(--warning-text, #b26b00);
  }
  .outdated {
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .stepper {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    overflow: hidden;
  }
  .stepper button {
    width: 2.3rem;
    height: 2.3rem;
    border: 0;
    background: none;
    color: var(--text);
    font-size: 1.15rem;
    cursor: pointer;
  }
  .stepper button:disabled {
    opacity: 0.35;
    cursor: default;
  }
  .stepper span {
    min-width: 1.8rem;
    text-align: center;
    font-weight: 600;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.1rem;
    justify-content: flex-end;
  }
  .danger {
    color: var(--danger);
  }
  .freerow {
    flex-direction: row;
    gap: 0.6rem;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .addr {
    color: var(--accent);
    font-weight: 600;
  }
  .empty-room {
    margin: 0;
  }
  .addroom {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    max-width: 38rem;
  }
  .addroom select {
    width: auto;
    max-width: 12rem;
  }
  .addroom input {
    flex: 1;
    min-width: 0;
  }
  @media (max-width: 640px) {
    .stepper button {
      width: var(--touch);
      height: var(--touch);
    }
  }
  .chan {
    color: var(--text-muted);
  }
  .tplbox {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.5rem 0 0.25rem;
  }
  .tplsave {
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
  }
  .tplsave input {
    flex: 1;
    min-width: 10rem;
  }
  .rtasks {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    margin-top: 0.5rem;
    padding: 0.5rem 0.65rem;
    border-left: 3px solid var(--warning-text);
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .rtlabel {
    font-weight: 600;
  }
  .taskadd {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .taskadd input {
    flex: 1;
    min-width: 10rem;
  }
  .addtask {
    align-self: flex-start;
    margin-top: 0.25rem;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
</style>
