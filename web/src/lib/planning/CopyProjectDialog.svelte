<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { COPY_CONTENTS, type CopyContent, type ProjectDetail } from '@ga-planer/shared';
  import { apiPost, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';

  let {
    project,
    onclose,
    beforeCopy,
  }: {
    project: { id: string; name: string; customer: string };
    onclose: () => void;
    beforeCopy?: () => Promise<void>;
  } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  let name = $state('');
  let customer = $state('');
  let content = $state<CopyContent>('all');
  let includeNotes = $state(true);
  let error = $state('');
  let busy = $state(false);

  onMount(() => {
    name = `${project.name.replace(/ \(Kopie(?: \d+)?\)$/, '')} (Kopie)`;
    customer = project.customer;
    dialog?.showModal();
  });

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      await beforeCopy?.();
      const c = await apiPost<ProjectDetail>(`/api/projects/${project.id}/copy`, {
        name,
        customer,
        content,
        includeNotes,
      });
      dialog?.close();
      await goto(`/projects/${c.id}`);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<dialog bind:this={dialog} class="dlg" {onclose} aria-labelledby="copy-title">
  <form class="stack" onsubmit={submit}>
    <h2 id="copy-title">{t('projects.copyTitle')}</h2>
    <p class="muted small">{t('projects.copyHint')}</p>
    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
    <label>
      {t('projects.name')}
      <input bind:value={name} required maxlength="120" />
    </label>
    <label>
      {t('projects.customer')}
      <input bind:value={customer} maxlength="120" />
    </label>
    <fieldset>
      <legend>{t('projects.copyContent')}</legend>
      {#each COPY_CONTENTS as c (c)}
        <label class="check">
          <input type="radio" bind:group={content} value={c} />
          <span>{t(`projects.copy_${c}`)}</span>
        </label>
      {/each}
    </fieldset>
    <label class="check">
      <input type="checkbox" bind:checked={includeNotes} />
      <span>{t('projects.copyNotes')}</span>
    </label>
    <div class="row buttons">
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={() => dialog?.close()}>
        {t('common.cancel')}
      </button>
      <button class="btn btn-primary" type="submit" disabled={busy}>
        {t('projects.copySubmit')}
      </button>
    </div>
  </form>
</dialog>

<style>
  .dlg {
    width: min(520px, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    max-height: calc(100dvh - 2rem);
    overflow: auto;
  }
  .dlg::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  legend {
    font-weight: 500;
    margin-bottom: 0.4rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .spacer {
    flex: 1;
  }
</style>
