<script lang="ts">
  import { onMount } from 'svelte';
  import {
    CATALOG_CSV_HEADER,
    DEVICE_TYPES,
    markdownToPlain,
    MAX_CATALOG_DESCRIPTION,
    type CatalogImportResult,
    type CatalogItemInput,
    type CatalogItemView,
    type CatalogScope,
    type CatalogOverview,
    type DeviceType,
  } from '@ga-planer/shared';
  import { apiDelete, apiGet, apiPost, apiPut, errorMessage } from '$lib/api';
  import { confirmDialog } from '$lib/confirm.svelte';
  import { formatMoney } from '$lib/format';
  import { t } from '$lib/i18n';
  import Markdown from '$lib/components/Markdown.svelte';
  import MarkdownEditor from '$lib/components/MarkdownEditor.svelte';
  import KnxprodImport from '$lib/components/KnxprodImport.svelte';
  import {
    catalogSource,
    effectiveSource,
    inSource,
    sourceCounts,
    type CatalogSource,
  } from '$lib/catalog-source.svelte';

  let openDesc = $state<string | null>(null);
  const snippet = (src: string) => {
    const plain = markdownToPlain(src);
    return plain.length > 90 ? `${plain.slice(0, 90).trimEnd()} …` : plain;
  };

  let data = $state<CatalogOverview | null>(null);
  let error = $state('');
  let message = $state('');
  let query = $state('');
  let maker = $state('');
  let typeFilter = $state<DeviceType | ''>('');
  let onlyProfile = $state(false);

  type Form = {
    manufacturer: string;
    name: string;
    article: string;
    type: DeviceType;
    channels: number;
    te: string;
    busMa: string;
    priceBuy: string;
    priceList: string;
    description: string;
    scope: CatalogScope;
  };
  const empty = (): Form => ({
    manufacturer: maker || '',
    name: '',
    article: '',
    type: 'switch',
    channels: 8,
    te: '',
    busMa: '',
    priceBuy: '',
    priceList: '',
    description: '',
    scope: data?.canEditCompany ? 'company' : 'personal',
  });
  /** null = zu, 'new' = neu, sonst ID */
  let editing = $state<string | null>(null);
  let form = $state<Form>(empty());
  let busy = $state(false);

  // Import
  let knxOpen = $state(false);
  let importOpen = $state(false);
  let csv = $state('');
  let fileName = $state('');
  let importScope = $state<CatalogScope>('personal');
  let importMode = $state<'update' | 'skip'>('update');
  let preview = $state<CatalogImportResult | null>(null);

  const items = $derived(data?.items ?? []);
  const sources = $derived(sourceCounts(items));
  const source = $derived(effectiveSource(items, catalogSource.value));
  /** Einträge der gewählten Quelle; Hersteller- und Typliste richten sich danach */
  const inScope = $derived(items.filter((i) => inSource(i, source)));
  const makers = $derived([...new Set(inScope.map((i) => i.manufacturer))].sort());
  const types = $derived(DEVICE_TYPES.filter((ty) => inScope.some((i) => i.type === ty)));
  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return inScope.filter(
      (i) =>
        (!maker || i.manufacturer === maker) &&
        (!typeFilter || i.type === typeFilter) &&
        (!onlyProfile || i.profileInfo) &&
        (!q ||
          `${i.manufacturer} ${i.name} ${i.article} ${i.description}`.toLowerCase().includes(q)),
    );
  });
  const hasProfiles = $derived(inScope.some((i) => i.profileInfo));

  /** Quelle wechseln; Filter, die es dort nicht gibt, werden zurückgesetzt */
  function setSource(s: CatalogSource) {
    catalogSource.value = s;
    const next = items.filter((i) => inSource(i, s));
    if (maker && !next.some((i) => i.manufacturer === maker)) maker = '';
    if (typeFilter && !next.some((i) => i.type === typeFilter)) typeFilter = '';
    if (onlyProfile && !next.some((i) => i.profileInfo)) onlyProfile = false;
  }

  async function load() {
    try {
      data = await apiGet<CatalogOverview>('/api/catalog');
      if (data.canEditCompany) importScope = 'company';
    } catch (e) {
      error = errorMessage(e);
    }
  }
  onMount(load);

  const num = (v: string): number | null => {
    const s = v.trim().replace(/\s|€/g, '').replace(',', '.');
    return s ? Number(s) : null;
  };
  const show = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));

  function openNew() {
    form = empty();
    editing = 'new';
    message = '';
  }
  function openEdit(i: CatalogItemView) {
    form = {
      manufacturer: i.manufacturer,
      name: i.name,
      article: i.article,
      type: i.type,
      channels: i.channels,
      te: show(i.te),
      busMa: show(i.busMa),
      priceBuy: show(i.priceBuy),
      priceList: show(i.priceList),
      description: i.description,
      scope: i.scope,
    };
    editing = i.id;
    message = '';
  }

  async function save(e: SubmitEvent) {
    e.preventDefault();
    error = '';
    const body: CatalogItemInput = {
      manufacturer: form.manufacturer,
      name: form.name,
      article: form.article,
      type: form.type,
      channels: Math.round(Number(form.channels)),
      te: num(form.te),
      busMa: num(form.busMa),
      priceBuy: num(form.priceBuy),
      priceList: num(form.priceList),
      description: form.description,
    };
    if (
      [body.te, body.busMa, body.priceBuy, body.priceList].some(
        (v) => v !== null && Number.isNaN(v),
      )
    ) {
      error = t('catalog.invalidNumber');
      return;
    }
    busy = true;
    try {
      if (editing === 'new') {
        await apiPost('/api/catalog', { ...body, scope: form.scope });
        message = t('catalog.created', { name: form.name });
      } else {
        await apiPut(`/api/catalog/${editing}`, body);
        message = t('catalog.updated', { name: form.name });
      }
      editing = null;
      await load();
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  async function remove(i: CatalogItemView) {
    const ok = await confirmDialog({
      title: t('catalog.deleteTitle'),
      message: t('catalog.deleteMessage', { name: `${i.manufacturer} ${i.name}` }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;
    try {
      await apiDelete(`/api/catalog/${i.id}`);
      await load();
    } catch (err) {
      error = errorMessage(err);
    }
  }

  async function pick(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    preview = null;
    if (!f) return;
    fileName = f.name;
    const buf = await f.arrayBuffer();
    // UTF-8 bevorzugt, sonst Windows-1252 (Excel-Export)
    try {
      csv = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      csv = new TextDecoder('windows-1252').decode(buf);
    }
    await runImport(true);
  }

  async function runImport(dryRun: boolean) {
    error = '';
    busy = true;
    try {
      const r = await apiPost<CatalogImportResult>('/api/catalog/import', {
        csv,
        scope: importScope,
        mode: importMode,
        dryRun,
      });
      if (dryRun) preview = r;
      else {
        message = t('catalog.imported', { created: r.created, updated: r.updated });
        importOpen = false;
        preview = null;
        csv = '';
        fileName = '';
        await load();
      }
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  function downloadTemplate() {
    const content = '﻿' + CATALOG_CSV_HEADER.join(';') + '\r\n';
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aktoren-katalog-vorlage.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<div class="stack page">
  <div class="page-head">
    <div>
      <h1>{t('catalog.title')}</h1>
      <p class="muted small">{t('catalog.hint')}</p>
    </div>
    <div class="row tools">
      <a class="btn" href="/api/catalog/export.csv" download>{t('catalog.export')}</a>
      <button class="btn" type="button" onclick={() => (knxOpen = !knxOpen)}
        >{t('knxprod.button')}</button
      >
      <button class="btn" type="button" onclick={() => (importOpen = !importOpen)}
        >{t('catalog.import')}</button
      >
      <button class="btn btn-primary" type="button" onclick={openNew}>+ {t('catalog.add')}</button>
    </div>
  </div>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}
  {#if message}<div class="alert alert-success" role="status">{message}</div>{/if}

  {#if knxOpen}
    <KnxprodImport
      {items}
      canEditCompany={data?.canEditCompany ?? false}
      canEditGlobal={data?.canEditGlobal ?? false}
      onimported={async (r) => {
        knxOpen = false;
        message = t('knxprod.done', { created: r.created, updated: r.updated });
        await load();
      }}
    />
  {/if}

  {#if importOpen}
    <section class="card stack">
      <h2>{t('catalog.importTitle')}</h2>
      <p class="muted small">{t('catalog.importHint')}</p>
      <p class="mono small cols">{CATALOG_CSV_HEADER.join(' ; ')}</p>
      <div class="row wrap">
        <button class="btn btn-sm" type="button" onclick={downloadTemplate}
          >{t('catalog.template')}</button
        >
      </div>
      <div class="grid3">
        {#if data?.canEditCompany || data?.canEditGlobal}
          <label
            >{t('catalog.scope')}
            <select bind:value={importScope} onchange={() => csv && runImport(true)}>
              <option value="company">{t('catalog.scope_company')}</option>
              <option value="personal">{t('catalog.scope_personal')}</option>
              {#if data?.canEditGlobal}
                <option value="global">{t('catalog.scope_global')}</option>
              {/if}
            </select></label
          >
        {/if}
        <label
          >{t('catalog.existing')}
          <select bind:value={importMode} onchange={() => csv && runImport(true)}>
            <option value="update">{t('catalog.mode_update')}</option>
            <option value="skip">{t('catalog.mode_skip')}</option>
          </select></label
        >
        <label
          >{t('catalog.file')}
          <input type="file" accept=".csv,text/csv,text/plain" onchange={pick} /></label
        >
      </div>
      {#if preview}
        <div class="alert alert-{preview.errors.length ? 'warning' : 'success'}">
          <strong>{fileName}:</strong>
          {t('catalog.preview', {
            created: preview.created,
            updated: preview.updated,
            skipped: preview.skipped,
          })}
          {#if preview.errors.length}
            <ul class="errs">
              {#each preview.errors.slice(0, 8) as er (er.line)}
                <li>
                  {t('catalog.lineError', { line: er.line })}: {t(`catalog.err_${er.message}`)}
                </li>
              {/each}
              {#if preview.errors.length > 8}<li>… (+{preview.errors.length - 8})</li>{/if}
            </ul>
          {/if}
        </div>
        <div class="row">
          <button
            class="btn btn-primary"
            type="button"
            disabled={busy || preview.created + preview.updated === 0}
            onclick={() => runImport(false)}>{t('catalog.importNow')}</button
          >
        </div>
      {/if}
    </section>
  {/if}

  {#if editing}
    <form class="card stack" onsubmit={save}>
      <h2>{editing === 'new' ? t('catalog.add') : t('catalog.edit')}</h2>
      <div class="grid3">
        <label
          >{t('catalog.manufacturer')}
          <input bind:value={form.manufacturer} required maxlength="60" list="makers" />
          <datalist id="makers">
            {#each [...new Set( [...makers, 'ABB', 'Gira', 'MDT', 'Jung', 'Siemens', 'Theben'] )] as m (m)}<option
                value={m}
              ></option>{/each}
          </datalist>
        </label>
        <label class="span2"
          >{t('catalog.name')}
          <input bind:value={form.name} required maxlength="120" /></label
        >
        <label
          >{t('catalog.article')}
          <input bind:value={form.article} maxlength="60" /></label
        >
        <label
          >{t('devices.type')}
          <select bind:value={form.type}>
            {#each DEVICE_TYPES as ty (ty)}<option value={ty}>{t(`devices.type_${ty}`)}</option
              >{/each}
          </select></label
        >
        <label
          >{t('devices.channels')}
          <input type="number" min="0" max="64" required bind:value={form.channels} /></label
        >
        <label
          >{t('catalog.te')}
          <input bind:value={form.te} inputmode="decimal" placeholder="z. B. 4" /></label
        >
        <label
          >{t('catalog.busMa')}
          <input bind:value={form.busMa} inputmode="decimal" placeholder="z. B. 10" /></label
        >
        <label
          >{t('catalog.priceBuy')}
          <input bind:value={form.priceBuy} inputmode="decimal" placeholder="0,00" /></label
        >
        <label
          >{t('catalog.priceList')}
          <input bind:value={form.priceList} inputmode="decimal" placeholder="0,00" /></label
        >
        {#if editing === 'new' && (data?.canEditCompany || data?.canEditGlobal)}
          <label
            >{t('catalog.scope')}
            <select bind:value={form.scope}>
              <option value="company">{t('catalog.scope_company')}</option>
              <option value="personal">{t('catalog.scope_personal')}</option>
              {#if data?.canEditGlobal}
                <option value="global">{t('catalog.scope_global')}</option>
              {/if}
            </select></label
          >
        {/if}
        <div class="full">
          <MarkdownEditor
            bind:value={form.description}
            maxlength={MAX_CATALOG_DESCRIPTION}
            label={t('catalog.description')}
          />
        </div>
      </div>
      <div class="row">
        <button class="btn btn-primary" type="submit" disabled={busy}>{t('common.save')}</button>
        <button class="btn" type="button" onclick={() => (editing = null)}
          >{t('common.cancel')}</button
        >
      </div>
    </form>
  {/if}

  <section class="card stack list">
    {#if sources.length > 1}
      <div class="sources" role="group" aria-label={t('catalog.source')}>
        <button
          type="button"
          class="seg"
          aria-pressed={source === 'all'}
          onclick={() => setSource('all')}
          >{t('catalog.sourceAll')} <span class="n">{items.length}</span></button
        >
        {#each sources as [s, n] (s)}
          <button type="button" class="seg" aria-pressed={source === s} onclick={() => setSource(s)}
            >{t(`catalog.source_${s}`)} <span class="n">{n}</span></button
          >
        {/each}
      </div>
    {/if}
    <div class="row wrap filters">
      <input
        class="search"
        type="search"
        bind:value={query}
        placeholder={t('catalog.search')}
        aria-label={t('catalog.search')}
      />
      <select bind:value={maker} aria-label={t('catalog.manufacturer')}>
        <option value="">{t('catalog.allMakers')}</option>
        {#each makers as m (m)}<option value={m}>{m}</option>{/each}
      </select>
      {#if types.length > 1 || typeFilter}
        <select bind:value={typeFilter} aria-label={t('devices.type')}>
          <option value="">{t('catalog.allTypes')}</option>
          {#each types as ty (ty)}<option value={ty}>{t(`devices.type_${ty}`)}</option>{/each}
        </select>
      {/if}
      {#if hasProfiles || onlyProfile}
        <label class="check small"
          ><input type="checkbox" bind:checked={onlyProfile} /> {t('catalog.withProfile')}</label
        >
      {/if}
      <span class="muted small">{t('catalog.count', { count: filtered.length })}</span>
    </div>
    {#if data && items.length === 0}
      <p class="muted">{t('catalog.empty')}</p>
    {:else if filtered.length}
      <div class="tablewrap">
        <table class="data">
          <thead>
            <tr>
              <th>{t('catalog.manufacturer')}</th>
              <th>{t('catalog.name')}</th>
              <th>{t('catalog.article')}</th>
              <th>{t('devices.channels')}</th>
              <th>{t('catalog.teShort')}</th>
              <th class="num">{t('catalog.ek')}</th>
              <th class="num">{t('catalog.lp')}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {#each filtered as i (i.id)}
              <tr>
                <td>{i.manufacturer}</td>
                <td>
                  <strong>{i.name}</strong>
                  {#if i.profileInfo}<span
                      class="badge badge-green"
                      title={t('knxprod.badgeTitle', {
                        app: i.profileInfo.application,
                        channels: i.profileInfo.channels,
                      })}>KNX</span
                    >{/if}
                  <div class="muted small">
                    {t(`devices.type_${i.type}`)}{i.busMa !== null
                      ? ` · ${show(i.busMa)} mA`
                      : ''}{i.scope !== 'personal' ? ` · ${t(`catalog.scope_${i.scope}`)}` : ''}
                  </div>
                  {#if i.description.trim()}
                    <button
                      class="desctoggle muted small"
                      type="button"
                      aria-expanded={openDesc === i.id}
                      onclick={() => (openDesc = openDesc === i.id ? null : i.id)}
                      ><span class="caret" class:open={openDesc === i.id}>▸</span>
                      {snippet(i.description)}</button
                    >
                  {/if}
                </td>
                <td class="mono">{i.article}</td>
                <td>{i.channels}</td>
                <td>{i.te === null ? '–' : show(i.te)}</td>
                <td class="num">{formatMoney(i.priceBuy)}</td>
                <td class="num">{formatMoney(i.priceList)}</td>
                <td class="acts">
                  {#if i.editable}
                    <button class="btn btn-sm btn-ghost" type="button" onclick={() => openEdit(i)}
                      >{t('common.edit')}</button
                    >
                    <button
                      class="btn btn-sm btn-ghost danger"
                      type="button"
                      onclick={() => remove(i)}>{t('common.delete')}</button
                    >
                  {/if}
                </td>
              </tr>
              {#if openDesc === i.id}
                <tr class="descrow">
                  <td colspan="8"
                    ><div class="descbody"><Markdown source={i.description} /></div></td
                  >
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
      <!-- Handy: kompakte Karten statt Tabelle -->
      <ul class="cards">
        {#each filtered as i (i.id)}
          <li class="item">
            <div class="meta muted small">
              <span
                >{i.manufacturer} · {t(`devices.type_${i.type}`)}{i.scope !== 'personal'
                  ? ` · ${t(`catalog.scope_${i.scope}`)}`
                  : ''}</span
              >
              {#if i.profileInfo}<span
                  class="badge badge-green"
                  title={t('knxprod.badgeTitle', {
                    app: i.profileInfo.application,
                    channels: i.profileInfo.channels,
                  })}>KNX</span
                >{/if}
            </div>
            <strong class="iname">{i.name}</strong>
            {#if i.article}<span class="mono small art">{i.article}</span>{/if}
            {#if i.channels || i.te !== null || i.busMa !== null || i.priceBuy !== null || i.priceList !== null}
              <div class="facts small">
                {#if i.channels}<span>{i.channels} {t('devices.channels')}</span>{/if}
                {#if i.te !== null}<span>{show(i.te)} {t('catalog.teShort')}</span>{/if}
                {#if i.busMa !== null}<span>{show(i.busMa)} mA</span>{/if}
                {#if i.priceBuy !== null}<span>{t('catalog.ek')} {formatMoney(i.priceBuy)}</span
                  >{/if}
                {#if i.priceList !== null}<span>{t('catalog.lp')} {formatMoney(i.priceList)}</span
                  >{/if}
              </div>
            {/if}
            {#if i.description.trim()}
              <button
                class="desctoggle muted small"
                type="button"
                aria-expanded={openDesc === i.id}
                onclick={() => (openDesc = openDesc === i.id ? null : i.id)}
                ><span class="caret" class:open={openDesc === i.id}>▸</span>
                {snippet(i.description)}</button
              >
              {#if openDesc === i.id}
                <div class="descbody"><Markdown source={i.description} /></div>
              {/if}
            {/if}
            {#if i.editable}
              <div class="iacts">
                <button class="btn btn-sm" type="button" onclick={() => openEdit(i)}
                  >{t('common.edit')}</button
                >
                <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(i)}
                  >{t('common.delete')}</button
                >
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">{t('catalog.noMatch')}</p>
    {/if}
  </section>
</div>

<style>
  .desctoggle {
    all: unset;
    display: block;
    margin-top: 0.2rem;
    max-width: 28rem;
    cursor: pointer;
  }
  .desctoggle:focus-visible {
    outline: 2px solid var(--primary);
    outline-offset: 2px;
  }
  .caret {
    display: inline-block;
    transition: transform 0.15s;
  }
  .caret.open {
    transform: rotate(90deg);
  }
  .descrow td {
    background: var(--surface-2);
  }
  .descbody {
    font-size: 0.92rem;
    max-width: 60rem;
    max-height: 60vh;
    overflow: auto;
    padding: 0.25rem 0.25rem 0.25rem 0.75rem;
    border-left: 3px solid var(--primary);
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .tools,
  .wrap {
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .cols {
    overflow-wrap: anywhere;
  }
  .grid3 {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(12rem, 100%), 1fr));
    gap: 0.6rem;
    align-items: end;
  }
  .span2 {
    grid-column: span 2;
  }
  .full {
    grid-column: 1 / -1;
  }
  @media (max-width: 480px) {
    .span2 {
      grid-column: auto;
    }
  }
  .filters .search {
    flex: 1;
    min-width: 12rem;
  }
  .filters select {
    width: auto;
  }
  .check {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
  }
  .check input {
    width: auto;
    min-height: 0;
  }
  .sources {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
  }
  .seg {
    border: 1px solid var(--border);
    background: var(--surface);
    color: inherit;
    border-radius: 999px;
    padding: 0.3rem 0.8rem;
    min-height: 2.2rem;
    font: inherit;
    font-size: 0.9rem;
    cursor: pointer;
  }
  .seg[aria-pressed='true'] {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }
  .seg .n {
    opacity: 0.75;
    font-size: 0.8rem;
    margin-left: 0.15rem;
  }
  .tablewrap {
    overflow-x: auto;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .acts {
    white-space: nowrap;
    text-align: right;
  }
  .danger {
    color: var(--danger);
  }
  .cards {
    display: none;
    list-style: none;
    margin: 0;
    padding: 0;
    flex-direction: column;
    gap: 0.6rem;
  }
  .item {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.7rem 0.8rem;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
  }
  .meta {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .meta > span:first-child {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .meta .badge {
    flex: none;
  }
  .iname {
    line-height: 1.3;
    overflow-wrap: anywhere;
  }
  .art {
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .facts span {
    padding: 0.1rem 0.5rem;
    border-radius: 999px;
    background: var(--surface-2);
    white-space: nowrap;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .item .desctoggle {
    max-width: none;
  }
  .iacts {
    display: flex;
    justify-content: flex-end;
    gap: 0.4rem;
    margin-top: 0.2rem;
  }
  @media (max-width: 760px) {
    .tablewrap {
      display: none;
    }
    .cards {
      display: flex;
    }
    /* keine Karte in der Karte */
    .list {
      border: 0;
      padding: 0;
      background: none;
      box-shadow: none;
    }
    .filters .search {
      flex-basis: 100%;
    }
    .filters select {
      flex: 1;
    }
    .tools {
      display: grid;
      grid-template-columns: 1fr 1fr;
      width: 100%;
    }
    .tools :global(.btn) {
      justify-content: center;
      white-space: nowrap;
      font-size: 0.92rem;
      padding-inline: 0.5rem;
    }
  }
  .errs {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
  }
</style>
