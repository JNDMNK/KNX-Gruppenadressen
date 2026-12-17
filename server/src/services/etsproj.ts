import { unzipSync } from 'fflate';
import {
  type AddressScheme,
  type EtsDevice,
  type EtsGroupAddress,
  type EtsLine,
  type EtsLink,
  type EtsProjectInfo,
  type ProfileChannel,
  type ProfileObject,
} from '@ga-planer/shared';
import {
  brandName,
  busCurrent,
  channelPrefix,
  comObject,
  guessType,
  LANG,
  readApplication,
  substText,
  type AppData,
  type DynNode,
} from './knxprod.js';
import { child, parseTree, type XNode } from './xml-tree.js';

/**
 * Liest ein mit der ETS exportiertes Projekt (.knxproj): Geräte mit den Objekten, die dort mit
 * der aktuellen Parametrierung sichtbar sind (auch in Modulen), ihre Verknüpfungen und die
 * Gruppenadressen mit den Namen der Haupt- und Mittelgruppen. Die Datei wird nur gelesen.
 */

export class EtsProjectError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const MAX_ENTRIES = 20000;
const MAX_ENTRY_BYTES = 512 * 1024 * 1024;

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

export function readEtsProject(data: Uint8Array): EtsProjectInfo {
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
  let scheme: AddressScheme = 'three_level';
  const pxml = files[`${projectId}/project.xml`];
  if (pxml) {
    const info = child(child(child(parseTree(pxml), 'KNX'), 'Project'), 'ProjectInformation');
    projectName = info?.attrs.Name ?? '';
    if (info?.attrs.GroupAddressStyle && info.attrs.GroupAddressStyle !== 'ThreeLevel')
      scheme = 'two_level';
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
    busMa: number | null;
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
          busMa: busCurrent(hw.attrs.BusCurrent),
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

  const installation = child(child(child(knx, 'Project'), 'Installations'), 'Installation');

  // Gruppenadressen und Namen der Haupt-/Mittelgruppen
  const groupAddresses: EtsGroupAddress[] = [];
  const gaById = new Map<string, number>();
  const groupNames: Record<string, string> = {};
  const seen = new Set<number>();
  const walkRanges = (n: XNode) => {
    for (const c of n.children) {
      if (c.name === 'GroupRange') {
        const start = Number(c.attrs.RangeStart);
        const end = Number(c.attrs.RangeEnd);
        const name = (c.attrs.Name ?? '').trim().slice(0, 80);
        const main = (start >> 11) & 31;
        // Bereiche beginnen bei 0/0 mit 1 statt 0
        if (name && end - (start & ~2047) === 2047) groupNames[`${main}`] = name;
        else if (name && scheme === 'three_level' && end - (start & ~255) === 255)
          groupNames[`${main}/${(start >> 8) & 7}`] = name;
        walkRanges(c);
      } else if (c.name === 'GroupAddress') {
        const address = Number(c.attrs.Address);
        if (!Number.isInteger(address) || address < 1 || address > 65535) continue;
        gaById.set((c.attrs.Id ?? '').split('_').pop() ?? '', address);
        if (seen.has(address)) continue;
        seen.add(address);
        groupAddresses.push({
          address,
          name: (c.attrs.Name ?? '').replace(/[\r\n\t]+/g, ' ').trim(),
          dpt: (c.attrs.DatapointType ?? '').split(/\s+/)[0] ?? '',
          description: (c.attrs.Description ?? '').replace(/[\r\n\t]+/g, ' ').trim(),
        });
      } else walkRanges(c);
    }
  };
  const gaRoot = child(installation, 'GroupAddresses');
  if (gaRoot) walkRanges(gaRoot);
  groupAddresses.sort((a, b) => a.address - b.address);

  // Geräte aus der Topologie
  const devices: EtsDevice[] = [];
  const lines: EtsLine[] = [];
  for (const area of all(child(installation, 'Topology'), 'Area')) {
    for (const line of all(area, 'Line')) {
      const a = Number(area.attrs.Address);
      const l = Number(line.attrs.Address);
      if (Number.isInteger(a) && Number.isInteger(l) && a >= 0 && a <= 15 && l >= 0 && l <= 15) {
        lines.push({ area: a, line: l, name: (line.attrs.Name ?? '').trim().slice(0, 60) });
      }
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

  function readDevice(di: XNode, lineAddr: string): EtsDevice | null {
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

    // Verknüpfungen der ETS: Objektinstanz → Gruppenadressen
    const numberOf = new Map([...refs].map(([num, ref]) => [ref, num]));
    const links: EtsLink[] = [];
    for (const cr of all(child(di, 'ComObjectInstanceRefs'), 'ComObjectInstanceRef')) {
      const ids = split(cr.attrs.Links);
      if (!ids.length) continue;
      const ref = cr.attrs.RefId ?? '';
      const o = objectFor(ref);
      const num = o?.number ?? numberOf.get(ref);
      if (num === undefined) continue;
      for (const id of ids) {
        const address = gaById.get(id.split('_').pop() ?? '');
        if (address !== undefined)
          links.push({ object: num, address, text: o?.text ?? '', func: o?.func ?? '' });
      }
    }

    const manufacturer = brandName(manufacturers.get(mid) ?? mid);
    const productName = (product?.text || product?.hardwareName || '').trim();
    const v = Number(info?.app.version);
    const appLabel = info
      ? `${info.app.name}${Number.isFinite(v) ? ` v${Math.floor(v / 16)}.${v % 16}` : ''}`.trim()
      : '';
    const addr = di.attrs.Address;
    const type = guessType(`${product?.hardwareName ?? ''} ${productName} ${appLabel}`);
    return {
      id: di.attrs.Id ?? '',
      physicalAddress: addr !== undefined && addr !== '' ? `${lineAddr}.${addr}` : '',
      name: (di.attrs.Name ?? '').slice(0, 80),
      manufacturer,
      productName: productName.slice(0, 120),
      orderNumber: (product?.orderNumber ?? '').slice(0, 60),
      te: product?.widthMm ? Math.max(1, Math.round(product.widthMm / 18)) : null,
      busMa: product?.busMa ?? null,
      type,
      channels: type === 'system' ? 0 : Math.max(1, channels.length),
      profile: {
        source: 'knxprod',
        manufacturer,
        product: (product?.hardwareName || productName).slice(0, 200),
        orderNumber: (product?.orderNumber ?? '').slice(0, 60),
        application: appLabel.slice(0, 160),
        channels,
      },
      links: links.slice(0, 4000),
    };
  }

  return { projectName, schema, scheme, groupNames, groupAddresses, devices, lines };
}
