<script lang="ts">
  import { onMount } from 'svelte';
  import {
    MAX_CHANNELS,
    newId,
    type DeviceType,
    type EtsDevice,
    type EtsProjectInfo,
  } from '@ga-planer/shared';
  import { apiUpload, errorMessage } from '$lib/api';
  import { t } from '$lib/i18n';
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

  function suggestName(type: DeviceType, names: Set<string>): string {
    const p = t(`devices.prefix_${type}`);
    let n = 1;
    while (names.has(`${p}${n}`)) n++;
    return `${p}${n}`;
  }

  function apply() {
    if (!info) return;
    let created = 0;
    let updated = 0;
    const list = $state.snapshot(info.devices) as EtsDevice[];
    const sel = { ...choice };
    editor.change((p) => {
      const names = new Set(p.devices.map((d) => d.name));
      for (const d of list) {
        const c = sel[d.id] ?? 'skip';
        if (c === 'skip') continue;
        const channels = Math.max(1, Math.min(MAX_CHANNELS, d.channels));
        if (c === 'new') {
          const name = d.name || suggestName(d.type, names);
          names.add(name);
          p.devices.push({
            id: newId(),
            type: d.type,
            name,
            cabinet: '',
            article: d.orderNumber,
            physicalAddress: d.physicalAddress,
            channels: Array.from({ length: channels }, () => null),
            manufacturer: d.manufacturer,
            catalogId: null,
            te: d.te,
            priceBuy: null,
            priceList: null,
            profile: d.profile,
            daliMode: 'group',
            daliEcg: [],
          });
          created++;
          continue;
        }
        const x = p.devices.find((y) => y.id === c);
        if (!x) continue;
        x.profile = d.profile;
        x.physicalAddress = d.physicalAddress;
        x.manufacturer ||= d.manufacturer;
        x.article ||= d.orderNumber;
        x.te ??= d.te;
        // Kanäle nur ergänzen, belegte Kanäle bleiben erhalten
        while (x.channels.length < channels) x.channels.push(null);
        updated++;
      }
    });
    ondone(t('ets.applied', { created, updated }));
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
          addresses: info.groupAddresses,
        })}
      </p>
      {#if info.devices.length}
        <ul class="devs">
          {#each info.devices as d (d.id)}
            <li>
              <div class="col">
                <strong
                  >{d.physicalAddress || '–'} · {d.manufacturer}
                  {d.productName}{d.name ? ` (${d.name})` : ''}</strong
                >
                <span class="muted small"
                  >{d.orderNumber} · {t('ets.channels', {
                    count: d.profile.channels.length,
                    objects: d.profile.channels.reduce((n, c) => n + c.objects.length, 0),
                  })}{d.profile.channels[0]
                    ? ` · ${d.profile.channels
                        .slice(0, 4)
                        .map((c) => c.label)
                        .join(', ')}${d.profile.channels.length > 4 ? ' …' : ''}`
                    : ''}</span
                >
              </div>
              <select
                aria-label={t('ets.action')}
                value={choice[d.id] ?? 'new'}
                onchange={(e) => (choice[d.id] = e.currentTarget.value)}
              >
                <option value="new">{t('ets.actionNew')}</option>
                {#each devices as x (x.id)}
                  <option value={x.id}
                    >{t('ets.actionLink', {
                      name: `${x.name}${x.physicalAddress ? ` (${x.physicalAddress})` : ''}`,
                    })}</option
                  >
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
      <button class="btn" type="button" onclick={() => dialog?.close()}>{t('common.cancel')}</button
      >
      <button class="btn btn-primary" type="button" onclick={apply} disabled={!count}
        >{t('ets.apply', { count })}</button
      >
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
