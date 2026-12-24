<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '#lib/i18n/index.ts';
  import Markdown from './Markdown.svelte';

  let {
    value = $bindable(''),
    maxlength,
    label,
    rows = 10,
  }: { value: string; maxlength: number; label: string; rows?: number } = $props();

  let mode = $state<'write' | 'preview'>('write');
  let ta = $state<HTMLTextAreaElement | null>(null);
  const id = `md-${Math.random().toString(36).slice(2, 9)}`;

  async function apply(fn: (sel: string) => { text: string; select?: [number, number] }) {
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const r = fn(value.slice(start, end));
    const next = value.slice(0, start) + r.text + value.slice(end);
    if (next.length > maxlength) return;
    value = next;
    await tick();
    ta.focus();
    const [a, b] = r.select ?? [r.text.length, r.text.length];
    ta.setSelectionRange(start + a, start + b);
  }

  /** Auswahl mit Markierung umschließen, ohne Auswahl Platzhalter einsetzen */
  const wrap = (mark: string, placeholder: string) =>
    apply((sel) => {
      const inner = sel || placeholder;
      return {
        text: mark + inner + mark,
        select: [mark.length, mark.length + inner.length],
      };
    });

  /** Jede ausgewählte Zeile mit einem Präfix versehen (Liste, Überschrift) */
  function prefix(make: (i: number) => string) {
    if (!ta) return;
    // Auswahl auf ganze Zeilen erweitern
    const s = value.lastIndexOf('\n', ta.selectionStart - 1) + 1;
    let e = value.indexOf('\n', ta.selectionEnd);
    if (e === -1) e = value.length;
    ta.setSelectionRange(s, e);
    void apply((sel) => {
      const lines = (sel || t('md.listItem')).split('\n');
      const text = lines
        .map((l, i) => make(i) + l.replace(/^(#{1,3}\s+|[-*•]\s+|\d{1,3}[.)]\s+)/, ''))
        .join('\n');
      return { text };
    });
  }

  const link = () =>
    apply((sel) => {
      const label = sel || t('md.linkText');
      const url = 'https://';
      const text = `[${label}](${url})`;
      return { text, select: [label.length + 3, label.length + 3 + url.length] };
    });

  function onkeydown(e: KeyboardEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const k = e.key.toLowerCase();
    if (k === 'b') {
      e.preventDefault();
      void wrap('**', t('md.bold'));
    } else if (k === 'i') {
      e.preventDefault();
      void wrap('*', t('md.italic'));
    } else if (k === 'k') {
      e.preventDefault();
      void link();
    }
  }

  /** Höhe an den Inhalt anpassen (bis zu einer Obergrenze, danach scrollt das Feld) */
  $effect(() => {
    void value;
    void mode;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight + 2, window.innerHeight * 0.7)}px`;
  });
</script>

<div class="mde">
  <div class="bar">
    <label class="lbl" for={id}>{label}</label>
    <div class="seg" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'write'}
        class={{ active: mode === 'write' }}
        onclick={() => (mode = 'write')}
      >
        {t('md.write')}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={mode === 'preview'}
        class={{ active: mode === 'preview' }}
        onclick={() => (mode = 'preview')}
      >
        {t('md.preview')}
      </button>
    </div>
  </div>
  {#if mode === 'write'}
    <div class="tools" role="toolbar" aria-label={t('md.toolbar')}>
      <button type="button" title={t('md.boldTip')} onclick={() => wrap('**', t('md.bold'))}>
        <strong>B</strong>
      </button>
      <button type="button" title={t('md.italicTip')} onclick={() => wrap('*', t('md.italic'))}>
        <em>I</em>
      </button>
      <button type="button" title={t('md.heading')} onclick={() => prefix(() => '# ')}>H</button>
      <button type="button" title={t('md.list')} onclick={() => prefix(() => '- ')}>• </button>
      <button type="button" title={t('md.olist')} onclick={() => prefix((i) => `${i + 1}. `)}>
        1.
      </button>
      <button type="button" title={t('md.code')} onclick={() => wrap('`', 'Code')}>
        <span class="mono">{'</>'}</span>
      </button>
      <button type="button" title={t('md.linkTip')} onclick={link}>🔗</button>
    </div>
    <textarea
      {id}
      bind:this={ta}
      bind:value
      {maxlength}
      {rows}
      {onkeydown}
      placeholder={t('md.placeholder')}></textarea>
  {:else}
    <div class="preview">
      {#if value.trim()}<Markdown source={value} />{:else}<span class="muted">
          {t('md.empty')}
        </span>{/if}
    </div>
  {/if}
  <div class="foot muted">
    <span>{t('md.hint')}</span>
    <span class={{ warn: value.length > maxlength * 0.9 }}>
      {value.length.toLocaleString('de-DE')} / {maxlength.toLocaleString('de-DE')}
    </span>
  </div>
</div>

<style>
  .mde {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .lbl {
    font-weight: 600;
  }
  .seg {
    display: inline-flex;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .seg button {
    border: 0;
    background: transparent;
    padding: 0.3rem 0.7rem;
    font: inherit;
    font-size: 0.85rem;
    cursor: pointer;
    color: inherit;
  }
  .seg button.active {
    background: var(--primary);
    color: #fff;
  }
  .tools {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
  }
  .tools button {
    min-width: 2.2rem;
    height: 2rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface-2);
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .tools button:hover {
    border-color: var(--primary);
  }
  textarea {
    width: 100%;
    min-height: 10rem;
    resize: vertical;
    font-family: var(--font-mono, monospace);
    font-size: 0.9rem;
    line-height: 1.5;
  }
  .preview {
    min-height: 10rem;
    max-height: 70vh;
    overflow: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
  }
  .foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.78rem;
  }
  .warn {
    color: var(--warning-text);
  }
</style>
