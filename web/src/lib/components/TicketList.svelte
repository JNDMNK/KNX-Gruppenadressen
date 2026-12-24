<script lang="ts">
  import type { SupportTicketSummary } from '@ga-planer/shared';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { statusClass } from '#lib/support.svelte.ts';

  let { tickets, admin = false }: { tickets: SupportTicketSummary[]; admin?: boolean } = $props();
</script>

<ul class="tickets">
  {#each tickets as tk (tk.id)}
    <li>
      <a href={admin ? `/admin/support/${tk.id}` : `/support/${tk.id}`}>
        <div class="top">
          <strong class="subj">{tk.subject}</strong>
          {#if admin && !tk.lastFromAdmin && tk.status !== 'done'}
            <span class="badge badge-warn">{t('support.waiting')}</span>
          {:else if !admin && tk.unread}
            <span class="badge badge-warn">{t('support.newAnswer')}</span>
          {/if}
          <span class="badge {statusClass(tk.status)}">{t(`support.status_${tk.status}`)}</span>
        </div>
        <div class="sub muted">
          <span>{t(`support.cat_${tk.category}`)}</span>
          {#if admin}<span>{tk.userName} · {tk.companyName || tk.userEmail}</span>{/if}
          <span>{t('support.messages', { n: tk.messageCount })}</span>
          <span>{formatDateTime(tk.updatedAt)}</span>
        </div>
      </a>
    </li>
  {/each}
</ul>

<style>
  .tickets {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.5rem;
  }
  .tickets a {
    display: block;
    padding: 0.75rem 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: inherit;
    text-decoration: none;
  }
  .tickets a:hover {
    border-color: var(--accent);
  }
  .top {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .subj {
    flex: 1 1 12rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .sub {
    display: flex;
    flex-wrap: wrap;
    gap: 0.2rem 1rem;
    font-size: 0.85rem;
    margin-top: 0.3rem;
  }
</style>
