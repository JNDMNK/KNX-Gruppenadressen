<script lang="ts">
  import { page } from '$app/state';
  import { goto } from '$app/navigation';
  import { t } from '#lib/i18n/index.ts';
  import { supportBadge } from '#lib/support.svelte.ts';
  import SupportForm from './SupportForm.svelte';

  let { open = $bindable(false) }: { open: boolean } = $props();

  let dialog: HTMLDialogElement | undefined = $state();
  let mode = $state<'help' | 'write' | 'sent'>('help');
  let sentId = $state('');

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      mode = 'help';
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  });

  /** Hilfe passend zur aktuellen Seite */
  const topic = $derived.by(() => {
    const p = page.url.pathname;
    if (/^\/projects\/[^/]+\/print/.test(p)) return 'print';
    if (/^\/projects\/[^/]+/.test(p)) return 'project';
    if (p.startsWith('/projects')) return 'projects';
    if (p.startsWith('/templates')) return 'templates';
    if (p.startsWith('/catalog')) return 'catalog';
    if (p.startsWith('/company')) return 'company';
    if (p.startsWith('/admin')) return 'admin';
    if (p.startsWith('/profile')) return 'profile';
    if (p.startsWith('/support')) return 'support';
    return 'start';
  });
  const tips = $derived(t(`help.tips_${topic}`).split('\n'));

  function close() {
    open = false;
  }

  async function show(path: string) {
    close();
    await goto(path);
  }
</script>

<dialog bind:this={dialog} onclose={() => (open = false)} aria-labelledby="help-title">
  <div class="stack">
    <header class="head">
      <h2 id="help-title">
        {mode === 'help' ? t('help.title') : t('support.newTitle')}
      </h2>
      <button
        class="btn btn-ghost btn-sm"
        type="button"
        onclick={close}
        aria-label={t('common.close')}
      >
        ✕
      </button>
    </header>

    {#if mode === 'help'}
      <section class="stack tight">
        <h3>{t(`help.topic_${topic}`)}</h3>
        <ul class="tips">
          {#each tips as tip, i (i)}<li>{tip}</li>{/each}
        </ul>
      </section>
      <section class="contact stack tight">
        <h3>{t('help.contactTitle')}</h3>
        <p class="hint">{t('help.contactText')}</p>
        <div class="row actions">
          <button class="btn" type="button" onclick={() => show('/support')}>
            {t('support.myTickets')}
            {#if supportBadge.unread}<span class="badge badge-warn">
                {supportBadge.unread}
              </span>{/if}
          </button>
          <button class="btn btn-primary" type="button" onclick={() => (mode = 'write')}>
            {t('help.write')}
          </button>
        </div>
      </section>
    {:else if mode === 'write'}
      <SupportForm
        oncreated={(ticket) => {
          sentId = ticket.id;
          mode = 'sent';
        }}
        oncancel={() => (mode = 'help')}
      />
    {:else}
      <div class="alert alert-success" role="status">{t('support.sent')}</div>
      <div class="row actions">
        <button class="btn" type="button" onclick={close}>{t('common.close')}</button>
        <button class="btn btn-primary" type="button" onclick={() => show(`/support/${sentId}`)}>
          {t('support.openTicket')}
        </button>
      </div>
    {/if}
  </div>
</dialog>

<style>
  dialog {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    width: min(560px, calc(100vw - 1.5rem));
    max-height: calc(100dvh - 2rem);
    overflow: auto;
    box-shadow: 0 10px 40px rgb(0 0 0 / 0.3);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .head h2 {
    margin: 0;
  }
  h3 {
    margin: 0;
    font-size: 1rem;
  }
  .tight {
    gap: 0.5rem;
  }
  .tips {
    margin: 0;
    padding-left: 1.2rem;
    display: grid;
    gap: 0.35rem;
  }
  .contact {
    border-top: 1px solid var(--border);
    padding-top: 1rem;
  }
  .actions {
    justify-content: flex-end;
    flex-wrap: wrap;
  }
</style>
