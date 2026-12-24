<script lang="ts">
  import { onMount } from 'svelte';
  import type { SupportTicketSummary } from '@ga-planer/shared';
  import { goto } from '$app/navigation';
  import { apiGet, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import SupportForm from '#lib/components/SupportForm.svelte';
  import TicketList from '#lib/components/TicketList.svelte';

  let tickets = $state<SupportTicketSummary[] | null>(null);
  let error = $state('');
  let writing = $state(false);

  onMount(async () => {
    try {
      tickets = await apiGet<SupportTicketSummary[]>('/api/support/tickets');
      writing = tickets.length === 0;
    } catch (e) {
      error = errorMessage(e);
    }
  });
</script>

<svelte:head><title>{t('support.myTickets')} · {t('app.name')}</title></svelte:head>

<div class="stack">
  <div class="row head">
    <h1>{t('support.myTickets')}</h1>
    {#if !writing}
      <button class="btn btn-primary" type="button" onclick={() => (writing = true)}
        >{t('help.write')}</button
      >
    {/if}
  </div>
  <p class="muted">{t('support.intro')}</p>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if writing}
    <section class="card">
      <h2>{t('support.newTitle')}</h2>
      <SupportForm
        oncreated={(tk) => goto(`/support/${tk.id}`)}
        oncancel={tickets?.length ? () => (writing = false) : undefined}
      />
    </section>
  {/if}

  {#if tickets && tickets.length}
    <TicketList {tickets} />
  {/if}
</div>

<style>
  .head {
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
  }
  .head h1 {
    margin: 0;
  }
</style>
