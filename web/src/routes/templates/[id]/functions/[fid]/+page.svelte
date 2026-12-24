<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import {
    DEFAULT_NAME_PATTERN,
    MAX_OBJECTS_PER_FUNCTION,
    MIDDLE_GROUP_MODES,
    NAME_PLACEHOLDERS,
    TEMPLATE_ICONS,
    normalizeReserves,
    renderName,
    unknownPlaceholders,
    type FunctionTemplateView,
    type GuidelineDetail,
    type MiddleGroupMode,
    type ObjectFlags,
    type TemplateObjectKind,
    type TemplateIcon as Icon,
  } from '@ga-planer/shared';
  import DptSelect from '#lib/components/DptSelect.svelte';
  import TemplateIcon from '#lib/components/TemplateIcon.svelte';
  import { apiGet, apiPost, apiPut, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';

  interface EditObject {
    key: number;
    kind: TemplateObjectKind;
    suffix: string;
    description: string;
    dpt: string;
    flags: ObjectFlags | null;
    note: string;
  }

  const FLAG_KEYS = ['communication', 'read', 'write', 'transmit', 'update'] as const;
  const defaultFlags = (): ObjectFlags => ({
    communication: true,
    read: false,
    write: true,
    transmit: false,
    update: false,
  });

  const gid = $derived(page.params.id ?? '');
  const fid = $derived(page.params.fid ?? 'new');
  const isNew = $derived(fid === 'new');

  let g = $state<GuidelineDetail | null>(null);
  let error = $state('');
  let msg = $state('');
  let busy = $state(false);
  let keySeq = 0;

  let name = $state('');
  let abbreviation = $state('');
  let color = $state('#3E8E63');
  let icon = $state<Icon>('generic');
  let mainGroup = $state(1);
  let customMain = $state(false);
  let middleGroupMode = $state<MiddleGroupMode>('fixed');
  let middleGroup = $state<number | null>(0);
  let middleGroupName = $state('');
  let objects = $state<EditObject[]>([]);
  let reserveAtEnd = $state(0);
  let reserveEndNames = $state<string[]>([]);
  let namePattern = $state(DEFAULT_NAME_PATTERN);
  let patternInput = $state<HTMLInputElement | null>(null);

  const editable = $derived(g?.editable ?? false);
  const threeLevel = $derived(g?.addressScheme !== 'two_level');
  const gewerk = $derived(g?.mainGroups.find((m) => m.number === mainGroup)?.name ?? '');
  const badPlaceholders = $derived(unknownPlaceholders(namePattern));

  const preview = $derived(
    objects.slice(0, 6).map((o) =>
      o.kind === 'reserve'
        ? o.description.trim() || `Reserve ${t('fn.previewName')}`
        : renderName(namePattern, {
            name: t('fn.previewName'),
            suffix: o.suffix,
            nr: 1,
            raum: 'Wohnen',
            geschoss: 'EG',
            gewerk,
            kuerzel: abbreviation,
            beschreibung: o.description,
          }),
    ),
  );
  const objectCount = $derived(objects.filter((o) => o.kind !== 'reserve').length);
  const reserveCount = $derived(objects.length - objectCount);

  const newObject = (kind: TemplateObjectKind = 'object'): EditObject => ({
    key: keySeq++,
    kind,
    suffix: '',
    description: '',
    dpt: '',
    flags: null,
    note: '',
  });

  function apply(view: FunctionTemplateView) {
    // Altformat (Reserven je Instanz) als Reserve-Zeilen anzeigen
    const f = normalizeReserves(view);
    name = f.name;
    abbreviation = f.abbreviation;
    color = f.color;
    icon = f.icon;
    mainGroup = f.mainGroup;
    middleGroupMode = f.middleGroupMode;
    middleGroup = f.middleGroup;
    middleGroupName = f.middleGroupName;
    objects = f.objects.map((o) => ({
      key: keySeq++,
      ...o,
      flags: o.flags ? { ...o.flags } : null,
    }));
    reserveAtEnd = f.reserveAtEnd;
    reserveEndNames = [...f.reserveEndNames];
    namePattern = f.namePattern;
  }

  async function load() {
    try {
      g = await apiGet<GuidelineDetail>(`/api/templates/guidelines/${gid}`);
      if (isNew) {
        mainGroup = g.mainGroups[0]?.number ?? 1;
        objects = [newObject()];
      } else {
        apply(await apiGet<FunctionTemplateView>(`/api/templates/functions/${fid}`));
      }
      customMain = !g.mainGroups.some((m) => m.number === mainGroup);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  function insertPlaceholder(p: string) {
    const token = `{${p}}`;
    const el = patternInput;
    if (!el) {
      namePattern += token;
      return;
    }
    const start = el.selectionStart ?? namePattern.length;
    const end = el.selectionEnd ?? start;
    namePattern = namePattern.slice(0, start) + token + namePattern.slice(end);
    queueMicrotask(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function moveObject(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= objects.length) return;
    const list = [...objects];
    const [item] = list.splice(i, 1);
    list.splice(j, 0, item!);
    objects = list;
  }

  /** Liste auf die Anzahl kürzen, Leerzeichen entfernen, leere Einträge am Ende weglassen */
  function cleanNames(list: string[], count: number): string[] {
    const out = list.slice(0, Math.max(0, count)).map((n) => (n ?? '').trim());
    while (out.length && !out[out.length - 1]) out.pop();
    return out;
  }
  const clampCount = (v: unknown, max: number) => Math.min(max, Math.max(0, Number(v) || 0));
  const endCount = $derived(clampCount(reserveAtEnd, 100));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = msg = '';
    busy = true;
    const body = {
      name,
      abbreviation,
      color,
      icon,
      mainGroup: Number(mainGroup),
      middleGroupMode: threeLevel ? middleGroupMode : 'fixed',
      middleGroup: threeLevel && middleGroupMode !== 'fixed' ? null : (middleGroup ?? 0),
      middleGroupName: threeLevel && middleGroupMode === 'fixed' ? middleGroupName : '',
      objects: objects.map(({ key: _key, ...o }) =>
        o.kind === 'reserve'
          ? { ...o, suffix: '', dpt: '', flags: null, note: '', description: o.description.trim() }
          : o,
      ),
      reservePerInstance: 0,
      reserveAtEnd: Number(reserveAtEnd) || 0,
      reserveNames: [],
      reserveEndNames: cleanNames(reserveEndNames, endCount),
      namePattern,
    };
    try {
      if (isNew) {
        const f = await apiPost<FunctionTemplateView>(
          `/api/templates/guidelines/${gid}/functions`,
          body,
        );
        await goto(`/templates/${gid}/functions/${f.id}`, { replace: true });
        apply(f);
      } else {
        apply(await apiPut<FunctionTemplateView>(`/api/templates/functions/${fid}`, body));
      }
      msg = t('fn.saved');
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{name || t('fn.new')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <a href="/templates/{gid}">← {g?.name ?? t('templates.back')}</a>
  <div class="row">
    <span class="icon" style="color: {color}"><TemplateIcon name={icon} size={28} /></span>
    <h1>{isNew ? t('fn.new') : editable ? t('fn.edit') : t('fn.view')}</h1>
  </div>
  {#if g && !editable}<div class="alert alert-warning">{t('templates.readOnlyNotice')}</div>{/if}

  {#if g}
    <form class="stack" onsubmit={save}>
      <fieldset class="stack" disabled={!editable}>
        <section class="card stack">
          <h2>{t('fn.basics')}</h2>
          <div class="form-row">
            <label class="grow">
              {t('fn.name')}
              <input bind:value={name} required maxlength="80" placeholder="z. B. Licht dimmbar" />
            </label>
            <label class="short">
              {t('fn.abbreviation')}
              <input bind:value={abbreviation} maxlength="12" class="mono" placeholder="LD" />
            </label>
          </div>
          <div class="form-row">
            <label class="short">
              {t('fn.color')}
              <input type="color" bind:value={color} class="color" />
            </label>
            <div class="iconpick">
              <span class="label">{t('fn.icon')}</span>
              <div class="icons" role="radiogroup" aria-label={t('fn.icon')}>
                {#each TEMPLATE_ICONS as ic (ic)}
                  <button
                    type="button"
                    role="radio"
                    aria-checked={icon === ic}
                    class={['ibtn', { active: icon === ic }]}
                    title={t(`fn.icon_${ic}`)}
                    aria-label={t(`fn.icon_${ic}`)}
                    onclick={() => (icon = ic)}
                  >
                    <TemplateIcon name={ic} size={20} />
                  </button>
                {/each}
              </div>
            </div>
          </div>
        </section>

        <section class="card stack">
          <h2>{t('fn.addressing')}</h2>
          <div class="form-row">
            <label>
              {t('fn.mainGroup')}
              {#if !customMain && g.mainGroups.length > 0}
                <select
                  value={String(mainGroup)}
                  onchange={(e) => {
                    const v = e.currentTarget.value;
                    if (v === 'custom') customMain = true;
                    else mainGroup = Number(v);
                  }}
                >
                  {#each g.mainGroups as mg (mg.number)}
                    <option value={String(mg.number)}>{mg.number} – {mg.name}</option>
                  {/each}
                  <option value="custom">{t('fn.otherMainGroup')}</option>
                </select>
              {:else}
                <input
                  type="number"
                  min="0"
                  max="31"
                  bind:value={mainGroup}
                  required
                  class="mono"
                />
              {/if}
            </label>
            {#if threeLevel}
              <label>
                {t('fn.middleGroupMode')}
                <select bind:value={middleGroupMode}>
                  {#each MIDDLE_GROUP_MODES as m (m)}
                    <option value={m}>{t(`fn.mg_${m}`)}</option>
                  {/each}
                </select>
              </label>
            {/if}
          </div>
          {#if threeLevel && middleGroupMode === 'fixed'}
            <div class="form-row">
              <label class="short">
                {t('fn.middleGroup')}
                <input
                  type="number"
                  min="0"
                  max="7"
                  bind:value={middleGroup}
                  required
                  class="mono"
                />
              </label>
              <label class="grow">
                {t('fn.middleGroupName')}
                <input bind:value={middleGroupName} maxlength="80" placeholder="z. B. Schalten" />
              </label>
            </div>
          {/if}
          {#if !threeLevel}<span class="hint">{t('fn.twoLevelHint')}</span>{/if}
        </section>

        <section class="card stack">
          <h2>
            {t('fn.objects')} ({objectCount}){#if reserveCount}<span class="muted small-h">
                + {t('fn.reserveCount', { count: reserveCount })}
              </span>{/if}
          </h2>
          <p class="hint rhint">{t('fn.objectsHint')}</p>
          <div class="objs">
            {#each objects as o, i (o.key)}
              <div class={['obj', { res: o.kind === 'reserve' }]}>
                <div class="obj-head">
                  <span class="mono muted">#{i + 1}</span>
                  {#if o.kind === 'reserve'}
                    <span class="badge">{t('fn.reserveBadge')}</span>
                    <input
                      class="rinput"
                      bind:value={o.description}
                      maxlength="120"
                      placeholder={t('fn.reserveDefaultPer')}
                      aria-label={t('fn.reserveNameLabel', { n: i + 1 })}
                    />
                  {/if}
                  <span class="spacer"></span>
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    aria-label={t('templates.moveUp')}
                    disabled={i === 0}
                    onclick={() => moveObject(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    aria-label={t('templates.moveDown')}
                    disabled={i === objects.length - 1}
                    onclick={() => moveObject(i, 1)}
                  >
                    ↓
                  </button>
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    aria-label={t('fn.removeObject')}
                    title={t('fn.removeObject')}
                    disabled={o.kind !== 'reserve' && objectCount <= 1}
                    onclick={() => (objects = objects.filter((x) => x.key !== o.key))}
                  >
                    ✕
                  </button>
                </div>
                {#if o.kind !== 'reserve'}
                  <div class="obj-grid">
                    <label>
                      {t('fn.suffix')}
                      <input bind:value={o.suffix} maxlength="30" placeholder=" Schalten" />
                    </label>
                    <label>
                      {t('fn.description')}
                      <input bind:value={o.description} maxlength="80" required />
                    </label>
                    <div class="field">
                      <span class="flabel" id="dpt-l-{o.key}">{t('fn.dpt')}</span>
                      <DptSelect bind:value={o.dpt} disabled={!editable} />
                    </div>
                    <label>
                      {t('fn.note')}
                      <input bind:value={o.note} maxlength="200" />
                    </label>
                  </div>
                  <div class="flags">
                    <label class="check">
                      <input
                        type="checkbox"
                        checked={o.flags !== null}
                        onchange={(e) =>
                          (o.flags = e.currentTarget.checked ? defaultFlags() : null)}
                      />
                      {t('fn.useFlags')}
                    </label>
                    {#if o.flags}
                      {#each FLAG_KEYS as k (k)}
                        <label class="check flag" title={t(`fn.flagTitle_${k}`)}>
                          <input type="checkbox" bind:checked={o.flags[k]} />
                          <span class="mono">{t(`fn.flag_${k}`)}</span>
                        </label>
                      {/each}
                    {/if}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
          <div>
            <button
              class="btn btn-sm"
              type="button"
              disabled={objects.length >= MAX_OBJECTS_PER_FUNCTION}
              onclick={() => (objects = [...objects, newObject()])}
            >
              + {t('fn.addObject')}
            </button>
            <button
              class="btn btn-sm"
              type="button"
              disabled={objects.length >= MAX_OBJECTS_PER_FUNCTION}
              onclick={() => (objects = [...objects, newObject('reserve')])}
            >
              + {t('fn.addReserve')}
            </button>
          </div>
        </section>

        <section class="card stack">
          <h2>{t('fn.reserveAtEnd')}</h2>
          <label>
            {t('fn.reserveAtEndCount')}
            <input type="number" min="0" max="100" bind:value={reserveAtEnd} class="num-input" />
            <span class="hint">{t('fn.reserveAtEndHint')}</span>
          </label>
          {#if endCount}
            <div class="rnames">
              <span class="flabel">{t('fn.reserveNamesEnd')}</span>
              {#each { length: endCount } as _, i (i)}
                <label class="rname">
                  <span class="rnum mono">{i + 1}</span>
                  <input
                    value={reserveEndNames[i] ?? ''}
                    oninput={(e) => (reserveEndNames[i] = e.currentTarget.value)}
                    maxlength="120"
                    placeholder={t('fn.reserveDefaultEnd', {
                      name: name || t('fn.namePlaceholder'),
                    })}
                    aria-label={t('fn.reserveEndNameLabel', { n: i + 1 })}
                  />
                </label>
              {/each}
            </div>
          {/if}
        </section>

        <section class="card stack">
          <h2>{t('fn.namePattern')}</h2>
          <label>
            {t('fn.namePattern')}
            <input
              bind:this={patternInput}
              bind:value={namePattern}
              required
              maxlength="120"
              class="mono"
              aria-invalid={badPlaceholders.length > 0}
            />
          </label>
          {#if badPlaceholders.length}
            <div class="alert alert-error">
              {t('fn.unknownPlaceholders')}
              {badPlaceholders.map((p) => `{${p}}`).join(', ')}
            </div>
          {/if}
          <div class="chips">
            <span class="hint">{t('fn.placeholders')}</span>
            {#each NAME_PLACEHOLDERS as p (p)}
              <button class="chip mono" type="button" onclick={() => insertPlaceholder(p)}>
                {`{${p}}`}
              </button>
            {/each}
          </div>
          <div class="preview">
            <strong>{t('fn.preview')}</strong>
            <span class="hint">{t('fn.previewHint', { name: t('fn.previewName') })}</span>
            <ul>
              {#each preview as p, i (i)}<li class="mono">{p || '–'}</li>{/each}
              {#if objects.length > 6}<li class="muted">…</li>{/if}
            </ul>
          </div>
        </section>
      </fieldset>

      {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
      {#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}
      {#if editable}
        <div class="savebar">
          <button
            class="btn btn-primary"
            type="submit"
            disabled={busy || badPlaceholders.length > 0}
          >
            {t('fn.save')}
          </button>
          <a class="btn" href="/templates/{gid}">{t('common.cancel')}</a>
        </div>
      {/if}
    </form>
  {:else if error}
    <div class="alert alert-error" role="alert">{error}</div>
  {:else}
    <p class="muted">{t('common.loading')}</p>
  {/if}
</div>

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }
  .grow {
    flex: 2 1 14rem;
  }
  .short {
    flex: 0 1 8rem;
  }
  .color {
    width: 4rem;
    height: 2.5rem;
    padding: 0.15rem;
  }
  .iconpick {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    flex: 3 1 16rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .flabel,
  .label {
    font-weight: 500;
    font-size: 0.9rem;
  }
  .icons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .ibtn {
    display: inline-grid;
    place-items: center;
    width: 2.5rem;
    height: 2.5rem;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    cursor: pointer;
  }
  .ibtn.active {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 15%, transparent);
    color: var(--accent);
  }
  .objs {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .obj {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .obj-head {
    display: flex;
    align-items: center;
    gap: 0.25rem;
  }
  .obj.res {
    border-style: dashed;
    background: color-mix(in srgb, var(--text-muted) 6%, transparent);
    padding: 0.4rem 0.75rem;
  }
  .rinput {
    flex: 1 1 12rem;
    min-width: 0;
    margin: 0 0.25rem 0 0.4rem;
  }
  .small-h {
    font-size: 0.9rem;
    font-weight: 400;
    margin-left: 0.4rem;
  }
  .num-input {
    max-width: 10rem;
  }
  .spacer {
    flex: 1;
  }
  .obj-grid {
    display: grid;
    grid-template-columns: 1fr 1.5fr 1.2fr 1.3fr;
    gap: 0.5rem;
  }
  @media (max-width: 860px) {
    .obj-grid {
      grid-template-columns: 1fr 1fr;
    }
  }
  @media (min-width: 900px) {
    .savebar {
      bottom: 0;
    }
  }
  .flags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    align-items: center;
  }
  .check {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 0.35rem;
    font-weight: 400;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
  }
  .chip {
    border: 1px solid var(--border);
    background: var(--surface-2, var(--surface));
    color: var(--text);
    border-radius: 999px;
    padding: 0.2rem 0.6rem;
    font-size: 0.85rem;
    cursor: pointer;
  }
  .chip:hover {
    border-color: var(--accent);
  }
  .rhint {
    margin: 0;
  }
  .rnames {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .flabel {
    font-weight: 500;
  }
  .rname {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.6rem;
    font-weight: 400;
  }
  .rname input {
    flex: 1;
    min-width: 0;
  }
  .rnum {
    width: 1.75rem;
    text-align: right;
    color: var(--text-muted);
    font-size: 0.9rem;
  }
  .preview ul {
    margin: 0.35rem 0 0;
    padding-left: 1.2rem;
  }
  .savebar {
    position: sticky;
    bottom: calc(var(--bottomnav-h) + var(--bottomnav-pad));
    z-index: 5;
    display: flex;
    gap: 0.5rem;
    padding: 0.75rem 0;
    background: var(--bg);
  }
</style>
