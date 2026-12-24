<script lang="ts">
  import {
    addObjectLink,
    dptMain,
    formatDpt,
    objectLinkBlocks,
    type Device,
    type PlannedAddress,
    type ProfileObject,
  } from '@ga-planer/shared';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  /**
   * Kommunikationsobjekte eines Geräts je Funktionsblock bzw. Kanal (Systemgeräte wie Gira
   * S1/X1, bei Aktoren als „Weitere Verknüpfungen“): Gruppenadressen werden hier von Hand
   * einem Objekt zugeordnet (device.links).
   */
  let { editor, device }: { editor: PlanEditor; device: Device } = $props();

  const ro = $derived(editor.readOnly);
  const blocks = $derived(objectLinkBlocks(device, editor.result));
  const objectCount = $derived(blocks.reduce((n, b) => n + b.objects.length, 0));
  const listId = $derived(`sysga-${device.id}`);

  /** Objekt, dem gerade eine Adresse zugeordnet wird ("block:nummer"), bzw. "free" */
  let adding = $state<string | null>(null);
  let query = $state('');
  let error = $state('');
  let freeNumber = $state<number | null>(null);
  let freeName = $state('');
  let addingObject = $state<ProfileObject | null>(null);
  /** Aufgeklappte Blöcke (Inhalt erst dann rendern: DALI-Gateways haben viele Objekte) */
  let opened = $state<Record<number, boolean>>({});

  const addresses = $derived(
    adding ? editor.result.addresses.filter((a) => !a.deleted && a.kind !== 'reserve') : [],
  );
  /** Passende Adressen (gleicher DPT-Haupttyp) zuerst */
  const suggestions = $derived.by(() => {
    const main = addingObject ? dptMain(addingObject.dpt) : null;
    if (main === null) return addresses;
    const fit: PlannedAddress[] = [];
    const rest: PlannedAddress[] = [];
    for (const a of addresses) (dptMain(a.dpt) === main ? fit : rest).push(a);
    return [...fit, ...rest];
  });

  function start(key: string, o: ProfileObject | null) {
    adding = key;
    addingObject = o;
    query = '';
    error = '';
  }

  function cancel() {
    adding = null;
    addingObject = null;
    error = '';
  }

  function findAddress(text: string): PlannedAddress | null {
    const m = /^\s*(\d+\/\d+(?:\/\d+)?)/.exec(text);
    if (!m) return null;
    return addresses.find((a) => a.text === m[1]) ?? null;
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    const a = findAddress(query);
    if (!a) {
      error = t('sysobj.unknownGa');
      return;
    }
    let object: Pick<ProfileObject, 'number' | 'text' | 'func'> | null = addingObject;
    if (adding === 'free') {
      const n = freeNumber;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 65535) {
        error = t('sysobj.invalidNumber');
        return;
      }
      object = { number: n, text: freeName.trim(), func: '' };
    }
    if (!object) return;
    const obj = object;
    let ok = false;
    editor.change((p) => {
      const d = p.devices.find((x) => x.id === device.id);
      if (d) ok = addObjectLink(d, obj, a.address);
    });
    if (!ok) {
      error = t('sysobj.exists');
      return;
    }
    query = '';
    error = '';
    if (adding === 'free') {
      freeNumber = null;
      freeName = '';
    }
  }

  function remove(index: number) {
    editor.change((p) => {
      const d = p.devices.find((x) => x.id === device.id);
      if (d) d.links.splice(index, 1);
    });
  }
</script>

