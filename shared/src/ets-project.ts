import type { EtsImportData, ImportedAddress } from './ets-csv.js';
import { normalizeDpt } from './dpt.js';
import { formatAddress } from './planning.js';
import type { DeviceProfile } from './schemas/knx-profile.js';
import type { DeviceLink, DeviceType, GroupAddress } from './schemas/projects.js';
import type { AddressScheme } from './schemas/templates.js';

/**
 * Import von ETS-Projektdateien (.knxproj): gemeinsame Typen für Server und UI.
 */

/** Höchstgröße einer hochgeladenen Projektdatei */
export const MAX_KNXPROJ_UPLOAD_BYTES = 256 * 1024 * 1024;

/** Verknüpfung in der ETS: Kommunikationsobjekt → Gruppenadresse (als Zahl, 16 Bit) */
export interface EtsLink {
  object: number;
  address: number;
  /** Objektname und Funktion */
  text: string;
  func: string;
}

/** Gerät aus einem ETS-Projekt, mit den dort sichtbaren Objekten als Profil */
export interface EtsDevice {
  /** Id in der ETS, z. B. "P-062F-0_DI-1" */
  id: string;
  physicalAddress: string;
  name: string;
  manufacturer: string;
  productName: string;
  orderNumber: string;
  te: number | null;
  /** Stromaufnahme vom Bus in mA */
  busMa: number | null;
  type: DeviceType;
  channels: number;
  profile: DeviceProfile;
  links: EtsLink[];
}

/** Linie der ETS-Topologie */
export interface EtsLine {
  area: number;
  line: number;
  name: string;
}

export interface EtsGroupAddress {
  /** Adresse als Zahl (Haupt << 11 | Mittel << 8 | Unter) */
  address: number;
  name: string;
  dpt: string;
  description: string;
}

export interface EtsProjectInfo {
  projectName: string;
  /** Schema-Version, z. B. 23 für ETS 6.4 */
  schema: number;
  /** Adressdarstellung des Projekts (freie Darstellung wird zweistufig übernommen) */
  scheme: AddressScheme;
  /** Namen der Haupt-/Mittelgruppen, Schlüssel "1" bzw. "1/2" */
  groupNames: Record<string, string>;
  groupAddresses: EtsGroupAddress[];
  devices: EtsDevice[];
  lines: EtsLine[];
}

/** Adresse als Zahl → Gruppenadresse im Schema des Projekts */
export function etsAddress(n: number, scheme: AddressScheme): GroupAddress {
  return scheme === 'three_level'
    ? { main: (n >> 11) & 31, middle: (n >> 8) & 7, sub: n & 255 }
    : { main: (n >> 11) & 31, middle: null, sub: n & 2047 };
}

/**
 * Gruppenadressen eines ETS-Projekts im Format des CSV-Imports, damit sie mit denselben Regeln
 * (vorhandene Adressen überspringen oder überschreiben) übernommen werden.
 */
export function etsImportData(info: EtsProjectInfo): EtsImportData {
  const addresses: ImportedAddress[] = info.groupAddresses.map((g, i) => {
    const address = etsAddress(g.address, info.scheme);
    const text = formatAddress(address, info.scheme);
    return {
      address,
      text,
      name: (g.name || text).slice(0, 120),
      dpt: normalizeDpt(g.dpt),
      description: g.description.slice(0, 200),
      line: i + 1,
    };
  });
  return {
    format: '3/1',
    scheme: info.scheme,
    delimiter: 'semicolon',
    groupNames: { ...info.groupNames },
    addresses,
    warnings: [],
  };
}

/** Verknüpfungen eines ETS-Geräts für den Plan (doppelte entfernt) */
export function etsDeviceLinks(d: EtsDevice, scheme: AddressScheme): DeviceLink[] {
  const seen = new Set<string>();
  const out: DeviceLink[] = [];
  for (const l of d.links) {
    const k = `${l.object}:${l.address}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      object: l.object,
      address: etsAddress(l.address, scheme),
      text: l.text.slice(0, 200),
      func: l.func.slice(0, 200),
      manual: false,
    });
  }
  return out;
}
