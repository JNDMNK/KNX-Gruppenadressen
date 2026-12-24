<script lang="ts">
  import {
    ADDRESS_RANGE_PRESETS,
    compressNumbers,
    DEVICE_TYPES,
    formatRange,
    MAX_ADDRESS_RANGES,
    preferredNumbers,
    rangesFor,
    type AddressRange,
    type DeviceType,
  } from '@ga-planer/shared';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let {
    ranges,
    readonly = false,
    onchange,
    fromGuideline = null,
    open = false,
  }: {
    ranges: AddressRange[];
    readonly?: boolean;
    onchange: (next: AddressRange[]) => void;
    /** Bereiche der Projekt-Richtlinie (Vorlage „aus Richtlinie“) */
    fromGuideline?: { name: string; ranges: AddressRange[] } | null;
    open?: boolean;
  } = $props();

  let preset = $state('');
  // svelte-ignore state_referenced_locally
  let isOpen = $state(open);

  const typeLabel = (ty: DeviceType) => t(`devices.type_${ty}`);
  const clone = (list: AddressRange[]) => list.map((r) => ({ ...r, types: [...r.types] }));
  const clamp = (v: number) => Math.max(1, Math.min(255, Math.round(v || 1)));

  const summary = $derived(
    ranges.length
      ? ranges
          .map((r) => `${r.label || r.types.map(typeLabel).join('/')} ${formatRange(r)}`)
          .join(' · ')
      : t('ranges.none'),
  );

  /** Vorschau: welche Nummern jeder Gerätetyp bekommt */
  const preview = $derived(
    DEVICE_TYPES.map((ty) => {
      const own = rangesFor(ranges, ty);
      const nums = preferredNumbers(ranges, ty);
      return { ty, text: nums.length ? compressNumbers(nums) : '–', rule: own[0]?.label ?? '' };
    }),
  );

  function update(i: number, fn: (r: AddressRange) => void) {
    const next = clone(ranges);
    fn(next[i]!);
    const r = next[i]!;
    if (r.from > r.to) [r.from, r.to] = [r.to, r.from];
    onchange(next);
  }

  function toggleType(i: number, ty: DeviceType) {
    const r = ranges[i]!;
    if (r.types.includes(ty) && r.types.length === 1) return;
    update(i, (x) => {
      x.types = x.types.includes(ty)
        ? x.types.filter((y) => y !== ty)
        : DEVICE_TYPES.filter((y) => y === ty || x.types.includes(y));
    });
  }

  function add() {
    const last = ranges.reduce((m, r) => Math.max(m, r.to), 0);
    const from = Math.min(255, last + 1);
    onchange([
      ...clone(ranges),
      { label: '', types: ['other'], from, to: Math.min(255, from + 9) },
    ]);
  }

  async function applyPreset(key: string) {
    preset = '';
    const next =
      key === 'none'
        ? []
        : key === 'guideline'
          ? (fromGuideline?.ranges ?? [])
          : (ADDRESS_RANGE_PRESETS.find((p) => p.key === key)?.ranges ?? []);
    if (ranges.length) {
      const ok = await confirmDialog({
        title: t('ranges.replaceTitle'),
        message: t('ranges.replaceMessage'),
        confirmLabel: t('ranges.replace'),
      });
      if (!ok) return;
    }
    onchange(clone(next));
  }
</script>

