<script lang="ts">
  import type { SupportStatus, SupportTicketSummary } from '@ga-planer/shared';
  import { apiGet, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import PushToggle from '#lib/components/PushToggle.svelte';
  import TicketList from '#lib/components/TicketList.svelte';

  type Filter = 'active' | SupportStatus | 'all';
  let filter = $state<Filter>('active');
  let tickets = $state<SupportTicketSummary[]>([]);
  let error = $state('');
  let loaded = $state(false);

  const shown = $derived(
    filter === 'all'
      ? tickets
      : filter === 'active'
        ? tickets.filter((x) => x.status !== 'done')
        : tickets.filter((x) => x.status === filter),
  );

  $effect(() => {
    apiGet<SupportTicketSummary[]>('/api/admin/support/tickets')
      .then((list) => {
        tickets = list;
        loaded = true;
      })
      .catch((e) => (error = errorMessage(e)));
  });

  const filters: Filter[] = ['active', 'open', 'in_progress', 'done', 'all'];
</script>

<svelte:head><title>{t('support.adminTitle')} · {t('app.name')}</title></svelte:head>

{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

<section class="stack">
  <div class="row bar">
    <h2>{t('support.inbox')}</h2>
    <label class="flt">
      <span class="sr-only">{t('support.filter')}</span>
      <select bind:value={filter}>
        {#each filters as f (f)}
          <option value={f}>{t(`support.filter_${f}`)}</option>
        {/each}
      </select>
    </label>
  </div>
  {#if loaded && shown.length === 0}
    <p class="muted">{t('support.empty')}</p>
  {/if}
  <TicketList tickets={shown} admin />
</section>

<PushToggle />

<style>
  .bar {
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
  }
  .bar h2 {
    margin: 0;
  }
  .flt {
    width: auto;
  }
  .flt select {
    width: auto;
  }
</style>
