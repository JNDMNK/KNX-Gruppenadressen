<script lang="ts">
  import {
    addressId,
    formatAddress,
    newId,
    parseAddress,
    type PlannedAddress,
  } from '@ga-planer/shared';
  import DptSelect from '#lib/components/DptSelect.svelte';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';

  let {
    editor,
    address,
    roomId: presetRoom = null,
    onclose,
  }: {
    editor: PlanEditor;
    /** null = neue freie Adresse */
    address: PlannedAddress | null;
    /** Raum-Vorgabe für neue eigene Adressen */
    roomId?: string | null;
    onclose: () => void;
  } = $props();

  const scheme = $derived(editor.plan.addressScheme);
  const init = (() => address)();
  let name = $state(init?.name ?? '');
  let addrText = $state(init?.text ?? suggest());
  let dpt = $state(init?.dpt ?? '');
  let description = $state(init?.description ?? '');
  const freeEntry = (() =>
    init?.kind === 'free'
      ? editor.plan.freeAddresses.find((f) => `free:${f.id}` === init.key)
      : undefined)();
  let room = $state<string>(freeEntry?.roomId ?? (() => presetRoom)() ?? '');
  let dialog = $state<HTMLDialogElement | null>(null);

  const parsed = $derived(parseAddress(addrText, scheme));
  const occupiedBy = $derived.by(() => {
    if (!parsed) return null;
    const id = addressId(parsed);
    return (
      editor.result.addresses.find((a) => a.key !== init?.key && addressId(a.address) === id) ??
      null
    );
  });
  const isFree = $derived(!init || init.kind === 'free');
  const override = $derived(init ? editor.plan.overrides[init.key] : undefined);

  /** Nächste freie Adresse in HG 0 bzw. hinter der letzten Adresse */
  function suggest(): string {
    const last = editor.result.addresses.at(-1);
    const base = last
      ? { ...last.address, sub: last.address.sub + 1 }
      : { main: 0, middle: 0, sub: editor.plan.firstSub };
    return formatAddress(base, editor.plan.addressScheme);
  }

  $effect(() => {
    dialog?.showModal();
  });

  function save(e: SubmitEvent) {
    e.preventDefault();
    if (!parsed) return;
    const a = init;
    if (!a) {
      editor.change((d) => {
        d.freeAddresses.push({
          id: newId(),
          address: parsed,
          name: name.trim(),
          dpt,
          description,
          roomId: room || null,
        });
      });
    } else if (a.kind === 'free') {
      const id = a.key.slice('free:'.length);
      editor.change((d) => {
        const f = d.freeAddresses.find((x) => x.id === id);
        if (f)
          Object.assign(f, {
            address: parsed,
            name: name.trim(),
            dpt,
            description,
            roomId: room || null,
          });
      });
    } else {
      editor.change((d) => {
        const o = { ...(d.overrides[a.key] ?? {}) };
        const generated = generatedValues(a);
        if (name.trim() !== generated.name || o.name !== undefined) o.name = name.trim();
        if (o.name === generated.name) delete o.name;
        if (addrText.trim() !== generated.text || o.address) o.address = parsed;
        if (o.address && formatAddress(o.address, scheme) === generated.text) delete o.address;
        if (dpt !== generated.dpt || o.dpt !== undefined) o.dpt = dpt;
        if (o.dpt === generated.dpt) delete o.dpt;
        if (Object.keys(o).length) d.overrides[a.key] = o;
        else delete d.overrides[a.key];
      });
    }
    onclose();
  }

  /** Werte ohne Override (zum Vergleich) */
  function generatedValues(a: PlannedAddress) {
    const res = editor.result.all.find((x) => x.key === a.key)!;
    const o = editor.plan.overrides[a.key] ?? {};
    // Overrides kurz herausrechnen: Werte aus einem Plan ohne dieses Override
    if (!Object.keys(o).length) return { name: res.name, text: res.text, dpt: res.dpt };
    const plain = $state.snapshot(editor.plan);
    delete plain.overrides[a.key];
    return computeOn(plain, a.key) ?? { name: res.name, text: res.text, dpt: res.dpt };
  }

  function computeOn(plan: typeof editor.plan, key: string) {
    // Lazy import vermeiden: Generator ist bereits im Bundle
    const r = editor.compute(plan).all.find((x) => x.key === key);
    return r ? { name: r.name, text: r.text, dpt: r.dpt } : null;
  }

  function reset() {
    if (!init) return;
    editor.change((d) => {
      delete d.overrides[init.key];
    });
    onclose();
  }

  function remove() {
    if (!init) return;
    if (init.kind === 'free') {
      const id = init.key.slice('free:'.length);
      editor.change((d) => {
        d.freeAddresses = d.freeAddresses.filter((x) => x.id !== id);
      });
    } else {
      editor.change((d) => {
        d.overrides[init.key] = { ...(d.overrides[init.key] ?? {}), deleted: true };
      });
    }
    onclose();
  }
