import { isOpenObject } from './function-objects.js';
import { mainGroupLabel, middleGroupLabel } from './ets-csv.js';
import { buildLinkList } from './knx-profile.js';
import { addressId, generatePlan, type PlannedAddress, type PlanResult } from './planning.js';
import type { Device, DeviceType, Plan } from './schemas/projects.js';
import { ADDRESS_LIMITS, type AddressScheme } from './schemas/templates.js';

/**
 * Export für eine ETS-App: Gruppenadressen mit Haupt-/Mittelgruppen und je Aktor die
 * Verknüpfungen Kommunikationsobjekt → Gruppenadresse. Die App legt damit im geöffneten
 * ETS-Projekt Adressen an und verknüpft die Objekte der Geräte (Zuordnung über die
 * physikalische Adresse). Beschreibung des Formats: docs/ets-app-format.md
 */

export const ETS_APP_FORMAT = 'ga-planer/ets-app';
export const ETS_APP_FORMAT_VERSION = 1;

export interface EtsAppGroupRange {
  main: number;
  name: string;
  /** leer bei zweistufigen Adressen */
  middles: { middle: number; name: string }[];
}

export interface EtsAppGroupAddress {
  /** "1/2/3" bzw. "1/3" */
  address: string;
  /** 16-Bit-Wert wie in der ETS (Haupt << 11 | Mittel << 8 | Unter bzw. Haupt << 11 | Unter) */
  value: number;
  main: number;
  /** null bei zweistufigen Adressen */
  middle: number | null;
  sub: number;
  name: string;
  description: string;
  /** Datenpunkttyp im Format der ETS, z. B. "DPST-1-1" oder "DPT-5"; leer = keiner */
  dpt: string;
  /** Reserveadresse (nur mit Option „Reserven“) */
  reserve: boolean;
  /** Herkunft für die Anzeige, z. B. "EG · Wohnen · Licht dimmbar 1" */
  label: string;
}

export interface EtsAppLink {
  /** Gruppenadresse wie in groupAddresses[].address */
  groupAddress: string;
  /** Objektnummer, wie die ETS sie anzeigt */
  object: number;
  objectText: string;
  objectFunction: string;
  /** Kanal des Geräts, z. B. "A1" oder "Kanal A" */
  channel: string;
  /**
   * channel = aus der Kanalbelegung im GA-Planer, ets = aus einem importierten ETS-Projekt,
   * manual = im GA-Planer von Hand einem Objekt zugeordnet (z. B. bei Systemgeräten)
   */
  source: 'channel' | 'ets' | 'manual';
}

export interface EtsAppUnlinked {
  groupAddress: string;
  channel: string;
  /** no_profile = keine Objektdaten hinterlegt, no_object = kein passendes Objekt gefunden,
   * open_number = Funktion gewählt, Objektnummer erst nach Parametrierung in der ETS bekannt */
  reason: 'no_profile' | 'no_object' | 'open_number';
}

export interface EtsAppDevice {
  /** Id im GA-Planer (stabil zwischen Exporten) */
  id: string;
  name: string;
  /** "1.1.5"; leer = nicht vergeben (Gerät kann in der ETS nicht zugeordnet werden) */
  physicalAddress: string;
  manufacturer: string;
  orderNumber: string;
  product: string;
  application: string;
  /** Gerätetyp im GA-Planer (switch, dimmer, …, sensor, system, other) */
  type: DeviceType;
  cabinet: string;
  /** Raum (Sensoren / Taster), sonst leer */
  room: string;
  links: EtsAppLink[];
  unlinked: EtsAppUnlinked[];
}

export interface EtsAppExport {
  format: typeof ETS_APP_FORMAT;
  version: typeof ETS_APP_FORMAT_VERSION;
  generator: string;
  exportedAt: string;
  project: { name: string; customer: string };
  addressScheme: AddressScheme;
  groupRanges: EtsAppGroupRange[];
  groupAddresses: EtsAppGroupAddress[];
  devices: EtsAppDevice[];
}

export interface EtsAppExportOptions {
  projectName: string;
  customer?: string;
  /** z. B. "GA-Planer 0.0.44" */
  generator: string;
  /** Reserveadressen mit exportieren (Standard: nein) */
  reserves?: boolean;
  /** Zeitpunkt (für Tests) */
  now?: Date;
}

export interface EtsAppExportResult {
  data: EtsAppExport;
  json: string;
  counts: { addresses: number; devices: number; links: number; unlinked: number };
  /** nicht exportierbar: Untergruppe außerhalb des KNX-Bereichs */
  skipped: string[];
  /** mehrfach vergebene Adressen (nur die erste wird exportiert) */
  duplicates: string[];
  /** Aktoren mit Verknüpfungen, aber ohne physikalische Adresse */
  noAddress: string[];
}

const clean = (v: string) => v.replace(/[\r\n\t]+/g, ' ').trim();

