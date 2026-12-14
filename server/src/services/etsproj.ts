import { unzipSync, zipSync, type Zippable } from 'fflate';
import {
  ADDRESS_LIMITS,
  buildLinkList,
  generatePlan,
  mainGroupLabel,
  middleGroupLabel,
  type EtsDevice,
  type EtsProjectInfo,
  type KnxprojReport,
  type KnxprojWarning,
  type Plan,
  type PlannedAddress,
  type ProfileChannel,
  type ProfileObject,
} from '@ga-planer/shared';
import {
  brandName,
  channelPrefix,
  comObject,
  guessType,
  LANG,
  readApplication,
  substText,
  type AppData,
  type DynNode,
} from './knxprod.js';
import { zipName } from './knxproj.js';
import { child, parseTree, writeTree, xmlDoc, type XNode } from './xml-tree.js';

/**
 * Liest ein mit der ETS exportiertes Projekt (.knxproj): Geräte mit den Objekten, die dort mit
 * der aktuellen Parametrierung sichtbar sind (auch in Modulen), und die Gruppenadressen.
 * Außerdem können die Verknüpfungen aus der Planung in diese Datei zurückgeschrieben werden.
 */

export class EtsProjectError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const MAX_ENTRIES = 20000;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

interface DeviceData extends EtsDevice {
  /** Objektnummer → RefId der Objektinstanz (z. B. "MD-1_M-188_MI-1_O-2-0_R-1") */
  refs: Map<number, string>;
  node: XNode;
}

export interface EtsProjectData {
  files: Record<string, Uint8Array>;
  projectId: string;
  schema: number;
  projectName: string;
  zero: XNode;
  devices: DeviceData[];
  /** Adresse (Zahl) → GroupAddress-Element */
  groupAddresses: Map<number, XNode>;
}

const all = (n: XNode | undefined, name: string): XNode[] =>
  n ? n.children.filter((c) => c.name === name) : [];

function walkTree(n: XNode, fn: (n: XNode) => void) {
  fn(n);
  for (const c of n.children) walkTree(c, fn);
}

function walkDyn(n: DynNode, fn: (n: DynNode) => void) {
  fn(n);
  for (const c of n.children) walkDyn(c, fn);
}

