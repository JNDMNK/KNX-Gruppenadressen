import { z } from 'zod';
import { DPT_PATTERN, normalizeDpt } from '../dpt.js';
import { DEFAULT_NAME_PATTERN, unknownPlaceholders } from '../naming.js';
import { addressRangeSchema, addressRangesSchema, MAX_ADDRESS_RANGES } from './address-ranges.js';

export const ADDRESS_SCHEMES = ['three_level', 'two_level'] as const;
export type AddressScheme = (typeof ADDRESS_SCHEMES)[number];

/** Regel für die Mittelgruppe einer Funktionsvorlage (nur 3-stufig). */
export const MIDDLE_GROUP_MODES = ['fixed', 'per_floor', 'per_room', 'free'] as const;
export type MiddleGroupMode = (typeof MIDDLE_GROUP_MODES)[number];

export const TEMPLATE_ICONS = [
  'light',
  'dimmer',
  'blind',
  'heating',
  'socket',
  'sensor',
  'scene',
  'window',
  'fan',
  'meter',
  'generic',
] as const;
export type TemplateIcon = (typeof TEMPLATE_ICONS)[number];

export const TEMPLATE_SCOPES = ['personal', 'company'] as const;
export type TemplateScope = (typeof TEMPLATE_SCOPES)[number];

/** Grenzen der KNX-Adressbereiche */
export const ADDRESS_LIMITS = {
  main: 31,
  middle: 7,
  sub3: 255,
  sub2: 2047,
} as const;

export const MAX_FUNCTIONS_PER_GUIDELINE = 200;
/** Höchstzahl Objektzeilen (inkl. Reserven) je Funktion: eine Mittelgruppe hat 256 Untergruppen */
export const MAX_OBJECTS_PER_FUNCTION = 255;

const text = (max: number) => z.string().trim().max(max, { error: 'too_long' });

export const dptSchema = z
  .string()
  .trim()
  .max(20)
  .transform((v) => normalizeDpt(v))
  .refine((v) => DPT_PATTERN.test(v), { error: 'invalid_dpt' });

export const objectFlagsSchema = z.object({
  communication: z.boolean().default(true),
  read: z.boolean().default(false),
  write: z.boolean().default(true),
  transmit: z.boolean().default(false),
  update: z.boolean().default(false),
});
export type ObjectFlags = z.output<typeof objectFlagsSchema>;

export const TEMPLATE_OBJECT_KINDS = ['object', 'reserve'] as const;
export type TemplateObjectKind = (typeof TEMPLATE_OBJECT_KINDS)[number];

/**
 * Zeile einer Funktionsvorlage: Objekt (Gruppenadresse mit Suffix/DPT) oder Reserve.
 * Bei Reserven ist `description` der eigene Name (wörtlich übernommen, leer = Standardname).
 */
export const templateObjectSchema = z.object({
  kind: z.enum(TEMPLATE_OBJECT_KINDS).default('object'),
  suffix: text(30).default(''),
  description: text(120).default(''),
  dpt: dptSchema.default(''),
  flags: objectFlagsSchema.nullable().default(null),
  note: text(200).default(''),
});
export type TemplateObject = z.output<typeof templateObjectSchema>;

export const namePatternSchema = z
  .string()
  .trim()
  .min(1, { error: 'pattern_required' })
  .max(120, { error: 'too_long' })
  .refine((p) => unknownPlaceholders(p).length === 0, { error: 'unknown_placeholder' });

export const mainGroupSchema = z.object({
  number: z.number().int().min(0).max(ADDRESS_LIMITS.main),
  name: z.string().trim().min(1, { error: 'name_required' }).max(80, { error: 'too_long' }),
});
export type MainGroup = z.output<typeof mainGroupSchema>;

const mainGroupsList = z
  .array(mainGroupSchema)
  .max(32)
  .refine((list) => new Set(list.map((g) => g.number)).size === list.length, {
    error: 'duplicate_main_group',
  })
  .transform((list) => [...list].sort((a, b) => a.number - b.number));
