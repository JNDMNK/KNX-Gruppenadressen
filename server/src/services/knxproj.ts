import { randomUUID } from 'node:crypto';
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { SaxesParser, type SaxesTagPlain } from 'saxes';
import {
  ADDRESS_LIMITS,
  buildLinkList,
  generatePlan,
  mainGroupLabel,
  MAX_KNXPROJ_FILES,
  middleGroupLabel,
  type KnxprojReport,
  type KnxprojWarning,
  type Plan,
  type PlannedAddress,
} from '@ga-planer/shared';
import { indexKnxprod, KnxprodError, type KnxprodIndex, type KnxprodItem } from './knxprod.js';

/**
 * Experimentell: erzeugt eine ETS-Projektdatei (.knxproj) aus der Planung.
 *
 * Enthalten sind Gebäudestruktur, Gruppenadressen und – sofern die Produktdateien der Aktoren
 * mitgeschickt werden – die Aktoren mit ihren Verknüpfungen. Verknüpft werden nur Objekte, die
 * mit den Standardparametern sichtbar sind und nicht in Modulen liegen. Die Herstellerdaten
 * werden unverändert (nur auf die verwendeten Geräte gekürzt) übernommen.
 */

/** Datenformat des Projekts (ETS 5.7; ETS 6 übernimmt es beim Import) */
export const KNXPROJ_NAMESPACE = 'http://knx.org/xml/project/20';
const SCHEMA_VERSION = 20;

export class KnxprojError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

// ---------- XML ----------

const esc = (v: string) =>
  v
    // in XML nicht erlaubte Steuerzeichen entfernen
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\r/g, '&#xD;')
    .replace(/\n/g, '&#xA;')
    .replace(/\t/g, '&#x9;');

function attrs(a: Record<string, string | number | undefined | null>): string {
  return Object.entries(a)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => ` ${k}="${esc(String(v))}"`)
    .join('');
}

interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
}

/** Kleine XML-Baumdarstellung für Hardware.xml/Catalog.xml (nur Elemente, kein Text) */
function parseTree(bytes: Uint8Array): XNode {
  const root: XNode = { name: '#root', attrs: {}, children: [] };
  const stack: XNode[] = [root];
  const parser = new SaxesParser({ xmlns: false, position: false });
  parser.on('opentag', (t: SaxesTagPlain) => {
    const node: XNode = {
      name: t.name,
      attrs: t.attributes as Record<string, string>,
      children: [],
    };
    stack[stack.length - 1]!.children.push(node);
    if (!t.isSelfClosing) stack.push(node);
  });
  parser.on('closetag', (t) => {
    if (!t.isSelfClosing) stack.pop();
  });
  parser.on('error', () => {
    throw new KnxprodError('knxprod_invalid');
  });
  const text = new TextDecoder('utf-8').decode(bytes);
  parser.write(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).close();
  return root;
}

function writeTree(n: XNode, indent = ''): string {
  if (n.name === '#root') return n.children.map((c) => writeTree(c)).join('\n');
  const open = `${indent}<${n.name}${attrs(n.attrs)}`;
  if (!n.children.length) return `${open} />`;
  return `${open}>\n${n.children.map((c) => writeTree(c, `${indent}  `)).join('\n')}\n${indent}</${n.name}>`;
}

const child = (n: XNode | undefined, name: string) => n?.children.find((c) => c.name === name);
const xmlDoc = (body: string) => `\uFEFF<?xml version="1.0" encoding="utf-8"?>\n${body}\n`;

// ---------- Herstellerdaten ----------

interface UsedProduct {
  idx: KnxprodIndex;
  item: KnxprodItem;
}

