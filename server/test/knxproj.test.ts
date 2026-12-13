import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  autoAssign,
  deviceSchema,
  exampleGuideline,
  KNXPROJ_REPORT_HEADER,
  planSchema,
  type KnxprojReport,
  type Plan,
} from '@ga-planer/shared';
import { parseKnxprod } from '../src/services/knxprod.js';
import { buildKnxproj, zipName } from '../src/services/knxproj.js';
import {
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

/** Selbst erzeugte Produktdatei (Jalousieaktor 2fach, Kanäle über den Objektnamen) */
const NS = 'http://knx.org/xml/project/20';
const M = 'M-00FA';
const A = `${M}_A-0002-10-BEEF`;

const master = (ns = NS) => `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${ns}"><MasterData><Manufacturers>
<Manufacturer Id="${M}" Name="Muster Elektro GmbH" />
</Manufacturers></MasterData></KNX>`;

const hardware = (ns = NS) => `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${ns}"><ManufacturerData><Manufacturer RefId="${M}"><Hardware>
<Hardware Id="${M}_H-1" Name="Jalousieaktor 2fach">
  <Products><Product Id="${M}_H-1_P-1" Text="Shutter actuator 2-fold" OrderNumber="JA 2.10" WidthInMillimeter="36" /></Products>
  <Hardware2Programs><Hardware2Program Id="${M}_H-1_HP-1"><ApplicationProgramRef RefId="${A}" /></Hardware2Program></Hardware2Programs>
</Hardware>
<Hardware Id="${M}_H-2" Name="Anderes Gerät">
  <Products><Product Id="${M}_H-2_P-2" Text="Other" OrderNumber="XX 1" /></Products>
  <Hardware2Programs><Hardware2Program Id="${M}_H-2_HP-2"><ApplicationProgramRef RefId="${M}_A-0009-10-0000" /></Hardware2Program></Hardware2Programs>
</Hardware>
</Hardware>
<Languages><Language Identifier="de-DE">
<TranslationUnit RefId="${M}_H-1"><TranslationElement RefId="${M}_H-1_P-1"><Translation AttributeName="Text" Text="Jalousieaktor 2fach" /></TranslationElement></TranslationUnit>
<TranslationUnit RefId="${M}_H-2"><TranslationElement RefId="${M}_H-2_P-2"><Translation AttributeName="Text" Text="Anderes" /></TranslationElement></TranslationUnit>
</Language></Languages>
</Manufacturer></ManufacturerData></KNX>`;

const catalog = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><Catalog>
<CatalogSection Id="${M}_CS-1" Name="Shutter">
  <CatalogItem Id="${M}_CI-1" Name="Shutter" ProductRefId="${M}_H-1_P-1" Hardware2ProgramRefId="${M}_H-1_HP-1" />
</CatalogSection>
<CatalogSection Id="${M}_CS-2" Name="Other">
  <CatalogItem Id="${M}_CI-2" Name="Other" ProductRefId="${M}_H-2_P-2" Hardware2ProgramRefId="${M}_H-2_HP-2" />
</CatalogSection>
</Catalog></Manufacturer></ManufacturerData></KNX>`;

const obj = (n: number, text: string, func: string, dpt: string, write = true) =>
  `<ComObject Id="${A}_O-${n}" Name="o${n}" Text="${text}" Number="${n}" FunctionText="${func}" ObjectSize="1 Bit" WriteFlag="${write ? 'Enabled' : 'Disabled'}" TransmitFlag="${write ? 'Disabled' : 'Enabled'}" DatapointType="${dpt}" />`;
const objs = [
  obj(10, 'Kanal A:', 'Auf/Ab', 'DPST-1-8'),
  obj(11, 'Kanal A:', 'Stopp/Lamellenverstellung', 'DPST-1-7'),
  obj(12, 'Kanal A:', 'Position', 'DPST-5-1'),
  obj(20, 'Kanal B:', 'Auf/Ab', 'DPST-1-8'),
  obj(21, 'Kanal B:', 'Stopp/Lamellenverstellung', 'DPST-1-7'),
  obj(22, 'Kanal B:', 'Position', 'DPST-5-1'),
];
const nums = [10, 11, 12, 20, 21, 22];
const ref = (n: number) => `<ComObjectRefRef RefId="${A}_O-${n}_R-${n + 100}" />`;
const application = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><ApplicationPrograms>
<ApplicationProgram Id="${A}" Name="Shutters 2-fold" ApplicationVersion="18">
  <Static>
    <Parameters><Parameter Id="${A}_P-1" Name="Pos" Value="0" /></Parameters>
    <ParameterRefs><ParameterRef Id="${A}_P-1_R-1" RefId="${A}_P-1" /></ParameterRefs>
    <ComObjectTable>${objs.join('')}</ComObjectTable>
    <ComObjectRefs>${nums.map((n) => `<ComObjectRef Id="${A}_O-${n}_R-${n + 100}" RefId="${A}_O-${n}" />`).join('')}</ComObjectRefs>
  </Static>
  <Dynamic>
    <ParameterBlock Id="${A}_PB-2" Text="A">${ref(10)}${ref(11)}
      <choose ParamRefId="${A}_P-1_R-1"><when test="1">${ref(12)}</when></choose>
    </ParameterBlock>
    <ParameterBlock Id="${A}_PB-3" Text="B">${ref(20)}${ref(21)}
      <choose ParamRefId="${A}_P-1_R-1"><when test="1">${ref(22)}</when></choose>
    </ParameterBlock>
  </Dynamic>
</ApplicationProgram>
</ApplicationPrograms></Manufacturer></ManufacturerData></KNX>`;

function knxprod(ns = NS): Uint8Array {
  return zipSync({
    'knx_master.xml': strToU8(master(ns)),
    [`${M}/Hardware.xml`]: strToU8(hardware(ns)),
    [`${M}/Catalog.xml`]: strToU8(catalog),
    [`${M}/${A}.xml`]: strToU8(application),
    [`${M}/Baggages/Bild.png`]: new Uint8Array([1, 2, 3]),
    [`${M}.signature`]: strToU8('x'),
  });
}

function samplePlan(physicalAddress = '1.2.7'): Plan {
  const ex = exampleGuideline();
  const fn = { ...ex.functions.find((f) => f.name === 'Jalousie')!, sourceId: null };
  const product = parseKnxprod(knxprod()).products.find((p) => p.orderNumber === 'JA 2.10')!;
  const plan = planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions: [{ id: 'j', template: fn, count: 2, roomId: 'wz' }],
    devices: [
      deviceSchema.parse({
        id: 'ja1',
        type: 'blind',
        name: 'JA1',
        cabinet: 'UV EG',
        article: product.orderNumber,
        physicalAddress,
        channels: [null, null],
        profile: product.profile,
      }),
    ],
  });
  autoAssign(plan);
  return plan;
}

