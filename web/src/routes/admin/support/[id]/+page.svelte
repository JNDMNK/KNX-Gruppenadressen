<script lang="ts">
  import { SUPPORT_STATUS, type SupportStatus, type SupportTicketDetail } from '@ga-planer/shared';
  import { page } from '$app/state';
  import { apiGet, apiPut, errorMessage } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { supportBadge } from '#lib/support.svelte.ts';
  import TicketThread from '#lib/components/TicketThread.svelte';

  let ticket = $state<SupportTicketDetail | null>(null);
  let error = $state('');

  $effect(() => {
    const id = page.params.id;
    ticket = null;
    error = '';
    apiGet<SupportTicketDetail>(`/api/admin/support/tickets/${id}`)
      .then((tk) => (ticket = tk))
      .catch((e) => (error = errorMessage(e)));
  });

  async function setStatus(status: SupportStatus) {
    if (!ticket) return;
    error = '';
    try {
      ticket = await apiPut<SupportTicketDetail>(`/api/admin/support/tickets/${ticket.id}/status`, {
        status,
      });
      void supportBadge.refresh(true);
    } catch (e) {
      error = errorMessage(e);
    }
  }
</script>

<svelte:head>
  <title>{ticket?.subject ?? t('support.adminTitle')} · {t('app.name')}</title>
</svelte:head>

<a href="/admin/support" class="muted">← {t('support.inbox')}</a>
{#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
{#if ticket}
  <section class="card stack info">
    <h2>{ticket.subject}</h2>
    <dl>
      <dt>{t('support.from')}</dt>
      <dd>
        {ticket.userName}
        {#if ticket.userEmail}&lt;<a href="mailto:{ticket.userEmail}">
            {ticket.userEmail}
          </a>&gt;{/if}
      </dd>
      <dt>{t('support.company')}</dt>
      <dd>{ticket.companyName || '–'}</dd>
      <dt>{t('support.category')}</dt>
      <dd>{t(`support.cat_${ticket.category}`)}</dd>
      <dt>{t('support.created')}</dt>
      <dd>{formatDateTime(ticket.createdAt)}</dd>
      {#if ticket.context.path}
        <dt>{t('support.page')}</dt>
        <dd class="mono">{ticket.context.path}</dd>
      {/if}
      {#if ticket.context.project}
        <dt>{t('support.project')}</dt>
        <dd>{ticket.context.project}</dd>
      {/if}
      {#if ticket.context.version}
        <dt>{t('support.version')}</dt>
        <dd class="mono">{ticket.context.version}</dd>
      {/if}
      {#if ticket.context.userAgent}
        <dt>{t('support.browser')}</dt>
        <dd class="ua">{ticket.context.userAgent}</dd>
      {/if}
    </dl>
    <label class="st">
      {t('support.status')}
      <select
        value={ticket.status}
        onchange={(e) => setStatus(e.currentTarget.value as SupportStatus)}
      >
        {#each SUPPORT_STATUS as s (s)}
          <option value={s}>{t(`support.status_${s}`)}</option>
        {/each}
      </select>
    </label>
  </section>
  <TicketThread bind:ticket admin />
{/if}

<style>
  h2 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 0.3rem 1rem;
    margin: 0;
    font-size: 0.92rem;
  }
  dt {
    color: var(--text-muted);
  }
  dd {
    margin: 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ua {
    font-size: 0.8rem;
  }
  .st {
    max-width: 16rem;
  }
</style>
