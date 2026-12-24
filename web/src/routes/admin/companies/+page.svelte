<script lang="ts">
  import { onMount } from 'svelte';
  import type { CompanyView, InvitationCreated } from '@ga-planer/shared';
  import InviteResult from '#lib/components/InviteResult.svelte';
  import { apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDate } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { planLabel, untilLabel } from '#lib/license.ts';

  let companies = $state<CompanyView[]>([]);
  let loaded = $state(false);
  let error = $state('');
  let name = $state('');
  let adminEmail = $state('');
  let busy = $state(false);
  let result = $state<InvitationCreated | null>(null);
  let created = $state('');

  async function load() {
    try {
      companies = await apiGet<CompanyView[]>('/api/admin/companies');
    } catch (e) {
      error = errorMessage(e);
    } finally {
      loaded = true;
    }
  }
  onMount(load);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    result = null;
    created = '';
    busy = true;
    try {
      const res = await apiPost<{ company: CompanyView; invitation: InvitationCreated | null }>(
        '/api/admin/companies',
        {
          name,
          ...(adminEmail.trim() ? { adminEmail } : {}),
        },
      );
      result = res.invitation;
      created = res.company.name;
      name = adminEmail = '';
      await load();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head><title>{t('admin.companies')} · {t('app.name')}</title></svelte:head>

<section class="card stack">
  <h2>{t('admin.newCompany')}</h2>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  <form class="form-row" onsubmit={create}>
    <label>
      {t('admin.companyName')}
      <input bind:value={name} required maxlength="120" />
    </label>
    <label>
      {t('admin.firstAdmin')}
      <input bind:value={adminEmail} type="email" autocomplete="off" />
    </label>
    <div>
      <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.create')}</button>
    </div>
  </form>
  <span class="hint">{t('admin.firstAdminHint')}</span>
  {#if created && !result}<div class="alert alert-success" role="status">
      „{created}“ – {t('common.saved')}
    </div>{/if}
  {#if result}<InviteResult {result} onclose={() => (result = null)} />{/if}
</section>

<section class="card stack">
  <h2>{t('admin.companies')} ({companies.length})</h2>
  {#if loaded && companies.length === 0}
    <p class="empty">{t('admin.noCompanies')}</p>
  {:else}
    <div class="table-wrap">
      <table class="data">
        <thead>
          <tr>
            <th>{t('admin.companyName')}</th>
            <th>{t('license.column')}</th>
            <th>{t('admin.memberCount')}</th>
            <th>{t('admin.adminCount')}</th>
            <th>{t('admin.openInvitations')}</th>
            <th>2FA</th>
            <th>{t('common.created')}</th>
          </tr>
        </thead>
        <tbody>
          {#each companies as c (c.id)}
            <tr>
              <td data-label={t('admin.companyName')}>
                <a href="/admin/companies/{c.id}"><strong>{c.name}</strong></a>
              </td>
              <td data-label={t('license.column')}>
                <span
                  class="badge {c.license.until !== null && c.license.until <= Date.now()
                    ? 'badge-red'
                    : c.license.plan === 'trial'
                      ? 'badge-warn'
                      : 'badge-green'}"
                >
                  {planLabel(c.license.plan)}
                </span>
                <span class="muted small">{untilLabel(c.license.until)} · {c.license.seats}</span>
              </td>
              <td data-label={t('admin.memberCount')}>{c.memberCount}</td>
              <td data-label={t('admin.adminCount')}>
                {#if c.adminCount === 0}<span class="badge badge-warn">
                    0
                  </span>{:else}{c.adminCount}{/if}
              </td>
              <td data-label={t('admin.openInvitations')}>{c.openInvitations}</td>
              <td data-label="2FA">{c.enforce2fa ? t('common.yes') : t('common.no')}</td>
              <td data-label={t('common.created')}>{formatDate(c.createdAt)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
</section>