const files = (zip: Uint8Array) => unzipSync(zip);
const text = (f: Record<string, Uint8Array>, name: string) => strFromU8(f[name]!);

describe('buildKnxproj', () => {
  it('erzeugt Projekt mit Gebäude, Gruppenadressen, Aktor und Verknüpfungen', () => {
    const out = buildKnxproj({
      plan: samplePlan(),
      projectName: 'EFH <Muster>',
      files: { 'aktor.knxprod': knxprod() },
      toolVersion: '1.2.3',
    });
    const f = files(out.zip);
    const names = Object.keys(f);
    const pid = names.find((n) => /^P-[0-9A-F]{4}\/0\.xml$/.test(n))!.split('/')[0]!;
    expect(names).toEqual(
      expect.arrayContaining([
        `${pid}/project.xml`,
        `${pid}.signature`,
        'knx_master.xml',
        `${M}/Hardware.xml`,
        `${M}/Catalog.xml`,
        `${M}/${A}.xml`,
        `${M}/Baggages/Bild.png`,
      ]),
    );
    expect(names).not.toContain(`${M}.signature`);

    const project = text(f, `${pid}/project.xml`);
    expect(project).toContain(`xmlns="${NS}"`);
    expect(project).toContain('Name="EFH &lt;Muster&gt;"');
    expect(project).toContain('GroupAddressStyle="ThreeLevel"');

    const zero = text(f, `${pid}/0.xml`);
    // Gruppenadresse 2/1/0 = 2·2048 + 1·256 + 0
    expect(zero).toMatch(
      /<GroupAddress Id="P-[0-9A-F]{4}-0_GA-1" Address="4352" Name="[^"]+" DatapointType="DPST-1-8"/,
    );
    expect(zero).toContain('RangeStart="4096" RangeEnd="6143" Name="Jalousie"');
    expect(zero).toContain('<Area Id=');
    expect(zero).toMatch(/<Line [^>]*Address="2"/);
    expect(zero).toMatch(
      new RegExp(
        `<DeviceInstance [^>]*Address="7" Name="JA1" ProductRefId="${M}_H-1_P-1" Hardware2ProgramRefId="${M}_H-1_HP-1"`,
      ),
    );
    // Auf/Ab und Stopp beider Kanäle verknüpft, Position (erst nach Parametrierung sichtbar) nicht
    expect(zero).toContain('<ComObjectInstanceRef RefId="O-10_R-110" Links="GA-1" />');
    expect(zero).toContain('<ComObjectInstanceRef RefId="O-11_R-111" Links="GA-2" />');
    expect(zero).toMatch(/<ComObjectInstanceRef RefId="O-20_R-120" Links="GA-\d+" \/>/);
    expect(zero).not.toContain('O-12_R-112');
    expect(zero).toContain('<Space Type="Room"');
    expect(zero).toMatch(
      /<Space Type="DistributionBoard" [^>]*Name="UV EG"[^>]*>\s*<DeviceInstanceRef/,
    );

    // Herstellerdaten auf das verwendete Gerät gekürzt
    const hw = text(f, `${M}/Hardware.xml`);
    expect(hw).toContain(`${M}_H-1_P-1`);
    expect(hw).not.toContain(`${M}_H-2`);
    const cat = text(f, `${M}/Catalog.xml`);
    expect(cat).toContain(`${M}_CI-1`);
    expect(cat).not.toContain(`${M}_CS-2`);

    expect(out.report).toMatchObject({ devices: 1, links: 4 });
    expect(out.report.addresses).toBeGreaterThan(4);
    expect(out.report.warnings).toEqual([
      { code: 'links_hidden', device: 'JA1', count: 2 },
      // Lamellen und Rückmeldungen gibt es im Testgerät nicht
      { code: 'links_no_object', device: 'JA1', count: 6 },
    ]);
  });

  it('meldet fehlende Produktdateien, alte Datenformate und vergibt Adressen', () => {
    const plan = samplePlan('');
    const none = buildKnxproj({ plan, projectName: 'P', files: {}, toolVersion: '1' });
    expect(none.report.devices).toBe(0);
    expect(none.report.warnings).toEqual([
      { code: 'device_no_product', device: 'JA1', detail: 'JA 2.10' },
    ]);
    expect(Object.keys(files(none.zip))).toContain('knx_master.xml');

    const old = buildKnxproj({
      plan,
      projectName: 'P',
      files: {
        'alt.knxprod': knxprod('http://knx.org/xml/project/11'),
        'x.knxprod': strToU8('nö'),
      },
      toolVersion: '1',
    });
    expect(old.report.warnings.map((w) => w.code)).toEqual([
      'file_schema',
      'file_invalid',
      'device_no_product',
    ]);

    const ok = buildKnxproj({ plan, projectName: 'P', files: { a: knxprod() }, toolVersion: '1' });
    expect(ok.report.warnings).toContainEqual({
      code: 'device_address',
      device: 'JA1',
      detail: '1.1.1',
    });
  });

  it('liest CP437-Dateinamen aus Herstellerarchiven richtig', () => {
    expect(zipName('Ger\u0084tezertifikat Geh\u0084use.png')).toBe('Gerätezertifikat Gehäuse.png');
    expect(zipName('Größe.png')).toBe('Größe.png');
  });
});