const mainGroupsSchema = mainGroupsList.default([]);

/** Inhalt einer Funktionsvorlage (ohne IDs) – identisch für API und Export. */
export const functionTemplateDataSchema = z
  .object({
    name: z.string().trim().min(1, { error: 'name_required' }).max(80, { error: 'too_long' }),
    abbreviation: text(12).default(''),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, { error: 'invalid_color' })
      .default('#3E8E63'),
    icon: z.enum(TEMPLATE_ICONS).default('generic'),
    mainGroup: z.number().int().min(0).max(ADDRESS_LIMITS.main),
    middleGroupMode: z.enum(MIDDLE_GROUP_MODES).default('fixed'),
    middleGroup: z.number().int().min(0).max(ADDRESS_LIMITS.middle).nullable().default(null),
    middleGroupName: text(80).default(''),
    objects: z
      .array(templateObjectSchema)
      .min(1, { error: 'objects_required' })
      .max(MAX_OBJECTS_PER_FUNCTION, { error: 'too_many_objects' }),
    reservePerInstance: z.number().int().min(0).max(20).default(0),
    reserveAtEnd: z.number().int().min(0).max(100).default(0),
    /** Eigene Namen der Reserven je Instanz (Reihenfolge = Reserve 1, 2, …); leer = Standardname */
    reserveNames: z.array(text(120)).max(20).default([]),
    /** Eigene Namen der Reserven am Blockende; leer = Standardname */
    reserveEndNames: z.array(text(120)).max(100).default([]),
    namePattern: namePatternSchema.default(DEFAULT_NAME_PATTERN),
  })
  .refine((f) => f.middleGroupMode !== 'fixed' || f.middleGroup !== null, {
    error: 'middle_group_required',
    path: ['middleGroup'],
  })
  .superRefine((f, ctx) => {
    if (!f.objects.some((o) => o.kind === 'object')) {
      ctx.addIssue({ code: 'custom', message: 'objects_required', path: ['objects'] });
    }
    f.objects.forEach((o, i) => {
      if (o.kind !== 'object') return;
      if (!o.description) {
        ctx.addIssue({
          code: 'custom',
          message: 'description_required',
          path: ['objects', i, 'description'],
        });
      } else if (o.description.length > 80) {
        ctx.addIssue({ code: 'custom', message: 'too_long', path: ['objects', i, 'description'] });
      }
    });
  });
export type FunctionTemplateData = z.output<typeof functionTemplateDataSchema>;
export type FunctionTemplateInput = z.input<typeof functionTemplateDataSchema>;

// ---------- Raumvorlagen ----------

export const MAX_ROOM_TEMPLATES = 50;

/** Eine Funktion in einer Raumvorlage; Bezug über den Namen der Funktionsvorlage */
export const roomTemplateItemSchema = z.object({
  function: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(50).default(1),
  /** Eigene Beschriftungen je Instanz (leer = Standard) */
  labels: z.array(text(80)).max(50).default([]),
});

/** Raumtyp mit seinen Funktionen, z. B. „Wohnzimmer“: 2× Licht dimmbar, 2× Jalousie … */
export const roomTemplateSchema = z.object({
  name: z.string().trim().min(1, { error: 'name_required' }).max(60, { error: 'too_long' }),
  items: z.array(roomTemplateItemSchema).min(1, { error: 'items_required' }).max(40),
});
export type RoomTemplate = z.output<typeof roomTemplateSchema>;
export type RoomTemplateItem = z.output<typeof roomTemplateItemSchema>;

export const roomTemplatesSchema = z
  .array(roomTemplateSchema)
  .max(MAX_ROOM_TEMPLATES)
  .default([])
  .refine((list) => new Set(list.map((r) => r.name.toLowerCase())).size === list.length, {
    error: 'duplicate_room_template',
  });

