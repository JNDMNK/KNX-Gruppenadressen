import { CATALOG_SCOPES, type CatalogItemView, type CatalogScope } from '@ga-planer/shared';

/** Katalog-Quelle: alle Einträge oder nur eine Ablage (vorgefertigt, Firma, persönlich) */
export type CatalogSource = 'all' | CatalogScope;

const KEY = 'gap-catalog-source';
/** Reihenfolge der Ablagen in Filtern und Auswahllisten */
export const SOURCE_ORDER: CatalogScope[] = ['global', 'company', 'personal'];

const valid = (v: string | null): v is CatalogSource =>
  v === 'all' || (CATALOG_SCOPES as readonly string[]).includes(v ?? '');

/** Zuletzt gewählte Quelle, gemeinsam für Katalogseite und Geräteauswahl im Projekt */
class CatalogSourceState {
  #value = $state<CatalogSource>('all');

  constructor() {
    try {
      const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
      if (valid(stored)) this.#value = stored;
    } catch {
      /* kein Speicher verfügbar */
    }
  }

  get value(): CatalogSource {
    return this.#value;
  }

  set value(v: CatalogSource) {
    this.#value = v;
    try {
      if (v === 'all') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch {
      /* privater Modus */
    }
  }
}

export const catalogSource = new CatalogSourceState();

/** Anzahl Einträge je Ablage (nur vorhandene, in fester Reihenfolge) */
export function sourceCounts(items: CatalogItemView[]): [CatalogScope, number][] {
  const n = new Map<CatalogScope, number>();
  for (const i of items) n.set(i.scope, (n.get(i.scope) ?? 0) + 1);
  return SOURCE_ORDER.filter((s) => n.has(s)).map((s) => [s, n.get(s)!]);
}

/**
 * Wirksame Quelle: Gibt es die gespeicherte Ablage in diesen Einträgen nicht (mehr),
 * werden alle gezeigt, damit die Liste nicht unerwartet leer ist.
 */
export function effectiveSource(items: CatalogItemView[], source: CatalogSource): CatalogSource {
  return source === 'all' || items.some((i) => i.scope === source) ? source : 'all';
}

export const inSource = (i: CatalogItemView, source: CatalogSource) =>
  source === 'all' || i.scope === source;
