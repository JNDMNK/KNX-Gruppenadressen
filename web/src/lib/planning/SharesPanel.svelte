<script lang="ts">
  import { onMount } from 'svelte';
  import type { ProjectShareView, ProjectVersionView, ShareCommentView } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPatch, apiPost, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatDate, formatDateTime } from '#lib/format.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';
  import { addTask } from './tasks';

  let { editor }: { editor: PlanEditor } = $props();

  const base = $derived(`/api/projects/${editor.project.id}`);
  let shares = $state<ProjectShareView[]>([]);
  let comments = $state<ShareCommentView[]>([]);
  let versions = $state<ProjectVersionView[]>([]);
  let loaded = $state(false);
  let error = $state('');
  let copiedId = $state<string | null>(null);
  let showResolved = $state(false);

  let label = $state('');
  let versionId = $state('');
  let allowComments = $state(true);
  let expires = $state('');
  let busy = $state(false);

  const linkOf = (s: ProjectShareView) => `${location.origin}/s/${s.token}`;
  const open = $derived(comments.filter((c) => !c.resolvedAt));
  const visible = $derived(showResolved ? comments : open);

  async function load() {
    try {
      const [c, s, v] = await Promise.all([
        apiGet<ShareCommentView[]>(`${base}/share-comments`),
        editor.readOnly ? Promise.resolve([]) : apiGet<ProjectShareView[]>(`${base}/shares`),
        editor.readOnly ? Promise.resolve([]) : apiGet<ProjectVersionView[]>(`${base}/versions`),
      ]);
      comments = c;
      shares = s;
      versions = v;
    } catch (e) {
      error = errorMessage(e);
    } finally {
      loaded = true;
    }
  }
  onMount(load);

  async function create(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    busy = true;
    try {
      await editor.flush();
      const s = await apiPost<ProjectShareView>(`${base}/shares`, {
        label,
        versionId: versionId || null,
        allowComments,
        expiresInDays: expires ? Number(expires) : null,
      });
      shares = [s, ...shares];
      label = '';
      void copy(s);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function copy(s: ProjectShareView) {
    try {
      await navigator.clipboard.writeText(linkOf(s));
      copiedId = s.id;
      setTimeout(() => {
        if (copiedId === s.id) copiedId = null;
      }, 2500);
    } catch {
      // Zwischenablage nicht verfügbar: Link steht zum manuellen Kopieren im Feld
    }
  }

  async function toggleComments(s: ProjectShareView) {
    try {
      shares = await apiPatch<ProjectShareView[]>(`${base}/shares/${s.id}`, {
        allowComments: !s.allowComments,
      });
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function revoke(s: ProjectShareView) {
    const ok = await confirmDialog({
      title: t('shares.revokeTitle'),
      message: t('shares.revokeMessage', { name: s.label || t('shares.unnamed') }),
      confirmLabel: t('shares.revoke'),
      danger: true,
    });
    if (!ok) return;
    try {
      shares = await apiDelete<ProjectShareView[]>(`${base}/shares/${s.id}`);
      comments = comments.filter((c) => c.shareId !== s.id);
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function resolve(c: ShareCommentView) {
    try {
      comments = await apiPatch<ShareCommentView[]>(`${base}/share-comments/${c.id}`, {
        resolved: !c.resolvedAt,
      });
    } catch (err) {
      error = errorMessage(err);
    }
  }

  /** Anmerkung als offenen Punkt übernehmen und als erledigt markieren */
  async function toTask(c: ShareCommentView) {
    const roomId = c.roomId && editor.plan.rooms.some((r) => r.id === c.roomId) ? c.roomId : null;
    const text = roomId || !c.roomName ? c.text : `${c.roomName}: ${c.text}`;
    if (!addTask(editor, roomId, text, c.authorName)) return;
    await resolve(c);
    taskMsg = t('shares.taskCreated');
  }
  let taskMsg = $state('');

  async function removeComment(c: ShareCommentView) {
    const ok = await confirmDialog({
      title: t('shares.deleteCommentTitle'),
      message: t('shares.deleteCommentMessage', { name: c.authorName }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      comments = await apiDelete<ShareCommentView[]>(`${base}/share-comments/${c.id}`);
    } catch (err) {
      error = errorMessage(err);
    }
  }
</script>

<div class="stack">
  <div>
    <h2>{t('shares.title')}</h2>
    <p class="muted small">{t('shares.hint')}</p>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if !editor.readOnly}
    <form class="newshare" onsubmit={create}>
      <label>
        {t('shares.label')}
        <input bind:value={label} maxlength="80" placeholder={t('shares.labelPlaceholder')} />
      </label>
      <label>
        {t('shares.content')}
        <select bind:value={versionId}>
          <option value="">{t('shares.current')}</option>
          {#each versions as v (v.id)}
            <option value={v.id}>{t('shares.version', { name: v.name })}</option>
          {/each}
        </select>
      </label>
      <label>
        {t('shares.expires')}
        <select bind:value={expires}>
          <option value="">{t('shares.never')}</option>
          <option value="7">{t('shares.days', { count: 7 })}</option>
          <option value="30">{t('shares.days', { count: 30 })}</option>
          <option value="90">{t('shares.days', { count: 90 })}</option>
        </select>
      </label>
      <label class="check"
        ><input type="checkbox" bind:checked={allowComments} />
        <span>{t('shares.allowComments')}</span></label
      >
      <button class="btn btn-primary" type="submit" disabled={busy}>{t('shares.create')}</button>
    </form>

    {#if loaded && shares.length === 0}
      <p class="muted">{t('shares.empty')}</p>
    {/if}
    <ul class="slist">
      {#each shares as s (s.id)}
        {@const expired = s.expiresAt !== null && s.expiresAt <= Date.now()}
        <li class:expired>
          <div class="shead">
            <strong>{s.label || t('shares.unnamed')}</strong>
            <span class="badge">{s.versionName ? s.versionName : t('shares.currentShort')}</span>
            {#if expired}<span class="badge badge-red">{t('shares.expired')}</span>{/if}
            {#if s.openComments}<span class="badge badge-warn"
                >{t('shares.openCount', { count: s.openComments })}</span
              >{/if}
          </div>
          <div class="linkrow">
            <input
              class="mono link"
              readonly
              value={linkOf(s)}
              aria-label={t('shares.link')}
              onfocus={(e) => e.currentTarget.select()}
            />
            <button class="btn btn-sm" type="button" onclick={() => copy(s)}
              >{copiedId === s.id ? t('shares.copied') : t('shares.copy')}</button
            >
          </div>
          <div class="muted small meta">
            {t('shares.meta', {
              date: formatDate(s.createdAt),
              name: s.createdByName ?? '–',
              views: s.viewCount,
            })}
            {#if s.lastViewedAt}· {t('shares.lastViewed', {
                date: formatDateTime(s.lastViewedAt),
              })}{/if}
            {#if s.expiresAt && !expired}· {t('shares.validUntil', {
                date: formatDate(s.expiresAt),
              })}{/if}
          </div>
          <div class="row actions">
            <label class="check small"
              ><input
                type="checkbox"
                checked={s.allowComments}
                onchange={() => toggleComments(s)}
              />
              <span>{t('shares.allowComments')}</span></label
            >
            <a class="btn btn-sm btn-ghost" href={linkOf(s)} target="_blank" rel="noopener"
              >{t('shares.open')}</a
            >
            <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => revoke(s)}
              >{t('shares.revoke')}</button
            >
          </div>
        </li>
      {/each}
    </ul>
  {/if}

  <div class="chead">
    <h3>{t('shares.comments')} ({open.length})</h3>
    {#if comments.length > open.length}
      <label class="check small"
        ><input type="checkbox" bind:checked={showResolved} />
        <span>{t('shares.showResolved')}</span></label
      >
    {/if}
  </div>
  {#if taskMsg}<div class="alert alert-success small" role="status">{taskMsg}</div>{/if}
  {#if loaded && visible.length === 0}
    <p class="muted small">{t('shares.noComments')}</p>
  {/if}
  <ul class="clist">
    {#each visible as c (c.id)}
      <li class:resolved={!!c.resolvedAt}>
        <div class="chead2">
          <strong>{c.authorName}</strong>
          {#if c.roomName}<span class="badge">{c.roomName}</span>{/if}
          <span class="muted small">{formatDateTime(c.createdAt)}</span>
        </div>
        <p class="ctext">{c.text}</p>
        {#if c.resolvedAt}
          <div class="muted small">
            {t('shares.resolvedBy', {
              name: c.resolvedByName ?? '–',
              date: formatDateTime(c.resolvedAt),
            })}
          </div>
        {/if}
        {#if !editor.readOnly}
          <div class="row actions">
            <button class="btn btn-sm" type="button" onclick={() => resolve(c)}
              >{c.resolvedAt ? t('shares.reopen') : t('shares.resolve')}</button
            >
            {#if !c.resolvedAt}
              <button class="btn btn-sm" type="button" onclick={() => toTask(c)}
                >{t('shares.toTask')}</button
              >
            {/if}
            <button
              class="btn btn-sm btn-ghost danger"
              type="button"
              onclick={() => removeComment(c)}>{t('common.delete')}</button
            >
          </div>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  .small {
    font-size: 0.85rem;
  }
  .newshare {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.6rem;
    align-items: end;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.45rem;
    font-weight: 400;
  }
  .slist,
  .clist {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .slist li,
  .clist li {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .slist li.expired {
    opacity: 0.7;
  }
  .shead,
  .chead2 {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
    align-items: center;
  }
  .linkrow {
    display: flex;
    gap: 0.4rem;
  }
  .link {
    flex: 1;
    min-width: 0;
    font-size: 0.82rem;
  }
  .actions {
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .danger {
    color: var(--danger);
  }
  .chead {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    border-top: 1px solid var(--border);
    padding-top: 0.75rem;
  }
  .ctext {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .clist li.resolved .ctext {
    color: var(--text-muted);
  }
</style>
