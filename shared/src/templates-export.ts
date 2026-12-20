import { z } from 'zod';
import type { AddressRange } from './schemas/address-ranges.js';
import {
  functionTemplateDataSchema,
  guidelineBaseSchema,
  MAX_FUNCTIONS_PER_GUIDELINE,
  roomTemplatesSchema,
  TEMPLATE_SCOPES,
  type RoomTemplate,
  type FunctionTemplateData,
  type MainGroup,
  type AddressScheme,
} from './schemas/templates.js';

/** Version des Austauschformats für Vorlagen. Bei inkompatiblen Änderungen erhöhen. */
export const TEMPLATE_EXPORT_SCHEMA_VERSION = 1;
export const GUIDELINE_EXPORT_FORMAT = 'ga-planer/guideline';
export const FUNCTION_EXPORT_FORMAT = 'ga-planer/function-template';

const metaSchema = z.object({
  schemaVersion: z
    .number()
    .int()
    .min(1)
    .max(TEMPLATE_EXPORT_SCHEMA_VERSION, { error: 'schema_version_unsupported' }),
  appVersion: z.string().max(40).optional(),
  exportedAt: z.string().max(40).optional(),
});

export const guidelineExportSchema = metaSchema.extend({
  format: z.literal(GUIDELINE_EXPORT_FORMAT),
  guideline: guidelineBaseSchema.extend({
    functions: z.array(functionTemplateDataSchema).max(MAX_FUNCTIONS_PER_GUIDELINE),
    roomTemplates: roomTemplatesSchema,
  }),
});

export const functionExportSchema = metaSchema.extend({
  format: z.literal(FUNCTION_EXPORT_FORMAT),
  functionTemplate: functionTemplateDataSchema,
});

export const templateExportSchema = z.discriminatedUnion('format', [
  guidelineExportSchema,
  functionExportSchema,
]);
export type TemplateExport = z.output<typeof templateExportSchema>;
export type GuidelineExport = z.output<typeof guidelineExportSchema>;
export type FunctionExport = z.output<typeof functionExportSchema>;

export const IMPORT_CONFLICT_MODES = ['overwrite', 'copy', 'skip'] as const;
export type ImportConflictMode = (typeof IMPORT_CONFLICT_MODES)[number];

export const importRequestSchema = z.object({
  data: z.unknown(),
  /** Ziel für Richtlinien: persönlich oder Firma */
  scope: z.enum(TEMPLATE_SCOPES).default('personal'),
  /** Ziel für einzelne Funktionsvorlagen */
  targetGuidelineId: z.string().min(1).max(64).optional(),
  conflict: z.enum(IMPORT_CONFLICT_MODES).default('copy'),
});
export type ImportRequest = z.input<typeof importRequestSchema>;

export interface GuidelineExportData {
  name: string;
  description: string;
  addressScheme: AddressScheme;
  mainGroups: MainGroup[];
  functions: FunctionTemplateData[];
  /** Raumvorlagen (ältere Exporte haben keine) */
  roomTemplates?: RoomTemplate[];
  /** Gerätenummern-Bereiche (ältere Exporte haben keine) */
  addressRanges?: AddressRange[];
}

export function buildGuidelineExport(g: GuidelineExportData, appVersion: string): GuidelineExport {
  return {
    format: GUIDELINE_EXPORT_FORMAT,
    schemaVersion: TEMPLATE_EXPORT_SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    guideline: { ...g, roomTemplates: g.roomTemplates ?? [], addressRanges: g.addressRanges ?? [] },
  };
}

export function buildFunctionExport(f: FunctionTemplateData, appVersion: string): FunctionExport {
  return {
    format: FUNCTION_EXPORT_FORMAT,
    schemaVersion: TEMPLATE_EXPORT_SCHEMA_VERSION,
    appVersion,
    exportedAt: new Date().toISOString(),
    functionTemplate: f,
  };
}

/** Dateiname für Downloads: Umlaute ersetzen, Sonderzeichen entfernen. */
export function exportFileName(name: string, kind: 'richtlinie' | 'funktion'): string {
  const slug = name
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${kind}-${slug || 'vorlage'}.json`;
}