/** Entfernt Einträge mit nicht (mehr) vorhandenen Funktionen und leere Vorlagen */
export function cleanRoomTemplates(list: RoomTemplate[], functionNames: string[]): RoomTemplate[] {
  const known = new Set(functionNames.map((n) => n.toLowerCase()));
  return list
    .map((r) => ({ ...r, items: r.items.filter((i) => known.has(i.function.toLowerCase())) }))
    .filter((r) => r.items.length > 0);
}

/** Benennt eine Funktion in allen Raumvorlagen um */
export function renameInRoomTemplates(list: RoomTemplate[], from: string, to: string) {
  const f = from.toLowerCase();
  return list.map((r) => ({
    ...r,
    items: r.items.map((i) => (i.function.toLowerCase() === f ? { ...i, function: to } : i)),
  }));
}

export const saveRoomTemplatesSchema = z.object({ roomTemplates: roomTemplatesSchema });

export const guidelineBaseSchema = z.object({
  name: z.string().trim().min(1, { error: 'name_required' }).max(120, { error: 'too_long' }),
  description: text(2000).default(''),
  addressScheme: z.enum(ADDRESS_SCHEMES).default('three_level'),
  mainGroups: mainGroupsSchema,
  /** Gerätenummern-Bereiche nach Gerätetyp, werden in neue Projekte übernommen */
  addressRanges: addressRangesSchema,
});

export const createGuidelineSchema = guidelineBaseSchema.extend({
  scope: z.enum(TEMPLATE_SCOPES).default('personal'),
});
export type CreateGuidelineInput = z.input<typeof createGuidelineSchema>;

/** Teil-Update: fehlende Felder bleiben unverändert (keine Standardwerte) */
export const updateGuidelineSchema = z.object({
  name: guidelineBaseSchema.shape.name.optional(),
  description: z.string().trim().max(2000, { error: 'too_long' }).optional(),
  addressScheme: z.enum(ADDRESS_SCHEMES).optional(),
  mainGroups: mainGroupsList.optional(),
  addressRanges: z.array(addressRangeSchema).max(MAX_ADDRESS_RANGES).optional(),
});
export type UpdateGuidelineInput = z.input<typeof updateGuidelineSchema>;

export const copyGuidelineSchema = z.object({
  scope: z.enum(TEMPLATE_SCOPES).default('personal'),
  name: z.string().trim().min(1).max(120).optional(),
});

export const copyFunctionSchema = z.object({
  targetGuidelineId: z.string().min(1).max(64).optional(),
});

export const reorderSchema = z.object({
  ids: z.array(z.string().min(1).max(64)).max(MAX_FUNCTIONS_PER_GUIDELINE),
});

export const exampleGuidelineSchema = z.object({
  scope: z.enum(TEMPLATE_SCOPES).default('personal'),
});

/** Anzahl der Reserven je Instanz (Reserve-Zeilen plus Altformat `reservePerInstance`) */
export function reservesPerInstance(
  f: Pick<FunctionTemplateData, 'objects' | 'reservePerInstance'>,
): number {
  return f.objects.filter((o) => o.kind === 'reserve').length + (f.reservePerInstance ?? 0);
}

/**
 * Bringt eine Funktionsvorlage aus älteren Versionen ins aktuelle Format:
 * - Objekte ohne `kind` (vor 0.0.14) sind normale Objekte
 * - Reserven im Altformat (`reservePerInstance` + `reserveNames`) werden zu Reserve-Zeilen am Ende
 *   der Objektliste. Die erzeugten Adressen und ihre Schlüssel bleiben dabei gleich.
 */
export function normalizeReserves<T extends FunctionTemplateData>(f: T): T {
  const objects = f.objects.map((o) =>
    o.kind ? o : { ...o, kind: 'object' as const },
  ) as TemplateObject[];
  const n = f.reservePerInstance ?? 0;
  const rows: TemplateObject[] = Array.from({ length: n }, (_, i) => ({
    kind: 'reserve',
    suffix: '',
    description: (f.reserveNames?.[i] ?? '').trim().slice(0, 120),
    dpt: '',
    flags: null,
    note: '',
  }));
  return { ...f, objects: [...objects, ...rows], reservePerInstance: 0, reserveNames: [] };
}
