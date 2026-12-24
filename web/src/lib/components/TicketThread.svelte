<script lang="ts">
  import type { SupportImageInput, SupportTicketDetail } from '@ga-planer/shared';
  import { apiPost } from '#lib/api.ts';
  import { formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import { localErrorMessage, prepareImage, supportBadge } from '#lib/support.svelte.ts';
  import Icon from './Icon.svelte';

  let { ticket = $bindable(), admin = false }: { ticket: SupportTicketDetail; admin?: boolean } =
    $props();

  let body = $state('');
  let image = $state<SupportImageInput | null>(null);
  let imageName = $state('');
  let busy = $state(false);
  let error = $state('');

  const base = $derived(admin ? '/api/admin/support/tickets' : '/api/support/tickets');

  async function pick(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    error = '';
    if (!file) return;
    try {
      image = await prepareImage(file);
      imageName = file.name;
    } catch (err) {
      image = null;
      error = localErrorMessage(err);
    }
  }

  async function send(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      ticket = await apiPost<SupportTicketDetail>(`${base}/${ticket.id}/messages`, { body, image });
      body = '';
      image = null;
      imageName = '';
      void supportBadge.refresh(true);
    } catch (err) {
      error = localErrorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<ol class="thread">
  {#each ticket.messages as m (m.id)}
    <li class:mine={m.fromAdmin === admin} class:support={m.fromAdmin}>
      <div class="meta">
        <strong
          >{m.fromAdmin ? t('support.supportName', { name: m.authorName }) : m.authorName}</strong
        >
        <span class="muted">{formatDateTime(m.createdAt)}</span>
      </div>
      <p class="body">{m.body}</p>
      {#if m.hasImage}
        <a
          class="shot"
          href="{base}/{ticket.id}/messages/{m.id}/image"
          target="_blank"
          rel="noopener"
        >
          <img
            src="{base}/{ticket.id}/messages/{m.id}/image"
            alt={t('support.screenshot')}
            loading="lazy"
          />
        </a>
      {/if}
    </li>
  {/each}
</ol>

<form class="card stack reply" onsubmit={send}>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  <label>
    {admin ? t('support.answer') : t('support.addMessage')}
    <textarea bind:value={body} rows="4" maxlength="5000" required></textarea>
  </label>
  {#if !admin && ticket.status === 'done'}
    <p class="hint">{t('support.reopenHint')}</p>
  {/if}
  <div class="row bar">
    <label class="btn btn-sm file">
      <Icon name="upload" size={16} />
      {t('support.attachImage')}
      <input type="file" accept="image/*" onchange={pick} />
    </label>
    {#if image}<span class="muted">{imageName}</span>{/if}
    <span class="grow"></span>
    <button class="btn btn-primary" type="submit" disabled={busy || !body.trim()}>
      {busy ? t('support.sending') : t('support.send')}
    </button>
  </div>
</form>

<style>
  .thread {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.75rem;
  }
  .thread li {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 0.75rem 1rem;
    max-width: 52rem;
  }
  .thread li.support {
    border-left: 4px solid var(--accent);
  }
  .thread li.mine {
    background: var(--surface-2);
  }
  .meta {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 0.75rem;
    align-items: baseline;
    font-size: 0.9rem;
  }
  .body {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    margin: 0.4rem 0 0;
  }
  .shot img {
    margin-top: 0.6rem;
    max-width: min(100%, 420px);
    max-height: 320px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    display: block;
  }
  .bar {
    flex-wrap: wrap;
    align-items: center;
  }
  .grow {
    flex: 1;
  }
  .file {
    flex-direction: row;
    font-weight: 600;
  }
  .file input {
    display: none;
  }
</style>
