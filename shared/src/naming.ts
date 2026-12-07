/** Platzhalter für Namensmuster von Gruppenadressen. */
export const NAME_PLACEHOLDERS = [
  'name',
  'suffix',
  'nr',
  'raum',
  'geschoss',
  'gewerk',
  'kuerzel',
  'beschreibung',
] as const;
export type NamePlaceholder = (typeof NAME_PLACEHOLDERS)[number];
export type NameVars = Partial<Record<NamePlaceholder, string | number>>;

export const DEFAULT_NAME_PATTERN = '{name}{suffix}';

/** Liefert unbekannte Platzhalter im Muster (leer = gültig). */
export function unknownPlaceholders(pattern: string): string[] {
  const found = [...pattern.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] ?? '');
  return found.filter((p) => !(NAME_PLACEHOLDERS as readonly string[]).includes(p));
}

/** Setzt die Werte in das Namensmuster ein; fehlende Werte werden zu leeren Strings. */
export function renderName(pattern: string, vars: NameVars): string {
  return pattern
    .replace(/\{(\w+)\}/g, (_, key: string) => {
      const v = vars[key as NamePlaceholder];
      return v === undefined || v === null ? '' : String(v);
    })
    .replace(/\s{2,}/g, ' ')
    .trim();
}
