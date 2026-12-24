<script lang="ts">
  import {
    catalogKey,
    formatDpt,
    MAX_KNXPROD_BYTES,
    type CatalogItemView,
    type CatalogScope,
    type KnxprodImportResult,
    type KnxprodProduct,
    type KnxprodResult,
  } from '@ga-planer/shared';
  import { apiPost, apiUpload, errorMessage } from '#lib/api.ts';
  import { t } from '#lib/i18n/index.ts';

  let {
    items,
    canEditCompany,
    canEditGlobal = false,
    onimported,
  }: {
    items: CatalogItemView[];
    canEditCompany: boolean;
    canEditGlobal?: boolean;
    onimported: (r: KnxprodImportResult) => void;
  } = $props();

  let busy = $state(false);
  let error = $state('');
  let fileName = $state('');
  let result = $state<KnxprodResult | null>(null);
  let manufacturer = $state('');
  let scope = $state<CatalogScope>('personal');
  let selected = $state<Record<string, boolean>>({});
  let showObjects = $state<string | null>(null);

  $effect(() => {
    if (canEditCompany) scope = 'company';
  });

  const products = $derived(result?.products ?? []);
  const chosen = $derived(products.filter((p) => selected[p.key]));
  const existing = $derived(
    new Set(items.filter((i) => i.scope === scope).map((i) => catalogKey(i))),
  );
  const isUpdate = (p: KnxprodProduct) =>
    existing.has(catalogKey({ manufacturer, article: p.orderNumber, name: p.name }));

  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    error = '';
    result = null;
    if (file.size > MAX_KNXPROD_BYTES) {
      error = t('errors.knxprod_too_large');
      return;
    }
    fileName = file.name;
    busy = true;
    try {
      const r = await apiUpload<KnxprodResult>('/api/catalog/knxprod', file);
      result = r;
      manufacturer = r.manufacturer;
      selected = Object.fromEntries(r.products.map((p) => [p.key, true]));
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  function toggleAll(on: boolean) {
    selected = Object.fromEntries(products.map((p) => [p.key, on]));
  }

  async function importNow() {
    if (!chosen.length) return;
    busy = true;
    error = '';
    try {
      const r = await apiPost<KnxprodImportResult>('/api/catalog/knxprod/import', {
        scope,
        items: chosen.map((p) => ({
          manufacturer: manufacturer.trim() || p.manufacturer,
          name: p.name,
          article: p.orderNumber,
          type: p.type,
          channels: p.channels,
          te: p.te,
          busMa: p.busMa,
          profile: { ...p.profile, manufacturer: manufacturer.trim() || p.manufacturer },
        })),
      });
      result = null;
      onimported(r);
    } catch (err) {
      error = errorMessage(err);
    } finally {
      busy = false;
    }
  }

  const visibleCount = (p: KnxprodProduct) =>
    p.profile.channels.reduce((n, c) => n + c.objects.filter((o) => o.visible).length, 0);
</script>

<section class="card stack">
  <div>
    <h2>{t('knxprod.title')}</h2>
    <p class="muted small">{t('knxprod.hint')}</p>
  </div>
  <label class="file">
    <span>{t('knxprod.choose')}</span>
    <input type="file" accept=".knxprod,.zip" onchange={pick} disabled={busy} />
    {#if busy && !result}<span class="muted small" role="status">{t('knxprod.reading')}</span>{/if}
  </label>
  {#if error}<div class="alert alert-error" role="alert">{error}</div>{/if}

  {#if result}
    <div class="alert alert-success small">
      {t('knxprod.found', { file: fileName, count: products.length })}
      {#if result.warnings.length}<br />{t('knxprod.warnings', {
          count: result.warnings.length,
        })}{/if}
    </div>
    <div class="row wrap opts">
      <label>
        {t('catalog.manufacturer')}
        <input bind:value={manufacturer} maxlength="60" required />
      </label>
      {#if canEditCompany || canEditGlobal}
        <label>
          {t('catalog.scope')}
          <select bind:value={scope}>
            <option value="company">{t('catalog.scope_company')}</option>
            <option value="personal">{t('catalog.scope_personal')}</option>
            {#if canEditGlobal}<option value="global">{t('catalog.scope_global')}</option>{/if}
          </select>
        </label>
      {/if}
    </div>
    <div class="tablewrap">
      <table class="data">
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                aria-label={t('knxprod.all')}
                checked={chosen.length === products.length}
                onchange={(e) => toggleAll(e.currentTarget.checked)}
              />
            </th>
            <th>{t('catalog.name')}</th>
            <th>{t('catalog.article')}</th>
            <th>{t('devices.channels')}</th>
            <th>{t('catalog.teShort')}</th>
            <th>{t('knxprod.objects')}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {#each products as p (p.key)}
            <tr>
              <td><input type="checkbox" bind:checked={selected[p.key]} aria-label={p.name} /></td>
              <td>
                <strong>{p.name}</strong>
                <div class="muted small">
                  {t(`devices.type_${p.type}`)} · {p.profile.application || '–'}
                  {#if isUpdate(p)}<span class="badge">{t('knxprod.update')}</span>{/if}
                </div>
              </td>
              <td class="mono">{p.orderNumber}</td>
              <td>{p.channels}</td>
              <td>{p.te === null ? '–' : String(p.te).replace('.', ',')}</td>
              <td class="small">
                {t(p.type === 'system' ? 'knxprod.objectCountBlocks' : 'knxprod.objectCount', {
                  visible: visibleCount(p),
                  channels: p.profile.channels.length,
                })}
              </td>
              <td>
                {#if p.profile.channels.length}
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    aria-expanded={showObjects === p.key}
                    onclick={() => (showObjects = showObjects === p.key ? null : p.key)}
                  >
                    {t('knxprod.show')}
                  </button>
                {/if}
              </td>
            </tr>
            {#if showObjects === p.key}
              {const blocks = $derived(
                p.type === 'system' ? p.profile.channels : [p.profile.channels[0]!],
              )}
              <tr class="objrow">
                <td colspan="7">
                  {#each blocks as ch, bi (bi)}
                    <div class="muted small">
                      {p.type === 'system'
                        ? t('knxprod.block', { label: ch.label || String(bi + 1) })
                        : t('knxprod.firstChannel', { label: ch.label || '1' })}
                    </div>
                    <table class="objs">
                      <tbody>
                        {#each ch.objects as o (o.number)}
                          <tr class={{ hidden: !o.visible }}>
                            <td class="mono">{o.number}</td>
                            <td>{o.text}</td>
                            <td>{o.func}</td>
                            <td class="mono">{formatDpt(o.dpt)}</td>
                            <td class="muted">{o.visible ? '' : t('knxprod.afterParam')}</td>
                          </tr>
                        {/each}
                      </tbody>
                    </table>
                  {/each}
                </td>
              </tr>
            {/if}
          {/each}
        </tbody>
      </table>
    </div>
    <div class="row wrap">
      <button
        class="btn btn-primary"
        type="button"
        disabled={busy || !chosen.length || !manufacturer.trim()}
        onclick={importNow}
      >
        {t('knxprod.import', { count: chosen.length })}
      </button>
      <button class="btn" type="button" onclick={() => (result = null)}>
        {t('common.cancel')}
      </button>
    </div>
    <p class="muted small">{t('knxprod.note')}</p>
  {/if}
</section>

<style>
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .file {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    font-weight: 400;
  }
  .file input {
    max-width: 16rem;
  }
  .opts label {
    flex: 1 1 12rem;
  }
  .tablewrap {
    overflow-x: auto;
  }
  .badge {
    margin-left: 0.3rem;
  }
  .objrow td {
    background: var(--surface-2);
  }
  .objs {
    width: 100%;
    font-size: 0.85rem;
    border-collapse: collapse;
  }
  .objs td {
    padding: 0.15rem 0.5rem 0.15rem 0;
    border: 0;
  }
  .objs tr.hidden td {
    color: var(--text-muted);
  }
</style>
