<script lang="ts">
  import { confirmState } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';

  let dialog: HTMLDialogElement | undefined = $state();

  $effect(() => {
    if (!dialog) return;
    if (confirmState.pending && !dialog.open) dialog.showModal();
    if (!confirmState.pending && dialog.open) dialog.close();
  });
</script>

<dialog
  bind:this={dialog}
  onclose={() => confirmState.answer(false)}
  aria-labelledby="confirm-title"
>
  {#if confirmState.pending}
    <form method="dialog" class="stack">
      <h2 id="confirm-title">{confirmState.pending.title}</h2>
      <p>{confirmState.pending.message}</p>
      <div class="row actions">
        <button class="btn" type="button" onclick={() => confirmState.answer(false)}>
          {t('common.cancel')}
        </button>
        <button
          class="btn {confirmState.pending.danger ? 'btn-danger' : 'btn-primary'}"
          type="button"
          onclick={() => confirmState.answer(true)}
        >
          {confirmState.pending.confirmLabel ?? t('common.confirm')}
        </button>
      </div>
    </form>
  {/if}
</dialog>

<style>
  dialog {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    width: min(440px, calc(100vw - 2rem));
    box-shadow: 0 10px 40px rgb(0 0 0 / 0.3);
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .actions {
    justify-content: flex-end;
  }
</style>
