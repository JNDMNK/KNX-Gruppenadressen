<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type {
    AddressRange,
    FunctionTemplateView,
    GuidelineDetail,
    MainGroup,
    TemplatesOverview,
  } from '@ga-planer/shared';
  import RoomTemplatesEditor from '#lib/components/RoomTemplatesEditor.svelte';
  import AddressRangesEditor from '#lib/planning/AddressRangesEditor.svelte';
  import TemplateIcon from '#lib/components/TemplateIcon.svelte';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  const id = $derived(page.params.id ?? '');
  let g = $state<GuidelineDetail | null>(null);
  let canEditCompany = $state(false);
  let error = $state('');
  let msg = $state('');

  // Formular „Allgemein“
  let name = $state('');
  let description = $state('');
  let scheme = $state<'three_level' | 'two_level'>('three_level');
  let mainGroups = $state<MainGroup[]>([]);

  // Gerätenummern-Bereiche
  let ranges = $state<AddressRange[]>([]);
  let rangesDirty = $state(false);
  let rangesMsg = $state('');

  // Kopieren
  let showCopy = $state(false);
  let copyScope = $state<'personal' | 'company'>('personal');

  // Drag & Drop
  let dragIndex = $state<number | null>(null);
  let overIndex = $state<number | null>(null);

  function apply(d: GuidelineDetail) {
    g = d;
    name = d.name;
    description = d.description;
    scheme = d.addressScheme;
    mainGroups = d.mainGroups.map((m) => ({ ...m }));
    ranges = (d.addressRanges ?? []).map((r) => ({ ...r, types: [...r.types] }));
    rangesDirty = false;
  }

  async function saveRanges() {
    error = rangesMsg = '';
    try {
      apply(
        await apiPatch<GuidelineDetail>(`/api/templates/guidelines/${id}`, {
          addressRanges: ranges,
        }),
      );
      rangesMsg = t('common.saved');
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function load() {
    try {
      const [detail, overview] = await Promise.all([
        apiGet<GuidelineDetail>(`/api/templates/guidelines/${id}`),
        apiGet<TemplatesOverview>('/api/templates'),
      ]);
      apply(detail);
      canEditCompany = overview.canEditCompany;
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  const mgName = (n: number) => g?.mainGroups.find((m) => m.number === n)?.name ?? '';

  function mgLabel(f: FunctionTemplateView): string {
    if (g?.addressScheme === 'two_level') return `HG ${f.mainGroup}`;
    if (f.middleGroupMode === 'fixed')
      return `HG ${f.mainGroup} · MG ${f.middleGroup}${f.middleGroupName ? ` (${f.middleGroupName})` : ''}`;
    return `HG ${f.mainGroup} · ${t(`fn.mg_${f.middleGroupMode}`)}`;
  }

  async function saveGeneral(e: SubmitEvent) {
    e.preventDefault();
    error = msg = '';
    try {
      apply(
        await apiPatch<GuidelineDetail>(`/api/templates/guidelines/${id}`, {
          name,
          description,
          addressScheme: scheme,
          mainGroups: mainGroups.filter((m) => m.name.trim()),
        }),
      );
      msg = t('common.saved');
    } catch (err) {
      error = errorMessage(err);
    }
  }

  function addMainGroup() {
    const used = new Set(mainGroups.map((m) => m.number));
    let n = 0;
    while (used.has(n) && n < 31) n++;
    mainGroups = [...mainGroups, { number: n, name: '' }];
  }

  async function saveOrder(list: FunctionTemplateView[]) {
    if (!g) return;
    const previous = g.functions;
    g.functions = list;
    try {
      apply(
        await apiPost<GuidelineDetail>(`/api/templates/guidelines/${id}/reorder`, {
          ids: list.map((f) => f.id),
        }),
      );
    } catch (err) {
      g.functions = previous;
      error = errorMessage(err);
    }
  }

  function move(index: number, delta: number) {
    if (!g) return;
    const target = index + delta;
    if (target < 0 || target >= g.functions.length) return;
    const list = [...g.functions];
    const [item] = list.splice(index, 1);
    list.splice(target, 0, item!);
    void saveOrder(list);
  }

  function drop(index: number) {
    if (!g || dragIndex === null || dragIndex === index) return;
    const list = [...g.functions];
    const [item] = list.splice(dragIndex, 1);
    list.splice(index, 0, item!);
    dragIndex = overIndex = null;
    void saveOrder(list);
  }

  async function duplicate(f: FunctionTemplateView) {
    error = '';
    try {
      await apiPost(`/api/templates/functions/${f.id}/copy`);
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function removeFunction(f: FunctionTemplateView) {
    const ok = await confirmDialog({
      title: t('templates.deleteFunctionTitle'),
      message: t('templates.deleteFunctionConfirm', { name: f.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/templates/functions/${f.id}`);
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function copyGuideline(e: SubmitEvent) {
    e.preventDefault();
    try {
      const copy = await apiPost<GuidelineDetail>(`/api/templates/guidelines/${id}/copy`, {
        scope: copyScope,
      });
      showCopy = false;
      await goto(`/templates/${copy.id}`);
      await load();
      msg = t('templates.copied');
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function removeGuideline() {
    if (!g) return;
    const ok = await confirmDialog({
      title: t('templates.deleteTitle'),
      message: t('templates.deleteConfirm', { name: g.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/templates/guidelines/${id}`);
      await goto('/templates');
    } catch (err) {
      error = errorMessage(err);
    }
  }
</script>

<svelte:head><title>{g?.name ?? t('templates.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <a href="/templates">← {t('templates.back')}</a>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}

  {#if g}
    <div class="page-head">
      <div class="row">
        <h1>{g.name}</h1>
        <span class="badge {g.scope === 'company' ? 'badge-green' : ''}">
          {g.scope === 'company'
            ? `${t('templates.badgeCompany')}: ${g.companyName}`
            : t('templates.badgePersonal')}
        </span>
        {#if !g.editable}<span class="badge">{t('templates.readOnly')}</span>{/if}
      </div>
      <div class="row">
        <a class="btn" href="/api/templates/guidelines/{g.id}/export" download>
          {t('templates.export')}
        </a>
        <button class="btn" type="button" onclick={() => (showCopy = !showCopy)}>
          {t('templates.copy')}
        </button>
        {#if g.editable}<button class="btn btn-danger" type="button" onclick={removeGuideline}>
            {t('templates.delete')}
          </button>{/if}
      </div>
    </div>

    {#if !g.editable}<div class="alert alert-warning">{t('templates.readOnlyNotice')}</div>{/if}

    {#if showCopy}
      <form class="card form-row" onsubmit={copyGuideline}>
        <label>
          {t('templates.copyTo')}
          <select bind:value={copyScope}>
            <option value="personal">{t('templates.scopePersonal')}</option>
            {#if canEditCompany}<option value="company">{t('templates.scopeCompany')}</option>{/if}
          </select>
        </label>
        <div class="row">
          <button class="btn btn-primary" type="submit">{t('templates.copy')}</button>
          <button class="btn" type="button" onclick={() => (showCopy = false)}>
            {t('common.cancel')}
          </button>
        </div>
      </form>
    {/if}

    <section class="card stack">
      <div class="page-head">
        <h2>{t('templates.functions')} ({g.functions.length})</h2>
        {#if g.editable}
          <div class="row">
            <a class="btn" href="/templates/import?target={g.id}">
              {t('templates.importFunction')}
            </a>
            <a class="btn btn-primary" href="/templates/{g.id}/functions/new">
              {t('templates.addFunction')}
            </a>
          </div>
        {/if}
      </div>
      {#if g.functions.length === 0}
        <p class="empty">{t('templates.noFunctions')}</p>
      {:else}
        {#if g.editable && g.functions.length > 1}<span class="hint">
            {t('templates.dragHint')}
          </span>{/if}
        <ul class="fnlist">
          {#each g.functions as f, i (f.id)}
            <li
              class={[
                'fn',
                { dragging: dragIndex === i, over: overIndex === i && dragIndex !== i },
              ]}
              style="--fn-color: {f.color}"
              draggable={g.editable}
              ondragstart={(e) => {
                dragIndex = i;
                e.dataTransfer?.setData('text/plain', f.id);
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
              <span class="icon" style="color: {f.color}">
                <TemplateIcon name={f.icon} size={22} />
              </span>
              <a class="info" href="/templates/{g.id}/functions/{f.id}">
                <strong>{f.name}</strong>
                {#if f.abbreviation}<span class="badge mono">{f.abbreviation}</span>{/if}
                <span class="muted small">
                  {mgLabel(f)}{mgName(f.mainGroup) ? ` – ${mgName(f.mainGroup)}` : ''} ·
                  {t('templates.objectCount', { count: f.objects.length })}
                  {#if f.reservePerInstance}· {t('templates.reserveShort', {
                      n: f.reservePerInstance,
                    })}{/if}
                  {#if f.reserveAtEnd}· {t('templates.reserveEndShort', { n: f.reserveAtEnd })}{/if}
                </span>
                <span class="suffixes mono small">
                  {f.objects.map((o) => o.suffix || '–').join('  ')}
                </span>
              </a>
              <span class="actions">
                {#if g.editable}
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    title={t('templates.moveUp')}
                    aria-label={t('templates.moveUp')}
                    disabled={i === 0}
                    onclick={() => move(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    title={t('templates.moveDown')}
                    aria-label={t('templates.moveDown')}
                    disabled={i === g.functions.length - 1}
                    onclick={() => move(i, 1)}
                  >
                    ↓
                  </button>
                  <button class="btn btn-sm" type="button" onclick={() => duplicate(f)}>
                    {t('templates.duplicate')}
                  </button>
                {/if}
                <a class="btn btn-sm" href="/api/templates/functions/{f.id}/export" download>
                  {t('templates.export')}
                </a>
                {#if g.editable}
                  <button
                    class="btn btn-sm btn-danger"
                    type="button"
                    onclick={() => removeFunction(f)}
                  >
                    {t('common.delete')}
                  </button>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    <RoomTemplatesEditor guideline={g} onsaved={apply} />

    <form class="card stack" onsubmit={saveGeneral}>
      <h2>{t('templates.general')}</h2>
      <fieldset class="stack" disabled={!g.editable}>
        <div class="form-row">
          <label>
            {t('fields.name')}
            <input bind:value={name} required maxlength="120" />
          </label>
          <label>
            {t('templates.scheme')}
            <select bind:value={scheme}>
              <option value="three_level">{t('templates.scheme_three_level')}</option>
              <option value="two_level">{t('templates.scheme_two_level')}</option>
            </select>
          </label>
        </div>
        <label>
          {t('templates.description')}
          <textarea bind:value={description} rows="3" maxlength="2000"></textarea>
        </label>

        <h3>{t('templates.mainGroups')}</h3>
        <span class="hint">{t('templates.mainGroupsHint')}</span>
        <div class="mglist">
          {#each mainGroups as mg, i (i)}
            <div class="mgrow">
              <input
                type="number"
                min="0"
                max="31"
                bind:value={mg.number}
                aria-label={t('templates.number')}
                class="mono num"
              />
              <input
                bind:value={mg.name}
                maxlength="80"
                aria-label={t('fields.name')}
                placeholder="z. B. Licht"
              />
              <button
                class="btn btn-sm btn-ghost"
                type="button"
                aria-label={t('common.delete')}
                onclick={() => (mainGroups = mainGroups.filter((_, j) => j !== i))}
              >
                ✕
              </button>
            </div>
          {/each}
        </div>
        <div>
          <button class="btn btn-sm" type="button" onclick={addMainGroup}>
            + {t('templates.addMainGroup')}
          </button>
        </div>
        <div><button class="btn btn-primary" type="submit">{t('common.save')}</button></div>
      </fieldset>
    </form>

    <section class="card stack">
      <h2>{t('ranges.guidelineTitle')}</h2>
      <span class="hint">{t('ranges.guidelineHint')}</span>
      <AddressRangesEditor
        {ranges}
        readonly={!g.editable}
        open
        onchange={(next) => {
          ranges = next;
          rangesDirty = true;
          rangesMsg = '';
        }}
      />
      {#if g.editable}
        <div class="row">
          <button
            class="btn btn-primary"
            type="button"
            disabled={!rangesDirty}
            onclick={saveRanges}
          >
            {t('common.save')}
          </button>
          {#if rangesMsg}<span class="muted" role="status">{rangesMsg}</span>{/if}
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
  }
  .fnlist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .fn {
    display: grid;
    grid-template-columns: auto 1fr auto;
    gap: 0.75rem;
    align-items: center;
    border: 1px solid var(--border);
    border-left: 5px solid var(--fn-color);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    background: var(--surface);
  }
  .fn[draggable='true'] {
    cursor: grab;
  }
  .fn.dragging {
    opacity: 0.4;
  }
  .fn.over {
    outline: 2px dashed var(--accent);
  }
  .info {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.5rem;
    align-items: baseline;
    color: inherit;
    text-decoration: none;
    min-width: 0;
  }
  .info strong {
    font-size: 1rem;
  }
  .small {
    font-size: 0.85rem;
    flex-basis: 100%;
  }
  .suffixes {
    color: var(--text-muted);
    white-space: pre;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .actions {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  @media (max-width: 760px) {
    .fn {
      grid-template-columns: auto 1fr;
    }
    .actions {
      grid-column: 1 / -1;
    }
  }
  .mglist {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    max-width: 520px;
  }
  .mgrow {
    display: grid;
    grid-template-columns: 5rem 1fr auto;
    gap: 0.5rem;
  }
  .num {
    text-align: right;
  }
</style>
