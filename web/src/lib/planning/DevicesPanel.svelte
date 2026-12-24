<script lang="ts">
  import { flushSync, onMount, tick, untrack } from 'svelte';
  import {
    assignFromEtsLinks,
    assignWithSiblings,
    autoAssign,
    etsChannelLinks,
    billOfMaterials,
    buildLinkList,
    formatDpt,
    bomTotals,
    cabinetWidth,
    checkPhysicalAddress,
    nextFreeAddress,
    parsePhysicalAddress,
    planCabinets,
    topology,
    channelAssignments,
    clearOrphanChannels,
    DALI_ECG_PER_LINE,
    DALI_MODES,
    DALI_PRESET,
    DALI_GROUPS_PER_LINE,
    daliLineRemovals,
    daliLines,
    daliLineSizes,
    deviceChannelLabel,
    MAX_DALI_LINES,
    isOpenObject,
    profileChannelFor,
    setChannelObject,
    setDaliLineSizes,
    DEVICE_PRESETS,
    DEVICE_TYPES,
    deviceFits,
    functionInstances,
    instanceKey,
    isActuator,
    isSensor,
    isSystem,
    MAX_CHANNELS,
    newId,
    orphanChannels,
    type CatalogItemView,
    type CatalogOverview,
    type Device,
    type DeviceProfile,
    type LinkRow,
    type DeviceType,
    type DaliMode,
  } from '@ga-planer/shared';
  import { apiGet } from '#lib/api.ts';
  import { confirmDialog } from '#lib/confirm.svelte.ts';
  import { formatMoney } from '#lib/format.ts';
  import Markdown from '#lib/components/Markdown.svelte';
  import { t } from '#lib/i18n/index.ts';
  import type { PlanEditor } from './editor.svelte';
  import EtsProjectImport from './EtsProjectImport.svelte';
  import SystemObjects from './SystemObjects.svelte';
  import CabinetPicker from './CabinetPicker.svelte';
  import {
    catalogSource,
    effectiveSource,
    inSource,
    sourceCounts,
    type CatalogSource,
  } from '#lib/catalog-source.svelte.ts';
  import { dedupeCatalog } from '@ga-planer/shared';

  let { editor }: { editor: PlanEditor } = $props();

  const ro = $derived(editor.readOnly);
  const devices = $derived(editor.plan.devices);
  const instances = $derived(functionInstances(editor.readPlan));
  const byKey = $derived(new Map(instances.map((f) => [f.key, f])));
  const assigned = $derived(channelAssignments(editor.readPlan));
  const unassigned = $derived(instances.filter((f) => !assigned.has(f.key)));
  const orphans = $derived(orphanChannels(editor.readPlan));
  const bom = $derived(billOfMaterials(editor.readPlan));
  const sums = $derived(bomTotals(bom));
  const hasPrices = $derived(bom.some((b) => b.priceBuy !== null || b.priceList !== null));
  const hasTe = $derived(bom.some((b) => b.te !== null));
  const fullArticle = (x: { manufacturer: string; article: string }) =>
    [x.manufacturer, x.article].filter((v) => v.trim()).join(' ');

  // Verknüpfungen (Gruppenadresse → Kommunikationsobjekt) je Aktor
  const links = $derived(
    new Map(buildLinkList(editor.readPlan, editor.result).map((l) => [l.device.id, l.rows])),
  );
  /** ETS-Verknüpfungen je Gerät und Kanal (aus einem importierten ETS-Projekt) */
  const etsLinks = $derived(
    new Map(
      editor.readPlan.devices.map((d) => [
        d.id,
        etsChannelLinks(editor.readPlan, d, editor.result),
      ]),
    ),
  );
  /** Belegte Kanäle: Funktion zugeordnet oder per ETS-Verknüpfung belegt */
  const usage = (d: Device) => {
    const ets = etsLinks.get(d.id);
    const used = d.channels.filter((c, i) => c || ets?.has(i)).length;
    return { used, free: d.channels.length - used };
  };
  const etsText = (d: Device, i: number) => {
    const list = etsLinks.get(d.id)?.get(i);
    if (!list?.length) return '';
    const first = list[0]!;
    const more = list.length > 1 ? ` ${t('devices.etsMore', { count: list.length - 1 })}` : '';
    return `${t('devices.etsLinked')}: ${first.ga} ${first.name}${more}`;
  };
  let openLinks = $state<string | null>(null);
  const chLabel = (d: Device, i: number) => {
    const p = d.type === 'dali' ? '' : d.profile?.channels[i]?.label;
    return p && p.length <= 4 ? p : deviceChannelLabel(d, i);
  };
  /** Adressen nach Schlüssel (für die Objektauswahl in der Verknüpfungsliste) */
  const addrByKey = $derived(new Map(editor.result.addresses.map((a) => [a.key, a])));
  /** Verknüpfungszeile, deren Objektauswahl gerade offen ist (Liste erst dann rendern) */
  let openObject = $state<string | null>(null);
  function openObjects(key: string) {
    if (openObject !== key) flushSync(() => (openObject = key));
  }
  /** Geräte mit aufgeklappten „Weiteren Verknüpfungen“ */
  let extraLinks = $state<string | null>(null);
  const rowKey = (r: LinkRow) => `${r.gaKey}|${r.object?.number ?? ''}|${r.channel}`;
  const objectText = (o: { number: number; text: string; func: string }) =>
    isOpenObject(o.number)
      ? `${t('links.openNumber')} ${o.func}`
      : `${o.number} ${[o.text, o.func].filter(Boolean).join(' – ')}`.trim();

  /** Objekt einer Gruppenadresse von Hand festlegen ('' = wieder automatisch) */
  function setRowObject(d: Device, r: LinkRow, value: string) {
    const a = addrByKey.get(r.gaKey);
    if (!a) return;
    const o = value
      ? (profileChannelFor(d, r.channel)?.objects.find((x) => String(x.number) === value) ?? null)
      : null;
    update(d.id, (x) => setChannelObject(x, r.channel, a.address, o));
    openObject = null;
  }

  const daliUnit = (d: Device) => t(`devices.daliUnit_${d.daliMode}`);
  const daliPer = (mode: DaliMode) => (mode === 'group' ? DALI_GROUPS_PER_LINE : DALI_ECG_PER_LINE);

  /** Kanäle je DALI-Linie ändern (auch Linien hinzufügen/entfernen) */
  async function setLines(d: Device, sizes: number[]): Promise<boolean> {
    const lost = daliLineRemovals(d, sizes);
    if (lost) {
      const ok = await confirmDialog({
        title: t('devices.resizeTitle'),
        message: t('devices.resizeMessage', { count: lost }),
        confirmLabel: t('common.confirm'),
      });
      if (!ok) return false;
    }
    update(d.id, (x) => setDaliLineSizes(x, sizes));
    return true;
  }
  const linkHint = (r: LinkRow) =>
    r.noProfile
      ? t('links.noProfile')
      : !r.object
        ? t('links.noMatch')
        : isOpenObject(r.object.number)
          ? t('links.openHint')
          : r.object.visible
            ? ''
            : t('links.needsParam');

  // Katalog
  let catalog = $state<CatalogItemView[]>([]);
  let newProfile = $state<DeviceProfile | null>(null);
  async function catalogProfile(id: string): Promise<DeviceProfile | null> {
    try {
      return await apiGet<DeviceProfile | null>(`/api/catalog/${id}/profile`);
    } catch {
      return null;
    }
  }
  let catalogLoaded = $state(false);
  let catalogId = $state('');
  let catalogDefault = $state<CatalogSource | null>(null);
  onMount(async () => {
    if (editor.readOnly) return;
    try {
      const o = await apiGet<CatalogOverview>('/api/catalog');
      catalog = o.items;
      catalogDefault = o.defaultSource;
      if (!catalog.length) addMode = 'free';
    } catch {
      catalog = [];
      addMode = 'free';
    } finally {
      catalogLoaded = true;
    }
  });
  const catalogSources = $derived(sourceCounts(catalog));
  const pickSource = $derived(effectiveSource(catalog, catalogSource.source(catalogDefault)));
  /**
   * Auswahlliste: Favoriten und zuletzt verwendete Artikel oben, dann nach Hersteller.
   * Bei „Alle Kataloge“ werden doppelte Artikel wie auf der Katalogseite ausgeblendet.
   */
  const catalogGroups = $derived.by(() => {
    let list = catalog.filter((c) => inSource(c, pickSource));
    if (pickSource === 'all' && catalogSource.dedupe) list = dedupeCatalog(list).items;
    const byId = new Map(list.map((c) => [c.id, c]));
    const groups: [string, CatalogItemView[]][] = [];
    const shown = new Set<string>();
    const favorites = list.filter((c) => c.favorite);
    if (favorites.length) {
      groups.push([t('catalog.pickFavorites'), favorites]);
      for (const c of favorites) shown.add(c.id);
    }
    const recent = catalogSource.recent
      .map((id) => byId.get(id))
      .filter((c): c is CatalogItemView => !!c && !shown.has(c.id));
    if (recent.length) {
      groups.push([t('catalog.pickRecent'), recent]);
      for (const c of recent) shown.add(c.id);
    }
    const m = new Map<string, CatalogItemView[]>();
    for (const c of list) {
      if (shown.has(c.id)) continue;
      m.set(c.manufacturer, [...(m.get(c.manufacturer) ?? []), c]);
    }
    return [...groups, ...m.entries()];
  });
  function setPickSource(v: CatalogSource) {
    catalogSource.value = v;
    const c = catalog.find((x) => x.id === catalogId);
    if (c && !inSource(c, v)) {
      catalogId = '';
      newProfile = null;
    }
  }
  const actuatorCount = $derived(devices.filter((d) => isActuator(d.type)).length);
  const sensorCount = $derived(devices.filter((d) => isSensor(d.type)).length);
  const systemCount = $derived(devices.filter((d) => isSystem(d.type)).length);
  const totals = $derived(
    devices.reduce(
      (acc, d) => {
        if (!isActuator(d.type)) return acc;
        const u = usage(d);
        return { used: acc.used + u.used, all: acc.all + d.channels.length };
      },
      { used: 0, all: 0 },
    ),
  );
  const summaryText = $derived(
    [
      actuatorCount
        ? t('devices.summary', { devices: actuatorCount, used: totals.used, all: totals.all })
        : '',
      sensorCount ? t('devices.summarySensors', { count: sensorCount }) : '',
      systemCount ? t('devices.summarySystem', { count: systemCount }) : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  /** Verteiler zur Auswahl (angelegte und an Geräten eingetragene) */
  const cabinetNames = $derived(planCabinets(editor.readPlan));
  const cabinets = $derived.by(() => {
    const groups = new Map<string, Device[]>();
    // Angelegte Verteiler auch ohne Geräte zeigen
    for (const c of editor.readPlan.cabinets) groups.set(c.trim(), []);
    for (const d of devices) {
      if (isSensor(d.type)) continue;
      const k = d.cabinet.trim();
      const list = groups.get(k);
      if (list) list.push(d);
      else groups.set(k, [d]);
    }
    return [...groups.entries()];
  });

  // Räume (Gebäudereihenfolge) für Sensoren / Taster
  const roomOptions = $derived.by(() => {
    const floors = new Map(editor.plan.floors.map((f, i) => [f.id, { f, i }]));
    const n = editor.plan.floors.length;
    return editor.plan.rooms
      .map((r, i) => {
        const fl = r.floorId ? floors.get(r.floorId) : undefined;
        return {
          id: r.id,
          label: [fl?.f.name, r.name].filter(Boolean).join(' · '),
          room: r.name,
          rank: (fl?.i ?? n) * 10000 + i,
        };
      })
      .sort((a, b) => a.rank - b.rank);
  });
  const roomLabel = $derived(new Map(roomOptions.map((r) => [r.id, r.label])));
  const roomOfPosition = $derived(new Map(editor.plan.positions.map((p) => [p.id, p.roomId])));
  /** Sensoren nach Raum, in Gebäudereihenfolge; ohne Raum zuletzt */
  const sensorRooms = $derived.by(() => {
    const groups = new Map<string, Device[]>();
    for (const d of devices) {
      if (!isSensor(d.type)) continue;
      const k = d.roomId && roomLabel.has(d.roomId) ? d.roomId : '';
      const list = groups.get(k);
      if (list) list.push(d);
      else groups.set(k, [d]);
    }
    const order = new Map(roomOptions.map((r, i) => [r.id, i]));
    return [...groups.entries()].sort(
      (a, b) => (order.get(a[0]) ?? 1e9) - (order.get(b[0]) ?? 1e9),
    );
  });

  // Neuer Aktor
  let newType = $state<DeviceType>('switch');
  let newDaliMode = $state<DaliMode>('group');
  /** Kanäle (Gruppen bzw. EVG) je DALI-Linie beim Anlegen */
  let newDaliLines = $state<number[]>([DALI_GROUPS_PER_LINE]);
  /** DALI-Linien aus der Kanalzahl des Katalogs (Produktdatei: ein Kanal je DALI-Linie) */
  function daliLinesFor(channels: number, mode: DaliMode): number[] {
    const per = daliPer(mode);
    if (channels >= 1 && channels <= MAX_DALI_LINES)
      return Array.from({ length: channels }, () => per);
    const out: number[] = [];
    for (let rest = Math.max(1, channels); rest > 0 && out.length < MAX_DALI_LINES; rest -= per)
      out.push(Math.min(per, rest));
    return out;
  }
  let newChannels = $state(8);
  let newName = $state('');
  let newCabinet = $state('');
  let newRoomId = $state('');
  let newArticle = $state('');
  let newManufacturer = $state('');
  let newTe = $state('');
  /** Stromaufnahme aus dem Katalog (kein eigenes Feld beim Anlegen) */
  let newBusMa = $state<number | null>(null);
  let newPriceBuy = $state('');
  let newPriceList = $state('');
  let editing = $state<string | null>(null);
  let message = $state('');
  let etsImport = $state(false);

  // Gerät hinzufügen: aus dem Katalog (Suche) oder frei
  let addOpen = $state(false);
  // Leeres Projekt: Hinzufügen gleich offen
  onMount(() => {
    if (!editor.plan.devices.length) addOpen = true;
  });
  let addMode = $state<'catalog' | 'free'>('catalog');
  let query = $state('');
  /** Katalogsuche offen, obwohl schon ein Artikel gewählt ist */
  let searching = $state(false);
  let searchInput = $state<HTMLInputElement | null>(null);
  let newPa = $state('');
  /** Adresse wurde vorgeschlagen (nicht getippt): folgt dem Gerätetyp */
  let paAuto = $state(false);
  $effect(() => {
    const ty = newType;
    untrack(() => {
      if (!paAuto) return;
      const p = parsePhysicalAddress(newPa);
      if (p && p.device !== null)
        newPa = nextFreeAddress(editor.readPlan, p.area, p.line, ty) ?? newPa;
    });
  });
  let addedText = $state('');
  const paError = $derived.by(() => {
    const r = checkPhysicalAddress(editor.readPlan, newPa);
    return r ? t(`devices.pa_${r}`) : '';
  });
  /** Nächste freie physikalische Adresse je bekannter Linie */
  const paSuggestions = $derived(
    topology(editor.readPlan)
      .lines.map((l) => nextFreeAddress(editor.readPlan, l.area, l.line, newType))
      .filter((a): a is string => !!a),
  );
  /** Suchtext je Katalogeintrag (Hersteller, Bezeichnung, Artikelnummer, Typ, Beschreibung) */
  const haystack = $derived(
    new Map(
      catalog.map((c) => [
        c.id,
        [c.manufacturer, c.name, c.article, typeLabel(c.type), c.description]
          .join(' ')
          .toLowerCase(),
      ]),
    ),
  );
  /** Treffer in der Reihenfolge der Auswahl (Favoriten, zuletzt verwendet, Hersteller) */
  const hits = $derived.by(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const flat = catalogGroups.flatMap(([, list]) => list);
    const found = words.length
      ? flat.filter((c) => {
          const h = haystack.get(c.id) ?? '';
          return words.every((w) => h.includes(w));
        })
      : flat;
    return { total: found.length, items: found.slice(0, 40) };
  });

  const hitInfo = $derived(
    [
      query.trim()
        ? t('devices.catalogHits', { count: hits.total })
        : t('devices.catalogHitsAll', { count: hits.total }),
      hits.total > hits.items.length
        ? t('devices.catalogHitsMore', { count: hits.items.length })
        : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );

  async function openAdd() {
    addOpen = true;
    if (!catalog.length && catalogLoaded) addMode = 'free';
    await tick();
    document.querySelector('.addcard')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (addMode === 'catalog' && (!catalogId || searching)) searchInput?.focus();
  }

  function setAddMode(m: 'catalog' | 'free') {
    if (m === addMode) return;
    addMode = m;
    addedText = '';
    if (m === 'free') {
      // freie Eingabe: Katalogwerte nicht übernehmen
      onTypeChange();
    } else {
      searching = false;
      void tick().then(() => searchInput?.focus());
    }
  }

  async function startSearch() {
    searching = true;
    addedText = '';
    await tick();
    searchInput?.focus();
  }

  async function pickCatalog(id: string) {
    catalogId = id;
    searching = false;
    addedText = '';
    await onCatalogPick();
  }

  function addCabinet(name: string) {
    editor.change((p) => {
      if (!p.cabinets.some((c) => c.toLowerCase() === name.toLowerCase())) p.cabinets.push(name);
    });
  }

  function removeCabinet(name: string) {
    editor.change((p) => {
      p.cabinets = p.cabinets.filter((c) => c.trim() !== name);
    });
  }

  const prefix = (type: DeviceType) => t(`devices.prefix_${type}`);
  function suggestName(type: DeviceType): string {
    const p = prefix(type);
    let n = devices.filter((d) => d.type === type).length + 1;
    while (devices.some((d) => d.name === `${p}${n}`)) n++;
    return `${p}${n}`;
  }
  const typeLabel = (type: DeviceType) => t(`devices.type_${type}`);

  const num = (v: string): number | null => {
    const s = v.trim().replace(/\s|€/g, '').replace(',', '.');
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const show = (v: number | null) => (v === null ? '' : String(v).replace('.', ','));
  const showPrice = (v: number | null) => (v === null ? '' : v.toFixed(2).replace('.', ','));

  async function onCatalogPick() {
    newProfile = null;
    const c = catalog.find((x) => x.id === catalogId);
    if (!c) return;
    if (c.profileInfo) {
      void catalogProfile(c.id).then((p) => {
        if (catalogId === c.id) newProfile = p;
      });
    }
    newType = c.type;
    newChannels = c.channels;
    if (c.type === 'dali') newDaliLines = daliLinesFor(c.channels, newDaliMode);
    newManufacturer = c.manufacturer;
    newArticle = c.article;
    newTe = show(c.te);
    newBusMa = c.busMa;
    newPriceBuy = showPrice(c.priceBuy);
    newPriceList = showPrice(c.priceList);
  }

  function onTypeChange() {
    catalogId = '';
    newProfile = null;
    newArticle = '';
    newManufacturer = '';
    newTe = '';
    newBusMa = null;
    newPriceBuy = '';
    newPriceList = '';
    if (newType === 'dali') {
      newChannels = DALI_PRESET[newDaliMode];
      newDaliLines = [DALI_PRESET[newDaliMode]];
      return;
    }
    if (newType === 'system') {
      newChannels = 0;
      return;
    }
    const presets = DEVICE_PRESETS[newType];
    if (!presets.includes(newChannels)) newChannels = presets[Math.min(1, presets.length - 1)]!;
  }

  async function setDaliMode(d: Device, mode: DaliMode) {
    if (mode === d.daliMode) return;
    // Linienaufteilung behalten, nur auf die Höchstzahl der neuen Adressierung begrenzen
    const sizes = daliLineSizes(d).map((n) => Math.min(n, daliPer(mode)));
    const lost = daliLineRemovals(d, sizes);
    if (d.channels.some(Boolean)) {
      const ok = await confirmDialog({
        title: t('devices.daliModeChange'),
        message: lost
          ? `${t('devices.daliModeChangeMessage')} ${t('devices.resizeMessage', { count: lost })}`
          : t('devices.daliModeChangeMessage'),
        confirmLabel: t('common.confirm'),
      });
      if (!ok) return;
    }
    update(d.id, (x) => {
      setDaliLineSizes(x, sizes);
      x.daliMode = mode;
      x.daliEcg = [];
    });
  }

  function setEcg(d: Device, index: number, value: string) {
    const n = value.trim() === '' ? null : Math.round(Number(value));
    update(
      d.id,
      (x) => {
        const list = Array.from({ length: x.channels.length }, (_, i) => x.daliEcg[i] ?? null);
        list[index] =
          n === null || !Number.isFinite(n) ? null : Math.max(0, Math.min(DALI_ECG_PER_LINE, n));
        while (list.length && list[list.length - 1] === null) list.pop();
        x.daliEcg = list;
      },
      `de-${d.id}-${index}`,
    );
  }

  function add(e: SubmitEvent) {
    e.preventDefault();
    if (addMode === 'catalog' && !catalogId) return;
    if (paError) return;
    if (catalogId) catalogSource.used(catalogId);
    const pa = newPa.trim();
    const daliSizes =
      newType === 'dali'
        ? newDaliLines
            .slice(0, MAX_DALI_LINES)
            .map((n) => Math.max(0, Math.min(daliPer(newDaliMode), Math.round(n) || 0)))
        : [];
    const count = isSystem(newType)
      ? 0
      : newType === 'dali'
        ? Math.max(
            1,
            daliSizes.reduce((a, b) => a + b, 0),
          )
        : Math.max(1, Math.min(MAX_CHANNELS, Math.round(newChannels) || 1));
    const name = newName.trim() || suggestName(newType);
    const sensor = isSensor(newType);
    editor.change((d) => {
      d.devices.push({
        id: newId(),
        type: newType,
        name,
        cabinet: sensor ? '' : newCabinet.trim(),
        roomId: sensor && newRoomId ? newRoomId : null,
        article: newArticle.trim(),
        physicalAddress: pa,
        busMa: catalogId ? newBusMa : null,
        channels: Array.from({ length: count }, () => null),
        manufacturer: newManufacturer.trim(),
        catalogId: catalogId || null,
        te: num(newTe),
        priceBuy: num(newPriceBuy),
        priceList: num(newPriceList),
        profile: catalogId && newProfile ? $state.snapshot(newProfile) : null,
        daliMode: newDaliMode,
        daliEcg: [],
        daliLineSizes: daliSizes.reduce((a, b) => a + b, 0) ? daliSizes : [],
        links: [],
      });
    });
    newName = '';
    message = '';
    addedText = t('devices.added', { name });
    // Nächstes Gerät in derselben Linie: nächste freie Adresse vorschlagen
    const parsed = parsePhysicalAddress(pa);
    newPa =
      parsed && parsed.device !== null
        ? (nextFreeAddress(editor.readPlan, parsed.area, parsed.line, newType) ?? '')
        : '';
    paAuto = !!newPa;
  }

  function update(id: string, fn: (d: Device) => void, coalesce?: string) {
    editor.change((p) => {
      const d = p.devices.find((x) => x.id === id);
      if (d) fn(d);
    }, coalesce);
  }

  function setChannel(id: string, index: number, value: string) {
    if (!value) {
      update(id, (d) => void (d.channels[index] = null));
      return;
    }
    const f = byKey.get(value);
    if (!f) return;
    // Weitere Instanzen derselben Funktion (z. B. 5 Leuchten) auf die folgenden freien Kanäle
    let added: number[] = [];
    editor.change((p) => {
      added = assignWithSiblings(p, id, index, f);
    });
    const d = devices.find((x) => x.id === id);
    message =
      added.length && d
        ? t('devices.siblingsAssigned', {
            count: added.length,
            name: f.functionName,
            channels: added.map((i) => chLabel(d, i)).join(', '),
          })
        : '';
  }

  async function resize(d: Device, count: number): Promise<boolean> {
    const min = isSystem(d.type) ? 0 : 1;
    count = Math.max(min, Math.min(MAX_CHANNELS, Math.round(count) || min));
    const lost = d.channels.slice(count).filter(Boolean).length;
    if (lost) {
      const ok = await confirmDialog({
        title: t('devices.resizeTitle'),
        message: t('devices.resizeMessage', { count: lost }),
        confirmLabel: t('common.confirm'),
      });
      if (!ok) return false;
    }
    update(d.id, (x) => {
      x.channels =
        count < x.channels.length
          ? x.channels.slice(0, count)
          : [...x.channels, ...Array.from({ length: count - x.channels.length }, () => null)];
      x.daliEcg = x.daliEcg.slice(0, count);
      x.daliLineSizes = [];
    });
    return true;
  }

  /** Typ ändern: Systemgeräte haben keine Kanäle, Sensoren einen Raum statt Verteiler */
  async function setType(d: Device, type: DeviceType): Promise<void> {
    if (type === d.type) return;
    if (isSystem(type) && d.channels.length) {
      const ok = await resize({ ...d, type }, 0);
      if (!ok) return;
    } else if (isSystem(d.type) && !d.channels.length) {
      const preset = DEVICE_PRESETS[type][0] ?? 1;
      update(d.id, (x) => void (x.channels = Array.from({ length: preset }, () => null)));
    }
    update(d.id, (x) => {
      x.type = type;
      if (!isSensor(type)) x.roomId = null;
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
      // zuerst aus den ETS-Verknüpfungen, dann nach Funktionsart
      n = assignFromEtsLinks(p, deviceId) + autoAssign(p, deviceId);
    });
    message = t('devices.autoDone', { count: n });
  }

  function cleanup() {
    editor.change((p) => void clearOrphanChannels(p));
  }

  /** Auswahlliste für einen Kanal: aktuelle Belegung, passende freie, andere freie */
  /** Belegung eines Kanals (ohne die Auswahlliste) */
  function current(d: Device, index: number) {
    const cur = d.channels[index];
    const curKey = cur ? instanceKey(cur.positionId, cur.instance) : '';
    return { curKey, current: curKey ? byKey.get(curKey) : undefined };
  }

  /**
   * Kanal, dessen Auswahlliste gefüllt ist. Die Listen entstehen erst beim Öffnen (Maus,
   * Fokus): bei vielen Geräten und Funktionen spart das zehntausende Einträge im DOM.
   */
  let openChannel = $state('');
  function openList(key: string) {
    if (openChannel === key) return;
    // sofort rendern, bevor der Browser die Liste aufklappt
    flushSync(() => (openChannel = key));
  }

  function options(d: Device, index: number) {
    const { curKey } = current(d, index);
    if (isSensor(d.type)) {
      // Sensoren bedienen Funktionen, die schon ein Aktor schaltet: alle anbieten, eigener Raum zuerst
      const all = instances.filter((f) => f.key !== curKey);
      const here = (f: { positionId: string }) =>
        !!d.roomId && roomOfPosition.get(f.positionId) === d.roomId;
      return {
        curKey,
        current: curKey ? byKey.get(curKey) : undefined,
        fitting: all.filter(here),
        others: all.filter((f) => !here(f)),
      };
    }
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
    {#if !ro}
      <div class="row wrap headbtns">
        <button
          class="btn btn-primary"
          type="button"
          aria-expanded={addOpen}
          onclick={() => void openAdd()}
        >
          + {t('devices.add')}
        </button>
        <button class="btn btn-sm" type="button" onclick={() => (etsImport = true)}>
          {t('ets.importButton')}
        </button>
      </div>
    {/if}
  </div>
  {#if !ro && addOpen}
    <section class="addcard" aria-labelledby="add-title">
      <div class="row addhead">
        <h3 id="add-title">{t('devices.add')}</h3>
        {#if catalog.length}
          <div class="seg" role="group" aria-label={t('devices.addMode')}>
            <button
              type="button"
              class={['btn btn-sm', { 'btn-primary': addMode === 'catalog' }]}
              aria-pressed={addMode === 'catalog'}
              onclick={() => setAddMode('catalog')}
            >
              {t('devices.addFromCatalog')}
            </button>
            <button
              type="button"
              class={['btn btn-sm', { 'btn-primary': addMode === 'free' }]}
              aria-pressed={addMode === 'free'}
              onclick={() => setAddMode('free')}
            >
              {t('devices.addFree')}
            </button>
          </div>
        {/if}
        <span class="spacer"></span>
        <a class="small" href="/catalog">{t('catalog.manage')}</a>
        <button class="btn btn-sm btn-ghost" type="button" onclick={() => (addOpen = false)}>
          {t('common.close')}
        </button>
      </div>
      <form class="addform" onsubmit={add}>
        {#if addMode === 'catalog'}
          {const picked = $derived(catalog.find((x) => x.id === catalogId))}
          <div class="full pick">
            {#if picked && !searching}
              <div class="picked">
                <div class="pickedtext">
                  <strong>{picked.name}</strong>
                  <span class="muted small">
                    {[
                      picked.manufacturer,
                      picked.article,
                      typeLabel(picked.type),
                      picked.channels && picked.type !== 'dali'
                        ? t('devices.channelsCount', { count: picked.channels })
                        : '',
                      picked.priceList !== null ? formatMoney(picked.priceList) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}{#if newProfile}
                      · {t('links.withProfile')}{/if}
                  </span>
                </div>
                <button class="btn btn-sm" type="button" onclick={startSearch}>
                  {t('devices.pickOther')}
                </button>
              </div>
              {#if picked.description.trim()}
                <details class="pickdesc">
                  <summary class="small">{t('catalog.showDescription')}</summary>
                  <Markdown source={picked.description} />
                </details>
              {/if}
            {:else}
              <div class="searchrow">
                <label class="grow">
                  {t('devices.catalogSearch')}
                  <input
                    bind:this={searchInput}
                    type="search"
                    bind:value={query}
                    placeholder={t('devices.catalogSearchPlaceholder')}
                    autocomplete="off"
                    onkeydown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const first = hits.items[0];
                        if (first) void pickCatalog(first.id);
                      }
                    }}
                  />
                </label>
                {#if catalogSources.length > 1}
                  <label class="srcpick">
                    {t('catalog.pickSource')}
                    <select
                      value={pickSource}
                      onchange={(e) => setPickSource(e.currentTarget.value as CatalogSource)}
                    >
                      <option value="all">{t('catalog.allSources')} ({catalog.length})</option>
                      {#each catalogSources as [src, n] (src)}
                        <option value={src}>{t(`catalog.source_${src}`)} ({n})</option>
                      {/each}
                    </select>
                  </label>
                {/if}
                {#if picked}
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    onclick={() => (searching = false)}
                  >
                    {t('common.cancel')}
                  </button>
                {/if}
              </div>
              <p class="muted small hitinfo">
                {hitInfo}
              </p>
              {#if hits.items.length}
                <ul class="hits">
                  {#each hits.items as c (c.id)}
                    <li>
                      <button
                        type="button"
                        class={['hit', { active: c.id === catalogId }]}
                        onclick={() => void pickCatalog(c.id)}
                      >
                        <span class="hitname">
                          {#if c.favorite}<span class="star" aria-hidden="true">
                              ★
                            </span>{/if}{c.name}
                        </span>
                        <span class="muted small">
                          {[
                            c.manufacturer,
                            c.article,
                            typeLabel(c.type),
                            c.channels && c.type !== 'dali'
                              ? t('devices.channelsCount', { count: c.channels })
                              : '',
                            pickSource === 'all' && catalogSources.length > 1
                              ? t(`catalog.source_${c.scope}`)
                              : '',
                            c.priceList !== null ? formatMoney(c.priceList) : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </button>
                    </li>
                  {/each}
                </ul>
              {/if}
            {/if}
          </div>
        {:else}
          {#if catalogLoaded && !catalog.length}
            <p class="full muted small">
              {t('catalog.empty')} <a href="/catalog">{t('catalog.manage')}</a>
            </p>
          {/if}
          <label>
            {t('devices.type')}
            <select bind:value={newType} onchange={onTypeChange}>
              {#each DEVICE_TYPES as ty (ty)}<option value={ty}>{typeLabel(ty)}</option>{/each}
            </select>
          </label>
        {/if}
        {#if addMode === 'free' || catalogId}
          {#if newType === 'dali'}
            <label>
              {t('devices.daliMode')}
              <select
                bind:value={newDaliMode}
                onchange={() => {
                  newChannels = DALI_PRESET[newDaliMode];
                  newDaliLines = newDaliLines.map(() => DALI_PRESET[newDaliMode]);
                }}
              >
                {#each DALI_MODES as m (m)}<option value={m}>
                    {t(`devices.daliMode_${m}`)}
                  </option>{/each}
              </select>
            </label>
          {/if}
          {#if newType === 'dali'}
            <label>
              {t('devices.daliLines')}
              <input
                type="number"
                min="1"
                max={MAX_DALI_LINES}
                value={newDaliLines.length}
                onchange={(e) => {
                  const n = Math.max(
                    1,
                    Math.min(MAX_DALI_LINES, Math.round(Number(e.currentTarget.value)) || 1),
                  );
                  newDaliLines = Array.from(
                    { length: n },
                    (_, i) => newDaliLines[i] ?? DALI_PRESET[newDaliMode],
                  );
                  e.currentTarget.value = String(n);
                }}
              />
            </label>
            {#each newDaliLines as n, li (li)}
              <label>
                {t('devices.daliLineCount', {
                  line: li + 1,
                  unit: t(`devices.daliUnit_${newDaliMode}`),
                })}
                <input
                  type="number"
                  min="0"
                  max={daliPer(newDaliMode)}
                  value={n}
                  onchange={(e) => {
                    const v = Math.max(
                      0,
                      Math.min(
                        daliPer(newDaliMode),
                        Math.round(Number(e.currentTarget.value)) || 0,
                      ),
                    );
                    newDaliLines[li] = v;
                    e.currentTarget.value = String(v);
                  }}
                />
              </label>
            {/each}
          {:else if !isSystem(newType) && addMode === 'free'}
            <label>
              {isSensor(newType) ? t('devices.sensorChannels') : t('devices.channels')}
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
          {/if}
          <label>
            {t('devices.name')}
            <input bind:value={newName} maxlength="80" placeholder={suggestName(newType)} />
          </label>
          <label>
            {t('devices.physicalAddress')}
            <input
              class="mono"
              bind:value={newPa}
              oninput={() => (paAuto = false)}
              maxlength="20"
              placeholder={paSuggestions[0] ?? '1.1.1'}
              list="pa-suggest"
              aria-invalid={paError ? true : undefined}
            />
            <datalist id="pa-suggest">
              {#each paSuggestions as a (a)}<option value={a}></option>{/each}
            </datalist>
            {#if paError}<span class="err small" role="alert">{paError}</span>{/if}
          </label>
          {#if isSensor(newType)}
            <label>
              {t('devices.room')}
              <select bind:value={newRoomId}>
                <option value="">{t('devices.noRoom')}</option>
                {#each roomOptions as r (r.id)}<option value={r.id}>{r.label}</option>{/each}
              </select>
            </label>
          {:else}
            <label>
              {t('devices.cabinet')}
              <CabinetPicker
                value={newCabinet}
                options={cabinetNames}
                label={t('devices.cabinet')}
                onpick={(v, created) => {
                  newCabinet = v;
                  if (created) addCabinet(v);
                }}
              />
            </label>
          {/if}
          {#if addMode === 'free'}
            <label>
              {t('devices.manufacturer')}
              <input bind:value={newManufacturer} maxlength="60" placeholder="z. B. MDT" />
            </label>
            <label>
              {t('catalog.article')}
              <input bind:value={newArticle} maxlength="120" />
            </label>
            <label>
              {t('catalog.te')}
              <input bind:value={newTe} inputmode="decimal" placeholder="4" />
            </label>
            <label>
              {t('catalog.priceBuy')}
              <input bind:value={newPriceBuy} inputmode="decimal" placeholder="0,00" />
            </label>
            <label>
              {t('catalog.priceList')}
              <input bind:value={newPriceList} inputmode="decimal" placeholder="0,00" />
            </label>
          {/if}
          <div class="full row">
            <button class="btn btn-primary" type="submit">{t('devices.add')}</button>
            {#if addedText}<span class="ok small" role="status">{addedText}</span>{/if}
          </div>
        {/if}
      </form>
    </section>
  {/if}

  {#if etsImport}
    <EtsProjectImport {editor} onclose={() => (etsImport = false)} ondone={(m) => (message = m)} />
  {/if}

  {#if devices.length}
    <div class="row summary">
      <span>{summaryText}</span>
      {#if actuatorCount && unassigned.length}
        <span class="warn">· {t('devices.unassigned', { count: unassigned.length })}</span>
      {/if}
      <span class="spacer"></span>
      {#if !ro}
        <button class="btn btn-sm" type="button" onclick={() => auto()}>
          {t('devices.autoAll')}
        </button>
      {/if}
    </div>
  {/if}
  {#if message}<div class="alert alert-success small" role="status">{message}</div>{/if}
  {#if orphans.length}
    <div class="alert alert-warning row">
      <span>{t('devices.orphans', { count: orphans.length })}</span>
      {#if !ro}<button class="btn btn-sm" type="button" onclick={cleanup}>
          {t('devices.cleanup')}
        </button>{/if}
    </div>
  {/if}

  {#if devices.length === 0}
    <p class="muted">{t('devices.empty')}</p>
  {/if}

  {#snippet deviceCard(d: Device)}
    {const u = $derived(usage(d))}
    <article class="dev">
      <header class="row dhead">
        <strong>{d.name}</strong>
        <span class="badge">{typeLabel(d.type)}</span>
        {#if !isSystem(d.type)}<span class="muted small">
            {t('devices.usage', { used: u.used, all: d.channels.length })}
          </span>{/if}
        {#if fullArticle(d)}<span class="muted small">· {fullArticle(d)}</span>{/if}
        {#if d.te !== null}<span class="muted small">· {show(d.te)} TE</span>{/if}
        {#if d.priceList !== null}<span class="muted small">
            · {t('devices.priceList')}
            {formatMoney(d.priceList)}
          </span>{/if}
        {#if d.physicalAddress}<span class="muted small mono">· {d.physicalAddress}</span>{/if}
        {#if d.profile}<span class="badge badge-green" title={d.profile.application}>KNX</span>{/if}
        <span class="spacer"></span>
        {#if !ro}
          {#if !isSystem(d.type)}<button
              class="btn btn-sm btn-ghost"
              type="button"
              onclick={() => auto(d.id)}
            >
              {t('devices.auto')}
            </button>{/if}
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-expanded={editing === d.id}
            onclick={() => (editing = editing === d.id ? null : d.id)}
          >
            {t('common.edit')}
          </button>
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
              onchange={(e) => {
                const sel = e.currentTarget;
                void setType(d, sel.value as DeviceType).then(() => {
                  sel.value = d.type;
                });
              }}
            >
              {#each DEVICE_TYPES as ty (ty)}<option value={ty}>{typeLabel(ty)}</option>{/each}
            </select>
          </label>
          {#if d.type === 'dali'}
            <label>
              {t('devices.daliMode')}
              <select
                value={d.daliMode}
                onchange={(e) => {
                  const sel = e.currentTarget;
                  void setDaliMode(d, sel.value as DaliMode).then(() => {
                    sel.value = d.daliMode;
                  });
                }}
              >
                {#each DALI_MODES as m (m)}<option value={m}>
                    {t(`devices.daliMode_${m}`)}
                  </option>{/each}
              </select>
            </label>
          {/if}
          {#if !isSystem(d.type) && d.type !== 'dali'}
            <label>
              {isSensor(d.type) ? t('devices.sensorChannels') : t('devices.channels')}
              <input
                type="number"
                min="1"
                max={MAX_CHANNELS}
                value={d.channels.length}
                onchange={(e) => resize(d, Number(e.currentTarget.value))}
              />
            </label>
          {/if}
          {#if isSensor(d.type)}
            <label>
              {t('devices.room')}
              <select
                value={d.roomId ?? ''}
                onchange={(e) => update(d.id, (x) => (x.roomId = e.currentTarget.value || null))}
              >
                <option value="">{t('devices.noRoom')}</option>
                {#each roomOptions as r (r.id)}<option value={r.id}>{r.label}</option>{/each}
              </select>
            </label>
          {:else}
            <label>
              {t('devices.cabinet')}
              <CabinetPicker
                value={d.cabinet}
                options={cabinetNames}
                label={t('devices.cabinet')}
                onpick={(v, created) => {
                  editor.change((p) => {
                    const x = p.devices.find((y) => y.id === d.id);
                    if (x) x.cabinet = v;
                    if (created && !p.cabinets.includes(v)) p.cabinets.push(v);
                  });
                }}
              />
            </label>
          {/if}
          <label>
            {t('devices.manufacturer')}
            <input
              value={d.manufacturer}
              maxlength="60"
              oninput={(e) =>
                update(d.id, (x) => (x.manufacturer = e.currentTarget.value), `dm-${d.id}`)}
            />
          </label>
          <label>
            {t('catalog.article')}
            <input
              value={d.article}
              maxlength="120"
              oninput={(e) =>
                update(d.id, (x) => (x.article = e.currentTarget.value), `da-${d.id}`)}
            />
          </label>
          <label>
            {t('catalog.te')}
            <input
              value={show(d.te)}
              inputmode="decimal"
              onchange={(e) => update(d.id, (x) => (x.te = num(e.currentTarget.value)))}
            />
          </label>
          <label>
            {t('catalog.busMa')}
            <input
              value={show(d.busMa)}
              inputmode="decimal"
              placeholder="z. B. 10"
              onchange={(e) => {
                const v = num(e.currentTarget.value);
                update(d.id, (x) => (x.busMa = v === null || !Number.isFinite(v) ? null : v));
              }}
            />
          </label>
          <label>
            {t('catalog.priceBuy')}
            <input
              value={showPrice(d.priceBuy)}
              inputmode="decimal"
              onchange={(e) => update(d.id, (x) => (x.priceBuy = num(e.currentTarget.value)))}
            />
          </label>
          <label>
            {t('catalog.priceList')}
            <input
              value={showPrice(d.priceList)}
              inputmode="decimal"
              onchange={(e) => update(d.id, (x) => (x.priceList = num(e.currentTarget.value)))}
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
          <div class="row wrap">
            {#if d.catalogId && catalog.find((c) => c.id === d.catalogId)?.profileInfo}
              <button
                class="btn btn-sm"
                type="button"
                onclick={async () => {
                  const p = await catalogProfile(d.catalogId!);
                  if (p) update(d.id, (x) => (x.profile = p));
                }}
              >
                {d.profile ? t('links.refreshProfile') : t('links.addProfile')}
              </button>
            {/if}
            {#if d.profile}
              <button
                class="btn btn-sm btn-ghost"
                type="button"
                onclick={() => update(d.id, (x) => (x.profile = null))}
              >
                {t('links.removeProfile')}
              </button>
            {/if}
            <span class="spacer"></span>
            <button class="btn btn-sm btn-ghost danger" type="button" onclick={() => remove(d)}>
              {t('devices.delete')}
            </button>
          </div>
        </div>
      {/if}

      {#if d.type === 'dali'}
        {const sizes = $derived(daliLineSizes(d))}
        {const usageByLine = $derived(new Map(daliLines(d).map((l) => [l.line, l])))}
        <div class="dali">
          <p class="muted small">
            {d.daliMode === 'group' ? t('devices.daliHint') : t('devices.daliHintEcg')}
          </p>
          <ul class="dalilines">
            {#each sizes as n, li (li)}
              {const u = $derived(usageByLine.get(li + 1))}
              <li class={{ warn: (u?.ecg ?? 0) > DALI_ECG_PER_LINE }}>
                <strong>{t('devices.daliLineN', { line: li + 1 })}</strong>
                {#if ro}
                  <span>{n} {daliUnit(d)}</span>
                {:else}
                  <input
                    type="number"
                    min="0"
                    max={daliPer(d.daliMode)}
                    inputmode="numeric"
                    value={n}
                    aria-label={t('devices.daliLineCount', { line: li + 1, unit: daliUnit(d) })}
                    onchange={(e) => {
                      const el = e.currentTarget;
                      const v = Math.max(
                        0,
                        Math.min(daliPer(d.daliMode), Math.round(Number(el.value)) || 0),
                      );
                      const next = [...sizes];
                      next[li] = v;
                      void setLines(d, next).then(() => {
                        el.value = String(daliLineSizes(d)[li] ?? v);
                      });
                    }}
                  />
                  <span>{daliUnit(d)}</span>
                {/if}
                {#if !ro && sizes.length > 1}
                  <button
                    class="btn btn-sm btn-ghost"
                    type="button"
                    aria-label={t('devices.daliRemoveLine', { line: li + 1 })}
                    title={t('devices.daliRemoveLine', { line: li + 1 })}
                    onclick={() =>
                      void setLines(
                        d,
                        sizes.filter((_, i) => i !== li),
                      )}
                  >
                    ×
                  </button>
                {/if}
                <span class="muted small">
                  · {t('devices.daliLineUsage', {
                    ecg: u?.ecg ?? 0,
                    max: DALI_ECG_PER_LINE,
                  })}{#if u?.unknown}
                    ({t('devices.daliLineUnknown', { count: u.unknown })}){/if}
                </span>
              </li>
            {/each}
          </ul>
          {#if !ro && sizes.length < MAX_DALI_LINES}
            <button
              class="btn btn-sm btn-ghost addline"
              type="button"
              onclick={() => void setLines(d, [...sizes, DALI_PRESET[d.daliMode]])}
            >
              + {t('devices.daliAddLine')}
            </button>
          {/if}
        </div>
      {/if}
      {#if isSystem(d.type)}
        <SystemObjects {editor} device={d} />
      {:else}
        <ol class={['channels', { ecg: d.type === 'dali' && d.daliMode === 'group' }]}>
          {#each d.channels as c, i (i)}
            {const o = $derived(current(d, i))}
            {const listKey = $derived(`${d.id}:${i}`)}
            {const ets = $derived(c ? '' : etsText(d, i))}
            <li class={{ used: !!c || !!ets, orphan: !!c && !o.current }}>
              <span class="ch mono">{chLabel(d, i)}</span>
              {#if ro}
                <span>
                  {o.current
                    ? `${o.current.label} (${where(o.current)})`
                    : c
                      ? t('devices.orphan')
                      : ets || t('devices.free')}
                </span>
              {:else}
                <select
                  value={o.curKey}
                  aria-label={t('devices.channelLabel', {
                    device: d.name,
                    channel: chLabel(d, i),
                  })}
                  onmousedown={() => openList(listKey)}
                  ontouchstart={() => openList(listKey)}
                  onfocus={() => openList(listKey)}
                  onchange={(e) => setChannel(d.id, i, e.currentTarget.value)}
                >
                  <option value="">{ets || t('devices.free')}</option>
                  {#if o.curKey}
                    <option value={o.curKey}>
                      {o.current ? `${o.current.label} (${where(o.current)})` : t('devices.orphan')}
                    </option>
                  {/if}
                  {#if openChannel === listKey}
                    {const l = $derived(options(d, i))}
                    {#if l.fitting.length}
                      <optgroup
                        label={isSensor(d.type) ? t('devices.inRoom') : t('devices.fitting')}
                      >
                        {#each l.fitting as f (f.key)}<option value={f.key}>
                            {f.label} ({where(f)})
                          </option>{/each}
                      </optgroup>
                    {/if}
                    {#if l.others.length}
                      <optgroup label={t('devices.others')}>
                        {#each l.others as f (f.key)}<option value={f.key}>
                            {f.label} ({where(f)})
                          </option>{/each}
                      </optgroup>
                    {/if}
                  {/if}
                </select>
              {/if}
              {#if d.type === 'dali' && d.daliMode === 'group'}
                {#if ro}
                  <span class="muted small ecgval">{d.daliEcg[i] ?? '–'} {t('devices.ecg')}</span>
                {:else}
                  <input
                    class="ecgval"
                    type="number"
                    min="0"
                    max={DALI_ECG_PER_LINE}
                    inputmode="numeric"
                    placeholder={t('devices.ecg')}
                    title={t('devices.ecgLabel', { channel: chLabel(d, i) })}
                    aria-label={t('devices.ecgLabel', { channel: chLabel(d, i) })}
                    value={d.daliEcg[i] ?? ''}
                    oninput={(e) => setEcg(d, i, e.currentTarget.value)}
                  />
                {/if}
              {/if}
            </li>
          {/each}
        </ol>
      {/if}
      {#if !isSystem(d.type) && links.get(d.id)?.length}
        {const rows = $derived(links.get(d.id) ?? [])}
        <div class="links">
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-expanded={openLinks === d.id}
            onclick={() => (openLinks = openLinks === d.id ? null : d.id)}
          >
            {openLinks === d.id ? '▾' : '▸'}
            {t('links.title', { count: rows.length })}{#if d.profile}
              &nbsp;· {t('links.matched', {
                count: rows.filter((r) => r.object).length,
              })}{/if}
          </button>
          {#if openLinks === d.id}
            <div class="tablewrap">
              <table class="data links-table">
                <thead>
                  <tr>
                    <th>{t('links.channel')}</th>
                    <th>{t('links.ga')}</th>
                    <th>{t('links.object')}</th>
                  </tr>
                </thead>
                <tbody>
                  {#each rows as r (rowKey(r))}
                    {const selKey = $derived(`${d.id}|${rowKey(r)}`)}
                    <tr>
                      <td class="mono">{r.channelLabel}</td>
                      <td>
                        <span class="mono">{r.ga}</span>
                        {r.gaName}
                        <span class="muted small">{formatDpt(r.dpt)}</span>
                      </td>
                      <td>
                        {#if !ro && r.fromChannel && d.profile}
                          <select
                            class="objsel"
                            value={r.manual && r.object ? String(r.object.number) : ''}
                            aria-label={t('links.objectFor', { ga: r.ga })}
                            onmousedown={() => openObjects(selKey)}
                            ontouchstart={() => openObjects(selKey)}
                            onfocus={() => openObjects(selKey)}
                            onchange={(e) => setRowObject(d, r, e.currentTarget.value)}
                          >
                            <option value="">
                              {r.object && !r.manual
                                ? `${t('links.auto')}: ${objectText(r.object)}`
                                : t('links.auto')}
                            </option>
                            {#if openObject === selKey}
                              {#each profileChannelFor(d, r.channel)?.objects ?? [] as o (o.number)}
                                <option value={String(o.number)}>{objectText(o)}</option>
                              {/each}
                            {:else if r.manual && r.object}
                              <option value={String(r.object.number)}>
                                {objectText(r.object)}
                              </option>
                            {/if}
                          </select>
                          {#if r.manual}<span class="badge small">{t('links.manual')}</span>{/if}
                        {:else if r.object}
                          <strong class="mono">
                            {isOpenObject(r.object.number) ? '–' : r.object.number}
                          </strong>
                          {r.object.func}
                          {#if r.manual}<span class="badge small">{t('links.manual')}</span>{/if}
                        {/if}
                        {#if linkHint(r)}<span class={['muted small hint', { warn: !r.noProfile }]}>
                            {linkHint(r)}
                          </span>{/if}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </div>
      {/if}
      {#if !isSystem(d.type) && (!ro || d.links.length)}
        <div class="links">
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-expanded={extraLinks === d.id}
            onclick={() => (extraLinks = extraLinks === d.id ? null : d.id)}
          >
            {extraLinks === d.id ? '▾' : '▸'}
            {t('devices.moreLinks')}{#if d.links.length}
              &nbsp;· {t('devices.moreLinksCount', { count: d.links.length })}{/if}
          </button>
          {#if extraLinks === d.id}
            <SystemObjects {editor} device={d} />
          {/if}
        </div>
      {/if}
    </article>
  {/snippet}

  {#each cabinets as [cabinet, list] (cabinet)}
    <section class="cab">
      <h3>
        {cabinet || t('devices.noCabinet')}
        {#if cabinetWidth(list)}<span class="muted small">
            · {t('devices.teTotal', { te: show(cabinetWidth(list)) })}
          </span>{/if}
        {#if !list.length && !ro}
          <button
            class="btn btn-sm btn-ghost"
            type="button"
            aria-label={t('devices.cabinetRemove', { name: cabinet })}
            title={t('devices.cabinetRemove', { name: cabinet })}
            onclick={() => removeCabinet(cabinet)}
          >
            ×
          </button>
        {/if}
      </h3>
      {#if !list.length}<p class="muted small">{t('devices.cabinetEmpty')}</p>{/if}
      {#each list as d (d.id)}
        {@render deviceCard(d)}
      {/each}
    </section>
  {/each}

  {#each sensorRooms as [roomId, list] (roomId)}
    <section class="cab">
      <h3>
        {roomId ? roomLabel.get(roomId) : t('devices.noRoom')}
        <span class="muted small">· {t('devices.sensorsInRoom')}</span>
      </h3>
      {#each list as d (d.id)}
        {@render deviceCard(d)}
      {/each}
    </section>
  {/each}

  {#if bom.length}
    <section class="bom">
      <h3>{t('devices.bom')}</h3>
      <div class="tablewrap">
        <table class="data bom">
          <thead>
            <tr>
              <th>{t('devices.count')}</th>
              <th>{t('devices.article')}</th>
              <th class="num">{t('devices.channels')}</th>
              {#if hasTe}<th class="num">{t('devices.te')}</th>{/if}
              {#if hasPrices}
                <th class="num">{t('devices.priceBuy')}</th>
                <th class="num">{t('devices.priceList')}</th>
              {/if}
            </tr>
          </thead>
          <tbody>
            {#each bom as b (`${b.type}|${b.manufacturer}|${b.article}|${b.channels}`)}
              <tr>
                <td>{b.count}×</td>
                <td>
                  {fullArticle(b) || '–'}<br /><span class="muted small">{typeLabel(b.type)}</span>
                </td>
                <td class="num">{b.channels || '–'}</td>
                {#if hasTe}<td class="num">{b.te === null ? '–' : show(b.te * b.count)}</td>{/if}
                {#if hasPrices}
                  {#each [b.priceBuy, b.priceList] as price, i (i)}
                    <td class="num">
                      {price === null
                        ? '–'
                        : formatMoney(price * b.count)}{#if price !== null && b.count > 1}<br
                        /><span class="muted small">à {formatMoney(price)}</span>{/if}
                    </td>
                  {/each}
                {/if}
              </tr>
            {/each}
          </tbody>
          {#if hasTe || hasPrices}
            <tfoot>
              <tr>
                <th>{sums.devices}×</th>
                <th colspan="2">{t('devices.sum')}</th>
                {#if hasTe}<th class="num">{show(sums.te)}</th>{/if}
                {#if hasPrices}
                  <th class="num">{formatMoney(sums.priceBuy)}</th>
                  <th class="num">{formatMoney(sums.priceList)}</th>
                {/if}
              </tr>
            </tfoot>
          {/if}
        </table>
      </div>
      {#if hasPrices && sums.missingPrice}<p class="muted small">
          {t('devices.missingPrice', { count: sums.missingPrice })}
        </p>{/if}
      {#if hasTe && sums.missingTe}<p class="muted small">
          {t('devices.missingTe', { count: sums.missingTe })}
        </p>{/if}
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
  .addform .full {
    grid-column: 1 / -1;
  }
  .addform {
    grid-template-columns: repeat(auto-fill, minmax(min(11rem, 100%), 1fr));
    align-items: start;
  }
  .addform > label {
    min-width: 0;
  }
  .addform .err {
    display: block;
    color: var(--danger);
    font-weight: 600;
  }
  .headbtns {
    gap: 0.5rem;
    margin-top: 0.5rem;
  }
  .addcard {
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }
  .addhead {
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }
  .addhead h3 {
    margin: 0;
  }
  .seg {
    display: inline-flex;
    gap: 0.25rem;
  }
  .searchrow {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.4rem 0.75rem;
    width: 100%;
  }
  .searchrow .grow {
    flex: 1 1 16rem;
  }
  .hitinfo {
    margin: 0;
    width: 100%;
  }
  .hits {
    list-style: none;
    margin: 0;
    padding: 0;
    width: 100%;
    max-height: 18rem;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
  }
  .hits li + li {
    border-top: 1px solid var(--border);
  }
  .hit {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.1rem;
    width: 100%;
    padding: 0.45rem 0.65rem;
    background: none;
    border: 0;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .hit:hover,
  .hit:focus-visible {
    background: var(--surface-2);
  }
  .hit.active {
    background: var(--surface-2);
    box-shadow: inset 3px 0 0 var(--primary);
  }
  .hitname {
    font-weight: 600;
  }
  .star {
    color: var(--warning-text);
    margin-right: 0.25rem;
  }
  .picked {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.75rem;
    width: 100%;
  }
  .pickedtext {
    display: flex;
    flex-direction: column;
    flex: 1 1 14rem;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .ok {
    color: var(--success-text);
  }
  .pick {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.4rem 0.75rem;
  }
  .srcpick select {
    width: auto;
  }
  .pickdesc {
    flex: 1 1 100%;
    font-size: 0.88rem;
  }
  .pickdesc summary {
    cursor: pointer;
    margin-bottom: 0.3rem;
  }
  .pick label {
    flex: 1 1 18rem;
  }
  .tablewrap {
    overflow-x: auto;
  }
  .bom {
    font-size: 0.9rem;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .cab h3 {
    margin: 0.5rem 0;
    font-size: 1rem;
  }
  .dev {
    /* außerhalb des Bildschirms kein Layout/Zeichnen (große Projekte) */
    content-visibility: auto;
    contain-intrinsic-size: auto 260px;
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
    grid-template-columns: 2.6rem minmax(0, 1fr);
    gap: 0.4rem;
    align-items: center;
    font-size: 0.9rem;
  }
  .channels.ecg li {
    grid-template-columns: 2.6rem minmax(0, 1fr) 3.6rem;
  }
  .ecgval {
    min-height: 2.1rem;
    padding: 0.2rem 0.3rem;
    font-size: 0.85rem;
  }
  .dali {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
  }
  .dali p {
    margin: 0;
  }
  .dalilines {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .dalilines li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
    font-size: 0.9rem;
  }
  .dalilines input {
    width: 4rem;
  }
  .dalilines li.warn .muted {
    color: var(--danger);
    font-weight: 600;
  }
  .dali .addline {
    align-self: flex-start;
  }
  .objsel {
    max-width: 100%;
    min-width: 0;
    width: 100%;
  }
  .channels select {
    min-height: 2.1rem;
    padding: 0.2rem 1.8rem 0.2rem 0.4rem;
    background-position: right 0.55rem center;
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
  .links {
    margin-top: 0.4rem;
  }
  .links-table {
    font-size: 0.85rem;
  }
  .links-table td {
    vertical-align: top;
  }
  @media (max-width: 760px) {
    /* Karten-Ansicht: Zellinhalt als Fließtext statt verteilter Spalten */
    .links-table td {
      display: block;
    }
  }
  .hint {
    display: block;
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
