import { z } from 'zod';
import { partDiffSchema } from '../plan-diff.js';
import {
  ADDRESS_LIMITS,
  ADDRESS_SCHEMES,
  dptSchema,
  functionTemplateDataSchema,
  mainGroupSchema,
} from './templates.js';
import { deviceProfileSchema } from './knx-profile.js';
import { addressRangesSchema } from './address-ranges.js';
import { DEVICE_TYPES } from './device-types.js';

export const PROJECT_SHARING = ['private', 'company_read', 'company_write'] as const;
export type ProjectSharing = (typeof PROJECT_SHARING)[number];

export const MAX_POSITIONS = 2000;
export const MAX_INSTANCES = 200;

const text = (max: number) => z.string().trim().max(max, { error: 'too_long' });
const shortId = z.string().min(1).max(64);

export const groupAddressSchema = z.object({
  main: z.number().int().min(0).max(ADDRESS_LIMITS.main),
  middle: z.number().int().min(0).max(ADDRESS_LIMITS.middle).nullable(),
  sub: z.number().int().min(0).max(ADDRESS_LIMITS.sub2),
});
export type GroupAddress = z.output<typeof groupAddressSchema>;

export const floorSchema = z.object({
  id: shortId,
  name: z.string().trim().min(1, { error: 'name_required' }).max(60, { error: 'too_long' }),
  /** Kürzel für Platzhalter, z. B. "EG" */
  short: text(12).default(''),
  /** Mittelgruppe bei „pro Geschoss“ */
  middleGroup: z.number().int().min(0).max(ADDRESS_LIMITS.middle),
});
export type Floor = z.output<typeof floorSchema>;

export const roomSchema = z.object({
  id: shortId,
  floorId: shortId.nullable().default(null),
  name: z.string().trim().min(1, { error: 'name_required' }).max(60, { error: 'too_long' }),
  short: text(12).default(''),
  /** Mittelgruppe bei „pro Raum“ */
  middleGroup: z.number().int().min(0).max(ADDRESS_LIMITS.middle),
});
export type Room = z.output<typeof roomSchema>;

/** Momentaufnahme der Funktionsvorlage in der Position (Projekt bleibt stabil, wenn sich die Vorlage ändert) */
export const positionTemplateSchema = z.intersection(
  functionTemplateDataSchema,
  z.object({ sourceId: z.string().max(64).nullable().default(null) }),
);

export const positionSchema = z.object({
  id: shortId,
  template: positionTemplateSchema,
  count: z.number().int().min(1).max(MAX_INSTANCES),
  labels: z.array(text(80)).max(MAX_INSTANCES).default([]),
  floorId: shortId.nullable().default(null),
  roomId: shortId.nullable().default(null),
  /** Mittelgruppe bei „frei wählbar“ */
  middleGroup: z.number().int().min(0).max(ADDRESS_LIMITS.middle).nullable().default(null),
  note: text(500).default(''),
});
export type Position = z.output<typeof positionSchema>;
export type PositionInput = z.input<typeof positionSchema>;

export const addressOverrideSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  address: groupAddressSchema.optional(),
  dpt: dptSchema.optional(),
  deleted: z.boolean().optional(),
});
export type AddressOverride = z.output<typeof addressOverrideSchema>;

/** Höchstzahl eigener (freier) Adressen, z. B. aus einem CSV- oder ETS-Import */
export const MAX_FREE_ADDRESSES = 20000;

export const freeAddressSchema = z.object({
  id: shortId,
  address: groupAddressSchema,
  name: z.string().trim().min(1, { error: 'name_required' }).max(120, { error: 'too_long' }),
  dpt: dptSchema.default(''),
  description: text(200).default(''),
  /** Optional einem Raum zugeordnet (eigene Adressen im Raum-Konfigurator) */
  roomId: shortId.nullable().default(null),
});
export type FreeAddress = z.output<typeof freeAddressSchema>;

export { DEVICE_TYPES, type DeviceType } from './device-types.js';
/** Höchstzahl Kanäle eines Geräts (DALI-Gateway mit 4 Linien à 64 EVG) */
export const MAX_CHANNELS = 256;
/** Höchstzahl DALI-Linien eines Gateways */
export const MAX_DALI_LINES = 4;

