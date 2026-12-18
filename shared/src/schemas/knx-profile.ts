import { z } from 'zod';

/**
 * Geräteprofil aus einer KNX-Produktdatei (.knxprod): Kommunikationsobjekte je Kanal.
 * Wird im Katalog gespeichert und beim Anlegen eines Aktors in den Plan kopiert.
 */

/** Kanäle bzw. Funktionsblöcke eines Profils */
const MAX_PROFILE_CHANNELS = 64;

const text = (max: number) => z.string().trim().max(max, { error: 'too_long' });

export const OBJECT_DIRECTIONS = ['in', 'out', 'both'] as const;
export type ObjectDirection = (typeof OBJECT_DIRECTIONS)[number];

export const profileObjectSchema = z.object({
  /** Objektnummer, wie sie die ETS anzeigt */
  number: z.number().int().min(0).max(65535),
  /** Objektname, z. B. "A1 - Eingang" */
  text: text(200).default(''),
  /** Funktion, z. B. "Schalten" */
  func: text(200).default(''),
  dpt: z.string().max(40).default(''),
  size: z.string().max(20).default(''),
  /** in = Schreiben (Eingang), out = Senden (Ausgang/Status) */
  dir: z.enum(OBJECT_DIRECTIONS).default('both'),
  /** Mit den Standardparametern sichtbar; sonst erst nach Parametrierung */
  visible: z.boolean().default(true),
  /**
   * Objekt eines Moduls, das die Applikation mehrfach anlegt (z. B. je DALI-EVG bzw. -Gruppe):
   * die n-te weitere Instanz hat die Nummer number + n · step
   */
  step: z.number().int().min(1).max(4096).optional(),
});
export type ProfileObject = z.output<typeof profileObjectSchema>;

export const profileChannelSchema = z.object({
  label: text(60).default(''),
  objects: z.array(profileObjectSchema).max(300),
});
export type ProfileChannel = z.output<typeof profileChannelSchema>;

export const deviceProfileSchema = z.object({
  source: z.literal('knxprod').default('knxprod'),
  manufacturer: text(80).default(''),
  product: text(200).default(''),
  orderNumber: text(60).default(''),
  /** Applikation, z. B. "Switching 20E121 v3.3" */
  application: text(160).default(''),
  channels: z.array(profileChannelSchema).max(MAX_PROFILE_CHANNELS),
});
export type DeviceProfile = z.output<typeof deviceProfileSchema>;
export type DeviceProfileInput = z.input<typeof deviceProfileSchema>;