export function readEtsProject(data: Uint8Array): EtsProjectData {
  let files: Record<string, Uint8Array>;
  let n = 0;
  try {
    files = unzipSync(data, {
      filter: (f) => {
        if (++n > MAX_ENTRIES) throw new EtsProjectError('ets_invalid');
        if (f.originalSize > MAX_ENTRY_BYTES) throw new EtsProjectError('ets_too_large');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof EtsProjectError) throw e;
    throw new EtsProjectError('ets_invalid');
  }
  const names = Object.keys(files);
  if (names.some((f) => /^P-[0-9A-F]{4}\.zip$/i.test(f)))
    throw new EtsProjectError('ets_password_protected');
  const zeroName = names.find((f) => /^P-[0-9A-F]{4}\/0\.xml$/i.test(f));
  if (!zeroName) throw new EtsProjectError('ets_invalid');
  const projectId = zeroName.split('/')[0]!;
  let zero: XNode;
  try {
    zero = parseTree(files[zeroName]!);
  } catch {
    throw new EtsProjectError('ets_invalid');
  }
  const knx = child(zero, 'KNX');
  const schema = Number((knx?.attrs.xmlns ?? '').split('/').pop());
  if (!Number.isFinite(schema) || schema < 20) throw new EtsProjectError('ets_schema_unsupported');

  let projectName = '';
  const pxml = files[`${projectId}/project.xml`];
  if (pxml) {
    const info = child(child(child(parseTree(pxml), 'KNX'), 'Project'), 'ProjectInformation');
    projectName = info?.attrs.Name ?? '';
  }

  // Herstellernamen aus den Stammdaten
  const manufacturers = new Map<string, string>();
  const master = files['knx_master.xml'];
  if (master) {
    const text = new TextDecoder().decode(master);
    for (const m of text.matchAll(/<Manufacturer\b[^>]*>/g)) {
      const id = /\sId="([^"]+)"/.exec(m[0])?.[1];
      const name = /\sName="([^"]*)"/.exec(m[0])?.[1];
      if (id) manufacturers.set(id, name ?? id);
    }
  }

  // Produkte und Applikationen je Hersteller (nur bei Bedarf gelesen)
  interface Product {
    text: string;
    orderNumber: string;
    widthMm: number | null;
    hardwareName: string;
  }
  const products = new Map<string, Product>();
  const h2pApps = new Map<string, string[]>();
  const readHardware = (mid: string) => {
    const bytes = files[`${mid}/Hardware.xml`];
    if (!bytes) return;
    const man = child(child(child(parseTree(bytes), 'KNX'), 'ManufacturerData'), 'Manufacturer');
    const tr = new Map<string, string>();
    for (const lang of child(man, 'Languages')?.children ?? []) {
      if (lang.attrs.Identifier !== LANG) continue;
      walkTree(lang, (t) => {
        if (t.name !== 'TranslationElement') return;
        const txt = t.children.find((c) => c.attrs.AttributeName === 'Text')?.attrs.Text;
        if (txt) tr.set(t.attrs.RefId ?? '', txt);
      });
    }
    for (const hw of child(man, 'Hardware')?.children ?? []) {
      for (const p of all(child(hw, 'Products'), 'Product')) {
        const w = Number(p.attrs.WidthInMillimeter);
        products.set(p.attrs.Id ?? '', {
          text: tr.get(p.attrs.Id ?? '') ?? p.attrs.Text ?? '',
          orderNumber: p.attrs.OrderNumber ?? '',
          widthMm: Number.isFinite(w) && w > 0 ? w : null,
          hardwareName: hw.attrs.Name ?? '',
        });
      }
      for (const h of all(child(hw, 'Hardware2Programs'), 'Hardware2Program')) {
        h2pApps.set(
          h.attrs.Id ?? '',
          all(h, 'ApplicationProgramRef').map((r) => r.attrs.RefId ?? ''),
        );
      }
    }
  };
  const readManufacturers = new Set<string>();

  interface AppInfo {
    app: AppData;
    modules: Map<string, DynNode>;
    channels: Map<string, DynNode>;
  }
  const apps = new Map<string, AppInfo | null>();
  const appInfo = (appId: string): AppInfo | null => {
    if (apps.has(appId)) return apps.get(appId)!;
    const bytes = files[`${appId.split('_')[0]}/${appId}.xml`];
    let info: AppInfo | null = null;
    if (bytes) {
      try {
        const app = readApplication(bytes);
        const modules = new Map<string, DynNode>();
        const channels = new Map<string, DynNode>();
        const collect = (n: DynNode) =>
          walkDyn(n, (d) => {
            if (d.type === 'module' && d.attrs.Id) modules.set(d.attrs.Id, d);
            if (d.type === 'channel' && d.attrs.Id) channels.set(d.attrs.Id, d);
          });
        collect(app.dynamic);
        for (const def of app.moduleDefs.values()) collect(def.dynamic);
        info = { app, modules, channels };
      } catch {
        info = null;
      }
    }
    apps.set(appId, info);
    return info;
  };

  // Geräte aus der Topologie
  const installation = child(child(child(knx, 'Project'), 'Installations'), 'Installation');
  const devices: DeviceData[] = [];
  for (const area of all(child(installation, 'Topology'), 'Area')) {
    for (const line of all(area, 'Line')) {
      const instances: XNode[] = [];
      walkTree(line, (d) => {
        if (d.name === 'DeviceInstance') instances.push(d);
      });
      for (const di of instances) {
        const dev = readDevice(di, `${area.attrs.Address}.${line.attrs.Address}`);
        if (dev) devices.push(dev);
      }
    }
  }

  function readDevice(di: XNode, lineAddr: string): DeviceData | null {
    const productId = di.attrs.ProductRefId ?? '';
    const mid = productId.split('_')[0] ?? '';
    if (!mid) return null;
    if (!readManufacturers.has(mid)) {
      readManufacturers.add(mid);
      readHardware(mid);
    }
    const product = products.get(productId);
    const appIds = h2pApps.get(di.attrs.Hardware2ProgramRefId ?? '') ?? [];

    // Modulinstanzen mit ihren Argumenten
    const instances = new Map<
      string,
      { def: string; module: string; args: Record<string, string> }
    >();
    for (const mi of all(child(di, 'ModuleInstances'), 'ModuleInstance')) {
      const args: Record<string, string> = {};
      for (const a of all(child(mi, 'Arguments'), 'Argument'))
        args[a.attrs.RefId ?? ''] = a.attrs.Value ?? '';
      const module = mi.attrs.RefId ?? '';
      instances.set(mi.attrs.Id ?? '', { def: module.split('_')[0] ?? '', module, args });
    }

    // Objektinstanzen aus dem Objektbaum der ETS (= aktuell sichtbare Objekte)
    const tree = child(di, 'GroupObjectTree');
    const channelNodes: XNode[] = [];
    if (tree) {
      walkTree(tree, (nd) => {
        if (nd.name === 'Node' && nd.attrs.Type === 'Channel') channelNodes.push(nd);
      });
    }
    const split = (v: string | undefined) => (v ?? '').split(/\s+/).filter(Boolean);
    const allRefs = [
      ...split(tree?.attrs.GroupObjectInstances),
      ...channelNodes.flatMap((c) => split(c.attrs.GroupObjectInstances)),
    ];
    // passende Applikation (manche Geräte verweisen auf mehrere)
    let info: AppInfo | null = null;
    let appId = '';
    for (const id of appIds) {
      const a = appInfo(id);
      if (!a) continue;
      info ??= a;
      appId ||= id;
      const probe = allRefs[0];
      if (probe && resolve(a, id, probe)) {
        info = a;
        appId = id;
        break;
      }
    }

    function resolve(a: AppInfo, id: string, ref: string) {
      const m = /^(MD-[^_]+_M-[^_]+_MI-[^_]+)_(.+)$/.exec(ref);
      if (!m) return { full: `${id}_${ref}`, args: null, argNames: new Map<string, string>() };
      const inst = instances.get(m[1]!);
      const def = inst?.def ?? m[1]!.split('_')[0]!;
      const defFull = `${id}_${def}`;
      const moduleNode = inst ? a.modules.get(`${id}_${inst.module}`) : undefined;
      const args: Record<string, string> = { ...(moduleNode?.args ?? {}) };
      for (const [k, v] of Object.entries(inst?.args ?? {})) args[`${id}_${k}`] = v;
      return {
        full: `${defFull}_${m[2]}`,
        args,
        argNames: a.app.moduleDefs.get(defFull)?.argNames ?? new Map<string, string>(),
      };
    }

    const refs = new Map<number, string>();
    const objectFor = (ref: string): ProfileObject | null => {
      if (!info) return null;
      const r = resolve(info, appId, ref);
      const o = comObject(info.app, r.full, r.args, r.argNames, true);
      if (o && !refs.has(o.number)) refs.set(o.number, ref);
      return o;
    };
    const channelLabel = (nd: XNode): string => {
      if (!info) return '';
      const ref = nd.attrs.RefId ?? '';
      const m = /^(MD-[^_]+_M-[^_]+_MI-[^_]+)_(.+)$/.exec(ref);
      const r = m ? resolve(info, appId, `${m[1]}_${m[2]}`) : null;
      const full = r ? r.full : `${appId}_${ref}`;
      const ch = info.channels.get(full);
      const raw = nd.attrs.Text || info.app.tr.get(full)?.Text || ch?.attrs.Text || ch?.attrs.Name;
      return substText(raw, r?.args ?? null, r?.argNames ?? new Map())
        .replace(/[\s:–-]+$/, '')
        .slice(0, 60);
    };
    const sortObjects = (list: (ProfileObject | null)[]) => {
      const seen = new Set<number>();
      return list
        .filter((o): o is ProfileObject => !!o && !seen.has(o.number) && !!seen.add(o.number))
        .sort((a, b) => a.number - b.number)
        .slice(0, 300);
    };

    let channels: ProfileChannel[] = channelNodes.map((nd) => ({
      label: channelLabel(nd),
      objects: sortObjects(split(nd.attrs.GroupObjectInstances).map(objectFor)),
    }));
    const deviceObjects = split(tree?.attrs.GroupObjectInstances).map(objectFor);
    // Ohne Kanäle (z. B. MDT): Kanäle aus dem Objektnamen bilden
    if (!channels.length) {
      const byLabel = new Map<string, ProfileObject[]>();
      for (const o of deviceObjects) {
        const label = o ? channelPrefix(o.text) : '';
        if (!o || !label) continue;
        byLabel.set(label, [...(byLabel.get(label) ?? []), o]);
      }
      channels = [...byLabel].map(([label, objects]) => ({
        label: label.slice(0, 60),
        objects: sortObjects(objects),
      }));
    }
    channels = channels.filter((c) => c.objects.length).slice(0, 64);
    // Gleich benannte Kanäle (z. B. Gruppe 1 auf DALI-Linie 1 und 2): Präfix des Objektnamens
    const count = new Map<string, number>();
    for (const c of channels) count.set(c.label, (count.get(c.label) ?? 0) + 1);
    channels = channels.map((c, i) => {
      if ((count.get(c.label) ?? 0) < 2) return c;
      const text = c.objects[0]?.text ?? '';
      const bracket = /^\s*(\[[^\]]{1,20}\])/.exec(text)?.[1];
      const label = bracket
        ? /^\[[^\]]*\]/.test(c.label)
          ? c.label.replace(/^\[[^\]]*\]/, bracket)
          : `${bracket} ${c.label}`
        : channelPrefix(text) || `${c.label} (${i + 1})`;
      return { ...c, label: label.slice(0, 60) };
    });

    const manufacturer = brandName(manufacturers.get(mid) ?? mid);
    const productName = (product?.text || product?.hardwareName || '').trim();
    const v = Number(info?.app.version);
    const appLabel = info
      ? `${info.app.name}${Number.isFinite(v) ? ` v${Math.floor(v / 16)}.${v % 16}` : ''}`.trim()
      : '';
    const addr = di.attrs.Address;
    return {
      id: di.attrs.Id ?? '',
      physicalAddress: addr !== undefined && addr !== '' ? `${lineAddr}.${addr}` : '',
      name: (di.attrs.Name ?? '').slice(0, 80),
      manufacturer,
      productName: productName.slice(0, 120),
      orderNumber: (product?.orderNumber ?? '').slice(0, 60),
      te: product?.widthMm ? Math.max(1, Math.round(product.widthMm / 18)) : null,
      type: guessType(`${product?.hardwareName ?? ''} ${productName} ${appLabel}`),
      channels: Math.max(1, channels.length),
      profile: {
        source: 'knxprod',
        manufacturer,
        product: (product?.hardwareName || productName).slice(0, 200),
        orderNumber: (product?.orderNumber ?? '').slice(0, 60),
        application: appLabel.slice(0, 160),
        channels,
      },
      refs,
      node: di,
    };
  }

  const groupAddresses = new Map<number, XNode>();
  const gaRoot = child(installation, 'GroupAddresses');
  if (gaRoot) {
    walkTree(gaRoot, (g) => {
      if (g.name === 'GroupAddress') groupAddresses.set(Number(g.attrs.Address), g);
    });
  }

  return { files, projectId, schema, projectName, zero, devices, groupAddresses };
}