/** DALI: Kanäle sind DALI-Gruppen (16 je Linie) oder einzelne EVG (64 je Linie) */
export const DALI_MODES = ['group', 'ecg'] as const;
export type DaliMode = (typeof DALI_MODES)[number];
export const DALI_GROUPS_PER_LINE = 16;
export const DALI_ECG_PER_LINE = 64;

/** Belegung eines Kanals: eine Instanz einer Position (null = frei) */
export const channelRefSchema = z
  .object({
    positionId: shortId,
    instance: z.number().int().min(0).max(MAX_INSTANCES),
  })
  .nullable();
export type ChannelRef = z.output<typeof channelRefSchema>;

export const MAX_DEVICE_LINKS = 4000;
export const deviceLinkSchema = z.object({
  object: z.number().int().min(0).max(65535),
  address: groupAddressSchema,
  /** Objektname und Funktion (für Objekte außerhalb der Kanäle) */
  text: text(200).default(''),
  func: text(200).default(''),
  /** Im GA-Planer von Hand zugeordnet (bleibt bei einem erneuten ETS-Import erhalten) */
  manual: z.boolean().default(false),
});
export type DeviceLink = z.output<typeof deviceLinkSchema>;

export const deviceSchema = z.object({
  id: shortId,
  type: z.enum(DEVICE_TYPES).default('switch'),
  name: z.string().trim().min(1, { error: 'name_required' }).max(80, { error: 'too_long' }),
  /** Verteiler / Einbauort, z. B. "UV EG" */
  cabinet: text(60).default(''),
  /** Hersteller und Artikel, z. B. "MDT AKS-1616.03" */
  article: text(120).default(''),
  /** Physikalische Adresse, z. B. "1.1.5"; "1.1." = Linie 1.1 ohne Gerätenummer */
  physicalAddress: text(20).default(''),
  /** Stromaufnahme vom Bus in mA (aus Katalog / KNX-Produktdatei) */
  busMa: z.number().min(0).max(1000).nullable().default(null),
  /** Raum (nur Sensoren / Taster), sonst null */
  roomId: shortId.nullable().default(null),
  /** Kanäle; Systemgeräte (X1, S1, Router …) haben keine */
  channels: z.array(channelRefSchema).max(MAX_CHANNELS),
  /** Hersteller (bei Übernahme aus dem Katalog), z. B. "MDT" */
  manufacturer: text(60).default(''),
  /** Herkunft im Aktoren-Katalog (nur zur Information) */
  catalogId: z.string().max(64).nullable().default(null),
  /** Breite in Teilungseinheiten (TE) */
  te: z.number().min(0).max(100).nullable().default(null),
  /** Einkaufspreis (EK) in Euro */
  priceBuy: z.number().min(0).max(1_000_000).nullable().default(null),
  /** Listenpreis (LP) in Euro */
  priceList: z.number().min(0).max(1_000_000).nullable().default(null),
  /** Kommunikationsobjekte aus der KNX-Produktdatei (Kopie aus dem Katalog) */
  profile: deviceProfileSchema.nullable().default(null),
  /**
   * Verknüpfungen Objektnummer → Gruppenadresse, aus einem ETS-Projekt oder von Hand
   * (Systemgeräte). Ergänzen die Verknüpfungen, die sich aus der Kanalbelegung ergeben.
   */
  links: z.array(deviceLinkSchema).max(MAX_DEVICE_LINKS).default([]),
  /** Nur DALI-Gateway: Adressierung der Kanäle */
  daliMode: z.enum(DALI_MODES).default('group'),
  /**
   * Nur DALI: Kanäle je DALI-Linie (Gateways mit 1 oder 2 Linien), z. B. [6, 15]. Die Kanäle
   * stehen Linie für Linie hintereinander. Leer bzw. unpassend = 16 Gruppen bzw. 64 EVG je Linie.
   */
  daliLineSizes: z
    .array(z.number().int().min(0).max(DALI_ECG_PER_LINE))
    .max(MAX_DALI_LINES)
    .default([]),
  /** Nur DALI-Gruppen: Anzahl EVG je Gruppe (Index = Kanal, null = nicht angegeben) */
  daliEcg: z
    .array(z.number().int().min(0).max(DALI_ECG_PER_LINE).nullable())
    .max(MAX_CHANNELS)
    .default([]),
});
export type Device = z.output<typeof deviceSchema>;
export type DeviceInput = z.input<typeof deviceSchema>;

