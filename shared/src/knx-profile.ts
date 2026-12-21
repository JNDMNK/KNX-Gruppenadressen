import { isOpenObject, openObjects } from './function-objects.js';
import { daliPosition, deviceChannelLabel, instanceKey } from './devices.js';
import { addressId, generatePlan, type PlannedAddress, type PlanResult } from './planning.js';
import { MAX_DEVICE_LINKS, type Device, type DeviceLink, type Plan } from './schemas/projects.js';
import type { ProfileChannel, ProfileObject } from './schemas/knx-profile.js';

export * from './schemas/knx-profile.js';

// ---------- Zuordnung Gruppenadresse → Kommunikationsobjekt ----------

/** Haupttyp aus "DPST-1-1", "DPT-5", "1.001", "9.xxx" */
export function dptMain(dpt: string): number | null {
  const m = /^DPS?T-(\d+)/i.exec(dpt) ?? /^(\d+)(?:\.|$)/.exec(dpt);
  return m ? Number(m[1]) : null;
}

/** "DPST-1-1" → "1.001" (für die Anzeige) */
export function formatDpt(dpt: string): string {
  const m = /^DPST-(\d+)-(\d+)$/i.exec(dpt);
  if (m) return `${m[1]}.${m[2]!.padStart(3, '0')}`;
  const n = /^DPT-(\d+)$/i.exec(dpt);
  return n ? `${n[1]}.xxx` : dpt;
}

const CHANNEL_NAME = /^\s*(?:kanal|channel|ausgang|output)\s*(?=[a-z0-9])[a-z]?\d{0,3}[a-z]?\b/i;
const STATUS_WORDS =
  /(rückmeld|status|zustand|istwert|(?<![a-zäöü])rm(?![a-zäöü])|feedback|meldung)/i;
const STOP = new Set(['und', 'oder', 'der', 'die', 'das', 'eingang', 'ausgang', 'objekt', 'kanal']);
const tokens = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-zäöüß0-9]+/)
    .filter((w) => w.length >= 4 && !STOP.has(w));

/** Wie gut passt ein Objekt zu einer Gruppenadresse (Name/Beschreibung + DPT)? */
export function objectScore(
  ga: { name: string; dpt: string },
  o: ProfileObject,
  /** Sensor/Taster: „Ausgang“ sendet den Befehl, „Eingang“ empfängt die Rückmeldung */
  sensor = false,
): number {
  let score = 0;
  const gm = dptMain(ga.dpt);
  const om = dptMain(o.dpt);
  let exact = false;
  if (ga.dpt && o.dpt) {
    if (ga.dpt.toUpperCase() === o.dpt.toUpperCase()) {
      score += 4;
      exact = true;
    } else if (gm !== null && gm === om) score += 2;
    else return -100;
  }
  const wantsStatus = STATUS_WORDS.test(ga.name);
  // "Ausgang"/"Output" im Objektnamen kennzeichnet Rückmeldungen (Gira: "A1 - Ausgang"),
  // nicht aber als Kanalname am Anfang (ABB: "Ausgang A - Direkt")
  const text = o.text.replace(CHANNEL_NAME, '');
  const isStatus = sensor
    ? o.dir === 'in' || STATUS_WORDS.test(o.func) || /eingang|input/i.test(text)
    : o.dir === 'out' || STATUS_WORDS.test(o.func) || /ausgang|output/i.test(text);
  score += wantsStatus === isStatus ? 3 : -3;
  const words = new Set(tokens(o.func));
  let named = 0;
  for (const w of tokens(ga.name)) {
    if (words.has(w)) named += 1;
    else if ([...words].some((x) => x.startsWith(w.slice(0, 5)))) named += 0.5;
  }
  // Ohne exakt passenden DPT muss wenigstens der Name passen (z. B. 5.001 ≠ Zeitfaktor 5.010)
  if (!exact && named === 0) return -100;
  score += named;
  if (o.visible) score += 1;
  return score;
}

const MIN_SCORE = 4;

/**
 * Ordnet Gruppenadressen eines Kanals Objekten zu (jedes Objekt höchstens einmal).
 * Rückgabe in der Reihenfolge der Eingabe, null = kein passendes Objekt.
 */
