<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import type {
    GuidelineSummary,
    ProjectDetail,
    ProjectSummary,
    TemplatesOverview,
  } from '@ga-planer/shared';
  import { apiGet, apiPost, errorMessage } from '$lib/api';
  import { formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';
  import { session } from '$lib/session.svelte';

  let projects = $state<ProjectSummary[] | null>(null);
  let templates = $state<TemplatesOverview | null>(null);
  let archived = $state(false);
  let error = $state('');
  let showNew = $state(false);
  let busy = $state(false);
  let name = $state('');
  let customer = $state('');
  let guidelineId = $state('');

  const welcome = $derived(page.url.searchParams.has('welcome'));
  const usable = $derived<GuidelineSummary[]>(templates?.guidelines.filter((g) => g.usable) ?? []);
  const companyGl = $derived(usable.filter((g) => g.scope === 'company'));
  const personalGl = $derived(usable.filter((g) => g.scope === 'personal'));

  async function load() {
    try {
      projects = await apiGet<ProjectSummary[]>(`/api/projects?archived=${archived ? 1 : 0}`);
    } catch (e) {
      error = errorMessage(e);
    }
  }

  onMount(async () => {
    await load();
    try {
      templates = await apiGet<TemplatesOverview>('/api/templates');
      // Firmenvorlagen haben Vorrang und sind vorausgewählt
      guidelineId = (companyGl[0] ?? personalGl[0])?.id ?? '';
    } catch {
      /* Vorlagen optional */
    }
  });

  async function create(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const p = await apiPost<ProjectDetail>('/api/projects', {
        name,
        customer,
        guidelineId: guidelineId || null,
      });
      await goto(`/projects/${p.id}`);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function toggleArchive() {
    archived = !archived;
    projects = null;
    await load();
  }
</script>

<svelte:head><title>{t('projects.title')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  {#if welcome}<div class="alert alert-success" role="status">{t('invite.welcome')}</div>{/if}
  <div class="page-head">
    <h1>{archived ? `${t('projects.title')} · ${t('projects.archived')}` : t('projects.title')}</h1>
    <div class="row">
      <button class="btn" type="button" onclick={toggleArchive}>
        {archived ? t('projects.showActive') : t('projects.showArchived')}
      </button>
      {#if !archived}
        <button class="btn btn-primary" type="button" onclick={() => (showNew = !showNew)}
          >{t('projects.new')}</button
        >
      {/if}
    </div>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if showNew}
    <form class="card stack" onsubmit={create}>
      <h2>{t('projects.new')}</h2>
      <div class="form-row">
        <label>
          {t('projects.name')}
          <input bind:value={name} required maxlength="120" placeholder="z. B. EFH Müller" />
        </label>
        <label>
          {t('projects.customer')}
          <input bind:value={customer} maxlength="120" />
        </label>
      </div>
      <label>
        {t('projects.guideline')}
        <select bind:value={guidelineId}>
          {#if companyGl.length}
            <optgroup label={t('projects.companyFirst')}>
              {#each companyGl as g (g.id)}<option value={g.id}>{g.name}</option>{/each}
            </optgroup>
          {/if}
          {#if personalGl.length}
            <optgroup label={t('projects.personalGroup')}>
              {#each personalGl as g (g.id)}<option value={g.id}
                  >{g.name} ({t('templates.badgePersonal')})</option
                >{/each}
            </optgroup>
          {/if}
          <option value="">{t('projects.noGuideline')}</option>
        </select>
        <span class="hint">{t('projects.guidelineHint')}</span>
      </label>
      <div class="row">
        <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.create')}</button>
        <button class="btn" type="button" onclick={() => (showNew = false)}
          >{t('common.cancel')}</button
        >
      </div>
    </form>
  {/if}

  {#if projects === null}
    <p class="muted">{t('common.loading')}</p>
  {:else if projects.length === 0}
    <p class="empty">{archived ? t('projects.noneArchived') : t('projects.none')}</p>
  {:else}
    <div class="grid">
      {#each projects as p (p.id)}
        <a class="card pcard" href="/projects/{p.id}">
          <div class="row head">
            <strong>{p.name}</strong>
            {#if p.access !== 'owner'}<span class="badge">{t(`projects.access_${p.access}`)}</span
              >{/if}
            {#if p.access === 'owner' && p.sharing !== 'private'}
              <span class="badge badge-green">{t(`projects.sharing_${p.sharing}`)}</span>
            {/if}
          </div>
          {#if p.customer}<span>{p.customer}</span>{/if}
          <span class="muted small">
            {t('projects.addresses', { count: p.addressCount })}
            {#if p.guidelineName}· {p.guidelineName}{/if}
          </span>
          <span class="muted small">
            {t('projects.updated', { date: formatDateTime(p.updatedAt) })}
            {#if p.access !== 'owner' || p.ownerName !== session.user?.name}· {t('projects.owner', {
                name: p.ownerName,
              })}{/if}
          </span>
        </a>
      {/each}
    </div>
  {/if}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 0.75rem;
  }
  .pcard {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    color: inherit;
    text-decoration: none;
    border-left: 4px solid var(--accent);
  }
  .pcard:hover {
    border-color: var(--accent);
  }
  .head {
    gap: 0.4rem;
  }
  .small {
    font-size: 0.85rem;
  }
</style>