export const MAX_TASKS = 1000;

/** Bereich.Linie der KNX-Topologie mit ihrer Spannungsversorgung */
export const busLineSchema = z.object({
  id: shortId,
  area: z.number().int().min(0).max(15),
  line: z.number().int().min(0).max(15),
  name: text(60).default(''),
  /** Nennstrom der Spannungsversorgung in mA (z. B. 640); null = aus den Geräten ermitteln */
  supplyMa: z.number().int().min(0).max(5000).nullable().default(null),
});
export type BusLine = z.output<typeof busLineSchema>;

/** Offener Punkt (Aufgabe/Klärung) zu einem Raum oder zum ganzen Projekt */
export const planTaskSchema = z.object({
  id: z.string().min(1).max(64),
  /** null = allgemein (kein Raum) */
  roomId: z.string().max(64).nullable().default(null),
  text: z.string().trim().min(1).max(500),
  done: z.boolean().default(false),
  createdAt: z.number().int().min(0),
  doneAt: z.number().int().min(0).nullable().default(null),
  /** Herkunft, z. B. Name eines Kunden bei übernommener Anmerkung */
  source: text(80).default(''),
});
export type PlanTask = z.output<typeof planTaskSchema>;

export const planSchema = z.object({
  addressScheme: z.enum(ADDRESS_SCHEMES).default('three_level'),
  mainGroups: z.array(mainGroupSchema).max(32).default([]),
  /** Erste Untergruppe in jedem Block (Standard 0) */
  firstSub: z.number().int().min(0).max(255).default(0),
  /** Eigene Namen für Haupt-/Mittelgruppen, Schlüssel "1" bzw. "1/2" */
  groupNames: z.record(z.string().max(8), text(80)).default({}),
  floors: z.array(floorSchema).max(100).default([]),
  rooms: z.array(roomSchema).max(1000).default([]),
  positions: z.array(positionSchema).max(MAX_POSITIONS).default([]),
  overrides: z.record(z.string().max(160), addressOverrideSchema).default({}),
  freeAddresses: z.array(freeAddressSchema).max(MAX_FREE_ADDRESSES).default([]),
  /** Aktoren mit Kanalbelegung */
  devices: z.array(deviceSchema).max(500).default([]),
  /** Offene Punkte je Raum */
  tasks: z.array(planTaskSchema).max(MAX_TASKS).default([]),
  /** Topologie: Bereiche/Linien (Geräte gehören über ihre physikalische Adresse dazu) */
  lines: z.array(busLineSchema).max(256).default([]),
  /** Angelegte Verteiler (zur Auswahl beim Anlegen von Geräten, auch ohne Geräte) */
  cabinets: z.array(z.string().trim().min(1).max(60)).max(100).default([]),
  /** Gerätenummern-Bereiche nach Gerätetyp (leer = fortlaufend ab 1) */
  addressRanges: addressRangesSchema,
});
export type Plan = z.output<typeof planSchema>;
export type PlanInput = z.input<typeof planSchema>;

export const createProjectSchema = z.object({
  name: z.string().trim().min(1, { error: 'name_required' }).max(120, { error: 'too_long' }),
  customer: text(120).default(''),
  notes: text(5000).default(''),
  guidelineId: z.string().min(1).max(64).nullable().default(null),
  /** Gebäudestruktur beim Anlegen */
  floors: z
    .array(
      z.object({
        name: z.string().trim().min(1, { error: 'name_required' }).max(60, { error: 'too_long' }),
        short: text(12).default(''),
        rooms: z
          .array(z.string().trim().min(1).max(60, { error: 'too_long' }))
          .max(100)
          .default([]),
      }),
    )
    .max(20)
    .default([]),
});
export type CreateProjectInput = z.input<typeof createProjectSchema>;