export function matchObjects(
  gas: { name: string; dpt: string }[],
  channel: ProfileChannel | undefined,
  sensor = false,
): (ProfileObject | null)[] {
  const result: (ProfileObject | null)[] = gas.map(() => null);
  if (!channel) return result;
  const pairs: { gi: number; o: ProfileObject; s: number }[] = [];
  gas.forEach((ga, gi) => {
    for (const o of channel.objects) {
      const s = objectScore(ga, o, sensor);
      if (s >= MIN_SCORE) pairs.push({ gi, o, s });
    }
  });
  // Bestes Paar zuerst; bei Gleichstand das niedrigere Objekt
  pairs.sort((a, b) => b.s - a.s || a.o.number - b.o.number);
  const used = new Set<number>();
  for (const p of pairs) {
    if (result[p.gi] || used.has(p.o.number)) continue;
    result[p.gi] = p.o;
    used.add(p.o.number);
  }
  return result;
}

// ---------- Objektliste je Gerätekanal ----------

/**
 * Objektliste eines Gerätekanals. Bei DALI-Gateways mit Modul-Objekten (z. B. Gira) steht in
 * der Produktdatei nur die erste Gruppe bzw. das erste EVG je DALI-Linie; die weiteren
 * ergeben sich über die Schrittweite (step) der Objekte: Position n → Nummer + n · step.
 * Fehlt die Schrittweite, wird der Objektblock des ersten Kanals fortlaufend vervielfacht.
 */
export function profileChannelFor(device: Device, ci: number): ProfileChannel | undefined {
  const ch = profileChannelBase(device, ci);
  // Taster: dazu allgemeine Funktionsobjekte, deren Nummer die ETS erst beim Parametrieren vergibt
  if (!ch || device.type !== 'sensor') return ch;
  return { ...ch, objects: [...ch.objects, ...openObjects(ch.label)] };
}

function profileChannelBase(device: Device, ci: number): ProfileChannel | undefined {
  const profile = device.profile;
  if (!profile || ci < 0 || ci >= device.channels.length) return undefined;
  if (device.type !== 'dali') return profile.channels[ci];
  const { line, pos } = daliPosition(device, ci);
  const base = profile.channels[line - 1];
  const stepped = !!base?.objects.some((o) => o.step);
  // Ältere Profile mit einem Kanal je Gruppe: wie bei anderen Aktoren
  if (!stepped) {
    if (profile.channels.length >= device.channels.length) return profile.channels[ci];
    if (!base) return undefined;
    if (!pos) return { ...base, label: deviceChannelLabel(device, ci) };
    // Keine Schrittweite in der Produktdatei: Objektblock der ersten Gruppe bzw. des ersten
    // EVG je Linie vervielfachen. Schrittweite = Spanne der Objektnummern (aufeinanderfolgende
    // Blöcke), mindestens die Anzahl der Objekte.
    const nums = base.objects.map((o) => o.number);
    if (!nums.length) return undefined;
    const step = Math.max(Math.max(...nums) - Math.min(...nums) + 1, nums.length);
    // Weit gestreute Objekte (z. B. Betriebsstunden weit hinten): keine sinnvolle Annahme möglich
    if (step > 64) return undefined;
    const objects: ProfileObject[] = [];
    for (const o of base.objects) {
      const number = o.number + step * pos;
      if (number <= 65535) objects.push({ ...o, number });
    }
    return { label: deviceChannelLabel(device, ci), objects };
  }
  if (pos === 0) return { ...base!, label: deviceChannelLabel(device, ci) };
  const objects: ProfileObject[] = [];
  for (const o of base!.objects) {
    if (!o.step) continue;
    const number = o.number + o.step * pos;
    if (number <= 65535) objects.push({ ...o, number });
  }
  return { label: deviceChannelLabel(device, ci), objects };
}

