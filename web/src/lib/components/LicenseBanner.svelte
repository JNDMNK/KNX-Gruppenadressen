<script lang="ts">
  import { LICENSE_WARN_DAYS } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import { session } from '#lib/session.svelte.ts';

  const lic = $derived(session.user?.license);
  const isAdmin = $derived(session.user?.companyRole === 'admin');
  const text = $derived.by(() => {
    if (!lic || lic.exempt) return '';
    if (lic.expired) return t('license.bannerExpired');
    if (lic.daysLeft === null) return '';
    if (lic.plan === 'trial') return t('license.bannerTrial', { count: lic.daysLeft });
    if (lic.daysLeft <= LICENSE_WARN_DAYS) return t('license.bannerSoon', { count: lic.daysLeft });
    return '';
  });
</script>

{#if text}
  <div
    class={[
      'lic',
      { bad: lic?.expired, soon: !lic?.expired && (lic?.daysLeft ?? 99) <= LICENSE_WARN_DAYS },
    ]}
    role="status"
  >
    <span>{text}</span>
    {#if isAdmin}
      <a class="btn btn-sm" href="/company#license">{t('license.bannerAction')}</a>
    {:else}
      <span class="muted">{t('license.bannerMember')}</span>
    {/if}
  </div>
{/if}

<style>
  .lic {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    padding: 0.55rem 0.85rem;
    margin-bottom: 1rem;
    border-radius: var(--radius);
    background: var(--surface-2);
    border: 1px solid var(--border);
    font-size: 0.92rem;
  }
  .lic.soon {
    background: var(--warning-bg);
    color: var(--warning-text);
    border-color: transparent;
  }
  .lic.bad {
    background: var(--danger-bg);
    color: var(--danger);
    border-color: transparent;
  }
  .lic .muted {
    color: inherit;
    opacity: 0.8;
  }
</style>
