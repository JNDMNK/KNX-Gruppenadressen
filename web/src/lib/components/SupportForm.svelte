<script lang="ts">
  import { page } from '$app/state';
  import {
    SUPPORT_CATEGORIES,
    type SupportCategory,
    type SupportImageInput,
    type SupportTicketDetail,
  } from '@ga-planer/shared';
  import { apiPost } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import { localErrorMessage, prepareImage, supportBadge } from '#lib/support.svelte.ts';

  let {
    category: initialCategory = 'bug',
    oncreated,
    oncancel,
  }: {
    category?: SupportCategory;
    oncreated: (ticket: SupportTicketDetail) => void;
    oncancel?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  let category = $state<SupportCategory>(initialCategory);
  let subject = $state('');
  let body = $state('');
  let withContext = $state(true);
  let image = $state<SupportImageInput | null>(null);
  let imageName = $state('');
  let busy = $state(false);
  let error = $state('');

  /** Seite, von der aus geschrieben wird (Hilfe-Dialog) bzw. die zuletzt besuchte Seite */
  function context() {
    if (!withContext) return {};
    const title = document.title.split(' · ')[0] ?? '';
    return {
      version: __APP_VERSION__,
      path: page.url.pathname.slice(0, 300),
      userAgent: navigator.userAgent.slice(0, 400),
      project: page.url.pathname.startsWith('/projects/') ? title.slice(0, 200) : '',
    };
  }

  async function pick(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    error = '';
    if (!file) return;
    try {
      image = await prepareImage(file);
      imageName = file.name;
    } catch (err) {
      image = null;
      imageName = '';
      error = localErrorMessage(err);
    }
  }

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const ticket = await apiPost<SupportTicketDetail>('/api/support/tickets', {
        category,
        subject,
        body,
        context: context(),
        image,
      });
      void supportBadge.refresh(true);
      oncreated(ticket);
    } catch (err) {
      error = localErrorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<form class="stack" onsubmit={submit}>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  <fieldset class="cats">
    <legend>{t('support.category')}</legend>
    {#each SUPPORT_CATEGORIES as c (c)}
      <label class={['cat', { active: category === c }]}>
        <input type="radio" name="category" value={c} bind:group={category} />
        <span>{t(`support.cat_${c}`)}</span>
      </label>
    {/each}
  </fieldset>
  <p class="hint">{t(`support.catHint_${category}`)}</p>
  <label>
    {t('support.subject')}
    <input type="text" bind:value={subject} minlength="3" maxlength="150" required />
  </label>
  <label>
    {t('support.message')}
    <textarea
      bind:value={body}
      rows="6"
      minlength="5"
      maxlength="5000"
      required
      placeholder={t(`support.placeholder_${category}`)}></textarea>
  </label>
  <div class="row wrap">
    <label class="btn btn-sm file">
      {t('support.attachImage')}
      <input type="file" accept="image/*" onchange={pick} />
    </label>
    {#if image}
      <span class="muted">{imageName}</span>
      <button
        class="btn btn-sm"
        type="button"
        onclick={() => {
          image = null;
          imageName = '';
        }}
      >
        {t('support.removeImage')}
      </button>
    {/if}
  </div>
  <label class="switch-row">
    <input type="checkbox" bind:checked={withContext} />
    <span>{t('support.withContext')}</span>
  </label>
  <div class="row actions">
    {#if oncancel}
      <button class="btn" type="button" onclick={oncancel}>{t('common.cancel')}</button>
    {/if}
    <button class="btn btn-primary" type="submit" disabled={busy}>
      {busy ? t('support.sending') : t('support.send')}
    </button>
  </div>
</form>

<style>
  .cats {
    border: 0;
    padding: 0;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .cats legend {
    margin-bottom: 0.35rem;
  }
  .cat {
    display: inline-flex;
    align-items: center;
    padding: 0.35rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: 999px;
    cursor: pointer;
    font-size: 0.9rem;
  }
  .cat input {
    position: absolute;
    opacity: 0;
    pointer-events: none;
  }
  .cat.active {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }
  .cat:has(input:focus-visible) {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .file {
    flex-direction: row;
    font-weight: 600;
  }
  .file input {
    display: none;
  }
  .actions {
    justify-content: flex-end;
  }
  .wrap {
    flex-wrap: wrap;
    align-items: center;
  }
</style>