/** Objektnummer → Gerätekanal (erster Treffer) mit Objekt */
function objectChannels(device: Device): Map<number, { ci: number; object: ProfileObject }> {
  const out = new Map<number, { ci: number; object: ProfileObject }>();
  if (!device.profile) return out;
  for (let ci = 0; ci < device.channels.length; ci++) {
    for (const o of profileChannelFor(device, ci)?.objects ?? []) {
      if (!out.has(o.number)) out.set(o.number, { ci, object: o });
    }
  }
  // Kanäle des Profils, die das Gerät (so) nicht hat
  if (device.type !== 'dali') {
    device.profile.channels.forEach((c, ci) => {
      if (ci < device.channels.length) return;
      for (const o of c.objects) if (!out.has(o.number)) out.set(o.number, { ci, object: o });
    });
  }
  return out;
}

/**
 * Objekt einer Gruppenadresse in einem Kanal von Hand festlegen (object = null: wieder
 * automatisch). Ersetzt eine frühere Festlegung derselben Adresse auf ein Objekt dieses Kanals.
 */
export function setChannelObject(
  device: Device,
  ci: number,
  address: PlannedAddress['address'],
  object: Pick<ProfileObject, 'number' | 'text' | 'func'> | null,
): void {
  const id = addressId(address);
  const numbers = new Set((profileChannelFor(device, ci)?.objects ?? []).map((o) => o.number));
  if (object) numbers.add(object.number);
  device.links = device.links.filter(
    (l) => !(l.manual && addressId(l.address) === id && numbers.has(l.object)),
  );
  if (object) addObjectLink(device, object, address);
}

// ---------- Verknüpfungsliste ----------

export interface LinkRow {
  deviceId: string;
  deviceName: string;
  physicalAddress: string;
  product: string;
  cabinet: string;
  channel: number;
  /** "A" bzw. Kanalname des Herstellers, z. B. "A1" */
  channelLabel: string;
  functionLabel: string;
  gaKey: string;
  ga: string;
  gaName: string;
  dpt: string;
  object: ProfileObject | null;
  /** Kein Profil hinterlegt: Objekt muss in der ETS selbst gesucht werden */
  noProfile: boolean;
  /** Objekt von Hand festgelegt (device.links mit manual) */
  manual: boolean;
  /** Zeile aus der Kanalbelegung (sonst eine zusätzliche Verknüpfung aus device.links) */
  fromChannel: boolean;
}

export interface LinkDevice {
  device: Device;
  rows: LinkRow[];
}

const addressIndexCache = new WeakMap<PlanResult, Map<string, PlannedAddress>>();

/** Nicht gelöschte Adressen nach Adresse ("1/2/3"), je Ergebnis nur einmal berechnet */
function addressIndex(result: PlanResult): Map<string, PlannedAddress> {
  let m = addressIndexCache.get(result);
  if (!m) {
    m = new Map();
    for (const a of result.addresses) if (!a.deleted) m.set(addressId(a.address), a);
    addressIndexCache.set(result, m);
  }
  return m;
}