/** Übersicht für die Vorschau im Browser (ohne interne Verweise) */
export function etsProjectInfo(p: EtsProjectData): EtsProjectInfo {
  return {
    projectName: p.projectName,
    schema: p.schema,
    groupAddresses: p.groupAddresses.size,
    devices: p.devices.map(({ refs: _r, node: _n, ...d }) => d),
  };
}

// ---------- Verknüpfungen zurückschreiben ----------

export interface EtsMergeOutput {
  zip: Uint8Array;
  report: KnxprojReport;
}

/**
 * Schreibt die Verknüpfungen der Planung in das ETS-Projekt: fehlende Gruppenadressen werden
 * angelegt, an den Geräten (über die physikalische Adresse zugeordnet) werden die Objekte
 * verknüpft. Alles andere bleibt unverändert; die Signatur der ETS entfällt.
 */
export function mergeIntoEtsProject(
  p: EtsProjectData,
  plan: Plan,
  options: { keepSignature?: boolean } = {},
): EtsMergeOutput {
  const warnings: KnxprojWarning[] = [];
  const result = generatePlan(plan);
  const three = plan.addressScheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const byKey = new Map(result.addresses.map((a) => [a.key, a]));
  const gaInt = (a: PlannedAddress) =>
    three
      ? (a.address.main << 11) | ((a.address.middle ?? 0) << 8) | a.address.sub
      : (a.address.main << 11) | a.address.sub;

  // Ids und Puids fortsetzen
  const projectXmlName = `${p.projectId}/project.xml`;
  const projectXml = p.files[projectXmlName]
    ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(p.files[projectXmlName])
    : '';
  let puid = Number(/LastUsedPuid="(\d+)"/.exec(projectXml)?.[1] ?? 0);
  let maxGa = 0;
  let maxGr = 0;
  walkTree(p.zero, (n) => {
    const id = n.attrs.Id ?? '';
    const ga = /_GA-(\d+)$/.exec(id);
    const gr = /_GR-(\d+)$/.exec(id);
    if (ga) maxGa = Math.max(maxGa, Number(ga[1]));
    if (gr) maxGr = Math.max(maxGr, Number(gr[1]));
    const pu = Number(n.attrs.Puid);
    if (Number.isFinite(pu)) puid = Math.max(puid, pu);
  });
  const iid = `${p.projectId}-0`;
  const installation = child(
    child(child(child(p.zero, 'KNX'), 'Project'), 'Installations'),
    'Installation',
  )!;
  let gaRoot = child(installation, 'GroupAddresses');
  if (!gaRoot) {
    gaRoot = { name: 'GroupAddresses', attrs: {}, children: [] };
    const idx = installation.children.findIndex((c) => c.name === 'Locations');
    installation.children.splice(idx >= 0 ? idx + 1 : installation.children.length, 0, gaRoot);
  }
  let rangesRoot = child(gaRoot, 'GroupRanges');
  if (!rangesRoot) {
    rangesRoot = { name: 'GroupRanges', attrs: {}, children: [] };
    gaRoot.children.unshift(rangesRoot);
  }
  const range = (parent: XNode, start: number, end: number, name: string): XNode => {
    const hit = all(parent, 'GroupRange').find(
      (r) => Number(r.attrs.RangeStart) <= Math.max(1, start) && Number(r.attrs.RangeEnd) >= end,
    );
    if (hit) return hit;
    const r: XNode = {
      name: 'GroupRange',
      attrs: {
        Id: `${iid}_GR-${++maxGr}`,
        RangeStart: String(Math.max(1, start)),
        RangeEnd: String(end),
        Name: name,
        Puid: String(++puid),
      },
      children: [],
    };
    parent.children.push(r);
    return r;
  };
  const groupNames = new Map<string, string>();
  for (const node of result.tree) {
    groupNames.set(`${node.main}`, mainGroupLabel(node.main, node.name));
    for (const m of node.middles)
      groupNames.set(`${node.main}/${m.middle}`, middleGroupLabel(node.main, m.middle, m.name));
  }
  let added = 0;
  const gaId = (a: PlannedAddress): string | null => {
    const n = gaInt(a);
    if (n === 0 || a.address.sub > maxSub) return null;
    let node = p.groupAddresses.get(n);
    if (!node) {
      const { main } = a.address;
      let parent = range(
        rangesRoot,
        main * 2048,
        main * 2048 + 2047,
        groupNames.get(`${main}`) ?? mainGroupLabel(main, ''),
      );
      if (three) {
        const mid = a.address.middle ?? 0;
        const s = main * 2048 + mid * 256;
        parent = range(
          parent,
          s,
          s + 255,
          groupNames.get(`${main}/${mid}`) ?? middleGroupLabel(main, mid, ''),
        );
      }
      node = {
        name: 'GroupAddress',
        attrs: {
          Id: `${iid}_GA-${++maxGa}`,
          Address: String(n),
          Name: (a.name || a.text).replace(/[\r\n\t]+/g, ' ').slice(0, 255),
          ...(a.description ? { Description: a.description.slice(0, 255) } : {}),
          ...(a.dpt ? { DatapointType: a.dpt } : {}),
          Puid: String(++puid),
        },
        children: [],
      };
      parent.children.push(node);
      p.groupAddresses.set(n, node);
      added++;
    }
    return (node.attrs.Id ?? '').split('_').pop() ?? null;
  };

  // Verknüpfungen je Gerät
  const etsByAddr = new Map(p.devices.map((d) => [d.physicalAddress, d]));
  let links = 0;
  let matched = 0;
  for (const { device, rows } of buildLinkList(plan, result)) {
    const withObject = rows.filter((r) => r.object);
    if (!rows.length) continue;
    const ets = device.physicalAddress ? etsByAddr.get(device.physicalAddress.trim()) : undefined;
    if (!ets) {
      warnings.push({
        code: 'device_not_in_ets',
        device: device.name,
        detail: device.physicalAddress || '–',
      });
      continue;
    }
    matched++;
    let refsNode = child(ets.node, 'ComObjectInstanceRefs');
    if (!refsNode) {
      refsNode = { name: 'ComObjectInstanceRefs', attrs: {}, children: [] };
      const idx = ets.node.children.findIndex((c) => c.name === 'ParameterInstanceRefs');
      ets.node.children.splice(idx + 1, 0, refsNode);
    }
    let hidden = 0;
    for (const r of withObject) {
      const ref = ets.refs.get(r.object!.number);
      if (!ref) {
        hidden++;
        continue;
      }
      const a = byKey.get(r.gaKey);
      const id = a ? gaId(a) : null;
      if (!id) continue;
      let cr = all(refsNode, 'ComObjectInstanceRef').find((c) => c.attrs.RefId === ref);
      if (!cr) {
        cr = { name: 'ComObjectInstanceRef', attrs: { RefId: ref }, children: [] };
        refsNode.children.push(cr);
      }
      const list = (cr.attrs.Links ?? '').split(/\s+/).filter(Boolean);
      if (!list.includes(id)) {
        list.push(id);
        links++;
      }
      cr.attrs.Links = list.join(' ');
    }
    if (hidden) warnings.push({ code: 'links_not_visible', device: device.name, count: hidden });
    const noObject = rows.length - withObject.length;
    if (noObject) warnings.push({ code: 'links_no_object', device: device.name, count: noObject });
  }

  // Archiv neu packen: Projektdateien ersetzen, ungültig gewordene Signatur weglassen
  const enc = new TextEncoder();
  const out: Zippable = {};
  // Die Signatur passt nach der Änderung nicht mehr. Standard: weglassen; zum Ausprobieren,
  // wie die ETS reagiert, lässt sie sich unverändert beibehalten.
  const drop = new Set(
    options.keepSignature
      ? []
      : [`${p.projectId}.signature`, `${p.projectId}.certificate`, '.validation'],
  );
  for (const [raw, bytes] of Object.entries(p.files)) {
    if (drop.has(raw)) continue;
    const name = zipName(raw);
    if (raw === `${p.projectId}/0.xml`) out[name] = enc.encode(xmlDoc(writeTree(p.zero)));
    else if (raw === projectXmlName)
      out[name] = enc.encode(projectXml.replace(/LastUsedPuid="\d+"/, `LastUsedPuid="${puid}"`));
    else if (raw.endsWith('/')) continue;
    else
      out[name] = /\.(zip|png|jpe?g|gif|etsapp)$/i.test(name)
        ? [bytes, { level: 0 }]
        : [bytes, { level: bytes.length > 4 * 1024 * 1024 ? 1 : 6 }];
  }
  return {
    zip: zipSync(out),
    report: { addresses: added, devices: matched, links, warnings },
  };
}
