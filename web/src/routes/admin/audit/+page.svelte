<script lang="ts">
  import { onMount } from 'svelte';
  import type { AuditEntryView, AuditPage } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '$lib/api';
  import { auditLabel, formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';

  let entries = $state<AuditEntryView[]>([]);
  let nextBefore = $state<number | null>(null);
  let q = $state('');
  let action = $state('');
  let error = $state('');
  let loading = $state(false);

  const groups = [
    'auth',
    'mfa',
    'user',
    'company',
    'invitation',
    'project',
    'template',
    'backup',
    'settings',
    'system',
  ];

  async function load(more = false) {
    loading = true;
    error = '';
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (q.trim()) params.set('q', q.trim());
      if (action) params.set('action', action + '.');
      if (more && nextBefore) params.set('before', String(nextBefore));
      const page = await apiGet<AuditPage>(`/api/admin/audit?${params}`);
      entries = more ? [...entries, ...page.entries] : page.entries;
      nextBefore = page.nextBefore;
    } catch (e) {
      error = errorMessage(e);
    } finally {
      loading = false;
    }
  }
  onMount(() => load());

  let timer: ReturnType<typeof setTimeout> | undefined;
  function search() {
    clearTimeout(timer);
    timer = setTimeout(() => load(), 300);
  }

  function details(d: unknown): string {
    if (!d || typeof d !== 'object') return '';
    return Object.entries(d as Record<string, unknown>)
      .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
      .join(', ');
  }
</script>

<svelte:head><title>{t('admin.audit')} · {t('app.name')}</title></svelte:head>

<section class="card stack">
  <div class="filters">
    <input
      type="search"
      bind:value={q}
      oninput={search}
      placeholder={t('admin.auditSearch')}
      aria-label={t('admin.auditSearch')}
    />
    <select bind:value={action} onchange={() => load()} aria-label={t('admin.colAction')}>
      <option value="">{t('admin.auditAll')}</option>
      {#each groups as g (g)}<option value={g}>{g}</option>{/each}
    </select>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if entries.length === 0 && !loading}
    <p class="empty">{t('admin.noEvents')}</p>
  {:else}
    <div class="table-wrap">
      <table class="data">
        <thead>
          <tr>
            <th>{t('admin.colDate')}</th>
            <th>{t('admin.colAction')}</th>
            <th>{t('admin.colActor')}</th>
            <th>{t('admin.colIp')}</th>
            <th>{t('admin.colDetails')}</th>
          </tr>
        </thead>
        <tbody>
          {#each entries as e (e.id)}
            <tr>
              <td data-label={t('admin.colDate')} class="nowrap">{formatDateTime(e.createdAt)}</td>
              <td data-label={t('admin.colAction')}>
                <span
                  class:bad={e.action.includes('failed') || e.action.endsWith('locked')}
                  title={e.action}>{auditLabel(e.action)}</span
                >
              </td>
              <td data-label={t('admin.colActor')} class="wrap"
                >{e.actorEmail ?? '–'}{#if e.companyName}<div class="hint">
                    {e.companyName}
                  </div>{/if}</td
              >
              <td data-label={t('admin.colIp')} class="mono">{e.ip ?? '–'}</td>
              <td data-label={t('admin.colDetails')} class="details">{details(e.details)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if nextBefore}
      <div>
        <button class="btn" type="button" disabled={loading} onclick={() => load(true)}
          >{t('admin.auditLoadMore')}</button
        >
      </div>
    {/if}
  {/if}
</section>

<style>
  .filters {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
  }
  .filters input {
    flex: 1 1 16rem;
    width: auto;
  }
  .filters select {
    flex: 0 1 14rem;
    width: auto;
  }
  .nowrap {
    white-space: nowrap;
  }
  .wrap,
  .details {
    overflow-wrap: anywhere;
  }
  .details {
    font-size: 0.85rem;
    color: var(--text-muted);
    max-width: 28rem;
  }
  .bad {
    color: var(--danger);
    font-weight: 600;
  }
</style>
