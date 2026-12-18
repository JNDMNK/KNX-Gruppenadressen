import {
  CATALOG_SOURCES,
  type CatalogItemView,
  type CatalogScope,
  type CatalogSourceValue,
} from '@ga-planer/shared';

/** Katalog-Quelle: alle Einträge oder nur eine Ablage (vorgefertigt, Firma, persönlich) */
export type CatalogSource = CatalogSourceValue;

const KEY = 'gap-catalog-source';
const KEY_DEDUPE = 'gap-catalog-dedupe';
const KEY_RECENT = 'gap-catalog-recent';
const MAX_RECENT = 8;
/** Reihenfolge der Ablagen in Filtern und Auswahllisten */
export const SOURCE_ORDER: CatalogScope[] = ['global', 'company', 'personal'];

const valid = (v: string | null): v is CatalogSource =>
  (CATALOG_SOURCES as readonly string[]).includes(v ?? '');

function read(key: string): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* privater Modus */
  }
}

/**
 * Katalog-Einstellungen dieses Browsers, gemeinsam für Katalogseite und Geräteauswahl:
 * gewählte Quelle (null = Vorgabe der Firma), Doppelte ausblenden, zuletzt verwendete Artikel.
 */
class CatalogPrefs {
  #choice = $state<CatalogSource | null>(null);
  #dedupe = $state(true);
  #recent = $state<string[]>([]);

  constructor() {
    const stored = read(KEY);
    if (valid(stored)) this.#choice = stored;
    this.#dedupe = read(KEY_DEDUPE) !== '0';
    try {
      const r = JSON.parse(read(KEY_RECENT) ?? '[]');
      if (Array.isArray(r))
        this.#recent = r.filter((x) => typeof x === 'string').slice(0, MAX_RECENT);
    } catch {
      /* ungültig */
    }
  }

  /** Vom Nutzer gewählte Quelle, null = noch nicht gewählt */
  get choice(): CatalogSource | null {
    return this.#choice;
  }

  /** Quelle mit Vorgabe der Firma, falls der Nutzer nichts gewählt hat */
  source(defaultSource: CatalogSource | null | undefined): CatalogSource {
    return this.#choice ?? defaultSource ?? 'all';
  }

  set value(v: CatalogSource) {
    this.#choice = v;
    write(KEY, v);
  }

  get dedupe(): boolean {
    return this.#dedupe;
  }
  set dedupe(v: boolean) {
    this.#dedupe = v;
    write(KEY_DEDUPE, v ? null : '0');
  }

  /** Zuletzt ins Projekt übernommene Katalogartikel (neueste zuerst) */
  get recent(): string[] {
    return this.#recent;
  }
  used(id: string): void {
    this.#recent = [id, ...this.#recent.filter((x) => x !== id)].slice(0, MAX_RECENT);
    write(KEY_RECENT, JSON.stringify(this.#recent));
  }
}

export const catalogSource = new CatalogPrefs();

/** Anzahl Einträge je Ablage (nur vorhandene, in fester Reihenfolge) */
export function sourceCounts(items: CatalogItemView[]): [CatalogScope, number][] {
  const n = new Map<CatalogScope, number>();
  for (const i of items) n.set(i.scope, (n.get(i.scope) ?? 0) + 1);
  return SOURCE_ORDER.filter((s) => n.has(s)).map((s) => [s, n.get(s)!]);
}

/**
 * Wirksame Quelle: Gibt es die gewählte Ablage in diesen Einträgen nicht (mehr),
 * werden alle gezeigt, damit die Liste nicht unerwartet leer ist.
 */
export function effectiveSource(items: CatalogItemView[], source: CatalogSource): CatalogSource {
  return source === 'all' || items.some((i) => i.scope === source) ? source : 'all';
}

export const inSource = (i: CatalogItemView, source: CatalogSource) =>
  source === 'all' || i.scope === source;
