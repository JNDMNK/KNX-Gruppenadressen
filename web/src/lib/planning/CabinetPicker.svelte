<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '#lib/i18n/index.ts';

  /**
   * Verteiler auswählen (angelegte Verteiler als Liste) oder einen neuen anlegen.
   * onpick(name, created): created = true, wenn der Name neu eingegeben wurde.
   */
  let {
    value,
    options,
    label,
    onpick,
  }: {
    value: string;
    options: string[];
    label: string;
    onpick: (name: string, created: boolean) => void;
  } = $props();

  const NEW = '\u0000new';
  let creating = $state(false);
  let draft = $state('');
  let input = $state<HTMLInputElement | null>(null);
  const list = $derived(value && !options.includes(value) ? [...options, value] : options);

  async function startNew() {
    creating = true;
    draft = '';
    await tick();
    input?.focus();
  }

  function commit() {
    const v = draft.trim().slice(0, 60);
    creating = false;
    if (!v) return;
    const known = list.find((c) => c.toLowerCase() === v.toLowerCase());
    onpick(known ?? v, !known);
  }
</script>

{#if creating}
  <span class="cabnew">
    <input
      bind:this={input}
      bind:value={draft}
      maxlength="60"
      placeholder={t('devices.cabinetPlaceholder')}
      aria-label={t('devices.cabinetNew')}
      onkeydown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          creating = false;
        }
      }}
    />
    <button class="btn btn-sm btn-primary" type="button" onclick={commit}>
      {t('devices.cabinetCreate')}
    </button>
    <button
      class="btn btn-sm btn-ghost"
      type="button"
      aria-label={t('common.cancel')}
      onclick={() => (creating = false)}
    >
      ×
    </button>
  </span>
{:else}
  <select
    {value}
    aria-label={label}
    onchange={(e) => {
      const v = e.currentTarget.value;
      if (v === NEW) {
        e.currentTarget.value = value;
        void startNew();
        return;
      }
      onpick(v, false);
    }}
  >
    <option value="">{t('devices.noCabinet')}</option>
    {#each list as c (c)}<option value={c}>{c}</option>{/each}
    <option value={NEW}>+ {t('devices.cabinetNew')} …</option>
  </select>
{/if}

<style>
  .cabnew {
    display: flex;
    gap: 0.3rem;
    align-items: center;
    min-width: 0;
  }
  .cabnew input {
    flex: 1 1 auto;
    min-width: 0;
  }
</style>