/** Hardware.xml mehrerer Produktdateien eines Herstellers zusammenführen und kürzen */
function mergeHardware(files: Uint8Array[], used: Set<string>): string {
  let base: XNode | null = null;
  const items = new Map<string, XNode>();
  const langs = new Map<string, Map<string, XNode>>();
  for (const bytes of files) {
    const tree = parseTree(bytes);
    const knx = child(tree, 'KNX');
    const man = child(child(knx, 'ManufacturerData'), 'Manufacturer');
    if (!knx || !man) continue;
    base ??= tree;
    for (const hw of child(man, 'Hardware')?.children ?? []) {
      const products = child(hw, 'Products')?.children ?? [];
      if (products.some((p) => used.has(p.attrs.Id ?? ''))) items.set(hw.attrs.Id ?? '', hw);
    }
    for (const lang of child(man, 'Languages')?.children ?? []) {
      const id = lang.attrs.Identifier ?? '';
      const units = langs.get(id) ?? new Map<string, XNode>();
      for (const u of lang.children) units.set(u.attrs.RefId ?? '', u);
      langs.set(id, units);
    }
  }
  if (!base) throw new KnxprodError('knxprod_invalid');
  const hwIds = [...items.keys()];
  const keep = (ref: string) => hwIds.some((id) => ref === id || ref.startsWith(`${id}_`));
  const man = child(child(child(base, 'KNX'), 'ManufacturerData'), 'Manufacturer')!;
  man.children = [
    { name: 'Hardware', attrs: {}, children: [...items.values()] },
    {
      name: 'Languages',
      attrs: {},
      children: [...langs]
        .map(([id, units]) => ({
          name: 'Language',
          attrs: { Identifier: id },
          children: [...units.values()].filter((u) => keep(u.attrs.RefId ?? '')),
        }))
        .filter((l) => l.children.length),
    },
  ].filter((n) => n.children.length);
  return xmlDoc(writeTree(base));
}

/** Catalog.xml zusammenführen: nur die verwendeten Katalogeinträge und ihre Abschnitte */
function mergeCatalog(files: Uint8Array[], used: Set<string>): string {
  let base: XNode | null = null;
  const sections: XNode[] = [];
  const langs = new Map<string, Map<string, XNode>>();
  const ids = new Set<string>();
  const merge = (target: XNode[], list: XNode[]) => {
    for (const n of list) {
      if (n.name === 'CatalogItem') {
        if (!used.has(`${n.attrs.Hardware2ProgramRefId}|${n.attrs.ProductRefId}`)) continue;
        if (ids.has(n.attrs.Id ?? '')) continue;
        ids.add(n.attrs.Id ?? '');
        target.push(n);
      } else if (n.name === 'CatalogSection') {
        let s = target.find((t) => t.name === 'CatalogSection' && t.attrs.Id === n.attrs.Id);
        if (!s) {
          s = { name: n.name, attrs: n.attrs, children: [] };
          target.push(s);
        }
        merge(s.children, n.children);
      }
    }
  };
  for (const bytes of files) {
    const tree = parseTree(bytes);
    const man = child(child(child(tree, 'KNX'), 'ManufacturerData'), 'Manufacturer');
    if (!man) continue;
    base ??= tree;
    merge(sections, child(man, 'Catalog')?.children ?? []);
    for (const lang of child(man, 'Languages')?.children ?? []) {
      const id = lang.attrs.Identifier ?? '';
      const units = langs.get(id) ?? new Map<string, XNode>();
      for (const u of lang.children) units.set(u.attrs.RefId ?? '', u);
      langs.set(id, units);
    }
  }
  if (!base) throw new KnxprodError('knxprod_invalid');
  // leere Abschnitte entfernen
  const prune = (list: XNode[]): XNode[] =>
    list
      .map((n) => (n.name === 'CatalogSection' ? { ...n, children: prune(n.children) } : n))
      .filter((n) => n.name !== 'CatalogSection' || n.children.length);
  const kept = prune(sections);
  const walk = (list: XNode[]) => {
    for (const n of list) {
      ids.add(n.attrs.Id ?? '');
      walk(n.children);
    }
  };
  walk(kept);
  const man = child(child(child(base, 'KNX'), 'ManufacturerData'), 'Manufacturer')!;
  man.children = [
    { name: 'Catalog', attrs: {}, children: kept },
    {
      name: 'Languages',
      attrs: {},
      children: [...langs]
        .map(([id, units]) => ({
          name: 'Language',
          attrs: { Identifier: id },
          children: [...units.values()].filter((u) => ids.has(u.attrs.RefId ?? '')),
        }))
        .filter((l) => l.children.length),
    },
  ].filter((n) => n.children.length);
  return xmlDoc(writeTree(base));
}

// ---------- Projekt ----------

export interface KnxprojInput {
  plan: Plan;
  projectName: string;
  /** Produktdateien: Dateiname → Inhalt */
  files: Record<string, Uint8Array>;
  toolVersion: string;
  now?: Date;
}

export interface KnxprojOutput {
  zip: Uint8Array;
  report: KnxprojReport;
}

