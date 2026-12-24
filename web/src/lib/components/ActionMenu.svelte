<script lang="ts" module>
  export interface ActionItem {
    label: string;
    onclick: () => void;
    danger?: boolean;
  }
</script>

<script lang="ts">
  /** Menü „⋯“ mit Aktionen; fest positioniert, damit scrollende Tabellen es nicht abschneiden */

  let { items, label }: { items: ActionItem[]; label: string } = $props();

  let open = $state(false);
  let btn = $state<HTMLButtonElement | null>(null);
  let menu = $state<HTMLDivElement | null>(null);
  let scrollAt = 0;
  let pos = $state<{ top: number | null; bottom: number | null; right: number }>({
    top: 0,
    bottom: null,
    right: 0,
  });

  function toggle() {
    if (open || !btn) {
      open = false;
      return;
    }
    const r = btn.getBoundingClientRect();
    // Menü (min. 13rem) bleibt links im Bild, auch wenn der Knopf weit links steht
    const width = 13 * 16 + 8;
    const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - width - 8));
    const height = 12 + items.length * 44;
    pos =
      r.bottom + height > window.innerHeight
        ? { top: null, bottom: window.innerHeight - r.top + 4, right }
        : { top: r.bottom + 4, bottom: null, right };
    scrollAt = window.scrollY;
    open = true;
  }
</script>

<svelte:window
  onclick={(e) => {
    const el = e.target as Node;
    if (open && !menu?.contains(el) && !btn?.contains(el)) open = false;
  }}
  onkeydown={(e) => {
    if (open && e.key === 'Escape') {
      open = false;
      btn?.focus();
    }
  }}
  onscroll={() => {
    if (open && Math.abs(window.scrollY - scrollAt) > 40) open = false;
  }}
  onresize={() => (open = false)}
/>

{#if items.length}
  <button
    bind:this={btn}
    class="btn btn-sm btn-ghost morebtn"
    type="button"
    aria-haspopup="menu"
    aria-expanded={open}
    aria-label={label}
    title={label}
    onclick={toggle}
  >
    ⋯
  </button>
  {#if open}
    <div
      bind:this={menu}
      class="actmenu"
      role="menu"
      style:top={pos.top === null ? null : `${pos.top}px`}
      style:bottom={pos.bottom === null ? null : `${pos.bottom}px`}
      style:right={`${pos.right}px`}
    >
      {#each items as it (it.label)}
        <button
          class={['btn btn-sm btn-ghost', { danger: it.danger }]}
          type="button"
          role="menuitem"
          onclick={() => {
            open = false;
            it.onclick();
          }}
        >
          {it.label}
        </button>
      {/each}
    </div>
  {/if}
{/if}

<style>
  .morebtn {
    font-size: 1.2rem;
    line-height: 1;
    min-width: 2.4rem;
  }
  .actmenu {
    position: fixed;
    z-index: 50;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    min-width: 13rem;
    padding: 0.3rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm, 8px);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18);
    text-align: left;
  }
  .actmenu .btn {
    justify-content: flex-start;
    width: 100%;
  }
  .danger {
    color: var(--danger);
  }
</style>
