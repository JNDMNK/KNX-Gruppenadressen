<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import { push } from '#lib/push.svelte.ts';
  import { localErrorMessage } from '#lib/support.svelte.ts';

  let { collapsible = false }: { collapsible?: boolean } = $props();
  let error = $state('');
  let message = $state('');

  onMount(() => {
    void push.init();
  });

  async function toggle() {
    error = '';
    message = '';
    try {
      if (push.subscribed) await push.disable();
      else {
        await push.enable();
        message = t('push.enabled');
      }
    } catch (e) {
      error = localErrorMessage(e);
    }
  }

  async function test() {
    error = '';
    message = '';
    try {
      const sent = await push.test();
      message = sent ? t('push.testSent') : t('push.testNone');
    } catch (e) {
      error = localErrorMessage(e);
    }
  }
</script>

{#snippet body()}
  <p class="hint">{t('push.text')}</p>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message}<div class="alert alert-success" role="status">{message}</div>{/if}
  {#if push.needsInstall}
    <p class="alert alert-warning">{t('push.iosInstall')}</p>
  {:else if !push.supported}
    <p class="muted">{t('push.unsupported')}</p>
  {:else if push.permission === 'denied'}
    <p class="muted">{t('push.denied')}</p>
  {:else}
    <div class="row wrap">
      <button
        class="btn {push.subscribed ? '' : 'btn-primary'}"
        type="button"
        disabled={push.busy}
        onclick={toggle}
      >
        {push.subscribed ? t('push.disable') : t('push.enable')}
      </button>
      {#if push.subscribed}
        <button class="btn" type="button" onclick={test}>{t('push.test')}</button>
        <span class="badge badge-green">{t('push.active')}</span>
      {/if}
    </div>
  {/if}
{/snippet}

{#if collapsible}
  <details class="card fold">
    <summary
      ><h2>{t('push.title')}</h2>
      {#if push.subscribed}<span class="badge badge-green">{t('push.active')}</span>{/if}</summary
    >
    <div class="stack foldbody">{@render body()}</div>
  </details>
{:else}
  <section class="card stack">
    <h2>{t('push.title')}</h2>
    {@render body()}
  </section>
{/if}

<style>
  .wrap {
    flex-wrap: wrap;
    align-items: center;
  }
</style>