/** Alle Gruppenadressen belegter Kanäle mit dem zugeordneten Kommunikationsobjekt */
export function buildLinkList(plan: Plan, result: PlanResult = generatePlan(plan)): LinkDevice[] {
  const byInstance = new Map<string, typeof result.addresses>();
  for (const a of result.addresses) {
    if (a.kind !== 'object' || a.deleted || !a.positionId) continue;
    const k = instanceKey(a.positionId, a.instance - 1);
    const list = byInstance.get(k);
    if (list) list.push(a);
    else byInstance.set(k, [a]);
  }
  const roomNames = new Map(plan.rooms.map((r) => [r.id, r.name]));
  return plan.devices.map((device) => {
    // Sensoren haben statt eines Verteilers einen Raum
    const place = device.cabinet || (device.roomId ? (roomNames.get(device.roomId) ?? '') : '');
    const rows: LinkRow[] = [];
    const profile = device.profile;
    const product = profile
      ? [profile.product, profile.orderNumber].filter(Boolean).join(' · ')
      : [device.manufacturer, device.article].filter(Boolean).join(' ');
    const byAddress = device.links.length ? addressIndex(result) : new Map();
    /** Von Hand festgelegte Objekte je Adresse */
    const manual = new Map<string, number[]>();
    for (const l of device.links) {
      if (!l.manual) continue;
      const k = addressId(l.address);
      const list = manual.get(k);
      if (list) list.push(l.object);
      else manual.set(k, [l.object]);
    }
    device.channels.forEach((ref, ci) => {
      if (!ref) return;
      const gas = byInstance.get(instanceKey(ref.positionId, ref.instance)) ?? [];
      const pch = profileChannelFor(device, ci);
      const matched = matchObjects(
        gas.map((a) => ({ name: `${a.description} ${a.name}`, dpt: a.dpt })),
        pch,
        device.type === 'sensor',
      );
      gas.forEach((a, i) => {
        const own = manual.get(addressId(a.address));
        const fixed = own && pch?.objects.find((o) => own.includes(o.number));
        rows.push({
          deviceId: device.id,
          deviceName: device.name,
          physicalAddress: device.physicalAddress,
          product,
          cabinet: place,
          channel: ci,
          channelLabel: pch?.label || deviceChannelLabel(device, ci),
          functionLabel: a.label,
          gaKey: a.key,
          ga: a.text,
          gaName: a.name,
          dpt: a.dpt,
          object: fixed ?? matched[i] ?? null,
          noProfile: !profile,
          manual: !!fixed,
          fromChannel: true,
        });
      });
    });
    // Verknüpfungen aus dem ETS-Projekt (sofern nicht schon aus der Kanalbelegung vorhanden)
    const have = new Set(rows.map((r) => `${r.object?.number ?? ''}|${r.gaKey}`));
    let channelOf: ReturnType<typeof objectChannels> | undefined;
    for (const l of device.links) {
      const a = byAddress.get(addressId(l.address));
      if (!a) continue;
      const k = `${l.object}|${a.key}`;
      if (have.has(k)) continue;
      have.add(k);
      channelOf ??= objectChannels(device);
      const hit = channelOf.get(l.object);
      const ci = hit?.ci ?? -1;
      const object: ProfileObject | null = hit?.object ?? null;
      const pch = ci >= 0 ? (profileChannelFor(device, ci) ?? profile?.channels[ci]) : undefined;
      rows.push({
        deviceId: device.id,
        deviceName: device.name,
        physicalAddress: device.physicalAddress,
        product,
        cabinet: place,
        channel: ci,
        channelLabel: ci >= 0 ? pch?.label || deviceChannelLabel(device, ci) : '–',
        functionLabel: a.label,
        gaKey: a.key,
        ga: a.text,
        gaName: a.name,
        dpt: a.dpt,
        object: object ?? {
          number: l.object,
          text: l.text,
          func: l.func,
          dpt: '',
          size: '',
          dir: 'both',
          visible: true,
        },
        noProfile: !profile,
        manual: l.manual,
        fromChannel: false,
      });
    }
    return { device, rows };
  });
}

/** Kurztext je Gruppenadresse für die ETS-Beschreibung, z. B. "SA1 (1.1.5) A1 · Obj. 598" */
export function linkHints(links: LinkDevice[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const { rows } of links) {
    for (const r of rows) {
      const dev = r.physicalAddress ? `${r.deviceName} (${r.physicalAddress})` : r.deviceName;
      const obj = r.object && !isOpenObject(r.object.number) ? ` · Obj. ${r.object.number}` : '';
      map.set(r.gaKey, `${dev} ${r.channelLabel}${obj}`);
    }
  }
  return map;
}

const csvCell = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Verknüpfungsliste als CSV (Semikolon, UTF-8 mit BOM) */
export function buildLinkCsv(links: LinkDevice[]): string {
  const header = [
    'Aktor',
    'Physikalische Adresse',
    'Produkt',
    'Verteiler',
    'Kanal',
    'Funktion',
    'Objekt-Nr.',
    'Objektname',
    'Objektfunktion',
    'Hinweis',
    'Gruppenadresse',
    'Name',
    'DPT',
  ];
  const rows = links.flatMap(({ rows }) =>
    rows.map((r) => [
      r.deviceName,
      r.physicalAddress,
      r.product,
      r.cabinet,
      r.channelLabel,
      r.functionLabel,
      r.object && !isOpenObject(r.object.number) ? String(r.object.number) : '',
      r.object?.text ?? '',
      r.object?.func ?? '',
      r.noProfile
        ? 'kein Geräteprofil'
        : !r.object
          ? 'kein passendes Objekt'
          : r.object.visible
            ? ''
            : isOpenObject(r.object.number)
              ? 'Nummer nach Parametrierung in der ETS'
              : 'Parameter aktivieren',
      r.ga,
      r.gaName,
      formatDpt(r.dpt),
    ]),
  );
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}

