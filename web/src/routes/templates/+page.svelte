<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import type { GuidelineDetail, GuidelineSummary, TemplatesOverview } from '@ga-planer/shared';
  import { apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDate } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';

  let overview = $state<TemplatesOverview | null>(null);
  let error = $state('');
  let showNew = $state(false);
  let name = $state('');
  let scheme = $state<'three_level' | 'two_level'>('three_level');
  let scope = $state<'personal' | 'company'>('personal');
  let busy = $state(false);

  const company = $derived(overview?.guidelines.filter((g) => g.scope === 'company') ?? []);
  const personal = $derived(overview?.guidelines.filter((g) => g.scope === 'personal') ?? []);

  async function load() {
    try {
      overview = await apiGet<TemplatesOverview>('/api/templates');
      if (overview.canEditCompany) scope = 'company';
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      const g = await apiPost<GuidelineDetail>('/api/templates/guidelines', {
        name,
        addressScheme: scheme,
        scope,
      });
      await goto(`/templates/${g.id}`);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function createExample(s: 'personal' | 'company') {
    error = '';
    try {
      const g = await apiPost<GuidelineDetail>('/api/templates/example', { scope: s });
      await goto(`/templates/${g.id}`);
    } catch (err) {
      error = errorMessage(err);
    }
  }
</script>

<svelte:head><title>{t('templates.title')} · {t('app.name')}</title></svelte:head>

{#snippet card(g: GuidelineSummary)}
  <a class="card gcard" href="/templates/{g.id}">
    <div class="row head">
      <strong>{g.name}</strong>
      <span class="badge {g.scope === 'company' ? 'badge-green' : ''}">
        {g.scope === 'company' ? t('templates.badgeCompany') : t('templates.badgePersonal')}
      </span>
      {#if !g.editable}<span class="badge">{t('templates.readOnly')}</span>{/if}
      {#if !g.usable}<span class="badge badge-warn">{t('templates.notUsable')}</span>{/if}
    </div>
    {#if g.description}<p class="muted desc">{g.description}</p>{/if}
    <div class="meta muted">
      <span>{t('templates.functionCount', { count: g.functionCount })}</span>
      <span>{t(`templates.scheme_${g.addressScheme}`)}</span>
      <span>{t('templates.updated')}: {formatDate(g.updatedAt)}</span>
    </div>
  </a>
{/snippet}

<div class="stack">
  <div class="page-head">
    <h1>{t('templates.title')}</h1>
    <div class="row">
      <a class="btn" href="/templates/import">{t('templates.import')}</a>
      <button class="btn btn-primary" type="button" onclick={() => (showNew = !showNew)}>
        {t('templates.newGuideline')}
      </button>
    </div>
  </div>
  <p class="muted">{t('templates.intro')}</p>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if overview?.onlyCompanyTemplates}<div class="alert alert-warning">
      {t('templates.onlyCompanyNotice')}
    </div>{/if}

  {#if showNew}
    <form class="card form-row" onsubmit={create}>
      <label>
        {t('fields.name')}
        <input bind:value={name} required maxlength="120" placeholder="Standard 2026" />
      </label>
      <label>
        {t('templates.scheme')}
        <select bind:value={scheme}>
          <option value="three_level">{t('templates.scheme_three_level')}</option>
          <option value="two_level">{t('templates.scheme_two_level')}</option>
        </select>
      </label>
      {#if overview?.canEditCompany}
        <label>
          {t('templates.scope')}
          <select bind:value={scope}>
            <option value="company">{t('templates.scopeCompany')}</option>
            <option value="personal">{t('templates.scopePersonal')}</option>
          </select>
        </label>
      {/if}
      <div>
        <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.create')}</button>
      </div>
    </form>
  {/if}

  {#if overview}
    {#if overview.guidelines.length === 0}
      <section class="card stack">
        <p>{t('templates.none')}</p>
        <p class="muted">{t('templates.exampleHint')}</p>
        <div class="row">
          <button class="btn btn-primary" type="button" onclick={() => createExample('personal')}>
            {t('templates.example')}
          </button>
          {#if overview.canEditCompany}
            <button class="btn" type="button" onclick={() => createExample('company')}>
              {t('templates.example')} ({t('templates.badgeCompany')})
            </button>
          {/if}
        </div>
      </section>
    {/if}

    {#if company.length > 0 || overview.canEditCompany}
      <section class="stack">
        <h2>{t('templates.company')}</h2>
        {#if company.length === 0}
          <p class="empty">{t('templates.noneCompany')}</p>
        {:else}
          <div class="grid">
            {#each company as g (g.id)}{@render card(g)}{/each}
          </div>
        {/if}
      </section>
    {/if}
    {#if personal.length > 0}
      <section class="stack">
        <h2>{t('templates.personal')}</h2>
        <div class="grid">
          {#each personal as g (g.id)}{@render card(g)}{/each}
        </div>
      </section>
    {/if}
    {#if overview.guidelines.length > 0}
      <div>
        <button class="btn btn-sm" type="button" onclick={() => createExample('personal')}>
          + {t('templates.example')}
        </button>
      </div>
    {/if}
  {/if}
</div>

<style>
  .grid {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr));
  }
  .gcard {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    color: inherit;
    text-decoration: none;
    transition: border-color 0.15s;
  }
  .gcard:hover {
    border-color: var(--accent);
  }
  .head {
    gap: 0.4rem;
  }
  .head strong {
    font-size: 1.05rem;
    margin-right: auto;
  }
  .desc {
    margin: 0;
    font-size: 0.9rem;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
    font-size: 0.85rem;
  }
</style>
