<script lang="ts">
  import { onMount } from 'svelte';
  import {
    diffPlans,
    type Plan,
    type ProjectVersionDetail,
    type ProjectVersionView,
    type VersionRestored,
  } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';
  import VersionDiff from './VersionDiff.svelte';

  let { editor }: { editor: PlanEditor } = $props();

  const CURRENT = 'current';
  const base = $derived(`/api/projects/${editor.project.id}/versions`);

  let versions = $state<ProjectVersionView[]>([]);
  let loaded = $state(false);
  let name = $state('');
  let note = $state('');
  let busy = $state(false);
  let error = $state('');
  let message = $state('');
  let editing = $state<string | null>(null);
  let editName = $state('');

  let from = $state('');
  let to = $state(CURRENT);
  let plans = $state<Record<string, Plan>>({});
  let compareEl = $state<HTMLElement | null>(null);

  async function load() {
    try {
      versions = await apiGet<ProjectVersionView[]>(base);
    } catch (e) {
      error = errorMessage(e);
    } finally {
      loaded = true;
    }
  }
  onMount(load);

  async function planOf(id: string): Promise<Plan> {
    if (!plans[id]) {
      const v = await apiGet<ProjectVersionDetail>(`${base}/${id}`);
      plans[id] = v.plan;
    }
    return plans[id]!;
  }

  // Pläne für den gewählten Vergleich nachladen
  $effect(() => {
    for (const id of [from, to]) {
      if (id && id !== CURRENT && !plans[id]) {
        planOf(id).catch((e) => (error = errorMessage(e)));
      }
    }
  });

  const planFor = (id: string): Plan | undefined =>
    id === CURRENT ? (editor.plan as Plan) : plans[id];
  const diff = $derived.by(() => {
    if (!from || !to || from === to) return null;
    const a = planFor(from);
    const b = planFor(to);
    return a && b ? diffPlans(a, b) : null;
  });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    message = '';
    busy = true;
    try {
      await editor.flush();
      const v = await apiPost<ProjectVersionView>(base, { name, note });
      versions = [v, ...versions];
      message = t('versions.saved', { name: v.name });
      name = '';
      note = '';
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  function compare(v: ProjectVersionView) {
    from = v.id;
    to = CURRENT;
    queueMicrotask(() => compareEl?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  async function restore(v: ProjectVersionView) {
    const ok = await confirmDialog({
      title: t('versions.restoreTitle'),
      message: t('versions.restoreMessage', { name: v.name }),
      confirmLabel: t('versions.restore'),
    });
    if (!ok) return;
    error = '';
    message = '';
    busy = true;
    try {
      await editor.flush();
      const r = await apiPost<VersionRestored>(`${base}/${v.id}/restore`, {
        revision: editor.revision,
      });
      editor.replace(r.project);
      versions = [r.backup, ...versions];
      message = t('versions.restored', { name: v.name });
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function remove(v: ProjectVersionView) {
    const ok = await confirmDialog({
      title: t('versions.deleteTitle'),
      message: t('versions.deleteMessage', { name: v.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      versions = await apiDelete<ProjectVersionView[]>(`${base}/${v.id}`);
      if (from === v.id) from = '';
      if (to === v.id) to = CURRENT;
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function rename(e: SubmitEvent, v: ProjectVersionView) {
    e.preventDefault();
    try {
      const u = await apiPatch<ProjectVersionView>(`${base}/${v.id}`, { name: editName });
      versions = versions.map((x) => (x.id === u.id ? u : x));
      editing = null;
    } catch (err) {
      error = errorMessage(err);
    }
  }
</script>

<div class="stack">
  <div>
    <h2>{t('versions.title')}</h2>
    <p class="muted small">{t('versions.hint')}</p>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message}<div class="alert alert-success" role="status">{message}</div>{/if}

  {#if !editor.readOnly}
    <form class="newv" onsubmit={save}>
      <label>
        {t('versions.name')}
        <input
          bind:value={name}
          required
          maxlength="80"
          placeholder={t('versions.namePlaceholder')}
        />
      </label>
      <label>
        {t('versions.note')}
        <input bind:value={note} maxlength="500" />
      </label>
      <button class="btn btn-primary save" type="submit" disabled={busy || !name.trim()}>
        {t('versions.save')}
      </button>
    </form>
  {/if}

  {#if loaded && versions.length === 0}
    <p class="muted">{t('versions.empty')}</p>
  {/if}

  <ul class="vlist">
    {#each versions as v (v.id)}
      <li>
        {#if editing === v.id}
          <form class="row" onsubmit={(e) => rename(e, v)}>
            <input bind:value={editName} required maxlength="80" aria-label={t('versions.name')} />
            <button class="btn btn-sm btn-primary" type="submit">{t('common.save')}</button>
            <button class="btn btn-sm" type="button" onclick={() => (editing = null)}>
              {t('common.cancel')}
            </button>
          </form>
        {:else}
          <div class="vhead">
            <strong>{v.name}</strong>
            {#if v.auto}<span class="badge">{t('versions.auto')}</span>{/if}
          </div>
        {/if}
        <div class="muted small">
          {t('versions.meta', {
            date: formatDateTime(v.createdAt),
            by: v.createdByName ?? '–',
            count: v.addressCount,
          })}
        </div>
        {#if v.note}<div class="small">{v.note}</div>{/if}
        <div class="row actions">
          <button class="btn btn-sm" type="button" onclick={() => compare(v)}>
            {t('versions.compareWithCurrent')}
          </button>
          {#if !editor.readOnly}
            <button class="btn btn-sm" type="button" disabled={busy} onclick={() => restore(v)}>
              {t('versions.restore')}
            </button>
            <button
              class="btn btn-sm btn-ghost"
              type="button"
              onclick={() => {
                editing = v.id;
                editName = v.name;
              }}
            >
              {t('versions.rename')}
            </button>
            <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(v)}>
              {t('common.delete')}
            </button>
          {/if}
        </div>
      </li>
    {/each}
  </ul>

  {#if versions.length}
    <section class="compare stack" bind:this={compareEl}>
      <h3>{t('versions.compareTitle')}</h3>
      <div class="pick">
        <label>
          {t('versions.from')}
          <select bind:value={from}>
            <option value="" disabled>–</option>
            {#each versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
          </select>
        </label>
        <label>
          {t('versions.to')}
          <select bind:value={to}>
            <option value={CURRENT}>{t('versions.current')}</option>
            {#each versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
          </select>
        </label>
      </div>
      {#if diff}
        <VersionDiff {diff} />
      {:else if from && from === to}
        <p class="muted">{t('versions.noDiff')}</p>
      {:else if from}
        <p class="muted">{t('common.loading')}</p>
      {/if}
    </section>
  {/if}
</div>

<style>
  .small {
    font-size: 0.85rem;
  }
  .newv {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
    gap: 0.6rem;
    align-items: end;
  }
  @media (max-width: 640px) {
    .newv {
      grid-template-columns: 1fr;
    }
    .save {
      justify-self: stretch;
    }
  }
  .save {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .vlist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .vlist li {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .vhead {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .actions {
    gap: 0.35rem;
    flex-wrap: wrap;
    margin-top: 0.25rem;
  }
  .danger {
    color: var(--danger);
  }
  .compare {
    border-top: 1px solid var(--border);
    padding-top: 0.75rem;
    scroll-margin-top: 1rem;
  }
  .pick {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.6rem;
  }
</style>