<details class="ranges" bind:open={isOpen}>
  <summary>
    <span class="title">{t('ranges.title')}</span>
    <span class="muted sum">{summary}</span>
  </summary>
  <div class="body">
    <p class="muted small">{t('ranges.hint')}</p>

    {#if !readonly}
      <label class="presetsel">
        <span>{t('ranges.preset')}</span>
        <select bind:value={preset} onchange={() => preset && applyPreset(preset)}>
          <option value="">{t('ranges.presetChoose')}</option>
          <option value="none">{t('ranges.preset_none')}</option>
          {#each ADDRESS_RANGE_PRESETS as p (p.key)}
            <option value={p.key}>{t(`ranges.preset_${p.key}`)}</option>
          {/each}
          {#if fromGuideline?.ranges.length}
            <option value="guideline">
              {t('ranges.preset_guideline', { name: fromGuideline.name })}
            </option>
          {/if}
        </select>
      </label>
    {/if}

    {#if ranges.length}
      <ul class="rules">
        {#each ranges as r, i (i)}
          <li class="rule">
            <div class="rhead">
              {#if readonly}
                <strong>{r.label || '–'}</strong>
                <span class="mono">{formatRange(r)}</span>
              {:else}
                <input
                  class="label"
                  value={r.label}
                  maxlength="60"
                  placeholder={t('ranges.label')}
                  aria-label={t('ranges.label')}
                  onchange={(e) => {
                    const v = e.currentTarget.value.trim();
                    update(i, (x) => (x.label = v));
                  }}
                />
                <span class="fromto">
                  <input
                    type="number"
                    min="1"
                    max="255"
                    value={r.from}
                    aria-label={t('ranges.from')}
                    onchange={(e) => {
                      const v = clamp(e.currentTarget.valueAsNumber);
                      update(i, (x) => (x.from = v));
                    }}
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min="1"
                    max="255"
                    value={r.to}
                    aria-label={t('ranges.to')}
                    onchange={(e) => {
                      const v = clamp(e.currentTarget.valueAsNumber);
                      update(i, (x) => (x.to = v));
                    }}
                  />
                </span>
                <button
                  class="btn btn-sm btn-ghost danger"
                  type="button"
                  title={t('ranges.remove')}
                  aria-label={t('ranges.remove')}
                  onclick={() => onchange(clone(ranges).filter((_, j) => j !== i))}
                >
                  ×
                </button>
              {/if}
            </div>
            <div class="chips" role="group" aria-label={t('ranges.types')}>
              {#each r.types as ty (ty)}
                {#if readonly || r.types.length === 1}
                  <span class="chip on">{typeLabel(ty)}</span>
                {:else}
                  <button
                    type="button"
                    class="chip on"
                    title={t('ranges.removeType', { type: typeLabel(ty) })}
                    aria-label={t('ranges.removeType', { type: typeLabel(ty) })}
                    onclick={() => toggleType(i, ty)}
                  >
                    {typeLabel(ty)} ×
                  </button>
                {/if}
              {/each}
              {#if !readonly && r.types.length < DEVICE_TYPES.length}
                <select
                  class="addtype"
                  value=""
                  aria-label={t('ranges.addType')}
                  onchange={(e) => {
                    const v = e.currentTarget.value as DeviceType;
                    e.currentTarget.value = '';
                    if (v) toggleType(i, v);
                  }}
                >
                  <option value="">{t('ranges.addType')}</option>
                  {#each DEVICE_TYPES.filter((x) => !r.types.includes(x)) as ty (ty)}
                    <option value={ty}>{typeLabel(ty)}</option>
                  {/each}
                </select>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}

    {#if !readonly}
      <div>
        <button
          class="btn btn-sm"
          type="button"
          disabled={ranges.length >= MAX_ADDRESS_RANGES}
          onclick={add}
        >
          {t('ranges.add')}
        </button>
      </div>
    {/if}

    {#if ranges.length}
      <div class="preview">
        <h4>{t('ranges.preview')}</h4>
        <dl>
          {#each preview as p (p.ty)}
            <div>
              <dt>{typeLabel(p.ty)}</dt>
              <dd class="mono">
                {p.text}{#if !p.rule}<span class="muted small"> · {t('ranges.outside')}</span>{/if}
              </dd>
            </div>
          {/each}
        </dl>
        <p class="muted small">{t('ranges.fallback')}</p>
      </div>
    {/if}
  </div>
</details>

<style>
  .ranges {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
  }
  summary {
    cursor: pointer;
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
  }
  .title {
    font-weight: 600;
  }
  .sum {
    font-size: 0.85rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin-top: 0.6rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .presetsel {
    display: grid;
    gap: 0.25rem;
    max-width: 26rem;
  }
  .rules {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .rule {
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
  }
  .rhead {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .label {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .fromto {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
  }
  .fromto input {
    width: 4.75rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .chip {
    font: inherit;
    font-size: 0.8rem;
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-muted, inherit);
    cursor: pointer;
  }
  span.chip {
    cursor: default;
  }
  .addtype {
    width: auto;
    font-size: 0.8rem;
    min-height: 0;
    padding-top: 0.2rem;
    padding-bottom: 0.2rem;
    border-radius: 999px;
  }
  @media (max-width: 600px) {
    .ranges {
      padding: 0.5rem;
    }
    .rule {
      padding: 0.45rem;
    }
    .fromto input {
      width: 3.9rem;
    }
  }
  .chip.on {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  .danger {
    color: var(--danger);
  }
  .preview h4 {
    margin: 0 0 0.35rem;
    font-size: 0.95rem;
  }
  dl {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(14rem, 100%), 1fr));
    gap: 0.2rem 1rem;
    font-size: 0.88rem;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    border-bottom: 1px solid var(--border);
    padding: 0.15rem 0;
  }
  dt {
    color: var(--text-muted, inherit);
  }
  dd {
    margin: 0;
    text-align: right;
  }
</style>
