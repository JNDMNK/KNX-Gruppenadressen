<script lang="ts">
  import type { SupportTicketDetail } from '@ga-planer/shared';
  import { page } from '$app/state';
  import { apiGet, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { statusClass, supportBadge } from '#lib/support.svelte.ts';
  import TicketThread from '#lib/components/TicketThread.svelte';

  let ticket = $state<SupportTicketDetail | null>(null);
  let error = $state('');

  $effect(() => {
    const id = page.params.id;
    ticket = null;
    error = '';
    apiGet<SupportTicketDetail>(`/api/support/tickets/${id}`)
      .then((tk) => {
        ticket = tk;
        void supportBadge.refresh(true);
      })
      .catch((e) => (error = errorMessage(e)));
  });
</script>

<svelte:head
  ><title>{ticket?.subject ?? t('support.myTickets')} · {t('app.name')}</title></svelte:head
>

<div class="stack">
  <a href="/support" class="muted">← {t('support.myTickets')}</a>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if ticket}
    <header class="stack tight">
      <h1>{ticket.subject}</h1>
      <div class="row meta">
        <span class="badge {statusClass(ticket.status)}"
          >{t(`support.status_${ticket.status}`)}</span
        >
        <span class="badge">{t(`support.cat_${ticket.category}`)}</span>
        <span class="muted">{formatDateTime(ticket.createdAt)}</span>
      </div>
    </header>
    <TicketThread bind:ticket />
  {/if}
</div>

<style>
  h1 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .tight {
    gap: 0.4rem;
  }
  .meta {
    flex-wrap: wrap;
    align-items: center;
  }
</style>
