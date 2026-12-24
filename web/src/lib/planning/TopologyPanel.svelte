<script lang="ts">
  import {
    BUS_LOAD_WARN,
    isPowerSupply,
    LINE_SEGMENT_DEVICES,
    lineKey,
    moveToLine,
    numberInRange,
    newId,
    numberLine,
    parsePhysicalAddress,
    SUPPLY_SIZES,
    topology,
    type AddressRange,
    type Device,
    type LineInfo,
  } from '@ga-planer/shared';
  import AddressRangesEditor from './AddressRangesEditor.svelte';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let {
    editor,
    guideline = null,
  }: {
    editor: PlanEditor;
    /** Projekt-Richtlinie mit ihren Gerätenummern-Bereichen */
    guideline?: { name: string; ranges: AddressRange[] } | null;
  } = $props();

  const ranges = $derived(editor.readPlan.addressRanges ?? []);
  function setRanges(next: AddressRange[]) {
    editor.change((p) => void (p.addressRanges = next));
    message = '';
  }

  const ro = $derived(editor.readOnly);
  const topo = $derived(topology(editor.readPlan));
  const lineOptions = $derived(topo.lines.map((l) => ({ key: l.key, label: lineLabel(l) })));

  let message = $state('');
  let newArea = $state(1);
  let newLine = $state(1);
  let newName = $state('');
  let newSupply = $state('640');
  let bulkLine = $state('');

  const show = (v: number) => String(v).replace('.', ',');
  const typeLabel = (d: Device) => t(`devices.type_${d.type}`);
  function lineLabel(l: Pick<LineInfo, 'key' | 'name'>) {
    return l.name ? `${l.key} ${l.name}` : `${l.key}`;
  }
  const parseMa = (v: string): number | null => {
    const s = v
      .trim()
      .replace(',', '.')
      .replace(/\s*m?a$/i, '');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const split = (key: string) => key.split('.').map(Number) as [number, number];

  function addLine(e: SubmitEvent) {
    e.preventDefault();
    const area = Math.max(0, Math.min(15, Math.round(newArea)));
    const line = Math.max(0, Math.min(15, Math.round(newLine)));
    if (editor.readPlan.lines.some((l) => l.area === area && l.line === line)) {
      message = t('topology.exists', { line: lineKey(area, line) });
      return;
    }
    const supply = parseMa(newSupply);
    editor.change((p) => {
      p.lines.push({
        id: newId(),
        area,
        line,
        name: newName.trim(),
        supplyMa: supply === null ? null : Math.round(supply),
      });
      p.lines.sort((a, b) => a.area - b.area || a.line - b.line);
    });
    newName = '';
    newLine = Math.min(15, line + 1);
    message = '';
  }

  /** Linie im Plan anlegen, falls sie nur über Geräteadressen bekannt ist */
  function ensureDef(l: LineInfo, fn: (def: { name: string; supplyMa: number | null }) => void) {
    editor.change((p) => {
      let def = p.lines.find((x) => x.area === l.area && x.line === l.line);
      if (!def) {
        def = { id: newId(), area: l.area, line: l.line, name: '', supplyMa: null };
        p.lines.push(def);
        p.lines.sort((a, b) => a.area - b.area || a.line - b.line);
        def = p.lines.find((x) => x.area === l.area && x.line === l.line)!;
      }
      fn(def);
    }, `line-${l.key}`);
  }

  async function removeLine(l: LineInfo) {
    if (l.devices.length) {
      const ok = await confirmDialog({
        title: t('topology.removeTitle'),
        message: t('topology.removeMessage', { line: l.key, count: l.devices.length }),
        confirmLabel: t('common.delete'),
        danger: true,
      });
      if (!ok) return;
    }
    editor.change((p) => {
      p.lines = p.lines.filter((x) => !(x.area === l.area && x.line === l.line));
      for (const d of p.devices) {
        const pa = parsePhysicalAddress(d.physicalAddress);
        if (pa && pa.area === l.area && pa.line === l.line) d.physicalAddress = '';
      }
    });
  }

  function numberMissing(l: LineInfo) {
    let n = 0;
    editor.change((p) => void (n = numberLine(p, l.area, l.line)));
    message = t('topology.numbered', { count: n, line: l.key });
  }

  async function renumber(l: LineInfo) {
    const ok = await confirmDialog({
      title: t('topology.renumberTitle'),
      message: t('topology.renumberMessage', { line: l.key }),
      confirmLabel: t('topology.renumber'),
    });
    if (!ok) return;
    let n = 0;
    editor.change((p) => void (n = numberLine(p, l.area, l.line, true)));
    message = t('topology.numbered', { count: n, line: l.key });
  }

  function setDeviceLine(d: Device, key: string) {
    editor.change((p) => {
      if (!key) {
        const x = p.devices.find((y) => y.id === d.id);
        if (x) x.physicalAddress = '';
        return;
      }
      const [area, line] = split(key);
      moveToLine(p, [d.id], area, line);
    });
  }

  function assignAll() {
    if (!bulkLine) return;
    const [area, line] = split(bulkLine);
    const ids = topo.unassigned.map((d) => d.id);
    let n = 0;
    editor.change((p) => void (n = moveToLine(p, ids, area, line)));
    message = t('topology.assigned', { count: n, line: bulkLine });
  }

  function setBusMa(d: Device, value: string) {
    const v = parseMa(value);
    editor.change((p) => {
      const x = p.devices.find((y) => y.id === d.id);
      if (x) x.busMa = v;
    });
  }

  const loadClass = (l: LineInfo) =>
    l.load === null ? '' : l.load > 1 ? 'bad' : l.load > BUS_LOAD_WARN ? 'high' : 'ok';
  function loadText(l: LineInfo) {
    const used = `${show(l.busMa)} mA`;
    if (l.supplyMa === null) return used;
    return `${used} / ${l.supplyMa} mA (${Math.round((l.load ?? 0) * 100)} %)`;
  }
  const pct = (v: number) => `${Math.min(100, Math.round(v * 100))}%`;
</script>

<div class="stack">
  <div>
    <h2>{t('topology.title')}</h2>
    <p class="muted small">{t('topology.hint')}</p>
  </div>

  <AddressRangesEditor {ranges} readonly={ro} onchange={setRanges} fromGuideline={guideline} />

  {#if !ro}
    <form class="addform" onsubmit={addLine}>
      <label>
        {t('topology.area')}
        <input type="number" min="0" max="15" required bind:value={newArea} />
      </label>
      <label>
        {t('topology.line')}
        <input type="number" min="0" max="15" required bind:value={newLine} />
      </label>
      <label class="wide">
        {t('topology.name')}
        <input bind:value={newName} maxlength="60" placeholder={t('topology.namePlaceholder')} />
      </label>
      <label>
        {t('topology.supplyShort')} (mA)
        <input bind:value={newSupply} inputmode="numeric" list="supply-sizes" placeholder="640" />
      </label>
      <button class="btn btn-primary" type="submit">{t('topology.addLine')}</button>
    </form>
    <datalist id="supply-sizes">
      {#each SUPPLY_SIZES as s (s)}<option value={s}></option>{/each}
    </datalist>
  {/if}
  {#if message}<p class="alert alert-success" role="status">{message}</p>{/if}

  {#if !topo.lines.length && !editor.readPlan.devices.length}
    <p class="muted">{t('topology.empty')}</p>
  {/if}

  {#each topo.lines as l (l.key)}
    <article class="line">
      <header class="row lhead">
        <h3 class="mono">{l.key}</h3>
        {#if ro}
          <span>{l.name}</span>
        {:else}
          <input
            class="lname"
            value={l.name}
            maxlength="60"
            placeholder={t('topology.namePlaceholder')}
            aria-label={t('topology.nameOf', { line: l.key })}
            oninput={(e) => {
              const v = e.currentTarget.value;
              ensureDef(l, (def) => (def.name = v));
            }}
          />
        {/if}
        {#if !l.def}<span class="badge" title={t('topology.implicitHint')}>
            {t('topology.implicit')}
          </span>{/if}
        <span class="spacer"></span>
        {#if !ro}
          <button
            class="btn btn-sm"
            type="button"
            disabled={!l.unnumbered}
            onclick={() => numberMissing(l)}
          >
            {t('topology.numberMissing')}
          </button>
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            disabled={!l.devices.length}
            onclick={() => renumber(l)}
          >
            {t('topology.renumber')}
          </button>
          {#if l.def}
            <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => removeLine(l)}>
              {t('common.delete')}
            </button>
          {/if}
        {/if}
      </header>

      <div class="meters">
        <div class="meter">
          <div class="mlabel">
            <span>{t('topology.devices')}</span>
            <span class={{ warn: l.count > LINE_SEGMENT_DEVICES }}>
              {l.count} / {LINE_SEGMENT_DEVICES}
            </span>
          </div>
          <div class="bar">
            <span
              class={l.count > LINE_SEGMENT_DEVICES ? 'bad' : 'ok'}
              style:width={pct(l.count / LINE_SEGMENT_DEVICES)}
            ></span>
          </div>
          {#if l.count > LINE_SEGMENT_DEVICES}
            <p class="small warn">{t('topology.tooMany', { max: LINE_SEGMENT_DEVICES })}</p>
          {/if}
        </div>
        <div class="meter">
          <div class="mlabel">
            <span>{t('topology.busLoad')}</span>
            <span class={{ warn: (l.load ?? 0) > BUS_LOAD_WARN }}>
              {loadText(l)}
            </span>
          </div>
          <div class="bar">
            <span class={loadClass(l)} style:width={pct(l.load ?? 0)}></span>
          </div>
          <div class="row wrap small">
            {#if ro}
              {#if l.supplyMa !== null}<span class="muted">
                  {t('topology.supply')}: {l.supplyMa} mA
                </span>{/if}
            {:else}
              <span class="inline">
                <span>{t('topology.supplyShort')}</span>
                <input
                  class="supply"
                  aria-label={t('topology.supplyOf', { line: l.key })}
                  value={l.def?.supplyMa ?? ''}
                  inputmode="numeric"
                  list="supply-sizes"
                  placeholder={l.supplyDetected ? String(l.supplyMa) : '640'}
                  onchange={(e) => {
                    const v = parseMa(e.currentTarget.value);
                    ensureDef(l, (def) => (def.supplyMa = v === null ? null : Math.round(v)));
                  }}
                />
                <span>mA</span>
              </span>
            {/if}
            {#if l.supplyDetected}<span class="muted">{t('topology.supplyDetected')}</span>{/if}
            {#if l.supplyMa === null}<span class="muted">{t('topology.noSupply')}</span>{/if}
            {#if l.unknownMa}<span class="muted">
                {t('topology.unknownMa', { count: l.unknownMa })}
              </span>{/if}
          </div>
          {#if l.load !== null && l.load > 1}
            <p class="small warn">{t('topology.overload')}</p>
          {:else if l.load !== null && l.load > BUS_LOAD_WARN}
            <p class="small warn">
              {t('topology.loadHigh', { pct: Math.round(BUS_LOAD_WARN * 100) })}
            </p>
          {/if}
        </div>
      </div>

      {#if l.duplicates.length}
        <p class="small warn">
          {t('topology.duplicates', { list: l.duplicates.map((n) => `${l.key}.${n}`).join(', ') })}
        </p>
      {/if}

      {#if l.outOfRange}
        <p class="small warn">{t('topology.outOfRange', { count: l.outOfRange })}</p>
      {/if}

      {#if l.devices.length}
        <div class="tablewrap">
          <table class="tbl">
            <thead>
              <tr>
                <th>{t('devices.physicalAddress')}</th>
                <th>{t('devices.name')}</th>
                <th>{t('devices.type')}</th>
                <th class="num">mA</th>
                {#if !ro}<th>{t('topology.line')}</th>{/if}
              </tr>
            </thead>
            <tbody>
              {#each [...l.devices].sort((a, b) => (parsePhysicalAddress(a.physicalAddress)?.device ?? 999) - (parsePhysicalAddress(b.physicalAddress)?.device ?? 999)) as d (d.id)}
                {@render deviceRow(d)}
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    </article>
  {/each}

  {#if topo.unassigned.length || topo.invalid.length}
    <article class="line">
      <header class="row lhead">
        <h3>{t('topology.unassigned')}</h3>
        <span class="muted small">{topo.unassigned.length + topo.invalid.length}</span>
        <span class="spacer"></span>
        {#if !ro && topo.unassigned.length && topo.lines.length}
          <select bind:value={bulkLine} aria-label={t('topology.assignAllTo')}>
            <option value="">{t('topology.assignAllTo')}</option>
            {#each lineOptions as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
          </select>
          <button class="btn btn-sm" type="button" disabled={!bulkLine} onclick={assignAll}>
            {t('topology.assignAll')}
          </button>
        {/if}
      </header>
      {#if !topo.lines.length && !ro}<p class="muted small">{t('topology.addLineFirst')}</p>{/if}
      <div class="tablewrap">
        <table class="tbl">
          <thead>
            <tr>
              <th>{t('devices.physicalAddress')}</th>
              <th>{t('devices.name')}</th>
              <th>{t('devices.type')}</th>
              <th class="num">mA</th>
              {#if !ro}<th>{t('topology.line')}</th>{/if}
            </tr>
          </thead>
          <tbody>
            {#each [...topo.invalid, ...topo.unassigned] as d (d.id)}
              {@render deviceRow(d)}
            {/each}
          </tbody>
        </table>
      </div>
    </article>
  {/if}
</div>

{#snippet deviceRow(d: Device)}
  {const pa = $derived(parsePhysicalAddress(d.physicalAddress))}
  <tr>
    <td
      class={[
        'mono',
        {
          warn:
            (!!d.physicalAddress && !pa) ||
            (!!pa && pa.device !== null && !numberInRange(ranges, d.type, pa.device)),
        },
      ]}
    >
      {d.physicalAddress || '–'}{#if pa && pa.device === null}<span class="muted">
          {isPowerSupply(d) ? ` ${t('topology.supplyNoNumber')}` : '?'}
        </span>{/if}
    </td>
    <td>{d.name}</td>
    <td class="muted">{typeLabel(d)}</td>
    <td class="num">
      {#if isPowerSupply(d)}
        <span class="muted">–</span>
      {:else if ro}
        {d.busMa === null ? '–' : show(d.busMa)}
      {:else}
        <input
          class="ma"
          value={d.busMa === null ? '' : show(d.busMa)}
          inputmode="decimal"
          placeholder="–"
          aria-label={t('topology.busMaOf', { device: d.name })}
          onchange={(e) => setBusMa(d, e.currentTarget.value)}
        />
      {/if}
    </td>
    {#if !ro}
      <td>
        <select
          value={pa ? lineKey(pa.area, pa.line) : ''}
          aria-label={t('topology.lineOf', { device: d.name })}
          onchange={(e) => setDeviceLine(d, e.currentTarget.value)}
        >
          <option value="">{t('topology.noLine')}</option>
          {#each lineOptions as o (o.key)}<option value={o.key}>{o.label}</option>{/each}
        </select>
      </td>
    {/if}
  </tr>
{/snippet}

<style>
  .small {
    font-size: 0.85rem;
  }
  .spacer {
    flex: 1;
  }
  .warn {
    color: var(--warning-text);
  }
  .addform {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(8rem, 100%), 1fr));
    gap: 0.6rem;
    align-items: end;
    padding: 0.75rem;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .addform .wide {
    grid-column: span 2;
  }
  .line {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 0.6rem 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .lhead {
    gap: 0.5rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .lhead h3 {
    margin: 0;
    font-size: 1.05rem;
  }
  .lname {
    max-width: 16rem;
  }
  .lhead select {
    width: auto;
    max-width: 100%;
  }
  .meters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(16rem, 100%), 1fr));
    gap: 0.75rem;
  }
  .mlabel {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    font-size: 0.9rem;
  }
  .bar {
    height: 0.5rem;
    border-radius: 999px;
    background: var(--surface-2);
    overflow: hidden;
    margin: 0.25rem 0;
  }
  .bar span {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .bar span.high {
    background: #d48a00;
  }
  .bar span.bad {
    background: var(--danger);
  }
  .inline {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .supply {
    width: 5.5rem;
  }
  .ma {
    width: 4.5rem;
    text-align: right;
  }
  .tablewrap {
    overflow-x: auto;
  }
  .tbl {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  .tbl th,
  .tbl td {
    text-align: left;
    padding: 0.3rem 0.4rem;
    border-bottom: 1px solid var(--border);
  }
  .tbl .num {
    text-align: right;
  }
  .danger {
    color: var(--danger);
  }
  .row.wrap {
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
</style>
