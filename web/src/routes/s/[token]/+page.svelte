<script lang="ts">
  import { page } from '$app/state';
  import { onMount } from 'svelte';
  import {
    generatePlan,
    orderedPositions,
    positionLabels,
    type Position,
    type PublicShareComment,
    type PublicShareView,
  } from '@ga-planer/shared';
  import TemplateIcon from '$lib/components/TemplateIcon.svelte';
  import { ApiFailure, apiGet, apiPost, errorMessage } from '$lib/api';
  import { formatDateTime } from '$lib/format';
  import { t } from '$lib/i18n';

  const NAME_KEY = 'ga-planer.shareName';
  const token = $derived(page.params.token ?? '');
  let view = $state<PublicShareView | null>(null);
  let invalid = $state(false);
  let loadError = $state('');
  let showAddresses = $state(false);

  let author = $state('');
  /** Raum-ID des geöffneten Kommentarformulars ('' = allgemein) */
  let formFor = $state<string | null>(null);
  let text = $state('');
  let busy = $state(false);
  let formError = $state('');
  let thanks = $state<string | null>(null);

  onMount(async () => {
    author = localStorage.getItem(NAME_KEY) ?? '';
    try {
      view = await apiGet<PublicShareView>(`/api/share/${encodeURIComponent(token)}`);
      document.title = `${view.projectName} – GA-Planer`;
    } catch (e) {
      if (e instanceof ApiFailure && (e.status === 404 || e.status === 400)) invalid = true;
      else loadError = errorMessage(e);
    }
  });

  const result = $derived(view ? generatePlan(view.plan) : null);

  interface RoomBlock {
    id: string | null;
    name: string;
    positions: Position[];
  }
  interface FloorBlock {
    id: string;
    name: string;
    blocks: RoomBlock[];
  }

  /** Gebäude in der Planungsreihenfolge: Zentral, dann Geschosse mit Räumen */
  const building = $derived.by((): FloorBlock[] => {
    if (!view) return [];
    const plan = view.plan;
    const ordered = orderedPositions(plan);
    const byRoom = (id: string) => ordered.filter((p) => p.roomId === id);
    const out: FloorBlock[] = [];
    const central = ordered.filter((p) => !p.roomId && !p.floorId);
    if (central.length) {
      out.push({
        id: 'central',
        name: t('share.central'),
        blocks: [{ id: null, name: '', positions: central }],
      });
    }
    for (const f of plan.floors) {
      const blocks: RoomBlock[] = [];
      const floorLevel = ordered.filter((p) => !p.roomId && p.floorId === f.id);
      if (floorLevel.length)
        blocks.push({ id: null, name: t('share.wholeFloor'), positions: floorLevel });
      for (const r of plan.rooms.filter((x) => x.floorId === f.id)) {
        blocks.push({ id: r.id, name: r.name, positions: byRoom(r.id) });
      }
      if (blocks.length) out.push({ id: f.id, name: f.name, blocks });
    }
    const floorIds = new Set(plan.floors.map((f) => f.id));
    const loose = plan.rooms.filter((r) => !r.floorId || !floorIds.has(r.floorId));
    if (loose.length) {
      out.push({
        id: 'loose',
        name: t('share.otherRooms'),
        blocks: loose.map((r) => ({ id: r.id, name: r.name, positions: byRoom(r.id) })),
      });
    }
    return out;
  });

  const addressesOf = (positionId: string, instance: number) =>
    (result?.addresses ?? []).filter(
      (a) => a.kind === 'object' && a.positionId === positionId && a.instance === instance,
    );

  const commentsFor = (roomId: string | null): PublicShareComment[] =>
    (view?.comments ?? []).filter((c) => c.roomId === roomId);

  function openForm(roomId: string | null) {
    formFor = roomId ?? '';
    text = '';
    formError = '';
    thanks = null;
  }

  async function send(e: SubmitEvent) {
    e.preventDefault();
    if (!view || formFor === null) return;
    busy = true;
    formError = '';
    try {
      const comments = await apiPost<PublicShareComment[]>(
        `/api/share/${encodeURIComponent(token)}/comments`,
        { authorName: author, roomId: formFor || null, text },
      );
      view.comments = comments;
      localStorage.setItem(NAME_KEY, author.trim());
      thanks = formFor;
      formFor = null;
      text = '';
    } catch (err) {
      formError = errorMessage(err);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:head>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

{#snippet commentBlock(roomId: string | null)}
  {@const list = commentsFor(roomId)}
  {#if list.length}
    <ul class="comments">
      {#each list as c (c.id)}
        <li class:resolved={c.resolved}>
          <div class="chead">
            <strong>{c.authorName}</strong>
            <span class="muted small">{formatDateTime(c.createdAt)}</span>
            {#if c.resolved}<span class="badge badge-green">{t('share.resolved')}</span>{/if}
          </div>
          <p>{c.text}</p>
        </li>
      {/each}
    </ul>
  {/if}
  {#if view?.allowComments}
    {#if thanks === (roomId ?? '')}
      <p class="thanks small" role="status">{t('share.thanks')}</p>
    {/if}
    {#if formFor === (roomId ?? '')}
      <form class="cform" onsubmit={send}>
        <label>
          {t('share.yourName')}
          <input bind:value={author} required maxlength="80" autocomplete="name" />
        </label>
        <label>
          {t('share.comment')}
          <textarea bind:value={text} required maxlength="2000" rows="3"></textarea>
        </label>
        {#if formError}<div class="alert alert-error small" role="alert">{formError}</div>{/if}
        <div class="row">
          <button class="btn btn-sm btn-primary" type="submit" disabled={busy}
            >{t('share.send')}</button
          >
          <button class="btn btn-sm" type="button" onclick={() => (formFor = null)}
            >{t('common.cancel')}</button
          >
        </div>
      </form>
    {:else}
      <button class="btn btn-sm btn-ghost addc" type="button" onclick={() => openForm(roomId)}
        >💬 {roomId ? t('share.commentRoom') : t('share.commentGeneral')}</button
      >
    {/if}
  {/if}
{/snippet}

<main class="share">
  {#if invalid}
    <div class="card center-card">
      <h1>{t('share.invalidTitle')}</h1>
      <p class="muted">{t('share.invalidText')}</p>
    </div>
  {:else if loadError}
    <div class="alert alert-error" role="alert">{loadError}</div>
  {:else if !view}
    <p class="muted">{t('app.loading')}</p>
  {:else}
    <header class="card head">
      <div class="brand muted small">GA-Planer · {t('share.readOnly')}</div>
      <h1>{view.projectName}</h1>
      {#if view.customer}<div>{view.customer}</div>{/if}
      <div class="muted small">
        {view.versionName
          ? t('share.versionOf', { name: view.versionName, date: formatDateTime(view.updatedAt) })
          : t('share.currentOf', { date: formatDateTime(view.updatedAt) })}
        · {t('share.addressCount', { count: result?.addresses.length ?? 0 })}
      </div>
      <p class="intro">
        {view.allowComments ? t('share.introComments') : t('share.intro')}
      </p>
      <label class="check small"
        ><input type="checkbox" bind:checked={showAddresses} />
        <span>{t('share.showAddresses')}</span></label
      >
    </header>

    {#each building as f (f.id)}
      <section class="floor">
        <h2>{f.name}</h2>
        {#each f.blocks as b, bi (b.id ?? `${f.id}-${bi}`)}
          <article class="card room">
            {#if b.name}<h3>{b.name}</h3>{/if}
            {#if b.positions.length === 0}
              <p class="muted small">{t('share.noFunctions')}</p>
            {:else}
              <ul class="fns">
                {#each b.positions as p (p.id)}
                  {@const labels = positionLabels(view.plan, p)}
                  <li>
                    <span class="ic" style="color: {p.template.color}"
                      ><TemplateIcon name={p.template.icon} size={20} /></span
                    >
                    <div class="fbody">
                      <div>
                        <strong>{p.template.name}</strong>
                        {#if p.count > 1}<span class="muted">× {p.count}</span>{/if}
                      </div>
                      {#if labels.some((l) => l !== labels[0]) || p.count > 1}
                        <div class="muted small">{labels.join(' · ')}</div>
                      {/if}
                      {#if p.note}<div class="note small">{p.note}</div>{/if}
                      {#if showAddresses}
                        {#each labels as _l, i (i)}
                          <ul class="addrs">
                            {#each addressesOf(p.id, i + 1) as a (a.key)}
                              <li><span class="mono">{a.text}</span> {a.name}</li>
                            {/each}
                          </ul>
                        {/each}
                      {/if}
                    </div>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if b.id}{@render commentBlock(b.id)}{/if}
          </article>
        {/each}
      </section>
    {/each}

    <section class="card room">
      <h3>{t('share.general')}</h3>
      {@render commentBlock(null)}
    </section>
    <footer class="muted small foot">{t('share.footer')}</footer>
  {/if}
</main>

<style>
  .share {
    max-width: 52rem;
    margin: 0 auto;
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .center-card {
    margin-top: 15vh;
    text-align: center;
  }
  .head h1 {
    margin: 0.2rem 0;
  }
  .brand {
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .intro {
    margin: 0.75rem 0 0.5rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.45rem;
    font-weight: 400;
  }
  .floor {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .floor h2 {
    margin: 0.5rem 0 0;
    font-size: 1.2rem;
  }
  .room {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .room h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  .fns {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.55rem;
  }
  .fns > li {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
  }
  .ic {
    flex: none;
    margin-top: 0.1rem;
  }
  .fbody {
    min-width: 0;
    flex: 1;
  }
  .note {
    color: var(--text-muted);
    font-style: italic;
  }
  .addrs {
    list-style: none;
    margin: 0.2rem 0 0;
    padding: 0;
    font-size: 0.82rem;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .addrs .mono {
    color: var(--text);
    margin-right: 0.35rem;
  }
  .comments {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .comments li {
    background: var(--surface-2);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.65rem;
  }
  .comments li.resolved p {
    color: var(--text-muted);
  }
  .comments p {
    margin: 0.2rem 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .chead {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .cform {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    border-top: 1px solid var(--border);
    padding-top: 0.6rem;
  }
  .addc {
    align-self: flex-start;
  }
  .thanks {
    color: var(--success, var(--primary));
    margin: 0;
  }
  .foot {
    text-align: center;
    padding: 1rem 0 2rem;
  }
</style>