describe('Export als ETS-Projekt (Route)', () => {
  let t: TestApp;
  let a: CompanyFixture;
  beforeEach(async () => {
    t = await createTestApp();
    a = await createCompanyFixture(t.app, await setupAdmin(t.app), 'Firma A');
  });
  afterEach(async () => {
    await t.close();
  });

  it('liefert die Projektdatei mit Bericht; ohne Zugriff kein Export', async () => {
    const p = (await a.member.post('/api/projects', { name: 'EFH Müller' })).json();
    const saved = await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      plan: samplePlan(),
      revision: 0,
    });
    expect(saved.statusCode, saved.body).toBe(200);

    const upload = Buffer.from(zipSync({ 'aktor.knxprod': knxprod() }, { level: 0 }));
    const res = await a.member.request('POST', `/api/projects/${p.id}/export/knxproj`, upload, {
      'content-type': 'application/zip',
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-disposition']).toContain('efh-mueller.knxproj');
    const report = JSON.parse(
      decodeURIComponent(String(res.headers[KNXPROJ_REPORT_HEADER])),
    ) as KnxprojReport;
    expect(report).toMatchObject({ devices: 1, links: 4 });
    expect(Object.keys(unzipSync(res.rawPayload))).toContain('knx_master.xml');

    // ohne Produktdateien: nur Gebäude und Gruppenadressen
    const empty = await a.member.request(
      'POST',
      `/api/projects/${p.id}/export/knxproj`,
      Buffer.alloc(0),
      { 'content-type': 'application/zip' },
    );
    expect(empty.statusCode, empty.body).toBe(200);

    const bad = await a.member.request(
      'POST',
      `/api/projects/${p.id}/export/knxproj`,
      Buffer.from('kein zip'),
      { 'content-type': 'application/zip' },
    );
    expect(bad.json().code).toBe('knxproj_upload_invalid');

    const other = await a.admin.request('POST', `/api/projects/${p.id}/export/knxproj`, upload, {
      'content-type': 'application/zip',
    });
    expect(other.statusCode).toBe(404);
  });
});
