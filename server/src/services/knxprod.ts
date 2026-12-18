import { unzipSync, type UnzipFileInfo } from 'fflate';
import { SaxesParser, type SaxesTagPlain } from 'saxes';
import type {
  DeviceType,
  KnxprodProduct,
  KnxprodResult,
  ProfileChannel,
  ProfileObject,
} from '@ga-planer/shared';

/**
 * Liest KNX-Produktdateien (.knxprod, ZIP mit XML nach dem KNX-Projektschema).
 *
 * Ermittelt je Produkt Name, Bestellnummer, Breite und die Kommunikationsobjekte je Kanal.
 * Welche Kanäle und Objekte es gibt, hängt von den Parametern der Applikation ab; ausgewertet
 * wird der Auslieferungszustand (Standardwerte). Objekte, die erst nach dem Aktivieren eines
 * Parameters erscheinen, werden als "nicht sichtbar" mitgeliefert.
 */

export class KnxprodError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const MAX_ENTRY_BYTES = 256 * 1024 * 1024;
const MAX_ENTRIES = 5000;
export const LANG = 'de-DE';

// ---------- ZIP ----------

export function unzip(
  data: Uint8Array,
  want: (name: string) => boolean,
): Record<string, Uint8Array> {
  let entries = 0;
  try {
    return unzipSync(data, {
      filter: (f: UnzipFileInfo) => {
        if (++entries > MAX_ENTRIES) throw new KnxprodError('knxprod_invalid');
        if (!want(f.name)) return false;
        if (f.originalSize > MAX_ENTRY_BYTES) throw new KnxprodError('knxprod_too_large');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof KnxprodError) throw e;
    throw new KnxprodError('knxprod_invalid');
  }
}

/** .knxprod direkt oder eine ZIP-Datei, die genau eine .knxprod enthält */
function openKnxprod(data: Uint8Array): Uint8Array {
  const names: string[] = [];
  const inner = unzip(data, (n) => {
    names.push(n);
    return /\.knxprod$/i.test(n);
  });
  if (names.some((n) => n === 'knx_master.xml' || /^M-[0-9A-F]{4}\//i.test(n))) return data;
  const list = Object.values(inner);
  if (list.length !== 1) throw new KnxprodError('knxprod_invalid');
  return list[0]!;
}

// ---------- XML ----------

type Attrs = Record<string, string>;

export function sax(
  bytes: Uint8Array,
  open: (name: string, attrs: Attrs) => void,
  close?: (name: string) => void,
): void {
  const parser = new SaxesParser({ xmlns: false, position: false });
  parser.on('opentag', (t: SaxesTagPlain) => {
    const name = t.name.includes(':') ? t.name.slice(t.name.indexOf(':') + 1) : t.name;
    open(name, t.attributes as Attrs);
    if (t.isSelfClosing) close?.(name);
  });
  if (close) {
    parser.on('closetag', (t) => {
      if (t.isSelfClosing) return;
      const name = t.name.includes(':') ? t.name.slice(t.name.indexOf(':') + 1) : t.name;
      close(name);
    });
  }
  parser.on('error', () => {
    throw new KnxprodError('knxprod_invalid');
  });
  const text = new TextDecoder('utf-8').decode(bytes);
  parser.write(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).close();
}

/** Übersetzungen einer Sprache: RefId → Attribut → Text */
type Translations = Map<string, Record<string, string>>;

export function translationCollector(keep: (refId: string) => boolean) {
  const tr: Translations = new Map();
  let inLang = false;
  let current: Record<string, string> | null = null;
  return {
    tr,
    open(name: string, a: Attrs) {
      if (name === 'Language') inLang = a.Identifier === LANG;
      else if (inLang && name === 'TranslationElement') {
        current = keep(a.RefId ?? '') ? {} : null;
        if (current) tr.set(a.RefId!, current);
      } else if (inLang && current && name === 'Translation' && a.AttributeName) {
        current[a.AttributeName] = a.Text ?? '';
      }
    },
    close(name: string) {
      if (name === 'Language') inLang = false;
      if (name === 'TranslationElement') current = null;
    },
  };
}

// ---------- Applikation ----------

export interface DynNode {
  type: 'root' | 'choose' | 'when' | 'module' | 'ref' | 'channel' | 'assign';
  attrs: Attrs;
  args?: Record<string, string>;
  /** Argumente, deren Wert ein Allocator fortlaufend vergibt (erste Instanz = Startwert) */
  allocated?: Set<string>;
  children: DynNode[];
}

export interface ModuleDefData {
  name: string;
  argNames: Map<string, string>;
  /** Argument-Id → Größe des Blocks, den jede Instanz belegt (Attribut Allocates) */
  allocates: Map<string, number>;
  dynamic: DynNode;
}

export interface AppData {
  id: string;
  name: string;
  version: string;
  params: Map<string, string | undefined>;
  paramRefs: Map<string, { ref: string; value: string | undefined }>;
  comObjects: Map<string, Attrs>;
  comObjectRefs: Map<string, Attrs>;
  moduleDefs: Map<string, ModuleDefData>;
  dynamic: DynNode;
  tr: Translations;
}

const DYN_TYPES: Record<string, DynNode['type']> = {
  choose: 'choose',
  when: 'when',
  Module: 'module',
  ComObjectRefRef: 'ref',
  Channel: 'channel',
  Assign: 'assign',
};

export function readApplication(bytes: Uint8Array): AppData {
  const app: AppData = {
    id: '',
    name: '',
    version: '',
    params: new Map(),
    paramRefs: new Map(),
    comObjects: new Map(),
    comObjectRefs: new Map(),
    moduleDefs: new Map(),
    dynamic: { type: 'root', attrs: {}, children: [] },
    tr: new Map(),
  };
  const translations = translationCollector((id) => /_(O|CH)-/.test(id));
  app.tr = translations.tr;
  const allocators = new Map<string, string>();
  let moduleDef: ModuleDefData | null = null;
  /** Stapel der Dynamic-Knoten; null-Einträge = übersprungene Elemente */
  const dyn: (DynNode | null)[] = [];
  let inDynamic = 0;
  let currentModule: DynNode | null = null;

  sax(
    bytes,
    (name, a) => {
      translations.open(name, a);
      if (inDynamic) {
        const type = DYN_TYPES[name];
        if (currentModule && (name === 'NumericArg' || name === 'TextArg')) {
          // Allocator (fortlaufende Vergabe, z. B. Gira S1): erste Instanz = Startwert
          currentModule.args![a.RefId ?? ''] =
            a.Value ?? (a.AllocatorRefId ? allocators.get(a.AllocatorRefId) : undefined) ?? '';
          if (a.Value === undefined && a.AllocatorRefId)
            currentModule.allocated!.add(a.RefId ?? '');
          dyn.push(null);
          return;
        }
        if (!type) {
          dyn.push(null);
          return;
        }
        const node: DynNode = { type, attrs: a, children: [] };
        if (type === 'module') {
          node.args = {};
          node.allocated = new Set();
          currentModule = node;
        }
        const parent = [...dyn].reverse().find((n) => n) ?? null;
        parent?.children.push(node);
        dyn.push(node);
        return;
      }
      switch (name) {
        case 'ApplicationProgram':
          app.id = a.Id ?? '';
          app.name = a.Name ?? '';
          app.version = a.ApplicationVersion ?? '';
          break;
        case 'Parameter':
          if (a.Id) app.params.set(a.Id, a.Value);
          break;
        case 'ParameterRef':
          if (a.Id) app.paramRefs.set(a.Id, { ref: a.RefId ?? '', value: a.Value });
          break;
        case 'ComObject':
          if (a.Id) app.comObjects.set(a.Id, a);
          break;
        case 'ComObjectRef':
          if (a.Id) app.comObjectRefs.set(a.Id, a);
          break;
        case 'Allocator':
          if (a.Id && a.Start !== undefined) allocators.set(a.Id, a.Start);
          break;
        case 'ModuleDef':
          moduleDef = {
            name: a.Name ?? '',
            argNames: new Map(),
            allocates: new Map(),
            dynamic: { type: 'root', attrs: {}, children: [] },
          };
          app.moduleDefs.set(a.Id ?? '', moduleDef);
          break;
        case 'Argument':
          if (moduleDef && a.Id) {
            moduleDef.argNames.set(a.Id, a.Name ?? '');
            const n = Number(a.Allocates);
            if (Number.isInteger(n) && n > 0) moduleDef.allocates.set(a.Id, n);
          }
          break;
        case 'Dynamic':
          inDynamic = 1;
          dyn.length = 0;
          dyn.push(moduleDef ? moduleDef.dynamic : app.dynamic);
          break;
      }
    },
    (name) => {
      translations.close(name);
      if (inDynamic) {
        if (name === 'Dynamic' && dyn.length === 1) {
          inDynamic = 0;
          dyn.length = 0;
          return;
        }
        const node = dyn.pop();
        if (node && node === currentModule) currentModule = null;
        return;
      }
      if (name === 'ModuleDef') moduleDef = null;
    },
  );
  return app;
}

function testValue(value: string, test: string): boolean {
  for (const tok of test.split(/\s+/).filter(Boolean)) {
    const m = /^(<=|>=|!=|<|>)?(.*)$/.exec(tok)!;
    const op = m[1];
    const x = m[2]!;
    const a = Number(value);
    const b = Number(x);
    const numeric = value.trim() !== '' && x.trim() !== '' && !isNaN(a) && !isNaN(b);
    const cmp = numeric ? a - b : value === x ? 0 : value < x ? -1 : 1;
    if (!op && cmp === 0) return true;
    if (op === '<' && cmp < 0) return true;
    if (op === '>' && cmp > 0) return true;
    if (op === '<=' && cmp <= 0) return true;
    if (op === '>=' && cmp >= 0) return true;
    if (op === '!=' && cmp !== 0) return true;
  }
  return false;
}

interface Ctx {
  module: DynNode | null;
  argNames: Map<string, string>;
  /** Kanal-Element (bzw. Modul), zu dem die Objekte gehören */
  group: string | null;
  label: string;
}

interface Hit {
  refId: string;
  ctx: Ctx;
  visible: boolean;
}

const flagOn = (v: string | undefined) => v === 'Enabled';

/** Platzhalter wie {{Nr}} bzw. {{0:Standard}} in Texten der Applikation ersetzen */
export function substText(
  s: string | undefined,
  args: Record<string, string> | null,
  argNames: Map<string, string>,
): string {
  if (!s) return '';
  let out = s;
  if (args) {
    for (const [id, v] of Object.entries(args)) {
      out = out.split(`{{${argNames.get(id) ?? '\0'}}}`).join(v);
    }
  }
  return (
    out
      .replace(/\s*\(\{\{\d+:[^}]*\}\}\)/g, '')
      // Platzhalter ohne echten Standardtext (z. B. "{{0:...}}") entfallen
      .replace(/\{\{\d+:\s*(?:\.{2,}|…)\s*\}\}/g, '')
      .replace(/\{\{\d+:([^}]*)\}\}/g, '$1')
      .replace(/\{\{[^}]*\}\}/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/**
 * Kommunikationsobjekt zu einer ComObjectRef-Id (volle Id mit Applikation).
 * args: Modul-Argumente (volle Argument-Id → Wert), daraus z. B. die Basisnummer.
 */
export function comObject(
  app: AppData,
  refId: string,
  args: Record<string, string> | null,
  argNames: Map<string, string>,
  visible: boolean,
  /** Argument-Id → Schrittweite weiterer Modulinstanzen (Allocator) */
  steps?: Map<string, number>,
): ProfileObject | null {
  const ref = app.comObjectRefs.get(refId);
  const co = ref ? app.comObjects.get(ref.RefId ?? '') : undefined;
  if (!ref || !co) return null;
  let number = Number(co.Number);
  if (co.BaseNumber && args) number += Number(args[co.BaseNumber] ?? 0);
  if (!Number.isInteger(number) || number < 0 || number > 65535) return null;
  const step = co.BaseNumber ? steps?.get(co.BaseNumber) : undefined;
  const t = app.tr.get(refId) ?? {};
  const t2 = app.tr.get(co.Id ?? '') ?? {};
  const attr = (k: string) => ref[k] ?? co[k];
  const write = flagOn(attr('WriteFlag'));
  const transmit = flagOn(attr('TransmitFlag'));
  let text = substText(t.Text || ref.Text || t2.Text || co.Text, args, argNames).replace(
    /[\s:]+$/,
    '',
  );
  // Weitere Instanzen tragen eine andere Nummer im Präfix (z. B. "[S1.1]"): Präfix weglassen
  if (step) text = text.replace(/^\[[^\]]*\]\s*(?:[-–:]\s*)?/, '') || text;
  return {
    number,
    ...(step ? { step } : {}),
    text: text.slice(0, 200),
    func: substText(
      t.FunctionText || ref.FunctionText || t2.FunctionText || co.FunctionText,
      args,
      argNames,
    ).slice(0, 200),
    dpt: (attr('DatapointType') ?? '').split(/\s+/)[0]!.slice(0, 40),
    size: (attr('ObjectSize') ?? '').slice(0, 20),
    dir: write && !transmit ? 'in' : transmit && !write ? 'out' : 'both',
    visible,
  };
}

/** Ergebnis der Auswertung einer Applikation */
interface AppProfile {
  channels: ProfileChannel[];
  /** Für Systemgeräte (z. B. Gira S1): alle Funktionsblöcke inkl. gerätebezogener Objekte und
   *  Module, deren Objekte erst nach Parametrierung sichtbar werden; ohne Vorlagen-Module,
   *  deren Objektnummern erst bei der Konfiguration vergeben werden */
  system: ProfileChannel[];
  /** Objektnummer → ComObjectRef-Id ohne Applikations-Präfix (z. B. "O-23_R-45"),
   *  nur sichtbare Objekte außerhalb von Modulen */
  refs: Map<number, string>;
  /** Objektnummern, die in Modulen liegen (nicht ohne Modulinstanz verknüpfbar) */
  moduleNumbers: Set<number>;
}

function profileChannels(app: AppData): AppProfile {
  const values = new Map<string, string | undefined>();
  const paramValue = (refId: string): string | undefined => {
    if (values.has(refId)) return values.get(refId);
    const r = app.paramRefs.get(refId);
    if (!r) return undefined;
    return r.value ?? app.params.get(r.ref);
  };
  const subst = (s: string | undefined, ctx: Ctx) =>
    substText(s, ctx.module?.args ?? null, ctx.argNames);
  const channelText = (n: DynNode, ctx: Ctx) =>
    subst(app.tr.get(n.attrs.Id ?? '')?.Text ?? n.attrs.Text ?? n.attrs.Name, ctx);

  const hits: Hit[] = [];
  /** Zu jeder Gruppe (Modul/Kanal) alle Objekte, auch die nicht sichtbaren */
  const groupAll = new Map<string, { ctx: Ctx; root: DynNode }>();
  let depth = 0;

  const walk = (node: DynNode, ctx: Ctx) => {
    if (++depth > 200) throw new KnxprodError('knxprod_invalid');
    for (const c of node.children) {
      switch (c.type) {
        case 'choose': {
          const v = paramValue(c.attrs.ParamRefId ?? '');
          const whens = c.children.filter((w) => w.type === 'when');
          let hit = false;
          for (const w of whens) {
            if (w.attrs.test !== undefined && v !== undefined && testValue(v, w.attrs.test)) {
              hit = true;
              walk(w, ctx);
            }
          }
          if (!hit) for (const w of whens) if (w.attrs.default === 'true') walk(w, ctx);
          break;
        }
        case 'assign': {
          const target = c.attrs.TargetParamRefRef;
          if (target) {
            values.set(
              target,
              c.attrs.SourceParamRefRef ? paramValue(c.attrs.SourceParamRefRef) : c.attrs.Value,
            );
          }
          break;
        }
        case 'ref':
          hits.push({ refId: c.attrs.RefId ?? '', ctx, visible: true });
          break;
        case 'module': {
          const def = app.moduleDefs.get(c.attrs.RefId ?? '');
          if (!def) break;
          const mctx: Ctx = {
            module: c,
            argNames: def.argNames,
            group: c.attrs.Id ?? null,
            label: '',
          };
          const ch = findChannel(def.dynamic);
          if (ch) mctx.label = channelText(ch, mctx);
          groupAll.set(mctx.group!, { ctx: mctx, root: def.dynamic });
          walk(def.dynamic, mctx);
          break;
        }
        case 'channel': {
          if (ctx.module) {
            walk(c, ctx);
          } else {
            const cctx: Ctx = { ...ctx, group: c.attrs.Id ?? null, label: channelText(c, ctx) };
            groupAll.set(cctx.group!, { ctx: cctx, root: c });
            walk(c, cctx);
          }
          break;
        }
        default:
          walk(c, ctx);
      }
    }
    depth--;
  };
  walk(app.dynamic, { module: null, argNames: new Map(), group: null, label: '' });

  const stepCache = new Map<DynNode, Map<string, number>>();
  /** Schrittweiten der per Allocator vergebenen Argumente eines Moduls */
  const moduleSteps = (m: DynNode | null) => {
    if (!m?.allocated?.size) return undefined;
    let out = stepCache.get(m);
    if (!out) {
      out = new Map();
      const def = app.moduleDefs.get(m.attrs.RefId ?? '');
      for (const id of m.allocated) {
        const n = def?.allocates.get(id);
        if (n) out.set(id, n);
      }
      stepCache.set(m, out);
    }
    return out;
  };
  const toObject = (refId: string, ctx: Ctx, visible: boolean) =>
    comObject(app, refId, ctx.module?.args ?? null, ctx.argNames, visible, moduleSteps(ctx.module));
  /** Modul ohne feste Argumentwerte (Nummern per Allocator erst bei der Konfiguration) */
  const isTemplate = (ctx: Ctx) =>
    !!ctx.module && [...ctx.argNames.keys()].some((id) => !(ctx.module!.args ?? {})[id]);
  /** Bezeichnung eines Moduls aus dem ModuleDef-Namen */
  const moduleLabel = (ctx: Ctx) => {
    const name = app.moduleDefs.get(ctx.module?.attrs.RefId ?? '')?.name ?? '';
    return MODULE_LABELS[name] ?? name.replace(/([a-z])([A-Z])/g, '$1 $2');
  };

  // Sichtbare Objekte nach Gruppen
  const groups = new Map<string, { ctx: Ctx; objects: Map<number, ProfileObject> }>();
  for (const h of hits) {
    if (!h.ctx.group) continue; // gerätebezogene Objekte (z. B. Zentralfunktionen)
    const o = toObject(h.refId, h.ctx, true);
    if (!o) continue;
    const g = groups.get(h.ctx.group) ?? { ctx: h.ctx, objects: new Map() };
    g.objects.set(o.number, o);
    groups.set(h.ctx.group, g);
  }
  // Applikationen ohne Kanal-Elemente (z. B. MDT): Kanäle aus dem Objektnamen ("Kanal A: …")
  if (!groups.size) {
    const root: Ctx = { module: null, argNames: new Map(), group: null, label: '' };
    const allRefs: string[] = [];
    const collectAll = (n: DynNode) => {
      for (const c of n.children) {
        if (c.type === 'ref') allRefs.push(c.attrs.RefId ?? '');
        else collectAll(c);
      }
    };
    collectAll(app.dynamic);
    const visibleRefs = new Set(hits.map((h) => h.refId));
    const byLabel = new Map<string, { ctx: Ctx; objects: Map<number, ProfileObject> }>();
    const seen = new Set<string>();
    // Erst die sichtbaren, dann die übrigen Objekte
    for (const pass of [true, false]) {
      for (const refId of allRefs) {
        if (visibleRefs.has(refId) !== pass) continue;
        const o = toObject(refId, root, pass);
        const label = o ? channelPrefix(o.text) : '';
        if (!o || !label) continue;
        const k = `${label}|${o.text}|${o.func}|${o.dpt}`.toLowerCase();
        if (seen.has(k)) continue;
        const g = byLabel.get(label) ?? {
          ctx: { ...root, group: label, label },
          objects: new Map(),
        };
        if (g.objects.has(o.number)) continue;
        seen.add(k);
        g.objects.set(o.number, o);
        byLabel.set(label, g);
      }
    }
    for (const [label, g] of byLabel)
      if ([...g.objects.values()].some((o) => o.visible)) groups.set(label, g);
  }
  // Nicht sichtbare Objekte derselben Gruppe ergänzen
  for (const [id, g] of groups) {
    const all = groupAll.get(id);
    if (!all) continue;
    const refs: string[] = [];
    const collect = (n: DynNode) => {
      for (const c of n.children) {
        if (c.type === 'ref') refs.push(c.attrs.RefId ?? '');
        else if (c.type !== 'module') collect(c);
      }
    };
    collect(all.root);
    // Varianten (z. B. Kanalpaare) liefern dieselben Funktionen unter anderen Nummern:
    // je Funktion nur das Objekt behalten, das am nächsten am Kanal liegt
    const key = (o: ProfileObject) =>
      `${o.text}|${o.func}|${o.dpt}`.toLowerCase().replace(/\s+/g, '');
    const anchor = Math.min(...g.objects.keys());
    const seen = new Set([...g.objects.values()].map(key));
    // Kanalname als Filter nur, wenn die sichtbaren Objekte ihn als Präfix tragen (z. B. "A1 - …")
    const labelRe = g.ctx.label
      ? new RegExp(`^${g.ctx.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9A-Za-z])`)
      : null;
    const useLabel = !!labelRe && [...g.objects.values()].some((o) => labelRe.test(o.text));
    const ownLabel = (t: string) => !useLabel || !t || labelRe!.test(t);
    const hidden = refs
      .map((refId) => toObject(refId, g.ctx, false))
      .filter((o): o is ProfileObject => !!o && !g.objects.has(o.number) && ownLabel(o.text))
      .sort((a, b) => Math.abs(a.number - anchor) - Math.abs(b.number - anchor));
    for (const o of hidden) {
      if (seen.has(key(o)) || g.objects.has(o.number)) continue;
      seen.add(key(o));
      g.objects.set(o.number, o);
    }
  }
  // Nummern, die mehrere Kanäle beanspruchen: sichtbar gewinnt, sonst der nächstgelegene Kanal
  const anchors = new Map([...groups].map(([id, g]) => [id, Math.min(...g.objects.keys())]));
  const owner = new Map<number, string>();
  for (const [id, g] of groups) {
    for (const o of g.objects.values()) {
      const prev = owner.get(o.number);
      if (prev === undefined) {
        owner.set(o.number, id);
        continue;
      }
      const po = groups.get(prev)!.objects.get(o.number)!;
      const better =
        o.visible !== po.visible
          ? o.visible
          : Math.abs(o.number - anchors.get(id)!) < Math.abs(o.number - anchors.get(prev)!);
      if (better) owner.set(o.number, id);
    }
  }
  for (const [id, g] of groups) {
    for (const n of [...g.objects.keys()]) if (owner.get(n) !== id) g.objects.delete(n);
  }
  const list = [...groups.values()].map((g) => {
    const objects = [...g.objects.values()].sort((a, b) => a.number - b.number).slice(0, 300);
    const label =
      g.ctx.label || (objects.find((o) => o.visible)?.text.split(/\s[-:]\s/)[0] ?? '').trim();
    return {
      module: Boolean(g.ctx.module),
      template: isTemplate(g.ctx),
      label: label.slice(0, 60),
      objects,
    };
  });
  // Modul-Kanäle zuerst, jeweils nach Objektnummer
  list.sort(
    (a, b) =>
      Number(b.module) - Number(a.module) ||
      (a.objects[0]?.number ?? 0) - (b.objects[0]?.number ?? 0),
  );
  const refs = new Map<number, string>();
  const moduleNumbers = new Set<number>();
  const prefix = `${app.id}_`;
  for (const h of hits) {
    const o = toObject(h.refId, h.ctx, true);
    if (!o) continue;
    if (h.ctx.module) moduleNumbers.add(o.number);
    else if (!refs.has(o.number) && h.refId.startsWith(prefix))
      refs.set(o.number, h.refId.slice(prefix.length));
  }
  // Funktionsblöcke außerhalb der Gerätekanäle (nur für Systemgeräte verwendet)
  const extra: ProfileChannel[] = [];
  const used = new Set(
    list.filter((c) => !c.template).flatMap((c) => c.objects.map((o) => o.number)),
  );
  {
    const root: Ctx = { module: null, argNames: new Map(), group: null, label: '' };
    const deviceRefs: string[] = [];
    const collectDevice = (n: DynNode) => {
      for (const c of n.children) {
        if (c.type === 'ref') deviceRefs.push(c.attrs.RefId ?? '');
        else if (c.type !== 'module' && c.type !== 'channel') collectDevice(c);
      }
    };
    collectDevice(app.dynamic);
    const visibleDevice = new Set(hits.filter((h) => !h.ctx.group).map((h) => h.refId));
    const objects = new Map<number, ProfileObject>();
    for (const pass of [true, false]) {
      for (const refId of deviceRefs) {
        if (visibleDevice.has(refId) !== pass) continue;
        const o = toObject(refId, root, pass);
        if (o && !used.has(o.number) && !objects.has(o.number)) objects.set(o.number, o);
      }
    }
    if (objects.size) {
      extra.push({
        label: 'Allgemein',
        objects: [...objects.values()].sort((a, b) => a.number - b.number).slice(0, 300),
      });
      for (const n of objects.keys()) used.add(n);
    }
  }
  for (const [id, all] of groupAll) {
    if (groups.has(id) || isTemplate(all.ctx)) continue;
    const refs: string[] = [];
    const collect = (n: DynNode) => {
      for (const c of n.children) {
        if (c.type === 'ref') refs.push(c.attrs.RefId ?? '');
        else if (c.type !== 'module') collect(c);
      }
    };
    collect(all.root);
    const objects = new Map<number, ProfileObject>();
    for (const refId of refs) {
      const o = toObject(refId, all.ctx, false);
      if (o && !used.has(o.number) && !objects.has(o.number)) objects.set(o.number, o);
    }
    if (!objects.size) continue;
    const sorted = [...objects.values()].sort((a, b) => a.number - b.number).slice(0, 300);
    for (const o of sorted) used.add(o.number);
    const label =
      cleanLabel(all.ctx.label) ||
      (all.ctx.module ? moduleLabel(all.ctx) : '') ||
      cleanLabel(sorted[0]!.text.split(/\s[-:]\s/)[0] ?? '');
    extra.push({ label: label.slice(0, 60), objects: sorted });
  }
  return {
    channels: list.slice(0, 64).map(({ label, objects }) => ({ label, objects })),
    // Funktionsblöcke nach Objektnummer ("Allgemein" mit den Geräteobjekten meist zuerst)
    system: [
      ...list.filter((c) => !c.template).map(({ label, objects }) => ({ label, objects })),
      ...extra,
    ]
      .map((c) => ({
        label: c.label,
        objects: c.objects.map((o) => ({ ...o, text: cleanLabel(o.text) || o.text })),
      }))
      .sort((x, y) => (x.objects[0]?.number ?? 0) - (y.objects[0]?.number ?? 0))
      .slice(0, 64),
    refs,
    moduleNumbers,
  };
}

/** Deutsche Namen bekannter Funktionsmodule (Name des ModuleDef in der Produktdatei) */
const MODULE_LABELS: Record<string, string> = {
  TimeServer: 'Zeitserver',
  DataLogger: 'Datenlogger',
  Notification: 'Benachrichtigung',
  Charts: 'Aufzeichnung',
  Logic: 'Logik',
};

/** Kanalnamen säubern: leere Platzhalter und reine Klammern entfernen, "(Aufzeichnung )" → "Aufzeichnung" */
export function cleanLabel(label: string): string {
  return label
    .replace(/\{\{[^}]*\}\}/g, '')
    .replace(/^\s*\(\s*(.*?)\s*\)\s*$/, '$1')
    .replace(/\s+/g, ' ')
    .replace(/[\s:–-]+$/, '')
    .trim();
}

/** Kanalname am Anfang eines Objektnamens, z. B. "Kanal A: Fahren" → "Kanal A" */
const CHANNEL_PREFIX =
  /^\s*((?:kanal|channel|ausgang|output|eingang|input|gruppe|group|kreis|circuit)\s*[A-Z]?\d{0,3}[A-Z]?)\s*(?:[:\-–]|$)/i;
export function channelPrefix(text: string): string {
  const m = CHANNEL_PREFIX.exec(text);
  return m && /[A-Z0-9]$/i.test(m[1]!.trim()) ? m[1]!.trim() : '';
}

/**
 * Wählt die Gerätekanäle aus den gefundenen Kanälen: Liefert die Applikation mehr Kanäle
 * als das Gerät hat (z. B. zusätzlich „Manuelle Bedienung“), zählen die gleichartigen.
 */
export function pickChannels(channels: ProfileChannel[], count: number): ProfileChannel[] {
  const clean = channels.map((c) => ({ ...c, label: cleanLabel(c.label) }));
  if (clean.length <= count) return clean;
  const stem = (l: string) =>
    l
      .replace(/\s*[A-Z]?\d{0,3}[A-Z]?$/i, '')
      .trim()
      .toLowerCase();
  const freq = new Map<string, number>();
  for (const c of clean) freq.set(stem(c.label), (freq.get(stem(c.label)) ?? 0) + 1);
  const [best, n] = [...freq].sort((a, b) => b[1] - a[1])[0]!;
  if (n < 2) return clean.slice(0, count);
  const main = clean.filter((c) => stem(c.label) === best);
  const rest = clean.filter((c) => stem(c.label) !== best);
  return [...main, ...rest].slice(0, count);
}

export function findChannel(n: DynNode): DynNode | null {
  for (const c of n.children) {
    if (c.type === 'channel') return c;
    if (c.type !== 'module') {
      const f = findChannel(c);
      if (f) return f;
    }
  }
  return null;
}

// ---------- Produkte ----------

const BRANDS = [
  'ABB',
  'Gira',
  'Jung',
  'MDT',
  'Siemens',
  'Theben',
  'Hager',
  'Schneider',
  'Merten',
  'Berker',
  'Busch-Jaeger',
  'Elsner',
  'Zennio',
  'Weinzierl',
  'Lingg',
  'Steinel',
  'Basalte',
  'Ekinex',
  'Enertex',
  'Arcus',
  'Eelectron',
];

export function brandName(name: string): string {
  const lower = name.toLowerCase();
  return BRANDS.find((b) => lower.includes(b.toLowerCase())) ?? name.trim();
}

export function guessType(text: string): DeviceType {
  const t = text.toLowerCase();
  // Systemgeräte vor DALI/Schalten: "IP-Router", "Spannungsversorgung", "X1", "S1"
  if (
    /\b(x1|s1|homeserver|facilityserver)\b|ip.?router|ip.?schnittstelle|ip.?interface|usb.?schnittstelle|usb.?interface|spannungsversorgung|power supply|linienkoppler|bereichskoppler|line coupler|logikmodul|logic module|visualisierung/.test(
      t,
    )
  )
    return 'system';
  // Sensoren vor den Aktortypen: Tastsensor-Applikationen nennen auch "Dimmen" oder "Jalousie"
  if (
    !/aktor|actuator|eingang|input|schnittstelle|interface|gateway/.test(t) &&
    /tastsensor|taster|push.?button|präsenz|presence|bewegungsmelder|motion|wetterstation|weather|raumtemperaturregler|room temperature controller|thermostat|sensor/.test(
      t,
    )
  )
    return 'sensor';
  if (/\bdali\b/.test(t)) return 'dali';
  if (/dimm/.test(t)) return 'dimmer';
  if (/jalousie|rollladen|rolladen|blind|shutter|beschattung/.test(t)) return 'blind';
  if (/heiz|heating|stellantrieb|valve|ventil/.test(t)) return 'heating';
  if (/binäreingang|binary input|tasterschnittstelle|push.?button interface|eingang/.test(t))
    return 'input';
  if (/schalt|switch|binary output|relais/.test(t)) return 'switch';
  return 'other';
}

function channelsFromName(name: string): number | null {
  const m = /(\d+)\s*-?\s*(?:fach|fold|gang|kanal|kanälig|channel)/i.exec(name);
  return m ? Number(m[1]) : null;
}

export interface HwProduct {
  id: string;
  text: string;
  orderNumber: string;
  widthMm: number | null;
  hardwareName: string;
  /** Stromaufnahme vom Bus in mA (Hardware/@BusCurrent) */
  busMa: number | null;
}

/** BusCurrent der Hardware (mA, Dezimalpunkt); fehlend, 0 oder unsinnig → null */
export function busCurrent(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v.replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n <= 1000 ? Math.round(n * 10) / 10 : null;
}

/** Produkt/Applikation-Kombination aus dem Katalog einer Produktdatei */
export interface KnxprodItem {
  productId: string;
  h2pId: string;
  appIds: string[];
  name: string;
  section: string;
  product: HwProduct;
}

export interface KnxprodApp extends AppProfile {
  id: string;
  label: string;
}

/** Inhalt einer Produktdatei: Katalog und (bei Bedarf gelesene) Applikationen */
export interface KnxprodIndex {
  /** ZIP-Daten der Produktdatei */
  data: Uint8Array;
  manufacturerId: string;
  manufacturer: string;
  /** XML-Namensraum (Schema-Version), z. B. "http://knx.org/xml/project/20" */
  namespace: string;
  items: KnxprodItem[];
  /** Applikation lesen (null = nicht lesbar) */
  app(appId: string): KnxprodApp | null;
  /** Applikation mit den meisten Objekten (manche Geräte verweisen auf mehrere) */
  bestApp(appIds: string[]): KnxprodApp | null;
  /** Applikationen, die nicht gelesen werden konnten */
  failed: string[];
}

export function indexKnxprod(input: Uint8Array): KnxprodIndex {
  const data = openKnxprod(input);
  const meta = unzip(
    data,
    (n) => n === 'knx_master.xml' || /^M-[0-9A-F]{4}\/(Catalog|Hardware)\.xml$/i.test(n),
  );

  // Hersteller
  const manufacturers = new Map<string, string>();
  let namespace = '';
  if (meta['knx_master.xml']) {
    let inManufacturers = false;
    sax(
      meta['knx_master.xml'],
      (name, a) => {
        if (name === 'KNX' && !namespace) namespace = a.xmlns ?? '';
        if (name === 'Manufacturers') inManufacturers = true;
        else if (inManufacturers && name === 'Manufacturer' && a.Id)
          manufacturers.set(a.Id, a.Name ?? '');
      },
      (name) => {
        if (name === 'Manufacturers') inManufacturers = false;
      },
    );
  }

  const hwFile = Object.keys(meta).find((n) => /\/Hardware\.xml$/i.test(n));
  const catFile = Object.keys(meta).find((n) => /\/Catalog\.xml$/i.test(n));
  if (!hwFile || !catFile) throw new KnxprodError('knxprod_invalid');
  const manufacturerId = hwFile.split('/')[0]!;
  const manufacturer = brandName(manufacturers.get(manufacturerId) ?? manufacturerId);

  // Hardware: Produkte und zugehörige Applikationen
  const products = new Map<string, HwProduct>();
  const h2pApp = new Map<string, string[]>();
  {
    const tr = translationCollector((id) => id.includes('_P-'));
    let hwName = '';
    let hwBusMa: number | null = null;
    let h2p = '';
    sax(
      meta[hwFile]!,
      (name, a) => {
        tr.open(name, a);
        if (name === 'KNX' && !namespace) namespace = a.xmlns ?? '';
        if (name === 'Hardware' && a.Id) {
          hwName = a.Name ?? '';
          hwBusMa = busCurrent(a.BusCurrent);
        } else if (name === 'Product' && a.Id) {
          const w = Number(a.WidthInMillimeter);
          products.set(a.Id, {
            id: a.Id,
            text: a.Text ?? '',
            orderNumber: a.OrderNumber ?? '',
            widthMm: Number.isFinite(w) && w > 0 ? w : null,
            hardwareName: hwName,
            busMa: hwBusMa,
          });
        } else if (name === 'Hardware2Program' && a.Id) h2p = a.Id;
        else if (name === 'ApplicationProgramRef' && h2p && a.RefId)
          h2pApp.set(h2p, [...(h2pApp.get(h2p) ?? []), a.RefId]);
      },
      (name) => tr.close(name),
    );
    for (const p of products.values()) p.text = tr.tr.get(p.id)?.Text || p.text;
  }

  // Katalog: welche Produkt/Applikation-Kombinationen es gibt
  const items: KnxprodItem[] = [];
  const seen = new Set<string>();
  {
    const tr = translationCollector((id) => id.includes('_CI-') || id.includes('_CS-'));
    const sections: { id: string; name: string }[] = [];
    sax(
      meta[catFile]!,
      (name, a) => {
        tr.open(name, a);
        if (name === 'CatalogSection') sections.push({ id: a.Id ?? '', name: a.Name ?? '' });
        else if (name === 'CatalogItem' && a.ProductRefId && a.Hardware2ProgramRefId) {
          const product = products.get(a.ProductRefId);
          const appIds = h2pApp.get(a.Hardware2ProgramRefId);
          if (!product || !appIds?.length) return;
          // Dasselbe Produkt steht oft in mehreren Katalog-Rubriken (z. B. Gira S1): nur einmal
          const key = `${a.Hardware2ProgramRefId}|${a.ProductRefId}`;
          if (seen.has(key)) return;
          seen.add(key);
          items.push({
            productId: a.ProductRefId,
            h2pId: a.Hardware2ProgramRefId,
            appIds,
            name: a.Id ?? '',
            section: sections.map((s) => s.id).join('|'),
            product,
          });
        }
      },
      (name) => {
        tr.close(name);
        if (name === 'CatalogSection') sections.pop();
      },
    );
    // Namen/Abschnitte übersetzen (Ids wurden zwischengespeichert)
    for (const it of items) {
      it.section = it.section
        .split('|')
        .map((id) => tr.tr.get(id)?.Name ?? '')
        .join(' ');
      it.name = tr.tr.get(it.name)?.Name ?? '';
    }
  }

  // Applikationen einzeln lesen (große Dateien, nacheinander)
  const failed: string[] = [];
  const appCache = new Map<string, KnxprodApp | null>();
  const app = (appId: string) => {
    if (appCache.has(appId)) return appCache.get(appId)!;
    const file = `${manufacturerId}/${appId}.xml`;
    let res: KnxprodApp | null = null;
    try {
      const bytes = unzip(data, (n) => n === file)[file];
      if (bytes) {
        const a = readApplication(bytes);
        const v = Number(a.version);
        const version = Number.isFinite(v) ? ` v${Math.floor(v / 16)}.${v % 16}` : '';
        res = { id: appId, label: `${a.name}${version}`.trim(), ...profileChannels(a) };
      }
    } catch (e) {
      if (e instanceof KnxprodError && e.code === 'knxprod_too_large') throw e;
      res = null;
    }
    if (!res) failed.push(appId);
    appCache.set(appId, res);
    return res;
  };
  // Manche Hersteller (z. B. ABB) verweisen je Gerät auf mehrere Applikationen, von denen
  // nur eine Kommunikationsobjekte enthält (die andere ist z. B. reine Firmware)
  const objectCount = (r: KnxprodApp | null) =>
    r ? r.channels.reduce((n, c) => n + c.objects.length, 0) : -1;
  const bestApp = (ids: string[]) =>
    ids
      .map(app)
      .reduce<KnxprodApp | null>((b, r) => (objectCount(r) > objectCount(b) ? r : b), null);

  return { data, manufacturerId, manufacturer, namespace, items, app, bestApp, failed };
}

export function parseKnxprod(input: Uint8Array): KnxprodResult {
  const idx = indexKnxprod(input);
  const { manufacturer } = idx;
  const out: KnxprodProduct[] = [];
  for (const it of idx.items) {
    const p = it.product;
    const app = idx.bestApp(it.appIds);
    const name = (p.text || it.name || p.hardwareName).trim();
    const fromName = channelsFromName(p.hardwareName) ?? channelsFromName(name);
    const channels = app?.channels ?? [];
    const type = guessType(`${it.section} ${p.hardwareName} ${name} ${app?.label ?? ''}`);
    const count =
      type === 'system' ? 0 : Math.max(1, Math.min(64, fromName ?? channels.length ?? 1));
    out.push({
      key: `${it.h2pId}|${it.productId}`,
      manufacturer,
      name: name.slice(0, 120),
      orderNumber: p.orderNumber.slice(0, 60),
      widthMm: p.widthMm,
      // Breite auf ganze TE (18 mm); Hersteller geben z. B. 207 mm für 12 TE an
      te: p.widthMm ? Math.max(1, Math.round(p.widthMm / 18)) : null,
      busMa: p.busMa,
      type,
      channels: count,
      profile: {
        source: 'knxprod',
        manufacturer,
        product: (p.hardwareName || name).slice(0, 200),
        orderNumber: p.orderNumber.slice(0, 60),
        application: (app?.label ?? '').slice(0, 160),
        // Systemgeräte (z. B. Gira S1, X1): keine Gerätekanäle, aber alle Funktionsblöcke
        channels:
          type === 'system' ? pickChannels(app?.system ?? [], 64) : pickChannels(channels, count),
      },
    });
  }
  if (!out.length) throw new KnxprodError('knxprod_no_products');
  out.sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
  return { manufacturer, products: out, warnings: idx.failed };
}
