<script lang="ts">
  import { onMount } from 'svelte';
  import { page } from '$app/state';
  import {
    FUNCTION_EXPORT_FORMAT,
    GUIDELINE_EXPORT_FORMAT,
    type GuidelineSummary,
    type ImportConflictMode,
    type ImportPreview,
    type ImportResult,
    type TemplatesOverview,
  } from '@ga-planer/shared';
  import { ApiFailure, apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';

  let overview = $state<TemplatesOverview | null>(null);
  let data = $state<unknown>(null);
  let fileName = $state('');
  let kind = $state<'guideline' | 'function' | null>(null);
  let scope = $state<'personal' | 'company'>('personal');
  let target = $state('');
  let conflict = $state<ImportConflictMode>('copy');
  let preview = $state<ImportPreview | null>(null);
  let result = $state<ImportResult | null>(null);
  let error = $state('');
  let issues = $state<{ path: string; message: string }[]>([]);
  let busy = $state(false);

  const targets = $derived<GuidelineSummary[]>(
    overview?.guidelines.filter((g) => g.editable) ?? [],
  );

  onMount(async () => {
    try {
      overview = await apiGet<TemplatesOverview>('/api/templates');
      if (overview.canEditCompany) scope = 'company';
      const wanted = page.url.searchParams.get('target');
      target = targets.find((g) => g.id === wanted)?.id ?? targets[0]?.id ?? '';
    } catch (e) {
      error = errorMessage(e);
    }
  });

  function fail(e: unknown) {
    error = errorMessage(e);
    issues =
      e instanceof ApiFailure && Array.isArray(e.details)
        ? (e.details as { path: string; message: string }[])
        : [];
  }

  function reset() {
    preview = null;
    result = null;
    error = '';
    issues = [];
  }

  async function onfile(e: Event & { currentTarget: HTMLInputElement }) {
    reset();
    data = null;
    kind = null;
    const file = e.currentTarget.files?.[0];
    if (!file) return;
    fileName = file.name;
    try {
      data = JSON.parse(await file.text());
    } catch {
      error = t('import.invalidJson');
      return;
    }
    const format = (data as { format?: unknown } | null)?.format;
    kind =
      format === GUIDELINE_EXPORT_FORMAT
        ? 'guideline'
        : format === FUNCTION_EXPORT_FORMAT
          ? 'function'
          : null;
    await loadPreview();
  }

  const body = () => ({
    data,
    scope,
    conflict,
    ...(kind === 'function' && target ? { targetGuidelineId: target } : {}),
  });

  async function loadPreview() {
    if (data === null) return;
    if (kind === 'function' && !target) {
      preview = null;
      return;
    }
    error = '';
    issues = [];
    result = null;
    try {
      preview = await apiPost<ImportPreview>('/api/templates/import/preview', body());
    } catch (e) {
      preview = null;
      fail(e);
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      result = await apiPost<ImportResult>('/api/templates/import', body());
      preview = null;
    } catch (err) {
      fail(err);
    } finally {
      busy = false;
    }
  }

  const resultLink = (r: ImportResult) =>
    r.kind === 'function' && r.functionId
      ? `/templates/${r.guidelineId}/functions/${r.functionId}`
      : `/templates/${r.guidelineId}`;
</script>

<svelte:head><title>{t('import.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <a href="/templates">← {t('templates.back')}</a>
  <h1>{t('import.title')}</h1>
  <p class="muted">{t('import.intro')}</p>

  <section class="card stack">
    <label>
      {t('import.file')}
      <input type="file" accept=".json,application/json" onchange={onfile} />
    </label>

    {#if kind === 'guideline' && overview?.canEditCompany}
      <label>
        {t('templates.scope')}
        <select bind:value={scope} onchange={loadPreview}>
          <option value="personal">{t('templates.scopePersonal')}</option>
          <option value="company">{t('templates.scopeCompany')}</option>
        </select>
      </label>
    {/if}

    {#if kind === 'function'}
      {#if targets.length === 0}
        <div class="alert alert-warning">{t('import.noTargets')}</div>
      {:else}
        <label>
          {t('import.target')}
          <select bind:value={target} onchange={loadPreview}>
            {#each targets as g (g.id)}
              <option value={g.id}
                >{g.name}{g.scope === 'company' ? ` (${t('templates.badgeCompany')})` : ''}</option
              >
            {/each}
          </select>
          <span class="hint">{t('import.targetHint')}</span>
        </label>
      {/if}
    {/if}

    {#if error}
      <div class="alert alert-error" role="alert">
        {error}
        {#if issues.length}
          <div>{t('import.errorList')}</div>
          <ul class="issues">
            {#each issues as i, n (n)}<li><code>{i.path || '/'}</code>: {i.message}</li>{/each}
          </ul>
        {/if}
      </div>
    {/if}
  </section>

  {#if preview}
    <form class="card stack" onsubmit={submit}>
      <h2>{t('import.preview')}</h2>
      <div class="row">
        <span class="badge badge-green"
          >{preview.kind === 'guideline'
            ? t('import.kindGuideline')
            : t('import.kindFunction')}</span
        >
        <strong>{preview.name}</strong>
        <span class="muted">{fileName}</span>
      </div>
      {#if preview.appVersion || preview.exportedAt}
        <span class="hint">
          {t('import.exportedWith', {
            version: preview.appVersion ?? '?',
            date: preview.exportedAt ? formatDateTime(Date.parse(preview.exportedAt)) : '?',
          })}
        </span>
      {/if}
      <p>
        {t('templates.functionCount', { count: preview.functionCount })} ·
        {t('templates.objectCount', { count: preview.objectCount })}
      </p>
      {#if preview.functions.length}
        <ul class="fnlist">
          {#each preview.functions as f, i (i)}
            <li>
              {f.name}
              <span class="muted"
                >· HG {f.mainGroup} · {t('templates.objectCount', { count: f.objects })}</span
              >
            </li>
          {/each}
        </ul>
      {/if}

      {#if preview.conflicts.length}
        <div class="alert alert-warning stack">
          {#each preview.conflicts as c, i (i)}
            <span>
              {t('import.conflict', {
                type:
                  c.type === 'guideline'
                    ? t('import.conflictGuideline')
                    : t('import.conflictFunction'),
                name: c.name,
              })}
            </span>
          {/each}
          <fieldset class="modes">
            <legend>{t('import.conflictMode')}</legend>
            {#each ['copy', 'overwrite', 'skip'] as const as m (m)}
              <label class="check">
                <input type="radio" name="conflict" value={m} bind:group={conflict} />
                {t(`import.mode_${m}`)}
              </label>
            {/each}
          </fieldset>
        </div>
      {/if}

      <div>
        <button class="btn btn-primary" type="submit" disabled={busy}>{t('import.submit')}</button>
      </div>
    </form>
  {/if}

  {#if result}
    <div class="alert alert-success row" role="status">
      <span>{t(`import.result_${result.status}`, { name: result.name })}</span>
      <a class="btn btn-sm" href={resultLink(result)}>{t('import.open')}</a>
    </div>
  {/if}
</div>

<style>
  .issues {
    margin: 0.35rem 0 0;
    padding-left: 1.2rem;
    font-size: 0.85rem;
  }
  .fnlist {
    margin: 0;
    padding-left: 1.2rem;
  }
  .modes {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
  }
  .modes legend {
    font-weight: 500;
    margin-bottom: 0.35rem;
  }
  .check {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 0.35rem;
    font-weight: 400;
  }
</style>