/** Obere Hälfte der Codepage 437 (Standard für ZIP-Dateinamen ohne UTF-8-Kennung) */
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00A0';

/**
 * fflate liest Dateinamen ohne UTF-8-Kennung byteweise (Latin-1); Hersteller verwenden dort
 * CP437 (z. B. „Gerätezertifikat.png“). Steuerzeichen 0x80–0x9F verraten diesen Fall.
 */
export function zipName(name: string): string {
  if (!/[\u0080-\u009F]/.test(name)) return name;
  return name.replace(/[\u0080-\u00FF]/g, (c) => CP437[c.charCodeAt(0) - 0x80] ?? c);
}

const norm = (s: string) => s.toLowerCase().replace(/[\s._-]+/g, '');

/** Entpackt die vom Browser geschickte ZIP-Datei mit den Produktdateien */
export function unpackUpload(data: Uint8Array): Record<string, Uint8Array> {
  if (!data.length) return {};
  let n = 0;
  try {
    return unzipSync(data, {
      filter: (f) => {
        if (++n > MAX_KNXPROJ_FILES) throw new KnxprojError('knxproj_too_many_files');
        return !f.name.endsWith('/');
      },
    });
  } catch (e) {
    if (e instanceof KnxprojError) throw e;
    throw new KnxprojError('knxproj_upload_invalid');
  }
}