{#snippet picker(label: string)}
  <form class="picker" onsubmit={add}>
    <input
      list={listId}
      bind:value={query}
      placeholder={t('sysobj.gaPlaceholder')}
      aria-label={label}
      autocomplete="off"
    />
    <button class="btn btn-sm btn-primary" type="submit">{t('sysobj.assign')}</button>
    <button class="btn btn-sm btn-ghost" type="button" onclick={cancel}>
      {t('common.cancel')}
    </button>
    {#if error}<span class="err small" role="alert">{error}</span>{/if}
  </form>
{/snippet}

<div class="sysobj">
  {#if adding}
    <datalist id={listId}>
      {#each suggestions as a (a.key)}<option value={`${a.text} ${a.name}`}></option>{/each}
    </datalist>
  {/if}
  {#if !objectCount}
    <p class="muted small">{t('sysobj.noProfile')}</p>
  {:else}
    <p class="muted small">
      {t('sysobj.summary', { objects: objectCount, links: device.links.length })}
    </p>
  {/if}
  {#each blocks as b, bi (bi)}
    {const linked = $derived(b.objects.filter((o) => o.links.length).length)}
    <details open={linked > 0 || undefined} ontoggle={(e) => (opened[bi] = e.currentTarget.open)}>
      <summary>
        <strong>{b.label || t('sysobj.otherObjects')}</strong>
        <span class="muted small">
          · {t('sysobj.blockCount', { count: b.objects.length, linked })}
        </span>
      </summary>
      {#if opened[bi] ?? linked > 0}
        <ul>
          {#each b.objects as row (row.object.number)}
            {const key = $derived(`${bi}:${row.object.number}`)}
            <li class={{ hidden: !row.object.visible }}>
              <div class="obj">
                <span class="num mono">{row.object.number}</span>
                <span class="otext">
                  {row.object.text}{#if row.object.func && row.object.func !== row.object.text}
                    <span class="muted">{' – '}{row.object.func}</span>{/if}
                </span>
                {#if row.object.dpt}<span class="muted small mono">
                    {formatDpt(row.object.dpt)}
                  </span>{/if}
                {#if !row.object.visible}<span class="muted small">
                    {t('links.needsParam')}
                  </span>{/if}
                {#if !ro && adding !== key}
                  <button
                    class="btn btn-sm btn-ghost add"
                    type="button"
                    aria-label={t('sysobj.addFor', { object: row.object.number })}
                    onclick={() => start(key, row.object)}
                  >
                    + {t('sysobj.ga')}
                  </button>
                {/if}
              </div>
              {#if row.links.length}
                <div class="gas">
                  {#each row.links as l (l.index)}
                    <span class={['chip', { missing: !l.address }]}>
                      <span class="mono">{l.ga}</span>
                      {l.address ? l.name : t('sysobj.missing')}
                      {#if !l.manual}<span class="badge">ETS</span>{/if}
                      {#if !ro}
                        <button
                          type="button"
                          class="x"
                          aria-label={t('sysobj.remove', { ga: l.ga })}
                          onclick={() => remove(l.index)}
                        >
                          ×
                        </button>
                      {/if}
                    </span>
                  {/each}
                </div>
              {/if}
              {#if adding === key}
                {@render picker(t('sysobj.addFor', { object: row.object.number }))}
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </details>
  {/each}
  {#if !ro}
    {#if adding === 'free'}
      <div class="free">
        <label>
          {t('sysobj.number')}
          <input type="number" min="0" max="65535" inputmode="numeric" bind:value={freeNumber} />
        </label>
        <label class="grow">
          {t('sysobj.name')}
          <input bind:value={freeName} placeholder={t('sysobj.namePlaceholder')} />
        </label>
      </div>
      {@render picker(t('sysobj.freeTitle'))}
    {:else}
      <button class="btn btn-sm btn-ghost" type="button" onclick={() => start('free', null)}>
        + {t('sysobj.freeTitle')}
      </button>
    {/if}
  {/if}
</div>

<style>
  .sysobj {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    min-width: 0;
  }
  .sysobj p {
    margin: 0;
  }
  details {
    border-top: 1px solid var(--border);
    padding-top: 0.3rem;
  }
  summary {
    cursor: pointer;
    padding: 0.2rem 0;
    overflow-wrap: anywhere;
  }
  ul {
    list-style: none;
    margin: 0.2rem 0 0.3rem;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  li {
    font-size: 0.88rem;
    min-width: 0;
  }
  li.hidden .otext,
  li.hidden .num {
    color: var(--text-muted);
  }
  .obj {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0.2rem 0.5rem;
    min-width: 0;
  }
  .num {
    font-weight: 700;
    min-width: 2.4rem;
    color: var(--accent);
  }
  .otext {
    overflow-wrap: anywhere;
    min-width: 0;
  }
  .add {
    margin-left: auto;
    min-height: 1.9rem;
    padding: 0.1rem 0.5rem;
  }
  .gas {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
    padding-left: 2.9rem;
    margin-top: 0.2rem;
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    max-width: 100%;
    background: var(--surface-2);
    border-radius: 999px;
    padding: 0.1rem 0.25rem 0.1rem 0.6rem;
    font-size: 0.82rem;
    overflow-wrap: anywhere;
  }
  .chip.missing {
    color: var(--danger);
  }
  .x {
    border: 0;
    background: none;
    color: inherit;
    cursor: pointer;
    font-size: 1rem;
    line-height: 1;
    min-width: 1.8rem;
    min-height: 1.8rem;
    border-radius: 999px;
  }
  .x:hover {
    background: rgba(127, 127, 127, 0.2);
  }
  .picker {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    align-items: center;
    margin: 0.3rem 0 0.2rem 2.9rem;
  }
  .picker input {
    flex: 1 1 14rem;
    min-width: 0;
  }
  .free {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    border-top: 1px solid var(--border);
    padding-top: 0.4rem;
  }
  .free label {
    display: flex;
    flex-direction: column;
    font-size: 0.85rem;
    gap: 0.15rem;
    width: 7rem;
  }
  .free label.grow {
    flex: 1 1 12rem;
    width: auto;
  }
  .free + .picker {
    margin-left: 0;
  }
  .err {
    color: var(--danger);
    flex-basis: 100%;
  }
  @media (max-width: 480px) {
    .gas,
    .picker {
      padding-left: 0;
      margin-left: 0;
    }
  }
</style>
