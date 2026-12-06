import type { z } from 'zod';
import { AppError } from './errors.js';

/** Validiert Eingaben mit zod; Fehler werden als 400 `validation_error` gemeldet. */
export function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(
      400,
      'validation_error',
      'Ungültige Eingabe',
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return result.data;
}
