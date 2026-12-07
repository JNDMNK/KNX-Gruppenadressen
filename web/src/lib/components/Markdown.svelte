<script lang="ts">
  import { renderMarkdown } from '@ga-planer/shared';

  let { source }: { source: string } = $props();
  // renderMarkdown escaped jeden Text und erzeugt nur eine feste, sichere Auswahl an Tags
  const html = $derived(renderMarkdown(source));
</script>

<div class="md">
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html html}
</div>

<style>
  .md {
    overflow-wrap: anywhere;
    line-height: 1.5;
  }
  .md :global(p),
  .md :global(ul),
  .md :global(ol) {
    margin: 0 0 0.5rem;
  }
  .md :global(ul),
  .md :global(ol) {
    padding-left: 1.3rem;
  }
  .md :global(h4),
  .md :global(h5),
  .md :global(h6) {
    margin: 0.6rem 0 0.3rem;
    line-height: 1.3;
  }
  .md :global(h4) {
    font-size: 1.15em;
  }
  .md :global(h5) {
    font-size: 1.05em;
  }
  .md :global(h6) {
    font-size: 0.95em;
  }
  .md :global(:first-child) {
    margin-top: 0;
  }
  .md :global(:last-child) {
    margin-bottom: 0;
  }
  .md :global(code) {
    font-family: var(--font-mono, monospace);
    font-size: 0.88em;
    background: var(--surface-2);
    padding: 0.05rem 0.3rem;
    border-radius: 4px;
  }
  .md :global(hr) {
    border: 0;
    border-top: 1px solid var(--border);
    margin: 0.6rem 0;
  }
  .md :global(a) {
    color: var(--primary);
  }
</style>
