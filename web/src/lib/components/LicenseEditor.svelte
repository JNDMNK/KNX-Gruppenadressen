<script lang="ts">
  import {
    DAY_MS,
    LICENSE_MODULES,
    LICENSE_PLANS,
    PLAN_SEATS,
    type LicenseData,
    type LicenseModule,
    type LicensePlan,
  } from '@ga-planer/shared';
  import { apiPut, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { dateInput, fromDateInput, planLabel } from '#lib/license.ts';

  let {
    companyId,
    license,
    members,
    onsaved,
  }: { companyId: string; license: LicenseData; members: number; onsaved: () => void } = $props();

  // svelte-ignore state_referenced_locally
  let plan = $state<LicensePlan>(license.plan);
  // svelte-ignore state_referenced_locally
  let seats = $state(license.seats);
  // svelte-ignore state_referenced_locally
  let until = $state(dateInput(license.until));
  // svelte-ignore state_referenced_locally
  let modules = $state<LicenseModule[]>([...license.modules]);
  let error = $state('');
  let message = $state('');
  let busy = $state(false);

  function pickPlan(p: LicensePlan) {
    plan = p;
    if (p !== 'custom') seats = Math.max(PLAN_SEATS[p], p === 'solo' ? 1 : members);
  }
  const addDays = (days: number) => (until = dateInput(Date.now() + days * DAY_MS));

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    message = '';
    busy = true;
    try {
      await apiPut(`/api/admin/companies/${companyId}/license`, {
        plan,
        seats,
        until: fromDateInput(until),
        modules,
      });
      message = t('license.saved');
      onsaved();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={save}>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message}<div class="alert alert-success" role="status">{message}</div>{/if}
  <div class="grid">
    <label>
      {t('license.plan')}
      <select value={plan} onchange={(e) => pickPlan(e.currentTarget.value as LicensePlan)}>
        {#each LICENSE_PLANS as p (p)}<option value={p}>{planLabel(p)}</option>{/each}
      </select>
    </label>
    <label>
      {t('license.seats')}
      <input type="number" min="1" max="1000" bind:value={seats} required />
    </label>
    <label>
      {t('license.applyUntil')}
      <input type="date" bind:value={until} />
    </label>
  </div>
  <div class="row quick">
    <button class="btn btn-sm" type="button" onclick={() => addDays(14)}>+14 T.</button>
    <button class="btn btn-sm" type="button" onclick={() => addDays(30)}>+30 T.</button>
    <button class="btn btn-sm" type="button" onclick={() => addDays(365)}>+1 J.</button>
    <button class="btn btn-sm" type="button" onclick={() => (until = '')}>
      {t('license.unlimited')}
    </button>
  </div>
  <fieldset class="mods">
    <legend>{t('license.modules')}</legend>
    {#each LICENSE_MODULES as m (m)}
      <label class="check">
        <input type="checkbox" bind:group={modules} value={m} />
        {t(`license.module_${m}`)}
      </label>
    {/each}
  </fieldset>
  <div><button class="btn btn-primary" disabled={busy}>{t('common.save')}</button></div>
</form>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(11rem, 100%), 1fr));
    gap: 0.6rem;
  }
  .quick {
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .mods {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .mods legend {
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
</style>
