<script lang="ts">
  import type { Snippet } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import ThemeSwitcher from './ThemeSwitcher.svelte';

  let { title, children }: { title: string; children: Snippet } = $props();
</script>

<div class="wrap">
  <div class="top">
    <div class="brand">
      <img src="/icons/icon.svg" alt="" width="40" height="40" />
      <div>
        <strong>{t('app.name')}</strong>
        <small>{t('app.tagline')}</small>
      </div>
    </div>
    <ThemeSwitcher />
  </div>
  <section class="card">
    <h1>{title}</h1>
    {@render children()}
  </section>
  <small class="muted mono version">{t('app.version', { version: __APP_VERSION__ })}</small>
</div>

<style>
  .wrap {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1.25rem;
    max-width: 440px;
    margin: 0 auto;
    padding: 1.5rem 1rem;
  }
  .top {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .brand {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }
  .brand div {
    display: flex;
    flex-direction: column;
  }
  .brand small {
    color: var(--text-muted);
  }
  .version {
    text-align: center;
    font-size: 0.8rem;
  }
</style>
