import { DPT_MAIN_DATA, DPT_SUB_DATA } from './dpt-data.js';

/**
 * KNX-Datenpunkttypen im ETS-Format: `DPST-<Haupttyp>-<Subtyp>` bzw. `DPT-<Haupttyp>`.
 * Die Liste stammt aus den KNX-Stammdaten (siehe dpt-data.ts).
 */
export interface DptInfo {
  /** ETS-ID, z. B. "DPST-1-1" oder "DPT-9" */
  id: string;
  /** Kurzschreibweise, z. B. "1.001" oder "9.xxx" */
  number: string;
  main: number;
  /** null bei reinem Haupttyp */
  sub: number | null;
  /** Deutsche Bezeichnung, z. B. "Schalten" */
  name: string;
  /** KNX-Name, z. B. "DPT_Switch" */
  knxName: string;
  /** Größe, z. B. "1 Bit" */
  size: string;
  unit: string;
}

export interface DptGroup {
  main: number;
  name: string;
  size: string;
  items: DptInfo[];
}

function sizeLabel(bits: number): string {
  if (bits === 0) return 'variabel';
  if (bits < 8) return `${bits} Bit`;
  return `${bits / 8} Byte`;
}

const pad = (n: number) => String(n).padStart(3, '0');
const mainSize = new Map(DPT_MAIN_DATA.map(([n, bits]) => [n, sizeLabel(bits)]));

/** Alle Haupttypen (als allgemeiner Typ `DPT-x` wählbar) */
export const DPT_MAIN_LIST: readonly DptInfo[] = DPT_MAIN_DATA.map(([main, bits, name]) => ({
  id: `DPT-${main}`,
  number: `${main}.xxx`,
  main,
  sub: null,
  name,
  knxName: `${main}.xxx`,
  size: sizeLabel(bits),
  unit: '',
}));

/** Alle Subtypen */
export const DPT_LIST: readonly DptInfo[] = DPT_SUB_DATA.map(
  ([main, sub, knxName, name, unit]) => ({
    id: `DPST-${main}-${sub}`,
    number: `${main}.${pad(sub)}`,
    main,
    sub,
    name,
    knxName,
    size: mainSize.get(main) ?? '',
    unit,
  }),
);

/** Nach Haupttyp gruppiert, für Auswahllisten */
export const DPT_GROUPS: readonly DptGroup[] = DPT_MAIN_DATA.map(([main, bits, name]) => ({
  main,
  name,
  size: sizeLabel(bits),
  items: DPT_LIST.filter((d) => d.main === main),
}));

const byId = new Map<string, DptInfo>([...DPT_MAIN_LIST, ...DPT_LIST].map((d) => [d.id, d]));

export const DPT_PATTERN = /^(DPST-\d{1,3}-\d{1,5}|DPT-\d{1,3})?$/;

export function findDpt(id: string | null | undefined): DptInfo | undefined {
  return id ? byId.get(id) : undefined;
}

/** Anzeige wie in der ETS: "1.001 Schalten" */
export function dptLabel(id: string | null | undefined): string {
  const d = findDpt(id);
  if (d) return `${d.number} ${d.name}`;
  return id ?? '';
}

/** Normalisiert Eingaben wie "1.001", "1.1", "DPT 1.001" oder "dpst-1-1" zu "DPST-1-1". */
export function normalizeDpt(input: string | null | undefined): string {
  const raw = (input ?? '').trim();
  if (!raw) return '';
  const m = raw.match(/^(?:DPST|DPT)?[\s-]*(\d{1,3})(?:[.\-\s]+(\d{1,5}|x{3}))?$/i);
  if (!m) return raw.toUpperCase();
  const main = Number(m[1]);
  return m[2] !== undefined && !/^x+$/i.test(m[2]) ? `DPST-${main}-${Number(m[2])}` : `DPT-${main}`;
}

function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss');
}

/**
 * Sucht in Nummer, ID, deutscher Bezeichnung, KNX-Name und Einheit
 * (z. B. "temp", "9.001", "9-1", "dimm", "kwh"). Alle Wörter müssen vorkommen.
 */
export function searchDpts(query: string, includeMain = false): DptInfo[] {
  const list = includeMain ? [...DPT_MAIN_LIST, ...DPT_LIST] : [...DPT_LIST];
  const q = query.trim();
  if (!q) return list;
  const norm = normalizeDpt(q);
  const exact = byId.get(norm);
  const words = fold(q).split(/\s+/).filter(Boolean);
  const hits = list.filter((d) => {
    const hay = fold(`${d.number} ${d.id} ${d.name} ${d.knxName} ${d.unit}`);
    return words.every((w) => hay.includes(w));
  });
  if (exact && !hits.includes(exact)) hits.unshift(exact);
  // Treffer in der Nummer zuerst
  return hits.sort((a, b) => Number(!a.number.startsWith(q)) - Number(!b.number.startsWith(q)));
}
