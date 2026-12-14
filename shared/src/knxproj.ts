import type { DeviceProfile } from './schemas/knx-profile.js';
import type { DeviceType } from './schemas/projects.js';

/**
 * Austausch mit ETS-Projektdateien (.knxproj): gemeinsame Typen für Server und UI.
 */

/** Gesamtgröße der mitgeschickten Produktdateien */
export const MAX_KNXPROJ_UPLOAD_BYTES = 256 * 1024 * 1024;
/** Höchstzahl mitgeschickter Produktdateien */
export const MAX_KNXPROJ_FILES = 40;
/** Antwort-Header mit dem Bericht (URI-kodiertes JSON) */
export const KNXPROJ_REPORT_HEADER = 'x-knxproj-report';

export const KNXPROJ_WARNING_CODES = [
  /** Produktdatei nicht lesbar */
  'file_invalid',
  /** Produktdatei in anderem Datenformat (Schema-Version) als das Projekt */
  'file_schema',
  /** keine passende Produktdatei für den Aktor */
  'device_no_product',
  /** Aktor ohne (gültige) physikalische Adresse: Adresse wurde vergeben */
  'device_address',
  /** physikalische Adresse doppelt: Adresse wurde neu vergeben */
  'device_address_duplicate',
  /** Objekte in Modulen (z. B. Gira) werden nicht verknüpft */
  'links_module',
  /** Objekte erst nach Parametrierung sichtbar: nicht verknüpft */
  'links_hidden',
  /** Gruppenadresse ohne zugeordnetes Objekt */
  'links_no_object',
  /** Adressen außerhalb des KNX-Bereichs oder doppelt */
  'address_skipped',
  /** ETS-Projekt: Aktor mit dieser physikalischen Adresse fehlt im ETS-Projekt */
  'device_not_in_ets',
  /** ETS-Projekt: Objekt ist in der ETS (noch) nicht sichtbar, Parameter freischalten */
  'links_not_visible',
] as const;
export type KnxprojWarningCode = (typeof KNXPROJ_WARNING_CODES)[number];

export interface KnxprojWarning {
  code: KnxprojWarningCode;
  /** Aktorname */
  device?: string;
  /** Dateiname der Produktdatei */
  file?: string;
  count?: number;
  detail?: string;
}

export interface KnxprojReport {
  addresses: number;
  devices: number;
  links: number;
  warnings: KnxprojWarning[];
}

export function knxprojFileName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${slug || 'projekt'}.knxproj`;
}

// ---------- ETS-Projekt einlesen ----------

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
  type: DeviceType;
  channels: number;
  profile: DeviceProfile;
}

export interface EtsProjectInfo {
  projectName: string;
  /** Schema-Version, z. B. 23 für ETS 6.4 */
  schema: number;
  devices: EtsDevice[];
  groupAddresses: number;
}