export function buildKnxproj(input: KnxprojInput): KnxprojOutput {
  const { plan } = input;
  const now = (input.now ?? new Date()).toISOString();
  const warnings: KnxprojWarning[] = [];
  const pid = `P-${Math.floor(Math.random() * 0xffff)
    .toString(16)
    .toUpperCase()
    .padStart(4, '0')}`;
  const iid = `${pid}-0`;
  let puid = 0;
  const nextPuid = () => ++puid;

  // Produktdateien lesen
  const indexes: { file: string; idx: KnxprodIndex }[] = [];
  for (const [file, bytes] of Object.entries(input.files)) {
    try {
      const idx = indexKnxprod(bytes);
      const version = Number(idx.namespace.split('/').pop());
      if (version !== SCHEMA_VERSION) {
        warnings.push({ code: 'file_schema', file, detail: String(version || '?') });
        continue;
      }
      indexes.push({ file, idx });
    } catch (e) {
      if (e instanceof KnxprodError && e.code === 'knxprod_too_large') throw e;
      warnings.push({ code: 'file_invalid', file });
    }
  }
  const byOrder = new Map<string, UsedProduct[]>();
  for (const { idx } of indexes) {
    for (const item of idx.items) {
      const k = norm(item.product.orderNumber);
      if (k) byOrder.set(k, [...(byOrder.get(k) ?? []), { idx, item }]);
    }
  }

  // Gruppenadressen
  const result = generatePlan(plan);
  const three = plan.addressScheme === 'three_level';
  const maxSub = three ? ADDRESS_LIMITS.sub3 : ADDRESS_LIMITS.sub2;
  const gaIds = new Map<string, string>();
  const seen = new Set<number>();
  let skipped = 0;
  let gaCount = 0;
  const gaInt = (a: PlannedAddress) =>
    three
      ? (a.address.main << 11) | ((a.address.middle ?? 0) << 8) | a.address.sub
      : (a.address.main << 11) | a.address.sub;
  const gaXml = (list: PlannedAddress[], indent: string) =>
    list
      .filter((a) => a.kind !== 'reserve')
      .map((a) => {
        const n = gaInt(a);
        if (a.address.sub > maxSub || n === 0 || seen.has(n)) {
          skipped++;
          return '';
        }
        seen.add(n);
        const id = `GA-${++gaCount}`;
        gaIds.set(a.key, id);
        return `${indent}<GroupAddress${attrs({
          Id: `${iid}_${id}`,
          Address: n,
          Name: (a.name || a.text).replace(/[\r\n\t]+/g, ' ').slice(0, 255),
          DatapointType: a.dpt,
          Description: a.description.replace(/[\r\n\t]+/g, ' ').slice(0, 255),
          Puid: nextPuid(),
        })} />`;
      })
      .filter(Boolean)
      .join('\n');
  let grCount = 0;
  const ranges: string[] = [];
  for (const node of result.tree) {
    const start = node.main * 2048;
    const inner: string[] = [];
    if (three) {
      for (const m of node.middles) {
        const body = gaXml(m.addresses, '              ');
        if (!body) continue;
        const ms = start + m.middle * 256;
        inner.push(
          `            <GroupRange${attrs({
            Id: `${iid}_GR-${++grCount}`,
            RangeStart: Math.max(1, ms),
            RangeEnd: ms + 255,
            Name: middleGroupLabel(node.main, m.middle, m.name),
            Puid: nextPuid(),
          })}>\n${body}\n            </GroupRange>`,
        );
      }
    } else {
      const body = gaXml(node.addresses, '            ');
      if (body) inner.push(body);
    }
    if (!inner.length) continue;
    ranges.push(
      `          <GroupRange${attrs({
        Id: `${iid}_GR-${++grCount}`,
        RangeStart: Math.max(1, start),
        RangeEnd: start + 2047,
        Name: mainGroupLabel(node.main, node.name),
        Puid: nextPuid(),
      })}>\n${inner.join('\n')}\n          </GroupRange>`,
    );
  }
  if (skipped) warnings.push({ code: 'address_skipped', count: skipped });

  // Aktoren
  interface DevOut {
    id: string;
    name: string;
    cabinet: string;
    area: number;
    line: number;
    address: number;
    used: UsedProduct;
    links: Map<string, string[]>;
  }
  const devices: DevOut[] = [];
  const takenAddr = new Set<string>();
  let linkCount = 0;
  const links = buildLinkList(plan, result);
  const pending: { dev: DevOut; reason: 'device_address' | 'device_address_duplicate' }[] = [];
  for (const { device, rows } of links) {
    const order = device.profile?.orderNumber ?? '';
    let candidates = byOrder.get(norm(order)) ?? [];
    if (!candidates.length && device.article) {
      const art = norm(device.article);
      const hit = [...byOrder.keys()]
        .filter((k) => k.length >= 4 && art.includes(k))
        .sort((a, b) => b.length - a.length)[0];
      if (hit) candidates = byOrder.get(hit)!;
    }
    if (!candidates.length) {
      warnings.push({
        code: 'device_no_product',
        device: device.name,
        detail: order || device.article,
      });
      continue;
    }
    const withApp = candidates
      .map((c) => ({ c, app: c.idx.bestApp(c.item.appIds) }))
      .filter((x) => x.app);
    const pick = withApp.find((x) => x.app!.label === device.profile?.application) ?? withApp[0];
    if (!pick) {
      warnings.push({ code: 'device_no_product', device: device.name, detail: order });
      continue;
    }
    const app = pick.app!;
    const dev: DevOut = {
      id: `DI-${devices.length + 1}`,
      name: device.name,
      cabinet: device.cabinet,
      area: 1,
      line: 1,
      address: 0,
      used: pick.c,
      links: new Map(),
    };
    const m = /^\s*(\d{1,2})\.(\d{1,2})\.(\d{1,3})\s*$/.exec(device.physicalAddress);
    const pa = m ? m.slice(1).map(Number) : null;
    if (pa && pa[0]! <= 15 && pa[1]! <= 15 && pa[2]! >= 1 && pa[2]! <= 255) {
      const key = pa.join('.');
      if (takenAddr.has(key)) pending.push({ dev, reason: 'device_address_duplicate' });
      else {
        takenAddr.add(key);
        [dev.area, dev.line, dev.address] = pa as [number, number, number];
      }
    } else pending.push({ dev, reason: 'device_address' });

    let moduleCount = 0;
    let hiddenCount = 0;
    let noObject = 0;
    for (const r of rows) {
      const ga = gaIds.get(r.gaKey);
      if (!ga) continue;
      if (!r.object) {
        noObject++;
        continue;
      }
      const ref = app.refs.get(r.object.number);
      if (!ref) {
        if (app.moduleNumbers.has(r.object.number)) moduleCount++;
        else hiddenCount++;
        continue;
      }
      const list = dev.links.get(ref) ?? [];
      if (!list.includes(ga)) {
        list.push(ga);
        linkCount++;
      }
      dev.links.set(ref, list);
    }
    if (moduleCount)
      warnings.push({ code: 'links_module', device: device.name, count: moduleCount });
    if (hiddenCount)
      warnings.push({ code: 'links_hidden', device: device.name, count: hiddenCount });
    if (noObject) warnings.push({ code: 'links_no_object', device: device.name, count: noObject });
    devices.push(dev);
  }
  // Fehlende/doppelte physikalische Adressen in Linie 1.1 vergeben
  for (const { dev, reason } of pending) {
    let n = 1;
    while (takenAddr.has(`1.1.${n}`) && n < 255) n++;
    takenAddr.add(`1.1.${n}`);
    [dev.area, dev.line, dev.address] = [1, 1, n];
    warnings.push({ code: reason, device: dev.name, detail: `1.1.${n}` });
  }

  // Topologie
  const areas = new Map<number, Map<number, DevOut[]>>();
  for (const d of devices) {
    const lines = areas.get(d.area) ?? new Map<number, DevOut[]>();
    lines.set(d.line, [...(lines.get(d.line) ?? []), d]);
    areas.set(d.area, lines);
  }
  if (!areas.size) areas.set(1, new Map([[1, []]]));
  let lineNo = 0;
  let defaultLine = '';
  const topology = [...areas]
    .sort((a, b) => a[0] - b[0])
    .map(([area, lines], ai) => {
      const lx = [...lines]
        .sort((a, b) => a[0] - b[0])
        .map(([line, devs]) => {
          const id = `${iid}_L-${++lineNo}`;
          defaultLine ||= id;
          const dx = devs
            .sort((a, b) => a.address - b.address)
            .map((d) => {
              const refs = [...d.links]
                .map(
                  ([ref, gas]) =>
                    `                  <ComObjectInstanceRef${attrs({ RefId: ref, Links: gas.join(' ') })} />`,
                )
                .join('\n');
              const head = `              <DeviceInstance${attrs({
                Id: `${iid}_${d.id}`,
                Address: d.address,
                Name: d.name,
                ProductRefId: d.used.item.productId,
                Hardware2ProgramRefId: d.used.item.h2pId,
                Comment: '',
                Description: '',
                Puid: nextPuid(),
              })}`;
              return refs
                ? `${head}>\n                <ComObjectInstanceRefs>\n${refs}\n                </ComObjectInstanceRefs>\n              </DeviceInstance>`
                : `${head} />`;
            })
            .join('\n');
          const lh = `            <Line${attrs({
            Id: id,
            Address: line,
            Name: line === 0 ? 'Hauptlinie' : `Linie ${area}.${line}`,
            MediumTypeRefId: 'MT-0',
            Puid: nextPuid(),
          })}`;
          return dx ? `${lh}>\n${dx}\n            </Line>` : `${lh} />`;
        })
        .join('\n');
      return `          <Area${attrs({ Id: `${iid}_A-${ai + 1}`, Address: area, Name: `Bereich ${area}`, Puid: nextPuid() })}>\n${lx}\n          </Area>`;
    })
    .join('\n');

  // Gebäude
  let bp = 0;
  const space = (type: string, name: string, inner: string[], indent: string) => {
    const head = `${indent}<Space${attrs({ Type: type, Id: `${iid}_BP-${++bp}`, Name: name, Puid: nextPuid() })}`;
    return inner.length ? `${head}>\n${inner.join('\n')}\n${indent}</Space>` : `${head} />`;
  };
  const roomsXml = (floorId: string | null, indent: string) =>
    plan.rooms.filter((r) => r.floorId === floorId).map((r) => space('Room', r.name, [], indent));
  const floorsXml = plan.floors.map((f) =>
    space('Floor', f.name, roomsXml(f.id, '              '), '            '),
  );
  const looseRooms = roomsXml(null, '            ');
  const cabinets = new Map<string, DevOut[]>();
  for (const d of devices) {
    if (!d.cabinet) continue;
    cabinets.set(d.cabinet, [...(cabinets.get(d.cabinet) ?? []), d]);
  }
  const boards = [...cabinets].map(([name, devs]) =>
    space(
      'DistributionBoard',
      name,
      devs.map((d) => `              <DeviceInstanceRef${attrs({ RefId: `${iid}_${d.id}` })} />`),
      '            ',
    ),
  );
  const building = space(
    'Building',
    input.projectName,
    [...floorsXml, ...looseRooms, ...boards],
    '          ',
  );

  const head = (tag: string) =>
    `<KNX xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"${attrs(
      {
        CreatedBy: 'GA-Planer',
        ToolVersion: input.toolVersion,
      },
    )} xmlns="${KNXPROJ_NAMESPACE}">\n  <Project Id="${pid}">\n${tag}\n  </Project>\n</KNX>`;
  const zeroXml = xmlDoc(
    head(
      [
        '    <Installations>',
        `      <Installation${attrs({ Name: '', BCUKey: '4294967295', DefaultLine: defaultLine, IPRoutingLatencyTolerance: 2000 })}>`,
        `        <Topology>\n${topology}\n        </Topology>`,
        `        <Locations>\n${building}\n        </Locations>`,
        ranges.length
          ? `        <GroupAddresses>\n          <GroupRanges>\n${ranges.join('\n')}\n          </GroupRanges>\n        </GroupAddresses>`
          : '',
        '      </Installation>',
        '    </Installations>',
      ]
        .filter(Boolean)
        .join('\n'),
    ),
  );
  const projectXml = xmlDoc(
    head(
      `    <ProjectInformation${attrs({
        Name: input.projectName,
        GroupAddressStyle: three ? 'ThreeLevel' : 'TwoLevel',
        LastModified: now,
        ProjectStart: now,
        Comment: '',
        CompletionStatus: 'Editing',
        LastUsedPuid: puid,
        Guid: randomUUID(),
      })} />`,
    ),
  );

  // Archiv
  const enc = new TextEncoder();
  const zip: Zippable = {
    [`${pid}/project.xml`]: enc.encode(projectXml),
    [`${pid}/0.xml`]: enc.encode(zeroXml),
    // Platzhalter: die echte Signatur kann nur die ETS erzeugen
    [`${pid}.signature`]: new Uint8Array(0),
  };
  // Stammdaten aus der ersten Produktdatei (Datenformat wie das Projekt)
  const master = indexes[0]
    ? unzipSync(indexes[0].idx.data, { filter: (f) => f.name === 'knx_master.xml' })[
        'knx_master.xml'
      ]
    : undefined;
  zip['knx_master.xml'] =
    master ??
    enc.encode(xmlDoc(`<KNX xmlns="${KNXPROJ_NAMESPACE}">\n  <MasterData Version="0" />\n</KNX>`));

  // Herstellerdaten der verwendeten Geräte
  const byManufacturer = new Map<string, Map<KnxprodIndex, Set<KnxprodItem>>>();
  for (const d of devices) {
    const m = byManufacturer.get(d.used.idx.manufacturerId) ?? new Map();
    m.set(d.used.idx, (m.get(d.used.idx) ?? new Set()).add(d.used.item));
    byManufacturer.set(d.used.idx.manufacturerId, m);
  }
  for (const [mid, perFile] of byManufacturer) {
    const products = new Set<string>();
    const catalog = new Set<string>();
    const hwFiles: Uint8Array[] = [];
    const catFiles: Uint8Array[] = [];
    for (const [idx, items] of perFile) {
      const appFiles = new Set<string>();
      for (const it of items) {
        products.add(it.productId);
        catalog.add(`${it.h2pId}|${it.productId}`);
      }
      // alle Applikationen der verwendeten Hardware (Hardware2Program verweist darauf)
      for (const it of idx.items) {
        if ([...items].some((u) => u.product.id === it.productId || it.h2pId === u.h2pId))
          for (const a of it.appIds) appFiles.add(`${mid}/${a}.xml`);
      }
      const entries = unzipSync(idx.data, {
        filter: (f) =>
          f.name === `${mid}/Hardware.xml` ||
          f.name === `${mid}/Catalog.xml` ||
          f.name === `${mid}/Baggages.xml` ||
          f.name.startsWith(`${mid}/Baggages/`) ||
          appFiles.has(f.name),
      });
      for (const [raw, bytes] of Object.entries(entries)) {
        if (raw.endsWith('/')) continue;
        const name = zipName(raw);
        if (name === `${mid}/Hardware.xml`) hwFiles.push(bytes);
        else if (name === `${mid}/Catalog.xml`) catFiles.push(bytes);
        else if (!zip[name])
          zip[name] = /\.(zip|png|jpe?g|gif)$/i.test(name) ? [bytes, { level: 0 }] : bytes;
      }
    }
    // Hardware-Einträge derselben Hardware ergänzen (Produkte teilen sich die Hardware)
    zip[`${mid}/Hardware.xml`] = enc.encode(mergeHardware(hwFiles, products));
    if (catFiles.length) zip[`${mid}/Catalog.xml`] = enc.encode(mergeCatalog(catFiles, catalog));
  }

  return {
    zip: zipSync(zip, { level: 6, mtime: input.now ?? new Date() }),
    report: { addresses: gaCount, devices: devices.length, links: linkCount, warnings },
  };
}
