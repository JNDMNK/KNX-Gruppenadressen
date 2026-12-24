<script lang="ts">
  import { diffIsEmpty, type DiffAddress, type PlanDiff } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';

  let { diff }: { diff: PlanDiff } = $props();

  const LIMIT = 150;
  const s = $derived(diff.summary);
  const empty = $derived(diffIsEmpty(diff));
</script>

{#snippet addr(a: DiffAddress)}
  <span class="ga mono">{a.text}</span>
  <span class="nm">{a.name}</span>
  {#if a.dpt}<span class="dpt mono">{a.dpt.replace(/^DPST-(\d+)-(\d+)$/, '$1.$2')}</span>{/if}
{/snippet}

{#snippet list(kind: 'added' | 'removed', items: DiffAddress[])}
  {#if items.length}
    <h4 class="sec {kind}">{t(`versions.${kind}`)} ({items.length})</h4>
    <ul class="rows">
      {#each items.slice(0, LIMIT) as a (a.key)}
        <li class={kind}>
          <span class="sign" aria-hidden="true">{kind === 'added' ? '+' : '−'}</span>
          {@render addr(a)}
        </li>
      {/each}
    </ul>
    {#if items.length > LIMIT}<p class="muted small">
        {t('versions.more', { count: items.length - LIMIT })}
      </p>{/if}
  {/if}
{/snippet}

<div class="diff stack">
  {#if empty}
    <p class="muted">{t('versions.noDiff')}</p>
  {:else}
    <div class="chips">
      {#if s.added}<span class="chip added">{t('versions.sumAdded', { count: s.added })}</span>{/if}
      {#if s.removed}<span class="chip removed">
          {t('versions.sumRemoved', { count: s.removed })}
        </span>{/if}
      {#if s.moved}<span class="chip">{t('versions.sumMoved', { count: s.moved })}</span>{/if}
      {#if s.renamed}<span class="chip">{t('versions.sumRenamed', { count: s.renamed })}</span>{/if}
      {#if s.dptChanged}<span class="chip">
          {t('versions.sumDpt', { count: s.dptChanged })}
        </span>{/if}
      <span class="chip muted">{t('versions.sumUnchanged', { count: s.unchanged })}</span>
    </div>
    <p class="muted small">
      {t('versions.sumTotal', { before: s.totalBefore, after: s.totalAfter })}
      {#if s.reservesBefore !== s.reservesAfter}
        · {t('versions.sumReserves', { before: s.reservesBefore, after: s.reservesAfter })}
      {/if}
    </p>
    {#if s.roomsAdded.length}<p class="small">
        {t('versions.roomsAdded', { rooms: s.roomsAdded.join(', ') })}
      </p>{/if}
    {#if s.roomsRemoved.length}<p class="small">
        {t('versions.roomsRemoved', { rooms: s.roomsRemoved.join(', ') })}
      </p>{/if}

    {@render list('added', diff.added)}
    {@render list('removed', diff.removed)}

    {#if diff.changed.length}
      <h4 class="sec">{t('versions.changed')} ({diff.changed.length})</h4>
      <ul class="rows">
        {#each diff.changed.slice(0, LIMIT) as c (c.key)}
          <li class="changed">
            <span class="sign" aria-hidden="true">~</span>
            <span class="ga mono">
              {#if c.fields.includes('address')}
                <s class="old">{c.before.text}</s> {c.after.text}
              {:else}{c.after.text}{/if}
            </span>
            <span class="nm">
              {#if c.fields.includes('name')}
                <s class="old">{c.before.name}</s><br />{c.after.name}
              {:else}{c.after.name}{/if}
            </span>
            <span class="fields">
              {#each c.fields as f (f)}<span class="tag">{t(`versions.field_${f}`)}</span>{/each}
              {#if c.fields.includes('dpt')}
                <span class="mono small">{c.before.dpt || '–'} → {c.after.dpt || '–'}</span>
              {/if}
            </span>
          </li>
        {/each}
      </ul>
      {#if diff.changed.length > LIMIT}<p class="muted small">
          {t('versions.more', { count: diff.changed.length - LIMIT })}
        </p>{/if}
    {/if}
  {/if}
</div>

<style>
  .diff {
    gap: 0.6rem;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .chip {
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 0.15rem 0.6rem;
    font-size: 0.85rem;
    font-weight: 600;
  }
  .chip.added {
    color: var(--success-text);
    border-color: currentColor;
  }
  .chip.removed {
    color: var(--danger);
    border-color: currentColor;
  }
  .small {
    font-size: 0.85rem;
  }
  .sec {
    margin: 0.5rem 0 0;
    font-size: 0.95rem;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .rows li {
    display: grid;
    grid-template-columns: 1rem minmax(4.5rem, auto) minmax(0, 1fr) auto;
    gap: 0.5rem;
    align-items: baseline;
    padding: 0.35rem 0;
    border-bottom: 1px solid var(--border);
    font-size: 0.9rem;
  }
  .sign {
    font-weight: 700;
    text-align: center;
  }
  li.added .sign {
    color: var(--success-text);
  }
  li.removed .sign,
  li.removed .nm,
  li.removed .ga {
    color: var(--danger);
  }
  li.changed .sign {
    color: var(--warning-text);
  }
  .mono {
    font-family: var(--font-mono);
  }
  .nm {
    overflow-wrap: anywhere;
  }
  .dpt {
    font-size: 0.8rem;
    color: var(--text-muted);
  }
  .old {
    color: var(--text-muted);
  }
  .fields {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem;
    justify-content: flex-end;
    align-items: baseline;
  }
  .tag {
    font-size: 0.75rem;
    background: var(--surface-2);
    border-radius: 4px;
    padding: 0 0.35rem;
  }
  @media (max-width: 520px) {
    .rows li {
      grid-template-columns: 1rem minmax(0, 1fr);
    }
    .rows li > :nth-child(n + 3) {
      grid-column: 2;
    }
    .fields {
      justify-content: flex-start;
    }
  }
</style>
