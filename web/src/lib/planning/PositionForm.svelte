<script lang="ts">
  import type { FunctionTemplateView, Plan, Position } from '@ga-planer/shared';
  import { reservesPerInstance } from '@ga-planer/shared';
  import TemplateIcon from '#lib/components/TemplateIcon.svelte';
  import { t } from '#lib/i18n/index.ts';

  export type PositionData = Omit<Position, 'id'>;

  let {
    functions,
    plan,
    initial = null,
    submitLabel,
    onsubmit,
    oncancel,
  }: {
    functions: FunctionTemplateView[];
    plan: Plan;
    initial?: Position | null;
    submitLabel: string;
    onsubmit: (data: PositionData) => void;
    oncancel?: () => void;
  } = $props();

  const uid = Math.random().toString(36).slice(2, 8);
  // Startwerte einmalig aus `initial` übernehmen (das Formular wird pro Position neu erzeugt)
  const init = (() => initial)();
  let fnId = $state(init?.template.sourceId ?? '');
  let count = $state(init?.count ?? 1);
  let labelsText = $state(init?.labels.join('\n') ?? '');
  let floorId = $state(init?.floorId ?? '');
  let roomId = $state(init?.roomId ?? '');
  let middleGroup = $state<number | null>(init?.middleGroup ?? null);
  let note = $state(init?.note ?? '');
  let labelsEl = $state<HTMLTextAreaElement | null>(null);

  $effect.pre(() => {
    // Neue Position: erste Funktion vorauswählen
    if (!init && !fnId && functions[0]) fnId = functions[0].id;
  });

  const selected = $derived(functions.find((f) => f.id === fnId));
  /** Vorlage: gewählte aus der Richtlinie oder (beim Bearbeiten) die gespeicherte Kopie */
  const template = $derived(
    init && fnId === (init.template.sourceId ?? '')
      ? init.template
      : selected
        ? { ...selected, sourceId: selected.id }
        : null,
  );
  const three = $derived(plan.addressScheme === 'three_level');
  const mode = $derived(template?.middleGroupMode);
  const floorShort = (id: string | null) => {
    const f = plan.floors.find((x) => x.id === id);
    return f ? f.short || f.name : '';
  };

  function onroom(id: string) {
    roomId = id;
    const r = plan.rooms.find((x) => x.id === id);
    if (r?.floorId) floorId = r.floorId;
  }

  function submit(e?: SubmitEvent) {
    e?.preventDefault();
    if (!template) return;
    const {
      id: _id,
      guidelineId: _g,
      sortOrder: _s,
      updatedAt: _u,
      ...data
    } = template as typeof template & {
      id?: string;
      guidelineId?: string;
      sortOrder?: number;
      updatedAt?: number;
    };
    const room = plan.rooms.find((r) => r.id === roomId);
    onsubmit({
      template: data,
      count: Math.max(1, Math.min(200, Number(count) || 1)),
      labels: labelsText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
      floorId: floorId || room?.floorId || null,
      roomId: roomId || null,
      middleGroup: three && mode === 'free' ? (middleGroup ?? 0) : middleGroup,
      note,
    });
    if (!init) {
      labelsText = '';
      count = 1;
      labelsEl?.focus();
    }
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Escape' && oncancel) {
      e.preventDefault();
      oncancel();
    }
  }
</script>

<!-- Strg+Enter / Esc als Tastenkürzel für das ganze Formular -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<form class="pform stack" onsubmit={submit} {onkeydown}>
  <div class="form-row">
    <label class="grow">
      {t('plan.function')}
      <select bind:value={fnId} required={!init}>
        {#if init && !selected}
          <option value={init.template.sourceId ?? ''}>
            {init.template.name} ({t('plan.template')})
          </option>
        {/if}
        {#each functions as f (f.id)}
          <option value={f.id}>{f.name}{f.abbreviation ? ` (${f.abbreviation})` : ''}</option>
        {/each}
      </select>
    </label>
    <label class="count">
      {t('plan.count')}
      <input type="number" min="1" max="200" bind:value={count} required />
    </label>
  </div>
  {#if template}
    <div class="tinfo muted">
      <span style="color: {template.color}"><TemplateIcon name={template.icon} size={18} /></span>
      <span class="mono">{template.objects.map((o) => o.suffix || '–').join(' ')}</span>
      {#if reservesPerInstance(template)}<span>
          · +{reservesPerInstance(template)}
          {t('plan.reserve')}
        </span>{/if}
    </div>
  {/if}
  <label>
    {t('plan.labels')}
    <textarea
      bind:this={labelsEl}
      bind:value={labelsText}
      rows={Math.min(6, Math.max(2, labelsText.split('\n').length))}
      placeholder={'Licht Wohnen\nLicht Essen'}></textarea>
    <span class="hint">{t('plan.labelsHint')} {t('plan.addHint')}</span>
  </label>
  <div class="form-row">
    {#if plan.floors.length}
      <label>
        {t('plan.floor')}
        <select bind:value={floorId}>
          <option value="">{t('plan.noFloor')}</option>
          {#each plan.floors as f (f.id)}<option value={f.id}>{f.name}</option>{/each}
        </select>
      </label>
    {/if}
    {#if plan.rooms.length}
      <label>
        {t('plan.room')}
        <select value={roomId} onchange={(e) => onroom(e.currentTarget.value)}>
          <option value="">{t('plan.noRoom')}</option>
          {#each plan.rooms as r (r.id)}
            <option value={r.id}>{r.name}{r.floorId ? ` (${floorShort(r.floorId)})` : ''}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if three && mode === 'free'}
      <label class="count">
        {t('plan.middleGroup')}
        <input
          id="mg-{uid}"
          type="number"
          min="0"
          max="7"
          value={middleGroup ?? 0}
          oninput={(e) => (middleGroup = Number(e.currentTarget.value))}
        />
      </label>
    {/if}
  </div>
  {#if init}
    <label>
      {t('plan.note')}
      <input bind:value={note} maxlength="500" />
    </label>
  {/if}
  <div class="row">
    <button class="btn btn-primary" type="submit" disabled={!template}>{submitLabel}</button>
    {#if oncancel}<button class="btn" type="button" onclick={oncancel}>
        {t('common.cancel')}
      </button>{/if}
  </div>
</form>

<style>
  .grow {
    flex: 3 1 12rem;
  }
  .count {
    flex: 0 1 6.5rem;
  }
  .tinfo {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    font-size: 0.85rem;
    flex-wrap: wrap;
  }
</style>
