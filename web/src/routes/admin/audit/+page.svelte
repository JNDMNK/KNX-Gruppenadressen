<script lang="ts">
  import { onMount } from 'svelte';
  import type { AuditEntryView, AuditPage } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '#lib/api.ts';
  import { auditDetails } from '#lib/audit-details.ts';
  import { auditLabel } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';

  let entries = $state<AuditEntryView[]>([]);
  let nextBefore = $state<number | null>(null);
  let q = $state('');
  let action = $state('');
  let hideLogins = $state(true);
  let error = $state('');
  let loading = $state(false);

  const groups = [
    'auth',
    'mfa',
    'user',
    'company',
    'invitation',
    'license',
    'support',
    'profile',
    'project',
    'template',
    'catalog',
    'backup',
    'settings',
    'system',
  ];
  const groupLabel = (g: string) => t(`admin.auditGroup_${g}`);

  async function load(more = false) {
    loading = true;
    error = '';
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (q.trim()) params.set('q', q.trim());
      if (action) params.set('action', action + '.');
      if (hideLogins && !action) params.set('hideLogins', '1');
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

  const dayKey = (ms: number) => new Date(ms).toDateString();
  const dayLabel = (ms: number) => {
    const d = new Date(ms);
    const today = new Date();
    const yesterday = new Date(Date.now() - 86_400_000);
    if (d.toDateString() === today.toDateString()) return t('admin.today');
    if (d.toDateString() === yesterday.toDateString()) return t('admin.yesterday');
    return d.toLocaleDateString('de-DE', {
      weekday: 'long',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  };
  const time = (ms: number) =>
    new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  /** Einträge nach Tagen gruppiert */
  const days = $derived.by(() => {
    const out: { key: string; label: string; items: AuditEntryView[] }[] = [];
    for (const e of entries) {
      const key = dayKey(e.createdAt);
      let g = out[out.length - 1];
      if (!g || g.key !== key) {
        g = { key, label: dayLabel(e.createdAt), items: [] };
        out.push(g);
      }
      g.items.push(e);
    }
    return out;
  });
  const bad = (e: AuditEntryView) => e.action.includes('failed') || e.action.endsWith('locked');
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
      {#each groups as g (g)}<option value={g}>{groupLabel(g)}</option>{/each}
    </select>
    <label class="check">
      <input
        type="checkbox"
        bind:checked={hideLogins}
        disabled={!!action}
        onchange={() => load()}
      />
      {t('admin.hideLogins')}
    </label>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if entries.length === 0 && !loading}
    <p class="empty">{t('admin.noEvents')}</p>
  {:else}
    <div class="table-wrap desk">
      <table class="data">
        <thead>
          <tr>
            <th>{t('admin.colTime')}</th>
            <th>{t('admin.colAction')}</th>
            <th>{t('admin.colActor')}</th>
            <th>{t('admin.colIp')}</th>
            <th>{t('admin.colDetails')}</th>
          </tr>
        </thead>
        {#each days as day (day.key)}
          <tbody>
            <tr class="day"><th colspan="5">{day.label}</th></tr>
            {#each day.items as e (e.id)}
              <tr>
                <td class="nowrap">{time(e.createdAt)}</td>
                <td>
                  <span class={{ bad: bad(e) }} title={e.action}>{auditLabel(e.action)}</span>
                </td>
                <td class="wrap">
                  {e.actorEmail ?? '–'}{#if e.companyName}<div class="hint">
                      {e.companyName}
                    </div>{/if}
                </td>
                <td class="mono">{e.ip ?? '–'}</td>
                <td class="details">{auditDetails(e.details)}</td>
              </tr>
            {/each}
          </tbody>
        {/each}
      </table>
    </div>

    <div class="mob">
      {#each days as day (day.key)}
        <h3 class="dayhead">{day.label}</h3>
        <ul class="elist">
          {#each day.items as e (e.id)}
            {const det = $derived(auditDetails(e.details))}
            <li>
              <div class="eline">
                <span class={['what', { bad: bad(e) }]}>{auditLabel(e.action)}</span>
                <span class="muted small nowrap">{time(e.createdAt)}</span>
              </div>
              <span class="muted small">
                {e.actorEmail ?? '–'}{e.companyName ? ` · ${e.companyName}` : ''}{e.ip
                  ? ` · ${e.ip}`
                  : ''}
              </span>
              {#if det}<span class="details">{det}</span>{/if}
            </li>
          {/each}
        </ul>
      {/each}
    </div>

    {#if nextBefore}
      <div>
        <button class="btn" type="button" disabled={loading} onclick={() => load(true)}>
          {t('admin.auditLoadMore')}
        </button>
      </div>
    {/if}
  {/if}
</section>

<style>
  .filters {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .filters input[type='search'] {
    flex: 1 1 16rem;
    width: auto;
    min-width: 0;
  }
  .filters select {
    flex: 0 1 14rem;
    width: auto;
  }
  .check {
    display: inline-flex;
    flex-direction: row;
    align-items: center;
    gap: 0.4rem;
    white-space: nowrap;
  }
  .check input {
    width: auto;
    margin: 0;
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
    max-width: 30rem;
  }
  .bad {
    color: var(--danger);
    font-weight: 600;
  }
  tr.day th {
    background: var(--surface-2);
    text-align: left;
    font-weight: 600;
    font-size: 0.85rem;
    padding: 0.35rem 0.6rem;
  }
  .mob {
    display: none;
  }
  .dayhead {
    margin: 0.75rem 0 0.25rem;
    font-size: 0.9rem;
    color: var(--text-muted);
  }
  .elist {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .elist li {
    display: flex;
    flex-direction: column;
    gap: 0.1rem;
    padding: 0.45rem 0;
    border-bottom: 1px solid var(--border);
    overflow-wrap: anywhere;
  }
  .eline {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .what {
    font-weight: 600;
  }
  .small {
    font-size: 0.82rem;
  }
  @media (max-width: 760px) {
    .desk {
      display: none;
    }
    .mob {
      display: block;
    }
    .filters select,
    .filters input[type='search'] {
      flex: 1 1 100%;
      width: 100%;
      min-width: 0;
    }
  }
</style>