</script>

<dialog bind:this={dialog} class="dlg" {onclose} aria-labelledby="addr-dlg-title">
  <form class="stack" onsubmit={save}>
    <h2 id="addr-dlg-title">{init ? t('plan.editAddress') : t('plan.newAddress')}</h2>
    {#if init && init.kind !== 'free'}
      <p class="muted small">
        {init.functionName}{init.label ? ` · ${init.label}` : ''}{init.description
          ? ` · ${init.description}`
          : ''}
      </p>
    {/if}
    <div class="form-row">
      <label class="addr">
        {t('plan.address')}
        <input
          bind:value={addrText}
          class="mono"
          required
          aria-invalid={!parsed}
          placeholder={scheme === 'three_level' ? '1/2/3' : '1/300'}
        />
        <span class="hint">
          {scheme === 'three_level' ? t('plan.addressFormat3') : t('plan.addressFormat2')}
        </span>
      </label>
      <label class="grow">
        {t('plan.name')}
        <input bind:value={name} required maxlength="120" />
      </label>
    </div>
    {#if !parsed && addrText}<div class="alert alert-error">{t('plan.invalidAddress')}</div>{/if}
    {#if occupiedBy}<div class="alert alert-warning">
        {t('plan.occupied', { name: `${occupiedBy.text} ${occupiedBy.name}` })}
      </div>{/if}
    <div class="field">
      <span class="flabel">{t('plan.dpt')}</span>
      <DptSelect bind:value={dpt} />
    </div>
    {#if isFree}
      <div class="form-row">
        <label class="grow">
          {t('plan.description')}
          <input bind:value={description} maxlength="200" />
        </label>
        {#if editor.plan.rooms.length}
          <label>
            {t('plan.room')}
            <select bind:value={room}>
              <option value="">{t('plan.noRoom')}</option>
              {#each editor.plan.rooms as r (r.id)}<option value={r.id}>{r.name}</option>{/each}
            </select>
          </label>
        {/if}
      </div>
    {/if}
    <div class="row buttons">
      <button class="btn btn-primary" type="submit" disabled={!parsed}>{t('common.save')}</button>
      <button class="btn" type="button" onclick={() => dialog?.close()}>
        {t('common.cancel')}
      </button>
      <span class="spacer"></span>
      {#if override && Object.keys(override).length}
        <button class="btn" type="button" onclick={reset}>{t('plan.resetChanges')}</button>
      {/if}
      {#if init}
        <button class="btn btn-danger" type="button" onclick={remove}>
          {t('plan.deleteAddress')}
        </button>
      {/if}
    </div>
  </form>
</dialog>

<style>
  .dlg {
    width: min(560px, calc(100vw - 2rem));
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    color: var(--text);
    padding: 1.25rem;
    overflow: visible;
  }
  .dlg::backdrop {
    background: rgb(0 0 0 / 0.45);
  }
  .addr {
    flex: 0 1 9rem;
  }
  .grow {
    flex: 2 1 14rem;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .flabel {
    font-weight: 500;
    font-size: 0.95rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .buttons {
    flex-wrap: wrap;
  }
  .spacer {
    flex: 1;
  }
</style>