export function buildEtsAppExport(
  plan: Plan,
  options: EtsAppExportOptions,
  result: PlanResult = generatePlan(plan),
): EtsAppExportResult {
  const three = plan.addressScheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const skipped: string[] = [];
  const duplicates: string[] = [];
  const seen = new Set<string>();
  const exported = new Set<string>();
  const groupAddresses: EtsAppGroupAddress[] = [];
  const groupRanges: EtsAppGroupRange[] = [];

  const take = (list: PlannedAddress[]) => {
    for (const a of list) {
      if (a.deleted) continue;
      if (a.kind === 'reserve' && !options.reserves) continue;
      if (a.address.sub > maxSub) {
        skipped.push(a.text);
        continue;
      }
      const id = addressId(a.address);
      if (seen.has(id)) {
        duplicates.push(a.text);
        continue;
      }
      seen.add(id);
      exported.add(a.key);
      const { main, sub } = a.address;
      const middle = three ? (a.address.middle ?? 0) : null;
      groupAddresses.push({
        address: a.text,
        value: three ? (main << 11) | ((middle ?? 0) << 8) | sub : (main << 11) | sub,
        main,
        middle,
        sub,
        name: clean(a.name) || a.text,
        description: clean(a.description),
        dpt: a.dpt,
        reserve: a.kind === 'reserve',
        label: clean(a.label),
      });
    }
  };

  for (const node of result.tree) {
    const before = groupAddresses.length;
    const range: EtsAppGroupRange = {
      main: node.main,
      name: mainGroupLabel(node.main, node.name),
      middles: [],
    };
    if (three) {
      for (const m of node.middles) {
        const n = groupAddresses.length;
        take(m.addresses);
        if (groupAddresses.length > n)
          range.middles.push({
            middle: m.middle,
            name: middleGroupLabel(node.main, m.middle, m.name),
          });
      }
    } else take(node.addresses);
    if (groupAddresses.length > before) groupRanges.push(range);
  }

  const noAddress: string[] = [];
  let links = 0;
  let unlinkedCount = 0;
  const devices: EtsAppDevice[] = [];
  const roomNames = new Map(plan.rooms.map((r) => [r.id, r.name]));
  const addressOfKey = new Map(result.addresses.map((a) => [a.key, addressId(a.address)]));
  const linkSource = (device: Device, object: number, address: string | undefined) => {
    const l = device.links.find((x) => x.object === object && addressId(x.address) === address);
    return !l ? 'channel' : l.manual ? 'manual' : 'ets';
  };
  for (const { device, rows } of buildLinkList(plan, result)) {
    const dev: EtsAppDevice = {
      id: device.id,
      name: device.name,
      physicalAddress: device.physicalAddress.trim(),
      manufacturer: device.profile?.manufacturer || device.manufacturer,
      orderNumber: device.profile?.orderNumber || device.article,
      product: device.profile?.product ?? '',
      application: device.profile?.application ?? '',
      type: device.type,
      cabinet: device.cabinet,
      room: device.roomId ? (roomNames.get(device.roomId) ?? '') : '',
      links: [],
      unlinked: [],
    };
    const have = new Set<string>();
    for (const r of rows) {
      if (!exported.has(r.gaKey)) continue;
      if (!r.object) {
        dev.unlinked.push({
          groupAddress: r.ga,
          channel: r.channelLabel,
          reason: r.noProfile ? 'no_profile' : 'no_object',
        });
        continue;
      }
      if (isOpenObject(r.object.number)) {
        dev.unlinked.push({ groupAddress: r.ga, channel: r.channelLabel, reason: 'open_number' });
        continue;
      }
      const k = `${r.object.number}|${r.ga}`;
      if (have.has(k)) continue;
      have.add(k);
      dev.links.push({
        groupAddress: r.ga,
        object: r.object.number,
        objectText: r.object.text,
        objectFunction: r.object.func,
        channel: r.channelLabel === '–' ? '' : r.channelLabel,
        source: linkSource(device, r.object.number, addressOfKey.get(r.gaKey)),
      });
    }
    links += dev.links.length;
    unlinkedCount += dev.unlinked.length;
    if (dev.links.length && !dev.physicalAddress) noAddress.push(device.name);
    devices.push(dev);
  }

  const data: EtsAppExport = {
    format: ETS_APP_FORMAT,
    version: ETS_APP_FORMAT_VERSION,
    generator: options.generator,
    exportedAt: (options.now ?? new Date()).toISOString(),
    project: { name: options.projectName, customer: options.customer ?? '' },
    addressScheme: plan.addressScheme,
    groupRanges,
    groupAddresses,
    devices,
  };
  return {
    data,
    json: JSON.stringify(data, null, 2) + '\n',
    counts: {
      addresses: groupAddresses.length,
      devices: devices.length,
      links,
      unlinked: unlinkedCount,
    },
    skipped,
    duplicates,
    noAddress,
  };
}

/** Dateiname, z. B. „ets-app-efh-schmidt.json“ */
export function etsAppFileName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `ets-app-${slug || 'projekt'}.json`;
}
