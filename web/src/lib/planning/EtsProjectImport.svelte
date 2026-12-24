<script lang="ts">
  import { onMount } from 'svelte';
  import {
    applyEtsImport,
    assignFromEtsLinks,
    mergeEtsLinks,
    diffEtsProject,
    formatDpt,
    generatePlan,
    etsDeviceLinks,
    etsImportData,
    MAX_CHANNELS,
    newId,
    type CsvCollisionMode,
    type DeviceType,
    type EtsDevice,
    type EtsProjectInfo,
  } from '@ga-planer/shared';
  import { apiUpload, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let {
    editor,
    onclose,
    ondone,
  }: { editor: PlanEditor; onclose: () => void; ondone: (message: string) => void } = $props();

  let dialog = $state<HTMLDialogElement | null>(null);
  let busy = $state(false);
  let error = $state('');
  let info = $state<EtsProjectInfo | null>(null);
  /** je ETS-Gerät: 'new' | 'skip' | Id eines vorhandenen Aktors */
  let choice = $state<Record<string, string>>({});
  let takeAddresses = $state(true);
  let mode = $state<CsvCollisionMode>('skip');

  onMount(() => dialog?.showModal());

  const devices = $derived(editor.plan.devices);
  const norm = (s: string) => s.toLowerCase().replace(/[\s._-]+/g, '');

  function defaultChoice(d: EtsDevice, taken: Set<string>): string {
    const byAddr = devices.find(
      (x) => d.physicalAddress && x.physicalAddress === d.physicalAddress,
    );
    if (byAddr && !taken.has(byAddr.id)) return byAddr.id;
    const order = norm(d.orderNumber);
    const byOrder = devices.find(
      (x) =>
        !taken.has(x.id) &&
        !x.physicalAddress &&
        order &&
        (norm(x.profile?.orderNumber ?? '') === order || norm(x.article).includes(order)),
    );
    return byOrder ? byOrder.id : 'new';
  }

  async function pick(e: Event) {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    busy = true;
    error = '';
    info = null;
    try {
      await editor.flush();
      const res = await apiUpload<EtsProjectInfo>(
        `/api/projects/${editor.project.id}/import/ets`,
        file,
      );
      const taken = new Set<string>();
      const c: Record<string, string> = {};
      for (const d of res.devices) {
        c[d.id] = defaultChoice(d, taken);
        if (c[d.id] !== 'new') taken.add(c[d.id]!);
      }
      choice = c;
      info = res;
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  const count = $derived(
    info ? info.devices.filter((d) => (choice[d.id] ?? 'skip') !== 'skip').length : 0,
  );
  const data = $derived(info ? etsImportData($state.snapshot(info) as EtsProjectInfo) : null);
  // Vorschau: wie viele Adressen sind im Projekt schon belegt?
  const preview = $derived(
    data && data.addresses.length
      ? applyEtsImport($state.snapshot(editor.plan), data, 'skip')
      : null,
  );
  // Abgleich mit der Planung (vor der Übernahme)
  const diff = $derived(
    data ? diffEtsProject(data, editor.readPlan.addressScheme, editor.result) : null,
  );
  const DIFF_MAX = 200;
  const diffGroups = $derived(
    diff
      ? (
          [
            ['onlyEts', diff.onlyEts],
            ['onlyPlan', diff.onlyPlan],
            ['renamed', diff.renamed],
            ['dptChanged', diff.dptChanged],
          ] as const
        ).filter(([, list]) => list.length)
      : [],
  );
  const dpt = (d: string) => (d ? formatDpt(d) : '–');
  const linkCount = $derived(info ? info.devices.reduce((n, d) => n + d.links.length, 0) : 0);
  const canApply = $derived(count > 0 || (takeAddresses && !!data?.addresses.length));

  function suggestName(type: DeviceType, names: Set<string>): string {
    const p = t(`devices.prefix_${type}`);
    let n = 1;
    while (names.has(`${p}${n}`)) n++;
    return `${p}${n}`;
  }

  function apply() {
    if (!info || !data) return;
    error = '';
    let created = 0;
    let updated = 0;
    let links = 0;
    let assigned = 0;
    const touched: string[] = [];
    let summary = { added: 0, updated: 0, skipped: 0 };
    let imported: ReturnType<typeof applyEtsImport> | null = null;
    if (takeAddresses && data.addresses.length) {
      imported = applyEtsImport($state.snapshot(editor.plan), data, mode);
      if ('error' in imported) {
        error = t(`csv.err_${imported.error}`);
        return;
      }
      summary = imported.summary;
    }
    const list = $state.snapshot(info.devices) as EtsDevice[];
    const sel = { ...choice };
    const etsLines = $state.snapshot(info.lines ?? []);
    editor.change((p) => {
      if (imported && !('error' in imported)) {
        p.addressScheme = imported.plan.addressScheme;
        p.overrides = imported.plan.overrides;
        p.freeAddresses = imported.plan.freeAddresses;
        p.groupNames = imported.plan.groupNames;
      }
      const scheme = p.addressScheme;
      const names = new Set(p.devices.map((d) => d.name));
      for (const d of list) {
        const c = sel[d.id] ?? 'skip';
        if (c === 'skip') continue;
        const channels = d.type === 'system' ? 0 : Math.max(1, Math.min(MAX_CHANNELS, d.channels));
        const devLinks = etsDeviceLinks(d, scheme);
        links += devLinks.length;
        if (c === 'new') {
          const name = d.name || suggestName(d.type, names);
          names.add(name);
          const id = newId();
          touched.push(id);
          p.devices.push({
            id,
            type: d.type,
            name,
            cabinet: '',
            roomId: null,
            article: d.orderNumber,
            physicalAddress: d.physicalAddress,
            busMa: d.busMa,
            channels: Array.from({ length: channels }, () => null),
            manufacturer: d.manufacturer,
            catalogId: null,
            te: d.te,
            priceBuy: null,
            priceList: null,
            profile: d.profile,
            links: devLinks,
            daliMode: 'group',
            daliEcg: [],
            daliLineSizes: [],
          });
          created++;
          continue;
        }
        const x = p.devices.find((y) => y.id === c);
        if (!x) continue;
        touched.push(x.id);
        x.profile = d.profile;
        x.links = mergeEtsLinks(x.links, devLinks);
        x.physicalAddress = d.physicalAddress;
        x.manufacturer ||= d.manufacturer;
        x.article ||= d.orderNumber;
        x.te ??= d.te;
        x.busMa ??= d.busMa;
        // Kanäle nur ergänzen, belegte Kanäle bleiben erhalten
        while (x.channels.length < channels) x.channels.push(null);
        updated++;
      }
      // Linien der ETS-Topologie übernehmen (Name ergänzen, vorhandene bleiben)
      for (const l of etsLines) {
        const hit = p.lines.find((x) => x.area === l.area && x.line === l.line);
        if (hit) hit.name ||= l.name;
        else
          p.lines.push({ id: newId(), area: l.area, line: l.line, name: l.name, supplyMa: null });
      }
      // Kanäle belegen, deren Gruppenadressen zu einer geplanten Funktion gehören
      const result = generatePlan(p);
      for (const id of touched) assigned += assignFromEtsLinks(p, id, result);
    });
    ondone(
      t('ets.applied', {
        addresses: summary.added,
        addressesUpdated: summary.updated,
        created,
        updated,
        links,
      }) + (assigned ? ` ${t('ets.appliedChannels', { count: assigned })}` : ''),
    );
    dialog?.close();
  }
</script>

<dialog bind:this={dialog} class="dlg" {onclose} aria-labelledby="ets-imp-title">
  <div class="stack">
    <h2 id="ets-imp-title">{t('ets.importTitle')}</h2>
    <p class="muted small">{t('ets.importHint')}</p>
    <label>
      {t('ets.file')}
      <input type="file" accept=".knxproj" onchange={pick} disabled={busy} />
    </label>
    {#if busy}<p class="muted small">{t('ets.reading')}</p>{/if}
    {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

    {#if info}
      <p class="small">
        {t('ets.summary', {
          name: info.projectName,
          devices: info.devices.length,
          addresses: info.groupAddresses.length,
          links: linkCount,
        })}
      </p>
      {#if diff && (data?.addresses.length || diff.onlyPlan.length)}
        <fieldset class="box diff">
          <legend>{t('ets.diffTitle')}</legend>
          {#if diff.schemeMismatch}
            <p class="muted small">{t('ets.diffScheme')}</p>
          {:else}
            <p class="small">
              {t('ets.diffSummary', {
                same: diff.same,
                onlyEts: diff.onlyEts.length,
                onlyPlan: diff.onlyPlan.length,
                renamed: diff.renamed.length,
                dpt: diff.dptChanged.length,
              })}
            </p>
            {#each diffGroups as [key, list] (key)}
              <details>
                <summary class="small">{t(`ets.diff_${key}`, { count: list.length })}</summary>
                <table class="small">
                  <tbody>
                    {#each list.slice(0, DIFF_MAX) as e (e.text)}
                      <tr>
                        <td class="mono">{e.text}</td>
                        {#if key === 'onlyEts'}
                          <td>{e.etsName}</td>
                          <td class="mono">{dpt(e.etsDpt)}</td>
                        {:else if key === 'onlyPlan'}
                          <td>{e.planName}</td>
                          <td class="mono">{dpt(e.planDpt)}</td>
                        {:else if key === 'renamed'}
                          <td>{e.planName} → <strong>{e.etsName}</strong></td>
                          <td></td>
                        {:else}
                          <td>{e.planName}</td>
                          <td class="mono">{dpt(e.planDpt)} → <strong>{dpt(e.etsDpt)}</strong></td>
                        {/if}
                        <td class="muted">{e.room}</td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
                {#if list.length > DIFF_MAX}
                  <p class="muted small">{t('ets.diffMore', { count: list.length - DIFF_MAX })}</p>
                {/if}
              </details>
            {/each}
            {#if diffGroups.length}<p class="muted small">{t('ets.diffHint')}</p>{/if}
          {/if}
        </fieldset>
      {/if}
      {#if data && data.addresses.length}
        <fieldset class="box">
          <label class="check">
            <input type="checkbox" bind:checked={takeAddresses} />
            <strong>{t('ets.takeAddresses', { count: data.addresses.length })}</strong>
          </label>
          {#if takeAddresses && preview && !('error' in preview)}
            <p class="muted small">
              {t('ets.addressPreview', {
                added: preview.summary.added,
                existing: preview.summary.skipped,
              })}
            </p>
            {#if preview.summary.skipped}
              <label class="check small">
                <input type="radio" bind:group={mode} value="skip" />
                {t('csv.collision_skip')}
              </label>
              <label class="check small">
                <input type="radio" bind:group={mode} value="overwrite" />
                {t('csv.collision_overwrite')}
              </label>
            {/if}
          {:else if takeAddresses && preview && 'error' in preview}
            <p class="alert alert-error small">{t(`csv.err_${preview.error}`)}</p>
          {/if}
        </fieldset>
      {/if}
      {#if info.devices.length}
        <ul class="devs">
          {#each info.devices as d (d.id)}
            <li>
              <div class="col">
                <strong>
                  {d.physicalAddress || '–'} · {d.manufacturer}
                  {d.productName}{d.name ? ` (${d.name})` : ''}
                </strong>
                <span class="muted small">
                  {d.orderNumber} · {t('ets.channels', {
                    count: d.profile.channels.length,
                    objects: d.profile.channels.reduce((n, c) => n + c.objects.length, 0),
                  })}{d.links.length ? ` · ${t('ets.links', { count: d.links.length })}` : ''}{d
                    .profile.channels[0]
                    ? ` · ${d.profile.channels
                        .slice(0, 4)
                        .map((c) => c.label)
                        .join(', ')}${d.profile.channels.length > 4 ? ' …' : ''}`
                    : ''}
                </span>
              </div>
              <select
                aria-label={t('ets.action')}
                value={choice[d.id] ?? 'new'}
                onchange={(e) => (choice[d.id] = e.currentTarget.value)}
              >
                <option value="new">{t('ets.actionNew')}</option>
                {#each devices as x (x.id)}
                  <option value={x.id}>
                    {t('ets.actionLink', {
                      name: `${x.name}${x.physicalAddress ? ` (${x.physicalAddress})` : ''}`,
                    })}
                  </option>
                {/each}
                <option value="skip">{t('ets.actionSkip')}</option>
              </select>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted small">{t('ets.noDevices')}</p>
      {/if}
      <details class="howto">
        <summary>{t('ets.howtoTitle')}</summary>
        <ol>
          <li>{t('ets.howto1')}</li>
          <li>{t('ets.howto2')}</li>
          <li>{t('ets.howto3')}</li>
        </ol>
      </details>
    {/if}

    <div class="row buttons">
      <span class="spacer"></span>
      <button class="btn" type="button" onclick={() => dialog?.close()}>
        {t('common.cancel')}
      </button>
      <button class="btn btn-primary" type="button" onclick={apply} disabled={!canApply}>
        {t('ets.apply')}
      </button>
    </div>
  </div>
</dialog>

<style>
  .dlg {
    width: min(720px, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    max-height: calc(100dvh - 2rem);
    overflow: auto;
  }
  .dlg::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .diff table {
    width: 100%;
    border-collapse: collapse;
    margin: 0.3rem 0;
  }
  .diff td {
    padding: 0.15rem 0.4rem;
    border-top: 1px solid var(--border);
    vertical-align: top;
  }
  .diff legend {
    font-weight: 600;
    font-size: 0.9rem;
  }
  .mono {
    font-family: var(--mono, monospace);
    white-space: nowrap;
  }
  .box {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.65rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .check {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    font-weight: 400;
  }
  .devs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .devs li {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.5rem 0.65rem;
  }
  .devs select {
    max-width: 16rem;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    min-width: 0;
    flex: 1 1 18rem;
  }
  .howto {
    font-size: 0.9rem;
  }
  .howto summary {
    cursor: pointer;
  }
  .howto ol {
    margin: 0.5rem 0 0;
    padding-left: 1.25rem;
  }
  .buttons {
    flex-wrap: wrap;
  }
  .spacer {
    flex: 1;
  }
</style>
