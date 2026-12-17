<script lang="ts">
  import { onMount } from 'svelte';
  import type { AdminDashboard } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '$lib/api';
  import { auditLabel, formatBytes, formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';

  let d = $state<AdminDashboard | null>(null);
  let error = $state('');

  onMount(async () => {
    try {
      d = await apiGet<AdminDashboard>('/api/admin/dashboard');
    } catch (e) {
      error = errorMessage(e);
    }
  });

  const fmt = (n: number) => n.toLocaleString('de-DE');
</script>

<svelte:head><title>{t('admin.overview')} · {t('app.name')}</title></svelte:head>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

{#if d}
  <div class="tiles">
    <a class="tile card" href="/admin/users">
      <span class="label">{t('admin.statUsers')}</span>
      <strong>{fmt(d.users.total)}</strong>
      <span class="sub"
        >{t('admin.statUsersSub', { active: d.users.activeLast30d, mfa: d.users.withMfa })}</span
      >
      {#if d.users.locked}<span class="badge badge-warn"
          >{t('admin.statLocked', { count: d.users.locked })}</span
        >{/if}
      {#if d.users.disabled}<span class="badge badge-red"
          >{t('admin.statDisabled', { count: d.users.disabled })}</span
        >{/if}
    </a>
    <a class="tile card" href="/admin/companies">
      <span class="label">{t('admin.statCompanies')}</span>
      <strong>{fmt(d.companies)}</strong>
      <span class="sub">{t('admin.statGuidelines')}: {fmt(d.guidelines)}</span>
    </a>
    <div class="tile card">
      <span class="label">{t('admin.statProjects')}</span>
      <strong>{fmt(d.projects.total)}</strong>
      <span class="sub"
        >{t('admin.statProjectsSub', {
          addresses: fmt(d.projects.addresses),
          archived: d.projects.archived,
        })}</span
      >
      {#if d.projects.withConflicts}<span class="badge badge-warn"
          >{t('admin.statConflicts')}: {d.projects.withConflicts}</span
        >{/if}
    </div>
    <div class="tile card">
      <span class="label">{t('admin.statSessions')}</span>
      <strong>{fmt(d.sessions)}</strong>
      <span class="sub" class:warn={d.failedLogins24h > 0}
        >{t('admin.statFailed')}: {d.failedLogins24h}</span
      >
    </div>
  </div>

  <div class="grid-2">
    <section class="card stack">
      <h2>{t('admin.system')}</h2>
      <dl class="facts">
        <dt>{t('admin.version')}</dt>
        <dd class="mono">{d.version}</dd>
        <dt>{t('admin.node')}</dt>
        <dd class="mono">{d.node}</dd>
        <dt>{t('admin.uptime')}</dt>
        <dd>{formatDateTime(d.startedAt)}</dd>
        <dt>{t('admin.database')}</dt>
        <dd>{formatBytes(d.database.size)}</dd>
        <dt>{t('admin.mail')}</dt>
        <dd>
          {#if d.mailConfigured}{t('admin.mailOn')}{:else}<a href="/admin/email"
              >{t('admin.mailOff')}</a
            >{/if}
        </dd>
        <dt>{t('admin.lastBackup')}</dt>
        <dd>
          {#if d.lastBackup}{formatDateTime(d.lastBackup.createdAt)} ·
            {formatBytes(d.lastBackup.size)}{:else}{t('admin.noBackup')}{/if}
          <div class="hint">
            {d.backupKeep > 0
              ? t('admin.autoBackupOn', { keep: d.backupKeep })
              : t('admin.autoBackupOff')}
          </div>
        </dd>
      </dl>
      {#if !d.appSecretFromEnv}
        <div class="alert alert-warning">{t('admin.secretFile')}</div>
      {/if}
      <div><a class="btn btn-sm" href="/admin/backups">{t('admin.backups')}</a></div>
    </section>

    <section class="card stack">
      <h2>{t('admin.recent')}</h2>
      <ul class="events">
        {#each d.recent as e (e.id)}
          <li>
            <span class="when">{formatDateTime(e.createdAt)}</span>
            <span
              class="what"
              class:bad={e.action.includes('failed') || e.action.endsWith('locked')}
              >{auditLabel(e.action)}</span
            >
            <span class="who">{e.actorEmail ?? '–'}</span>
          </li>
        {/each}
      </ul>
      <div><a class="btn btn-sm" href="/admin/audit">{t('admin.allEvents')}</a></div>
    </section>
  </div>
{/if}

<style>
  .tiles {
    display: grid;
    gap: 1rem;
    grid-template-columns: repeat(auto-fill, minmax(min(220px, 100%), 1fr));
    margin-bottom: 1rem;
  }
  .tile {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.25rem;
    color: inherit;
    text-decoration: none;
  }
  a.tile:hover {
    border-color: var(--accent);
  }
  .tile .label {
    color: var(--text-muted);
    font-size: 0.85rem;
    font-weight: 600;
  }
  .tile strong {
    max-width: 100%;
    overflow-wrap: anywhere;
    font-size: 1.8rem;
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }
  .sub {
    max-width: 100%;
    overflow-wrap: anywhere;
    font-size: 0.85rem;
    color: var(--text-muted);
  }
  .warn {
    color: var(--warning-text);
  }
  .facts {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.45rem 1rem;
    margin: 0;
  }
  .facts dt {
    color: var(--text-muted);
  }
  .facts dd {
    margin: 0;
  }
  .events {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    font-size: 0.9rem;
  }
  .events li {
    display: grid;
    grid-template-columns: 9.5rem minmax(0, 1fr);
    gap: 0 0.75rem;
  }
  @media (max-width: 480px) {
    .events li {
      grid-template-columns: minmax(0, 1fr);
    }
    .when {
      grid-row: auto;
      font-size: 0.8rem;
    }
  }
  .when {
    color: var(--text-muted);
    grid-row: span 2;
  }
  .what {
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .what.bad {
    color: var(--danger);
  }
  .who {
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
</style>
