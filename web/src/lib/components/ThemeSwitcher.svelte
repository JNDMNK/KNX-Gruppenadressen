<script lang="ts">
  import { t } from '#lib/i18n/index.ts';
  import { theme, type ThemeChoice } from '#lib/theme.svelte.ts';
  import Icon from './Icon.svelte';

  const options: { value: ThemeChoice; icon: string }[] = [
    { value: 'system', icon: 'monitor' },
    { value: 'light', icon: 'sun' },
    { value: 'dark', icon: 'moon' },
  ];
</script>

<div class="switch" role="radiogroup" aria-label={t('theme.label')}>
  {#each options as opt (opt.value)}
    <button
      type="button"
      role="radio"
      aria-checked={theme.choice === opt.value}
      title={t(`theme.${opt.value}`)}
      class={{ active: theme.choice === opt.value }}
      onclick={() => theme.set(opt.value)}
    >
      <Icon name={opt.icon} size={18} />
      <span class="sr-only">{t(`theme.${opt.value}`)}</span>
    </button>
  {/each}
</div>

<style>
  .switch {
    display: inline-flex;
    border: 1px solid color-mix(in srgb, currentColor 30%, transparent);
    border-radius: 999px;
    padding: 2px;
    gap: 2px;
  }
  button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 999px;
    border: 0;
    background: transparent;
    color: inherit;
    cursor: pointer;
    opacity: 0.75;
  }
  button.active {
    background: color-mix(in srgb, currentColor 18%, transparent);
    opacity: 1;
  }
</style>