/** Gruppenadresse aus einem ETS-Projekt, die über ein Objekt an einem Gerätekanal hängt */
export interface EtsChannelLink {
  ga: string;
  name: string;
  object: number;
  /** Funktionsinstanz (0-basiert), wenn die Adresse zu einer geplanten Funktion gehört */
  positionId: string | null;
  instance: number;
}

/**
 * ETS-Verknüpfungen eines Geräts je Kanal. Der Kanal ergibt sich aus dem Kanal des
 * Kommunikationsobjekts in der Objektliste (Profil); Objekte ohne Kanal fehlen.
 */
export function etsChannelLinks(
  plan: Plan,
  device: Device,
  result: PlanResult = generatePlan(plan),
): Map<number, EtsChannelLink[]> {
  const out = new Map<number, EtsChannelLink[]>();
  if (!device.links.length || !device.profile) return out;
  const channelOf = objectChannels(device);
  const byAddress = addressIndex(result);
  for (const l of device.links) {
    const ci = channelOf.get(l.object)?.ci;
    if (ci === undefined || ci >= device.channels.length) continue;
    const a = byAddress.get(addressId(l.address));
    if (!a) continue;
    const fn = a.kind === 'object' && a.positionId;
    const link: EtsChannelLink = {
      ga: a.text,
      name: a.name,
      object: l.object,
      positionId: fn ? a.positionId : null,
      instance: fn ? a.instance - 1 : 0,
    };
    const list = out.get(ci);
    if (list) list.push(link);
    else out.set(ci, [link]);
  }
  return out;
}

/**
 * Belegt freie Kanäle aus den ETS-Verknüpfungen: Gehören die Gruppenadressen eines
 * Kanals zu einer geplanten Funktion, wird der Kanal mit ihr belegt (bei mehreren die
 * mit den meisten Adressen). Belegte Kanäle bleiben unverändert. Liefert die Zahl der
 * belegten Kanäle.
 */
export function assignFromEtsLinks(
  plan: Plan,
  deviceId?: string,
  result: PlanResult = generatePlan(plan),
): number {
  let n = 0;
  for (const d of plan.devices) {
    if (deviceId && d.id !== deviceId) continue;
    if (d.type === 'system') continue;
    const links = etsChannelLinks(plan, d, result);
    const onDevice = new Set(
      d.channels.filter((c) => c).map((c) => instanceKey(c!.positionId, c!.instance)),
    );
    for (const [ci, list] of links) {
      if (d.channels[ci]) continue;
      const counts = new Map<string, { positionId: string; instance: number; n: number }>();
      for (const l of list) {
        if (!l.positionId) continue;
        const k = instanceKey(l.positionId, l.instance);
        if (onDevice.has(k)) continue;
        const c = counts.get(k) ?? { positionId: l.positionId, instance: l.instance, n: 0 };
        c.n++;
        counts.set(k, c);
      }
      const best = [...counts.values()].sort((a, b) => b.n - a.n)[0];
      if (!best) continue;
      d.channels[ci] = { positionId: best.positionId, instance: best.instance };
      onDevice.add(instanceKey(best.positionId, best.instance));
      n++;
    }
  }
  return n;
}

// ---------- Objekte von Systemgeräten (manuelle Zuordnung) ----------

/** Zugeordnete Gruppenadresse eines Objekts; address = null, wenn sie nicht mehr im Plan ist */
export interface ObjectLinkEntry {
  /** Index in device.links */
  index: number;
  ga: string;
  name: string;
  dpt: string;
  address: PlannedAddress | null;
  manual: boolean;
}

export interface ObjectLinkRow {
  object: ProfileObject;
  links: ObjectLinkEntry[];
}

