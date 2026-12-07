<script lang="ts">
  import {
    autoAssign,
    billOfMaterials,
    channelAssignments,
    channelLabel,
    clearOrphanChannels,
    DEVICE_PRESETS,
    DEVICE_TYPES,
    deviceFits,
    deviceUsage,
    functionInstances,
    instanceKey,
    MAX_CHANNELS,
    newId,
    orphanChannels,
    type Device,
    type DeviceType,
  } from '@ga-planer/shared';
  import { confirmDialog } from '$lib/confirm.svelte';
  import { t } from '$lib/i18n';
  import type { PlanEditor } from './editor.svelte';

  let { editor }: { editor: PlanEditor } = $props();

  const ro = $derived(editor.readOnly);
  const devices = $derived(editor.plan.devices);
  const instances = $derived(functionInstances(editor.plan));
  const byKey = $derived(new Map(instances.map((f) => [f.key, f])));
  const assigned = $derived(channelAssignments(editor.plan));
  const unassigned = $derived(instances.filter((f) => !assigned.has(f.key)));
  const orphans = $derived(orphanChannels(editor.plan));
  const bom = $derived(billOfMaterials(editor.plan));
  const totals = $derived(
    devices.reduce(
      (acc, d) => {
        const u = deviceUsage(d);
        return { used: acc.used + u.used, all: acc.all + d.channels.length };
      },
      { used: 0, all: 0 },
    ),
  );
  const cabinets = $derived.by(() => {
    const groups = new Map<string, Device[]>();
    for (const d of devices) {
      const k = d.cabinet.trim();
      groups.set(k, [...(groups.get(k) ?? []), d]);
    }
    return [...groups.entries()];
  });

  // Neuer Aktor
  let newType = $state<DeviceType>('switch');
  let newChannels = $state(8);
  let newName = $state('');
  let newCabinet = $state('');
  let newArticle = $state('');
  let editing = $state<string | null>(null);
  let message = $state('');

  const prefix = (type: DeviceType) => t(`devices.prefix_${type}`);
  function suggestName(type: DeviceType): string {
    const p = prefix(type);
    let n = devices.filter((d) => d.type === type).length + 1;
    while (devices.some((d) => d.name === `${p}${n}`)) n++;
    return `${p}${n}`;
  }
  const typeLabel = (type: DeviceType) => t(`devices.type_${type}`);

  function onTypeChange() {
    newArticle = '';
    const presets = DEVICE_PRESETS[newType];
    if (!presets.includes(newChannels)) newChannels = presets[Math.min(1, presets.length - 1)]!;
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const count = Math.max(1, Math.min(MAX_CHANNELS, Math.round(newChannels) || 1));
    const name = newName.trim() || suggestName(newType);
    editor.change((d) => {
      d.devices.push({
        id: newId(),
        type: newType,
        name,
        cabinet: newCabinet.trim(),
        article: newArticle.trim(),
        physicalAddress: '',
        channels: Array.from({ length: count }, () => null),
      });
    });
    newName = '';
    message = '';
  }

  function update(id: string, fn: (d: Device) => void, coalesce?: string) {
    editor.change((p) => {
      const d = p.devices.find((x) => x.id === id);
      if (d) fn(d);
    }, coalesce);
  }

  function setChannel(id: string, index: number, value: string) {
    update(id, (d) => {
      if (!value) {
        d.channels[index] = null;
        return;
      }
      const f = byKey.get(value);
      if (f) d.channels[index] = { positionId: f.positionId, instance: f.instance };
    });
  }

  async function resize(d: Device, count: number) {
    count = Math.max(1, Math.min(MAX_CHANNELS, Math.round(count) || 1));
    const lost = d.channels.slice(count).filter(Boolean).length;
    if (lost) {
      const ok = await confirmDialog({
        title: t('devices.resizeTitle'),
        message: t('devices.resizeMessage', { count: lost }),
        confirmLabel: t('common.confirm'),
      });
      if (!ok) return;
    }
    update(d.id, (x) => {
      x.channels =
        count < x.channels.length
          ? x.channels.slice(0, count)
          : [...x.channels, ...Array.from({ length: count - x.channels.length }, () => null)];
    });
  }

  async function remove(d: Device) {
    const ok = await confirmDialog({
      title: t('devices.deleteTitle'),
      message: t('devices.deleteMessage', { name: d.name }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (ok) editor.change((p) => void (p.devices = p.devices.filter((x) => x.id !== d.id)));
  }

  function auto(deviceId?: string) {
    let n = 0;
    editor.change((p) => {
      n = autoAssign(p, deviceId);
    });
    message = t('devices.autoDone', { count: n });
  }

  function cleanup() {
    editor.change((p) => void clearOrphanChannels(p));
  }

  /** Auswahlliste für einen Kanal: aktuelle Belegung, passende freie, andere freie */
  function options(d: Device, index: number) {
    const cur = d.channels[index];
    const curKey = cur ? instanceKey(cur.positionId, cur.instance) : '';
    const fitting = unassigned.filter((f) => deviceFits(d.type, f.icon));
    const others = unassigned.filter((f) => !deviceFits(d.type, f.icon));
    return { curKey, current: curKey ? byKey.get(curKey) : undefined, fitting, others };
  }

  const where = (f: { floor: string; room: string }) =>
    [f.floor, f.room].filter(Boolean).join(' · ') || t('devices.central');
</script>

<div class="stack">
  <div>
    <h2>{t('devices.title')}</h2>
    <p class="muted small">{t('devices.hint')}</p>
  </div>

  {#if devices.length}
    <div class="row summary">
      <span
        >{t('devices.summary', {
          devices: devices.length,
          used: totals.used,
          all: totals.all,
        })}</span
      >
      {#if unassigned.length}
        <span class="warn">· {t('devices.unassigned', { count: unassigned.length })}</span>
      {/if}
      <span class="spacer"></span>
      {#if !ro}
        <button class="btn btn-sm" type="button" onclick={() => auto()}
          >{t('devices.autoAll')}</button
        >
      {/if}
    </div>
  {/if}
  {#if message}<div class="alert alert-success small" role="status">{message}</div>{/if}
  {#if orphans.length}
    <div class="alert alert-warning row">
      <span>{t('devices.orphans', { count: orphans.length })}</span>
      {#if !ro}<button class="btn btn-sm" type="button" onclick={cleanup}
          >{t('devices.cleanup')}</button
        >{/if}
    </div>
  {/if}

  {#if !ro}
    <form class="addform" onsubmit={add}>
      <label>
        {t('devices.type')}
        <select bind:value={newType} onchange={onTypeChange}>
          {#each DEVICE_TYPES as ty (ty)}<option value={ty}>{typeLabel(ty)}</option>{/each}
        </select>
      </label>
      <label>
        {t('devices.channels')}
        <input
          type="number"
          min="1"
          max={MAX_CHANNELS}
          bind:value={newChannels}
          list="ch-presets"
        />
        <datalist id="ch-presets">
          {#each DEVICE_PRESETS[newType] as n (n)}<option value={n}></option>{/each}
        </datalist>
      </label>
      <label>
        {t('devices.name')}
        <input bind:value={newName} maxlength="80" placeholder={suggestName(newType)} />
      </label>
      <label>
        {t('devices.cabinet')}
        <input
          bind:value={newCabinet}
          maxlength="60"
          placeholder={t('devices.cabinetPlaceholder')}
          list="cabinets"
        />
        <datalist id="cabinets">
          {#each cabinets as [c] (c)}{#if c}<option value={c}></option>{/if}{/each}
        </datalist>
      </label>
      <label class="wide">
        {t('devices.article')}
        <input
          bind:value={newArticle}
          maxlength="120"
          placeholder={t('devices.articlePlaceholder')}
        />
      </label>
      <button class="btn btn-primary" type="submit">{t('devices.add')}</button>
    </form>
  {/if}

  {#if devices.length === 0}
    <p class="muted">{t('devices.empty')}</p>
  {/if}

  {#each cabinets as [cabinet, list] (cabinet)}
    <section class="cab">
      <h3>{cabinet || t('devices.noCabinet')}</h3>
      {#each list as d (d.id)}
        {@const u = deviceUsage(d)}
        <article class="dev">
          <header class="row dhead">
            <strong>{d.name}</strong>
            <span class="badge">{typeLabel(d.type)}</span>
            <span class="muted small"
              >{t('devices.usage', { used: u.used, all: d.channels.length })}</span
            >
            {#if d.article}<span class="muted small">· {d.article}</span>{/if}
            {#if d.physicalAddress}<span class="muted small mono">· {d.physicalAddress}</span>{/if}
            <span class="spacer"></span>
            {#if !ro}
              <button class="btn btn-sm btn-ghost" type="button" onclick={() => auto(d.id)}
                >{t('devices.auto')}</button
              >
              <button
                class="btn btn-sm btn-ghost"
                type="button"
                aria-expanded={editing === d.id}
                onclick={() => (editing = editing === d.id ? null : d.id)}
                >{t('common.edit')}</button
              >
            {/if}
          </header>

          {#if editing === d.id && !ro}
            <div class="editform">
              <label>
                {t('devices.name')}
                <input
                  value={d.name}
                  maxlength="80"
                  required
                  oninput={(e) => {
                    const v = e.currentTarget.value.trim();
                    if (v) update(d.id, (x) => (x.name = v), `dn-${d.id}`);
                  }}
                />
              </label>
              <label>
                {t('devices.type')}
                <select
                  value={d.type}
                  onchange={(e) =>
                    update(d.id, (x) => (x.type = e.currentTarget.value as DeviceType))}
                >
                  {#each DEVICE_TYPES as ty (ty)}<option value={ty}>{typeLabel(ty)}</option>{/each}
                </select>
              </label>
              <label>
                {t('devices.channels')}
                <input
                  type="number"
                  min="1"
                  max={MAX_CHANNELS}
                  value={d.channels.length}
                  onchange={(e) => resize(d, Number(e.currentTarget.value))}
                />
              </label>
              <label>
                {t('devices.cabinet')}
                <input
                  value={d.cabinet}
                  maxlength="60"
                  list="cabinets"
                  oninput={(e) =>
                    update(d.id, (x) => (x.cabinet = e.currentTarget.value), `dc-${d.id}`)}
                />
              </label>
              <label>
                {t('devices.article')}
                <input
                  value={d.article}
                  maxlength="120"
                  oninput={(e) =>
                    update(d.id, (x) => (x.article = e.currentTarget.value), `da-${d.id}`)}
                />
              </label>
              <label>
                {t('devices.physicalAddress')}
                <input
                  class="mono"
                  value={d.physicalAddress}
                  maxlength="20"
                  placeholder="1.1.10"
                  oninput={(e) =>
                    update(d.id, (x) => (x.physicalAddress = e.currentTarget.value), `dp-${d.id}`)}
                />
              </label>
              <div class="row">
                <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(d)}
                  >{t('devices.delete')}</button
                >
              </div>
            </div>
          {/if}

          <ol class="channels">
            {#each d.channels as c, i (i)}
              {@const o = options(d, i)}
              <li class:used={!!c} class:orphan={!!c && !o.current}>
                <span class="ch mono">{channelLabel(i, d.channels.length)}</span>
                {#if ro}
                  <span
                    >{o.current
                      ? `${o.current.label} (${where(o.current)})`
                      : c
                        ? t('devices.orphan')
                        : t('devices.free')}</span
                  >
                {:else}
                  <select
                    value={o.curKey}
                    aria-label={t('devices.channelLabel', {
                      device: d.name,
                      channel: channelLabel(i, d.channels.length),
                    })}
                    onchange={(e) => setChannel(d.id, i, e.currentTarget.value)}
                  >
                    <option value="">{t('devices.free')}</option>
                    {#if o.curKey}
                      <option value={o.curKey}
                        >{o.current
                          ? `${o.current.label} (${where(o.current)})`
                          : t('devices.orphan')}</option
                      >
                    {/if}
                    {#if o.fitting.length}
                      <optgroup label={t('devices.fitting')}>
                        {#each o.fitting as f (f.key)}<option value={f.key}
                            >{f.label} ({where(f)})</option
                          >{/each}
                      </optgroup>
                    {/if}
                    {#if o.others.length}
                      <optgroup label={t('devices.others')}>
                        {#each o.others as f (f.key)}<option value={f.key}
                            >{f.label} ({where(f)})</option
                          >{/each}
                      </optgroup>
                    {/if}
                  </select>
                {/if}
              </li>
            {/each}
          </ol>
        </article>
      {/each}
    </section>
  {/each}

  {#if bom.length}
    <section class="bom">
      <h3>{t('devices.bom')}</h3>
      <table class="data">
        <thead>
          <tr>
            <th>{t('devices.count')}</th>
            <th>{t('devices.type')}</th>
            <th>{t('devices.article')}</th>
            <th>{t('devices.channels')}</th>
          </tr>
        </thead>
        <tbody>
          {#each bom as b (`${b.type}|${b.article}|${b.channels}`)}
            <tr>
              <td>{b.count}×</td>
              <td>{typeLabel(b.type)}</td>
              <td>{b.article || '–'}</td>
              <td>{b.channels}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </section>
  {/if}

  {#if unassigned.length && devices.length}
    <details class="open-list">
      <summary>{t('devices.unassigned', { count: unassigned.length })}</summary>
      <ul>
        {#each unassigned as f (f.key)}<li>
            {f.label} <span class="muted">({where(f)})</span>
          </li>{/each}
      </ul>
    </details>
  {/if}
</div>

<style>
  .small {
    font-size: 0.85rem;
  }
  .spacer {
    flex: 1;
  }
  .summary {
    gap: 0.4rem;
    flex-wrap: wrap;
    font-size: 0.9rem;
  }
  .warn {
    color: var(--warning-text);
  }
  .addform,
  .editform {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(9.5rem, 100%), 1fr));
    gap: 0.6rem;
    align-items: end;
    padding: 0.75rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .addform .wide {
    grid-column: span 2;
  }
  @media (max-width: 420px) {
    .addform .wide {
      grid-column: auto;
    }
  }
  .cab h3 {
    margin: 0.5rem 0;
    font-size: 1rem;
  }
  .dev {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    margin-bottom: 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .dhead {
    gap: 0.4rem;
    flex-wrap: wrap;
    align-items: baseline;
  }
  .channels {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
    gap: 0.3rem 0.75rem;
  }
  .channels li {
    display: grid;
    grid-template-columns: 1.8rem minmax(0, 1fr);
    gap: 0.4rem;
    align-items: center;
    font-size: 0.9rem;
  }
  .channels select {
    min-height: 2.1rem;
    padding: 0.2rem 0.4rem;
    font-size: 0.88rem;
  }
  .ch {
    font-weight: 700;
    color: var(--text-muted);
    text-align: center;
  }
  li.used .ch {
    color: var(--accent);
  }
  li.orphan select,
  li.orphan span {
    color: var(--danger);
  }
  .danger {
    color: var(--danger);
  }
  .bom table {
    width: 100%;
  }
  .open-list ul {
    margin: 0.4rem 0 0;
    padding-left: 1.2rem;
    font-size: 0.9rem;
  }
</style>
