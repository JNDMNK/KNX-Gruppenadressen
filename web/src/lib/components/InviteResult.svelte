<script lang="ts">
  import type { InvitationCreated } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';

  let { result, onclose }: { result: InvitationCreated; onclose?: () => void } = $props();
  let copied = $state(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(result.link);
      copied = true;
      setTimeout(() => (copied = false), 2000);
    } catch {
      /* Zwischenablage nicht verfügbar – Link bleibt markierbar */
    }
  }
</script>

<div class="alert {result.mailSent ? 'alert-success' : 'alert-warning'} stack" role="status">
  <div>
    {#if result.mailSent}
      {t('invite.mailSent', { email: result.invitation.email })}
    {:else if result.mailError === 'smtp_not_configured'}
      {t('invite.noSmtp')}
    {:else}
      {t('invite.mailFailed')}
    {/if}
  </div>
  <div class="link-row">
    <input
      readonly
      value={result.link}
      aria-label={t('invite.link')}
      onfocus={(e) => e.currentTarget.select()}
      class="mono"
    />
    <button class="btn btn-sm" type="button" onclick={copy}>
      {copied ? t('common.copied') : t('common.copy')}
    </button>
    {#if onclose}<button class="btn btn-sm btn-ghost" type="button" onclick={onclose}>
        {t('common.close')}
      </button>{/if}
  </div>
  <small>{t('invite.linkOnce')}</small>
</div>

<style>
  .link-row {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .link-row input {
    flex: 1 1 260px;
    font-size: 0.85rem;
    min-height: 36px;
  }
</style>