export interface ObjectLinkBlock {
  /** Funktionsblock bzw. Kanal; "" für Objekte, die nicht im Geräteprofil stehen */
  label: string;
  objects: ObjectLinkRow[];
}

const gaText = (a: { main: number; middle: number | null; sub: number }) =>
  a.middle === null ? `${a.main}/${a.sub}` : `${a.main}/${a.middle}/${a.sub}`;

/**
 * Objekte eines Geräts je Funktionsblock (aus dem Geräteprofil) mit den zugeordneten
 * Gruppenadressen aus device.links. Verknüpfungen auf Objekte, die nicht im Profil stehen
 * (z. B. „Benachrichtigung 2“, deren Nummer erst die Parametrierung vergibt), landen in
 * einem letzten Block ohne Namen.
 */
export function objectLinkBlocks(device: Device, result: PlanResult): ObjectLinkBlock[] {
  const byAddress = addressIndex(result);
  const byObject = new Map<number, ObjectLinkEntry[]>();
  device.links.forEach((l, index) => {
    const a = byAddress.get(addressId(l.address)) ?? null;
    const entry: ObjectLinkEntry = {
      index,
      ga: a?.text ?? gaText(l.address),
      name: a?.name ?? '',
      dpt: a?.dpt ?? '',
      address: a,
      manual: l.manual,
    };
    const list = byObject.get(l.object);
    if (list) list.push(entry);
    else byObject.set(l.object, [entry]);
  });
  const known = new Set<number>();
  // Aktoren und Sensoren: je Gerätekanal (DALI: jede Gruppe bzw. jedes EVG)
  const channels =
    device.type === 'system'
      ? (device.profile?.channels ?? [])
      : device.profile
        ? device.channels.flatMap((_, ci) => {
            const c = profileChannelFor(device, ci);
            return c ? [{ ...c, label: c.label || deviceChannelLabel(device, ci) }] : [];
          })
        : [];
  const blocks: ObjectLinkBlock[] = channels.map((c) => ({
    label: c.label,
    objects: c.objects
      .filter((o) => !isOpenObject(o.number))
      .map((o) => {
        known.add(o.number);
        return { object: o, links: byObject.get(o.number) ?? [] };
      }),
  }));
  const extra: ObjectLinkRow[] = [];
  for (const [number, links] of byObject) {
    if (known.has(number)) continue;
    const first = device.links[links[0]!.index]!;
    extra.push({
      object: {
        number,
        text: first.text,
        func: first.func,
        dpt: '',
        size: '',
        dir: 'both',
        visible: true,
      },
      links,
    });
  }
  extra.sort((a, b) => a.object.number - b.object.number);
  if (extra.length) blocks.push({ label: '', objects: extra });
  return blocks;
}

/**
 * Ordnet einem Objekt eine Gruppenadresse von Hand zu. Liefert false, wenn die
 * Verknüpfung schon besteht oder die Höchstzahl erreicht ist.
 */
export function addObjectLink(
  device: Device,
  object: Pick<ProfileObject, 'number' | 'text' | 'func'>,
  address: PlannedAddress['address'],
): boolean {
  const id = addressId(address);
  if (device.links.some((l) => l.object === object.number && addressId(l.address) === id)) {
    return false;
  }
  if (device.links.length >= MAX_DEVICE_LINKS) return false;
  device.links.push({
    object: object.number,
    address: { main: address.main, middle: address.middle, sub: address.sub },
    text: object.text.slice(0, 200),
    func: object.func.slice(0, 200),
    manual: true,
  });
  return true;
}

/**
 * Verknüpfungen nach einem erneuten ETS-Import: die aus der ETS plus die von Hand
 * zugeordneten, die die ETS (noch) nicht kennt.
 */
export function mergeEtsLinks(previous: DeviceLink[], fromEts: DeviceLink[]): DeviceLink[] {
  const have = new Set(fromEts.map((l) => `${l.object}|${addressId(l.address)}`));
  const kept = previous.filter((l) => l.manual && !have.has(`${l.object}|${addressId(l.address)}`));
  return [...fromEts, ...kept].slice(0, MAX_DEVICE_LINKS);
}
