import { z } from 'zod';
import { DEVICE_TYPES } from './device-types.js';

/** Höchstzahl Regeln für Gerätenummern-Bereiche */
export const MAX_ADDRESS_RANGES = 30;

/**
 * Bereich für Gerätenummern (letzte Stelle der physikalischen Adresse) nach Gerätetyp,
 * z. B. „Schaltaktoren 50–69“. Bereiche dürfen sich überlappen: es gilt die
 * spezifischste passende Regel (mit den wenigsten Gerätetypen).
 */
export const addressRangeSchema = z
  .object({
    label: z.string().trim().max(60, { error: 'too_long' }).default(''),
    types: z
      .array(z.enum(DEVICE_TYPES))
      .min(1, { error: 'types_required' })
      .max(DEVICE_TYPES.length),
    from: z.number().int().min(1).max(255),
    to: z.number().int().min(1).max(255),
  })
  .refine((r) => r.from <= r.to, { error: 'range_order', path: ['to'] });
export type AddressRange = z.output<typeof addressRangeSchema>;

export const addressRangesSchema = z.array(addressRangeSchema).max(MAX_ADDRESS_RANGES).default([]);
