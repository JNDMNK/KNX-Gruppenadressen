<script lang="ts">
  import CopyProjectDialog from './CopyProjectDialog.svelte';
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import type {
    GuidelineSummary,
    ProjectDetail,
    ProjectSharing,
    TemplatesOverview,
  } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPatch, errorMessage } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let { editor, onguideline }: { editor: PlanEditor; onguideline: () => void } = $props();

  const p = $derived(editor.project);
  const plan = $derived(editor.plan);
  const ro = $derived(editor.readOnly);
  const owner = $derived(p.access === 'owner');

  const init = (() => editor.project)();
  let name = $state(init.name);
  let customer = $state(init.customer);
  let notes = $state(init.notes);
  let msg = $state('');
  let error = $state('');
  let guidelines = $state<GuidelineSummary[]>([]);

  const hasFixed = $derived(
    plan.freeAddresses.length > 0 || Object.values(plan.overrides).some((o) => o.address),
  );
  const middles = $derived(
    editor.result.tree.flatMap((n) =>
      n.middles.map((m) => ({
        key: `${n.main}/${m.middle}`,
        label: `${n.main}/${m.middle}`,
        name: m.name,
      })),
    ),
  );

  onMount(async () => {
    if (!owner) return;
    try {
      const o = await apiGet<TemplatesOverview>('/api/templates');
      guidelines = o.guidelines.filter((g) => g.usable || g.id === p.guidelineId);
    } catch {
      /* optional */
    }
  });

  function apply(d: ProjectDetail) {
    Object.assign(editor.project, {
      name: d.name,
      customer: d.customer,
      notes: d.notes,
      sharing: d.sharing,
      archived: d.archived,
      guidelineId: d.guidelineId,
      guidelineName: d.guidelineName,
    });
  }

  async function patch(body: Record<string, unknown>) {
    error = msg = '';
    try {
      // offene Planänderungen zuerst speichern (PATCH kann den Plan anpassen)
      await editor.flush();
      const d = await apiPatch<ProjectDetail>(`/api/projects/${p.id}`, body);
      apply(d);
      return d;
    } catch (e) {
      error = errorMessage(e);
      return null;
    }
  }

  async function saveMeta(e: SubmitEvent) {
    e.preventDefault();
    if (await patch({ name, customer, notes })) msg = t('plan.metaSaved');
  }

  async function changeGuideline(id: string) {
    const d = await patch({ guidelineId: id || null });
    if (d) {
      // Server ergänzt ggf. Hauptgruppen → Plan übernehmen (Revision unverändert)
      editor.plan.mainGroups = d.plan.mainGroups;
      editor.plan.addressScheme = d.plan.addressScheme;
      onguideline();
    }
  }

  async function changeSharing(s: ProjectSharing) {
    if (await patch({ sharing: s })) msg = t('common.saved');
  }

  let copying = $state(false);

  async function archive() {
    if (await patch({ archived: !p.archived })) await goto('/projects');
  }

  async function remove() {
    const ok = await confirmDialog({
      title: t('projects.deleteTitle'),
      message: t('projects.deleteConfirm', { name: p.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/projects/${p.id}`);
      await goto('/projects');
    } catch (e) {
      error = errorMessage(e);
    }
  }

  function addMainGroup() {
    const used = new Set(plan.mainGroups.map((m) => m.number));
    let n = 0;
    while (used.has(n) && n < 31) n++;
    editor.change((d) => {
      d.mainGroups.push({ number: n, name: `Hauptgruppe ${n}` });
      d.mainGroups.sort((a, b) => a.number - b.number);
    });
  }
</script>

<div class="stack panel">
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if msg}<div class="alert alert-success" role="status">{msg}</div>{/if}

  <form class="sec" onsubmit={saveMeta}>
    <h3>{t('plan.general')}</h3>
    <fieldset class="stack" disabled={ro}>
      <div class="grid2">
        <label>
          {t('projects.name')}
          <input bind:value={name} required maxlength="120" />
        </label>
        <label>
          {t('projects.customer')}
          <input bind:value={customer} maxlength="120" />
        </label>
      </div>
      <label>
        {t('projects.notes')}
        <textarea bind:value={notes} rows="3" maxlength="5000"></textarea>
      </label>
      <div><button class="btn btn-primary" type="submit">{t('common.save')}</button></div>
    </fieldset>
  </form>

  <section class="sec">
    <h3>{t('plan.access')}</h3>
    {#if owner}
      <div class="grid2">
        <label>
          {t('projects.guideline')}
          <select
            value={p.guidelineId ?? ''}
            onchange={(e) => changeGuideline(e.currentTarget.value)}
          >
            <option value="">{t('projects.noGuideline')}</option>
            {#each guidelines as g (g.id)}
              <option value={g.id}
                >{g.name}{g.scope === 'personal'
                  ? ` (${t('templates.badgePersonal')})`
                  : ''}</option
              >
            {/each}
            {#if p.guidelineId && !guidelines.some((g) => g.id === p.guidelineId)}
              <option value={p.guidelineId}>{p.guidelineName}</option>
            {/if}
          </select>
        </label>
        {#if p.canShare}
          <label>
            {t('projects.sharing')}
            <select
              value={p.sharing}
              onchange={(e) => changeSharing(e.currentTarget.value as ProjectSharing)}
            >
              <option value="private">{t('projects.sharing_private')}</option>
              <option value="company_read">{t('projects.sharing_company_read')}</option>
              <option value="company_write">{t('projects.sharing_company_write')}</option>
            </select>
            <span class="hint">{t('projects.sharingHint')}</span>
          </label>
        {/if}
      </div>
    {:else}
      <p class="muted">
        {t('projects.guideline')}: {p.guidelineName ?? '–'} · {t('projects.owner', {
          name: p.ownerName,
        })}
      </p>
    {/if}
  </section>

  <fieldset class="sec" disabled={ro}>
    <h3>{t('plan.addressing')}</h3>
    <div class="grid2">
      <label>
        {t('plan.scheme')}
        <select
          value={plan.addressScheme}
          disabled={hasFixed}
          onchange={(e) =>
            editor.change(
              (d) => (d.addressScheme = e.currentTarget.value as 'three_level' | 'two_level'),
            )}
        >
          <option value="three_level">{t('templates.scheme_three_level')}</option>
          <option value="two_level">{t('templates.scheme_two_level')}</option>
        </select>
        {#if hasFixed}<span class="hint">{t('plan.schemeLocked')}</span>{/if}
      </label>
      <label>
        {t('plan.firstSub')}
        <input
          type="number"
          min="0"
          max="255"
          value={plan.firstSub}
          oninput={(e) =>
            editor.change(
              (d) => (d.firstSub = Math.max(0, Math.min(255, Number(e.currentTarget.value) || 0))),
              'firstSub',
            )}
        />
        <span class="hint">{t('plan.firstSubHint')}</span>
      </label>
    </div>
  </fieldset>

  <fieldset class="sec" disabled={ro}>
    <h3>{t('plan.mainGroups')}</h3>
    <div class="mglist">
      {#each plan.mainGroups as mg, i (mg.number)}
        <div class="mgrow">
          <span class="mono num">{mg.number}</span>
          <input
            value={mg.name}
            maxlength="80"
            aria-label={t('fields.name')}
            oninput={(e) => {
              const v = e.currentTarget.value.trim();
              if (v) editor.change((d) => (d.mainGroups[i]!.name = v), `mg-${mg.number}`);
            }}
          />
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-label={t('common.delete')}
            onclick={() =>
              editor.change(
                (d) => (d.mainGroups = d.mainGroups.filter((x) => x.number !== mg.number)),
              )}>✕</button
          >
        </div>
      {/each}
    </div>
    <div>
      <button class="btn btn-sm" type="button" onclick={addMainGroup}
        >+ {t('templates.addMainGroup')}</button
      >
    </div>
  </fieldset>

  {#if plan.addressScheme === 'three_level' && middles.length}
    <fieldset class="sec" disabled={ro}>
      <h3>{t('plan.groupNames')}</h3>
      <p class="hint">{t('plan.groupNamesHint')}</p>
      <div class="mglist">
        {#each middles as m (m.key)}
          <div class="mgrow">
            <span class="mono num">{m.label}</span>
            <input
              value={plan.groupNames[m.key] ?? ''}
              placeholder={m.name}
              maxlength="80"
              aria-label={m.label}
              oninput={(e) =>
                editor.change((d) => {
                  const v = e.currentTarget.value.trim();
                  if (v) d.groupNames[m.key] = v;
                  else delete d.groupNames[m.key];
                }, `gn-${m.key}`)}
            />
          </div>
        {/each}
      </div>
    </fieldset>
  {/if}

  <section class="sec">
    <h3>{t('plan.dangerZone')}</h3>
    <div class="row wrap">
      <button class="btn" type="button" onclick={() => (copying = true)}
        >{t('projects.copyTitle')} …</button
      >
      {#if owner}
        <button class="btn" type="button" onclick={archive}
          >{p.archived ? t('projects.restore') : t('projects.archive')}</button
        >
        <button class="btn btn-danger" type="button" onclick={remove}>{t('projects.delete')}</button
        >
      {/if}
    </div>
  </section>
</div>

{#if copying}
  <CopyProjectDialog
    project={p}
    beforeCopy={() => editor.flush()}
    onclose={() => (copying = false)}
  />
{/if}

<style>
  fieldset {
    border: 0;
    padding: 0;
    margin: 0;
    min-width: 0;
  }
  /* Nicht über die ganze Breite großer Bildschirme ziehen */
  .panel {
    max-width: 60rem;
  }
  /* Abschnitt als Karte: Überschrift, dann die Felder */
  .sec {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 1rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    min-width: 0;
  }
  .sec h3 {
    margin: 0;
  }
  .sec p {
    margin: 0;
  }
  /* Zwei Spalten, oben ausgerichtet: Hinweise unter einem Feld verschieben das Nachbarfeld nicht */
  .grid2 {
    display: grid;
    gap: 0.75rem 1rem;
    align-items: start;
  }
  @media (min-width: 700px) {
    .grid2 {
      grid-template-columns: 1fr 1fr;
    }
  }
  .grid2 > label {
    min-width: 0;
  }
  @media (max-width: 600px) {
    .sec {
      padding: 0.75rem;
    }
    .mgrow {
      grid-template-columns: 2.5rem 1fr auto;
    }
  }
  .mglist {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    max-width: 32rem;
  }
  .mgrow {
    display: grid;
    grid-template-columns: 3.5rem 1fr auto;
    gap: 0.5rem;
    align-items: center;
  }
  .num {
    text-align: right;
    color: var(--accent);
    font-weight: 600;
  }
  .wrap {
    flex-wrap: wrap;
  }
</style>