export const updateProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'name_required' })
    .max(120, { error: 'too_long' })
    .optional(),
  customer: text(120).optional(),
  notes: text(5000).optional(),
  sharing: z.enum(PROJECT_SHARING).optional(),
  archived: z.boolean().optional(),
  guidelineId: z.string().min(1).max(64).nullable().optional(),
});

/** Was beim Duplizieren übernommen wird */
export const COPY_CONTENTS = ['all', 'functions', 'building'] as const;
export type CopyContent = (typeof COPY_CONTENTS)[number];

export const copyProjectSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  customer: text(120).optional(),
  /** all = alles; functions = Gebäude und Funktionen ohne manuelle Änderungen; building = nur Gebäude */
  content: z.enum(COPY_CONTENTS).default('all'),
  includeNotes: z.boolean().default(true),
});

/** Reduziert einen Plan auf das, was beim Duplizieren übernommen werden soll. */
export function planForCopy(plan: Plan, content: CopyContent): Plan {
  if (content === 'all') return plan;
  const base = { ...plan, overrides: {}, freeAddresses: [], devices: [], tasks: [] };
  return content === 'functions' ? base : { ...base, positions: [] };
}

export const savePlanSchema = z.object({
  revision: z.number().int().min(0),
  plan: planSchema,
});

/** Oberste Bestandteile des Plans (Räume, Funktionen, eigene Adressen, Geräte …) */
export const PLAN_KEYS = Object.keys(planSchema.shape) as (keyof Plan)[];

/**
 * Speichern nur der geänderten Bestandteile zum Stand `revision`: `parts` ersetzt ganze
 * Bestandteile, `diffs` ändert einzelne Einträge einer Liste oder Zuordnung. Der Rest bleibt;
 * geprüft wird danach der ganze Plan.
 */
const planKeyRecord = <T extends z.ZodType>(value: T) =>
  z
    .record(z.string(), value)
    .default({})
    .refine((p) => Object.keys(p).every((k) => (PLAN_KEYS as string[]).includes(k)), {
      error: 'unknown_plan_key',
    });
export const savePlanPartsSchema = z
  .object({
    revision: z.number().int().min(0),
    parts: planKeyRecord(z.unknown()),
    diffs: planKeyRecord(partDiffSchema),
  })
  .refine((b) => Object.keys(b.parts).every((k) => !(k in b.diffs)), {
    error: 'duplicate_plan_key',
  });

// ---------- Versionen ----------

export const createVersionSchema = z.object({
  name: z.string().trim().min(1).max(80),
  note: text(500).default(''),
});

export const updateVersionSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  note: text(500).optional(),
});

export const restoreVersionSchema = z.object({
  /** Revision des aktuellen Stands (Schutz vor parallelem Überschreiben) */
  revision: z.number().int().min(0),
});

// ---------- Kunden-Links ----------

export const MAX_SHARES_PER_PROJECT = 20;
export const MAX_COMMENTS_PER_SHARE = 500;

export const createShareSchema = z.object({
  label: text(80).default(''),
  /** Fester Stand (Version) statt des aktuellen Planungsstands */
  versionId: z.string().uuid().nullable().default(null),
  allowComments: z.boolean().default(true),
  /** Gültigkeit in Tagen, null = unbegrenzt */
  expiresInDays: z.number().int().min(1).max(365).nullable().default(null),
});

export const updateShareSchema = z.object({
  label: text(80).optional(),
  allowComments: z.boolean().optional(),
});

export const shareCommentSchema = z.object({
  authorName: z.string().trim().min(1).max(80),
  /** Raum, zu dem der Kommentar gehört (null = allgemein) */
  roomId: z.string().max(64).nullable().default(null),
  text: z.string().trim().min(1).max(2000),
});

export const resolveCommentSchema = z.object({
  resolved: z.boolean(),
});

export const presenceSchema = z.object({
  /** Zufällige ID des Browser-Tabs */
  tabId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});
