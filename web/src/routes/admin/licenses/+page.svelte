<script lang="ts">
  import { onMount } from 'svelte';
  import {
    DAY_MS,
    type LicenseModule,
    type LicenseRequestView,
    type LicenseSettings,
  } from '@ga-planer/shared';
  import { apiGet, apiPost, apiPut, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { dateInput, fromDateInput, planLabel, untilLabel } from '#lib/license.ts';
  import { session } from '#lib/session.svelte.ts';

  let settings = $state<LicenseSettings | null>(null);
  let requests = $state<LicenseRequestView[]>([]);
  let error = $state('');
  let message = $state('');
  /** Ablaufdatum je Anfrage (Vorgabe: 1 Jahr) */
  let until = $state<Record<string, string>>({});

  const open = $derived(requests.filter((r) => r.status === 'open'));
  const handled = $derived(requests.filter((r) => r.status !== 'open'));
  const mods = (m: LicenseModule[]) =>
    m.length ? m.map((x) => t(`license.moduleShort_${x}`)).join(', ') : '–';

  async function load() {
    try {
      [settings, requests] = await Promise.all([
        apiGet<LicenseSettings>('/api/admin/license-settings'),
        apiGet<LicenseRequestView[]>('/api/admin/license-requests'),
      ]);
      for (const r of requests) until[r.id] ??= dateInput(Date.now() + 365 * DAY_MS);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  async function saveSettings(e: SubmitEvent) {
    e.preventDefault();
    if (!settings) return;
    error = '';
    message = '';
    try {
      settings = await apiPut<LicenseSettings>('/api/admin/license-settings', settings);
      await session.refresh();
      message = t('common.saved');
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function apply(r: LicenseRequestView) {
    error = '';
    message = '';
    try {
      await apiPost(`/api/admin/license-requests/${r.id}/apply`, {
        until: fromDateInput(until[r.id] ?? ''),
      });
      message = t('license.applied');
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function reject(r: LicenseRequestView) {
    const ok = await confirmDialog({
      title: t('license.reject'),
      message: t('license.rejectConfirm', { company: r.companyName }),
      confirmLabel: t('license.reject'),
      danger: true,
    });
    if (!ok) return;
    error = '';
    try {
      await apiPost(`/api/admin/license-requests/${r.id}/reject`);
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }
</script>

<svelte:head><title>{t('license.adminTitle')} · {t('app.name')}</title></svelte:head>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if message}<div class="alert alert-success" role="status">{message}</div>{/if}

<section class="card stack">
  <h2>{t('license.openRequests')} ({open.length})</h2>
  {#if open.length === 0}
    <p class="muted">{t('license.noRequests')}</p>
  {/if}
  {#each open as r (r.id)}
    <article class="req">
      <header>
        <a href="/admin/companies/{r.companyId}"><strong>{r.companyName}</strong></a>
        <span class="muted small"
          >{t('license.from', { name: `${r.userName} <${r.userEmail}>` })} · {formatDateTime(
            r.createdAt,
          )}</span
        >
      </header>
      <div class="cmp small">
        <div>
          <span class="muted">{t('license.current')}:</span>
          {planLabel(r.current.plan)}, {r.current.seats}
          {t('license.seats')}, {untilLabel(r.current.until)} · {mods(r.current.modules)}
        </div>
        <div>
          <span class="muted">{t('license.wanted')}:</span>
          <strong>{planLabel(r.plan)}, {r.seats} {t('license.seats')}</strong> · {mods(r.modules)}
        </div>
      </div>
      {#if r.message}<p class="msg">{r.message}</p>{/if}
      <div class="row acts">
        <label class="small">
          {t('license.applyUntil')}
          <input type="date" bind:value={until[r.id]} />
        </label>
        <button class="btn btn-primary" type="button" onclick={() => apply(r)}
          >{t('license.apply')}</button
        >
        <button class="btn btn-ghost danger" type="button" onclick={() => reject(r)}
          >{t('license.reject')}</button
        >
      </div>
    </article>
  {/each}
</section>

{#if settings}
  <section class="card stack">
    <h2>{t('license.settings')}</h2>
    <form class="stack" onsubmit={saveSettings}>
      <label class="days">
        {t('license.trialDays')}
        <input type="number" min="1" max="365" bind:value={settings.trialDays} required />
      </label>
      <label class="switch-row">
        <input type="checkbox" bind:checked={settings.registrationOpen} />
        <span
          ><strong>{t('license.registrationOpen')}</strong><span class="hint"
            >{t('license.registrationOpenHint')}</span
          ></span
        >
      </label>
      {#if settings.registrationOpen && !session.mailConfigured}
        <div class="alert alert-warning">{t('license.registrationNoMail')}</div>
      {/if}
      <div><button class="btn btn-primary">{t('common.save')}</button></div>
    </form>
  </section>
{/if}

{#if handled.length}
  <section class="card stack">
    <h2>{t('license.handledRequests')}</h2>
    <ul class="done">
      {#each handled as r (r.id)}
        <li class="small">
          <span
            >{formatDateTime(r.createdAt)} · {r.companyName} · {planLabel(r.plan)}, {r.seats}
            {t('license.seats')}</span
          >
          <span class="badge {r.status === 'done' ? 'badge-green' : 'badge-red'}"
            >{t(`license.status_${r.status}`)}</span
          >
        </li>
      {/each}
    </ul>
  </section>
{/if}

<style>
  .req {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    padding: 0.75rem 0;
    border-top: 1px solid var(--border);
  }
  .req header {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
  }
  .small {
    font-size: 0.88rem;
  }
  .msg {
    margin: 0;
    padding: 0.4rem 0.6rem;
    border-left: 3px solid var(--primary);
    background: var(--surface-2);
    white-space: pre-wrap;
  }
  .acts {
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 0.5rem;
  }
  .days input {
    max-width: 8rem;
  }
  .danger {
    color: var(--danger);
  }
  .done {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .done li {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
</style>
