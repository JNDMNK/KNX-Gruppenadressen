<script lang="ts">
  import { findDpt, normalizeDpt } from '@ga-planer/shared';
  import { t } from '$lib/i18n';

  let {
    value = $bindable(''),
    disabled = false,
    id,
  }: { value: string; disabled?: boolean; id?: string } = $props();

  const info = $derived(findDpt(value));

  function onchange(e: Event & { currentTarget: HTMLInputElement }) {
    value = normalizeDpt(e.currentTarget.value);
  }
</script>

<div class="dpt">
  <input
    {id}
    class="mono"
    list="gap-dpt-list"
    {value}
    {disabled}
    {onchange}
    placeholder={t('fn.dptSearch')}
    autocomplete="off"
    spellcheck="false"
    aria-describedby={id ? `${id}-name` : undefined}
  />
  <small id={id ? `${id}-name` : undefined} class="muted"
    >{info ? `${info.name} · ${info.size}` : ' '}</small
  >
</div>

<style>
  .dpt {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
  }
  small {
    font-size: 0.75rem;
    min-height: 1em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
</style>
