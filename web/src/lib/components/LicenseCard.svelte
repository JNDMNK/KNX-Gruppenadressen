<script lang="ts">
  import { onMount } from 'svelte';
  import {
    LICENSE_MODULES,
    PLAN_SEATS,
    type CompanyLicenseOverview,
    type LicenseModule,
  } from '@ga-planer/shared';
  import { apiGet, apiPost, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { planLabel, untilLabel } from '#lib/license.ts';
  import { session } from '#lib/session.svelte.ts';

  let data = $state<CompanyLicenseOverview | null>(null);
  let error = $state('');
  let message = $state('');
  let busy = $state(false);
  let open = $state(false);

  let plan = $state<'solo' | 'company' | 'custom'>('company');
  let seats = $state(PLAN_SEATS.company);
  let modules = $state<LicenseModule[]>([...LICENSE_MODULES]);
  let note = $state('');

  async function load() {
    try {
      data = await apiGet<CompanyLicenseOverview>('/api/company/license');
      // Vorschlag: mindestens so viele Plätze wie belegt
      seats = Math.max(plan === 'solo' ? 1 : PLAN_SEATS[plan], data.used);
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(() => {
    void load();
    if (location.hash === '#license') open = true;
  });

  function pickPlan(p: typeof plan) {
    plan = p;
    seats = p === 'solo' ? 1 : Math.max(PLAN_SEATS[p], data?.used ?? 1);
  }

  async function send(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    message = '';
    busy = true;
    try {
      await apiPost('/api/company/license/requests', { plan, seats, modules, message: note });
      message = t('license.sent');
      note = '';
      open = false;
      await load();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  const lic = $derived(data?.license);
</script>

<section class="card stack" id="license">
  <h2>{t('license.title')}</h2>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message}<div class="alert alert-success" role="status">{message}</div>{/if}
  {#if data && lic}
    <dl class="facts">
      <div>
        <dt>{t('license.plan')}</dt>
        <dd>
          <strong>{planLabel(lic.plan)}</strong>
          {#if lic.expired}<span class="badge badge-red">{t('license.expired')}</span>{/if}
        </dd>
      </div>
      <div>
        <dt>{t('license.until')}</dt>
        <dd>
          {untilLabel(lic.until)}
          {#if lic.daysLeft !== null && !lic.expired}
            <span class="muted">({t('license.daysLeft', { count: lic.daysLeft })})</span>
          {/if}
        </dd>
      </div>
      <div>
        <dt>{t('license.seats')}</dt>
        <dd>{t('license.seatsUsed', { used: data.used, seats: lic.seats })}</dd>
      </div>
      <div>
        <dt>{t('license.modules')}</dt>
        <dd class="mods">
          {#each LICENSE_MODULES as m (m)}
            <span class="badge {lic.modules.includes(m) ? 'badge-green' : ''}">
              {lic.modules.includes(m) ? '✓' : '–'}
              {t(`license.moduleShort_${m}`)}
            </span>
          {/each}
        </dd>
      </div>
    </dl>
    <p class="muted small">{t('license.planning')}</p>

    {#if session.user?.companyRole === 'admin'}
      <details bind:open>
        <summary><strong>{t('license.requestTitle')}</strong></summary>
        <form class="stack req" onsubmit={send}>
          <p class="muted small">{t('license.requestHint')}</p>
          <div class="plans">
            {#each ['solo', 'company', 'custom'] as const as p (p)}
              <label class={['plan', { on: plan === p }]}>
                <input type="radio" name="plan" checked={plan === p} onchange={() => pickPlan(p)} />
                <span>
                  <strong>{planLabel(p)}</strong><span class="muted small">
                    {t(`license.planHint_${p}`)}
                  </span>
                </span>
              </label>
            {/each}
          </div>
          <label class="seats">
            {t('license.seats')}
            <input
              type="number"
              min="1"
              max="1000"
              bind:value={seats}
              disabled={plan === 'solo'}
              required
            />
          </label>
          <fieldset class="stack mods-pick">
            <legend>{t('license.modules')}</legend>
            {#each LICENSE_MODULES as m (m)}
              <label class="check">
                <input type="checkbox" bind:group={modules} value={m} />
                {t(`license.module_${m}`)}
              </label>
            {/each}
          </fieldset>
          <label>
            {t('license.message')}
            <textarea bind:value={note} rows="3" maxlength="2000"></textarea>
          </label>
          <div><button class="btn btn-primary" disabled={busy}>{t('license.send')}</button></div>
        </form>
      </details>
    {/if}

    {#if data.requests.length}
      <h3>{t('license.requests')}</h3>
      <ul class="reqs">
        {#each data.requests as r (r.id)}
          <li>
            <span>
              {formatDateTime(r.createdAt)} · {planLabel(r.plan)}, {r.seats}
              {t('license.seats')}
            </span>
            <span
              class="badge {r.status === 'done'
                ? 'badge-green'
                : r.status === 'rejected'
                  ? 'badge-red'
                  : 'badge-warn'}"
            >
              {t(`license.status_${r.status}`)}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  {:else if !error}
    <p class="muted">{t('common.loading')}</p>
  {/if}
</section>

<style>
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr));
    gap: 0.75rem 1.25rem;
    margin: 0;
  }
  .facts dt {
    font-size: 0.8rem;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .facts dd {
    margin: 0.15rem 0 0;
  }
  .mods {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  summary {
    cursor: pointer;
  }
  .req {
    margin-top: 0.75rem;
  }
  .plans {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr));
    gap: 0.5rem;
  }
  .plan {
    display: flex;
    flex-direction: row;
    gap: 0.5rem;
    align-items: flex-start;
    padding: 0.55rem 0.7rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    cursor: pointer;
    font-weight: 400;
  }
  .plan.on {
    border-color: var(--primary);
    background: var(--surface-2);
  }
  .plan input {
    width: auto;
    min-height: 0;
    margin-top: 0.2rem;
  }
  .plan > span {
    display: flex;
    flex-direction: column;
  }
  .seats input {
    max-width: 8rem;
  }
  .mods-pick {
    border: 0;
    padding: 0;
    margin: 0;
    gap: 0.35rem;
  }
  .mods-pick legend {
    font-weight: 600;
    margin-bottom: 0.3rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .check input {
    width: auto;
    min-height: 0;
  }
  .reqs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .reqs li {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
</style>
