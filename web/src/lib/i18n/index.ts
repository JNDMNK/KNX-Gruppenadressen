import de from './de.json';

type Dict = { [key: string]: string | Dict };

const dictionaries: Record<string, Dict> = { de };
let current: Dict = dictionaries.de!;

export function setLocale(locale: string): void {
  current = dictionaries[locale] ?? dictionaries.de!;
}

/** Übersetzt einen Schlüssel wie `login.title`; `{name}` wird durch params ersetzt. */
export function t(key: string, params: Record<string, string | number> = {}): string {
  let node: string | Dict | undefined = current;
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null) return key;
    node = node[part];
  }
  if (typeof node !== 'string') return key;
  return node.replace(/\{(\w+)\}/g, (_, p: string) => String(params[p] ?? `{${p}}`));
}

/** Prüft, ob ein Übersetzungsschlüssel existiert. */
export function has(key: string): boolean {
  return t(key) !== key;
}
