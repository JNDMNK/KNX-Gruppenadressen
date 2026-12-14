import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  autoAssign,
  deviceSchema,
  exampleGuideline,
  KNXPROJ_REPORT_HEADER,
  planSchema,
  type EtsProjectInfo,
  type KnxprojReport,
  type Plan,
} from '@ga-planer/shared';
import {
  EtsProjectError,
  etsProjectInfo,
  mergeIntoEtsProject,
  readEtsProject,
} from '../src/services/etsproj.js';
import {
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

/** Selbst erzeugtes ETS-Projekt mit einem Schaltaktor, dessen Kanäle Module sind */
const NS = 'http://knx.org/xml/project/20';
const M = 'M-00FA';
const A = `${M}_A-0001-10-ABCD`;
const MD = `${A}_MD-1`;

const master = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><MasterData><Manufacturers>
<Manufacturer Id="${M}" Name="Muster Elektro GmbH" />
</Manufacturers></MasterData></KNX>`;

const hardware = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><Hardware>
<Hardware Id="${M}_H-1" Name="Schaltaktor 2fach 16 A REG">
  <Products><Product Id="${M}_H-1_P-1" Text="Switch actuator 2-fold" OrderNumber="SA 2.16" WidthInMillimeter="36" /></Products>
  <Hardware2Programs><Hardware2Program Id="${M}_H-1_HP-1"><ApplicationProgramRef RefId="${A}" /></Hardware2Program></Hardware2Programs>
</Hardware>
</Hardware>
<Languages><Language Identifier="de-DE"><TranslationUnit RefId="${M}_H-1">
<TranslationElement RefId="${M}_H-1_P-1"><Translation AttributeName="Text" Text="Schaltaktor 2fach" /></TranslationElement>
</TranslationUnit></Language></Languages>
</Manufacturer></ManufacturerData></KNX>`;

const catalog = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><Catalog>
<CatalogSection Id="${M}_CS-1" Name="Binary output">
  <CatalogItem Id="${M}_CI-1" Name="Switch" ProductRefId="${M}_H-1_P-1" Hardware2ProgramRefId="${M}_H-1_HP-1" />
</CatalogSection>
</Catalog></Manufacturer></ManufacturerData></KNX>`;

const application = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><ApplicationPrograms>
<ApplicationProgram Id="${A}" Name="Switch 2" ApplicationVersion="18">
  <Static>
    <Parameters>
      <Parameter Id="${A}_P-1" Name="Kanäle" Value="2" />
      <Union SizeInBit="8"><Parameter Id="${A}_P-2" Name="Zentral" Value="0" /></Union>
    </Parameters>
    <ParameterRefs>
      <ParameterRef Id="${A}_P-1_R-1" RefId="${A}_P-1" />
      <ParameterRef Id="${A}_P-2_R-2" RefId="${A}_P-2" />
    </ParameterRefs>
    <ComObjectTable>
      <ComObject Id="${A}_O-1" Name="Zentral" Text="Zentral" Number="1" FunctionText="Schalten" ObjectSize="1 Bit" WriteFlag="Enabled" TransmitFlag="Disabled" DatapointType="DPST-1-1" />
    </ComObjectTable>
    <ComObjectRefs><ComObjectRef Id="${A}_O-1_R-1" RefId="${A}_O-1" /></ComObjectRefs>
  </Static>
  <ModuleDefs>
    <ModuleDef Id="${MD}" Name="Kanal">
      <Arguments>
        <Argument Id="${MD}_A-1" Name="ObjBase" />
        <Argument Id="${MD}_A-2" Name="Nr" Type="Text" />
      </Arguments>
      <Static>
        <Parameters><Parameter Id="${MD}_P-1" Name="Sperre" Value="0" /></Parameters>
        <ParameterRefs><ParameterRef Id="${MD}_P-1_R-1" RefId="${MD}_P-1" /></ParameterRefs>
        <ComObjects>
          <ComObject Id="${MD}_O-0" Name="S" Text="" Number="0" FunctionText="" ObjectSize="1 Bit" WriteFlag="Enabled" TransmitFlag="Disabled" BaseNumber="${MD}_A-1" />
          <ComObject Id="${MD}_O-1" Name="RM" Text="" Number="1" FunctionText="" ObjectSize="1 Bit" WriteFlag="Disabled" TransmitFlag="Enabled" BaseNumber="${MD}_A-1" />
          <ComObject Id="${MD}_O-2" Name="Sp" Text="" Number="2" FunctionText="" ObjectSize="1 Bit" WriteFlag="Enabled" TransmitFlag="Disabled" BaseNumber="${MD}_A-1" />
        </ComObjects>
        <ComObjectRefs>
          <ComObjectRef Id="${MD}_O-0_R-1" RefId="${MD}_O-0" Text="Output {{Nr}} ({{0:...}})" FunctionText="Switch" DatapointType="DPST-1-1" />
          <ComObjectRef Id="${MD}_O-1_R-2" RefId="${MD}_O-1" Text="Output {{Nr}}" FunctionText="Switch status" DatapointType="DPST-1-1" />
          <ComObjectRef Id="${MD}_O-2_R-3" RefId="${MD}_O-2" Text="Output {{Nr}}" FunctionText="Disable" DatapointType="DPST-1-3" />
        </ComObjectRefs>
      </Static>
      <Dynamic>
        <Channel Id="${MD}_CH-1" Name="K" Text="Kanal {{Nr}}">
          <ParameterBlock Id="${MD}_PB-1" Name="Allgemein">
            <ParameterRefRef RefId="${MD}_P-1_R-1" />
            <ComObjectRefRef RefId="${MD}_O-0_R-1" />
            <ComObjectRefRef RefId="${MD}_O-1_R-2" />
            <choose ParamRefId="${MD}_P-1_R-1">
              <when test="1"><ComObjectRefRef RefId="${MD}_O-2_R-3" /></when>
            </choose>
          </ParameterBlock>
        </Channel>
      </Dynamic>
    </ModuleDef>
  </ModuleDefs>
  <Dynamic>
    <ChannelIndependentBlock>
      <ParameterBlock Id="${A}_PB-1" Name="Allgemein">
        <choose ParamRefId="${A}_P-2_R-2"><when test="1"><ComObjectRefRef RefId="${A}_O-1_R-1" /></when></choose>
      </ParameterBlock>
    </ChannelIndependentBlock>
    <choose ParamRefId="${A}_P-1_R-1">
      <when test="&gt;=1"><Module Id="${MD}_M-1" RefId="${MD}"><NumericArg RefId="${MD}_A-1" Value="10" /><TextArg RefId="${MD}_A-2" Value="A" /></Module></when>
      <when test="&gt;=2"><Module Id="${MD}_M-2" RefId="${MD}"><NumericArg RefId="${MD}_A-1" Value="20" /><TextArg RefId="${MD}_A-2" Value="B" /></Module></when>
      <when test="&gt;=3"><Module Id="${MD}_M-3" RefId="${MD}"><NumericArg RefId="${MD}_A-1" Value="30" /><TextArg RefId="${MD}_A-2" Value="C" /></Module></when>
    </choose>
  </Dynamic>
</ApplicationProgram>
</ApplicationPrograms>
<Languages><Language Identifier="de-DE"><TranslationUnit RefId="${A}">
  <TranslationElement RefId="${MD}_O-0_R-1"><Translation AttributeName="Text" Text="Ausgang {{Nr}} ({{0:...}})" /><Translation AttributeName="FunctionText" Text="Schalten" /></TranslationElement>
  <TranslationElement RefId="${MD}_O-1_R-2"><Translation AttributeName="FunctionText" Text="Rückmeldung Schalten" /></TranslationElement>
</TranslationUnit></Language></Languages>
</Manufacturer></ManufacturerData></KNX>`;

const P = 'P-0AB1';
const zero = (ns = NS) => `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${ns}" CreatedBy="ETS6"><Project Id="${P}"><Installations><Installation Name="" InstallationId="0">
<Topology><Area Id="${P}-0_A-1" Address="1" Name="Bereich" Puid="2">
<Line Id="${P}-0_L-1" Address="1" Name="Linie" Puid="3"><Segment Id="${P}-0_S-1" Number="0" Puid="4">
<DeviceInstance Id="${P}-0_DI-1" Name="SA Küche" ProductRefId="${M}_H-1_P-1" Hardware2ProgramRefId="${M}_H-1_HP-1" Address="5" Puid="10">
  <ParameterInstanceRefs><ParameterInstanceRef RefId="${A.slice(M.length + 1)}_P-1_R-1" Value="2" /></ParameterInstanceRefs>
  <ModuleInstances>
    <ModuleInstance Id="MD-1_M-1_MI-1" RefId="MD-1_M-1"><Arguments><Argument RefId="MD-1_A-1" Value="10" /></Arguments></ModuleInstance>
    <ModuleInstance Id="MD-1_M-2_MI-1" RefId="MD-1_M-2"><Arguments><Argument RefId="MD-1_A-1" Value="20" /></Arguments></ModuleInstance>
  </ModuleInstances>
  <GroupObjectTree GroupObjectInstances="O-1_R-1">
    <Nodes>
      <Node Type="Channel" RefId="MD-1_M-1_MI-1_CH-1" GroupObjectInstances="MD-1_M-1_MI-1_O-0_R-1 MD-1_M-1_MI-1_O-1_R-2" />
      <Node Type="Channel" RefId="MD-1_M-2_MI-1_CH-1" GroupObjectInstances="MD-1_M-2_MI-1_O-0_R-1 MD-1_M-2_MI-1_O-1_R-2" />
    </Nodes>
  </GroupObjectTree>
</DeviceInstance>
</Segment></Line></Area></Topology>
<Locations><Space Type="Building" Id="${P}-0_BP-1" Name="Haus" Puid="5" /></Locations>
</Installation></Installations></Project></KNX>`;

const projectXml = `\uFEFF<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><Project Id="${P}"><ProjectInformation Name="Testhaus" LastUsedPuid="40" /></Project></KNX>`;

function etsProject(opts: { ns?: string; protect?: boolean } = {}): Uint8Array {
  const project: Record<string, Uint8Array> = opts.protect
    ? { [`${P}.zip`]: strToU8('x') }
    : {
        [`${P}/0.xml`]: strToU8(zero(opts.ns)),
        [`${P}/project.xml`]: strToU8(projectXml),
      };
  return zipSync({
    ...project,
    [`${P}.signature`]: strToU8('sig'),
    [`${P}.certificate`]: strToU8('cert'),
    'knx_master.xml': strToU8(master),
    [`${M}/Hardware.xml`]: strToU8(hardware),
    [`${M}/Catalog.xml`]: strToU8(catalog),
    [`${M}/${A}.xml`]: strToU8(application),
    [`${M}.signature`]: strToU8('x'),
  });
}

function planFor(info: EtsProjectInfo): Plan {
  const ex = exampleGuideline();
  const fn = { ...ex.functions.find((f) => f.name === 'Licht schalten')!, sourceId: null };
  const d = info.devices[0]!;
  const plan = planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'k', floorId: 'eg', name: 'Küche', short: 'KÜ', middleGroup: 2 }],
    positions: [{ id: 'l', template: fn, count: 2, roomId: 'k' }],
    devices: [
      deviceSchema.parse({
        id: 'sa',
        type: d.type,
        name: 'SA1',
        physicalAddress: d.physicalAddress,
        channels: Array(d.channels).fill(null),
        profile: d.profile,
      }),
      deviceSchema.parse({
        id: 'x',
        type: 'switch',
        name: 'Fehlt',
        physicalAddress: '1.1.99',
        channels: [null],
      }),
    ],
  });
  autoAssign(plan);
  return plan;
}

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof EtsProjectError ? e.code : String(e);
  }
  return null;
};

describe('ETS-Projekt lesen', () => {
  it('liest Geräte mit den sichtbaren Objekten aus Modulinstanzen', () => {
    const info = etsProjectInfo(readEtsProject(etsProject()));
    expect(info).toMatchObject({ projectName: 'Testhaus', schema: 20, groupAddresses: 0 });
    expect(info.devices).toHaveLength(1);
    const d = info.devices[0]!;
    expect(d).toMatchObject({
      physicalAddress: '1.1.5',
      name: 'SA Küche',
      manufacturer: 'Muster Elektro GmbH',
      orderNumber: 'SA 2.16',
      te: 2,
      type: 'switch',
      channels: 2,
    });
    expect(d.profile!.channels.map((c) => c.label)).toEqual(['Kanal A', 'Kanal B']);
    // Objektnummern über das Basisargument der Modulinstanz, Sperre ist ausgeblendet
    expect(d.profile!.channels[0]!.objects.map((o) => [o.number, o.text, o.func])).toEqual([
      [10, 'Ausgang A', 'Schalten'],
      [11, 'Output A', 'Rückmeldung Schalten'],
    ]);
    expect(d.profile!.channels[1]!.objects.map((o) => o.number)).toEqual([20, 21]);
  });

  it('lehnt ungültige, geschützte und zu alte Projekte ab', () => {
    expect(code(() => readEtsProject(strToU8('kein zip')))).toBe('ets_invalid');
    expect(code(() => readEtsProject(zipSync({ 'a.txt': strToU8('x') })))).toBe('ets_invalid');
    expect(code(() => readEtsProject(etsProject({ protect: true })))).toBe(
      'ets_password_protected',
    );
    expect(code(() => readEtsProject(etsProject({ ns: 'http://knx.org/xml/project/14' })))).toBe(
      'ets_schema_unsupported',
    );
  });
});

describe('Verknüpfungen ins ETS-Projekt schreiben', () => {
  it('legt Gruppenadressen an, verknüpft Modulobjekte und entfernt die Signatur', () => {
    const data = readEtsProject(etsProject());
    const plan = planFor(etsProjectInfo(data));
    const out = mergeIntoEtsProject(data, plan);
    expect(out.report.devices).toBe(1);
    expect(out.report.links).toBeGreaterThanOrEqual(4);
    expect(out.report.addresses).toBeGreaterThanOrEqual(4);
    expect(out.report.warnings).toEqual([]);

    const f = unzipSync(out.zip);
    expect(Object.keys(f)).not.toContain(`${P}.signature`);
    expect(Object.keys(f)).not.toContain(`${P}.certificate`);
    expect(Object.keys(f)).toContain(`${M}/${A}.xml`);
    const xml = strFromU8(f[`${P}/0.xml`]!);
    expect(xml).toMatch(/<ComObjectInstanceRef RefId="MD-1_M-1_MI-1_O-0_R-1" Links="GA-\d+" \/>/);
    expect(xml).toMatch(/<ComObjectInstanceRef RefId="MD-1_M-2_MI-1_O-1_R-2" Links="GA-\d+" \/>/);
    // Reihenfolge der ETS: Objektverweise nach den Parametern, vor den Modulinstanzen
    expect(xml.indexOf('<ComObjectInstanceRefs>')).toBeGreaterThan(
      xml.indexOf('</ParameterInstanceRefs>'),
    );
    expect(xml.indexOf('<ComObjectInstanceRefs>')).toBeLessThan(xml.indexOf('<ModuleInstances>'));
    // Hauptgruppe 1 (Licht) mit Mittelgruppe 1/1 (Geschoss) als Bereich
    expect(xml).toMatch(/<GroupRange Id="P-0AB1-0_GR-1" RangeStart="2048" RangeEnd="4095"/);
    expect(xml).toMatch(/<GroupRange Id="P-0AB1-0_GR-2" RangeStart="2304" RangeEnd="2559"/);
    expect(xml).toMatch(/<GroupAddress Id="P-0AB1-0_GA-1" Address="2304" /);
    // Puids werden über LastUsedPuid fortgesetzt
    expect(xml).toContain('Puid="41"');
    const project = strFromU8(f[`${P}/project.xml`]!);
    expect([...f[`${P}/project.xml`]!.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(Number(/LastUsedPuid="(\d+)"/.exec(project)![1])).toBe(40 + out.report.addresses + 2);

    // erneut eingelesen: Gruppenadressen bekannt, nichts doppelt
    const again = readEtsProject(out.zip);
    expect(again.groupAddresses.size).toBe(out.report.addresses);
    const second = mergeIntoEtsProject(again, plan, { keepSignature: true });
    expect(second.report).toMatchObject({ addresses: 0, links: 0 });
    expect(Object.keys(unzipSync(second.zip))).toEqual(expect.arrayContaining([`${P}/0.xml`]));

    // Gerät mit anderer physikalischer Adresse: wird gemeldet, nicht verknüpft
    const moved = structuredClone(plan);
    moved.devices[0]!.physicalAddress = '1.1.42';
    const none = mergeIntoEtsProject(readEtsProject(etsProject()), moved);
    expect(none.report).toMatchObject({ devices: 0, links: 0, addresses: 0 });
    expect(none.report.warnings).toEqual([
      { code: 'device_not_in_ets', device: 'SA1', detail: '1.1.42' },
    ]);

    const kept = mergeIntoEtsProject(readEtsProject(etsProject()), plan, { keepSignature: true });
    expect(Object.keys(unzipSync(kept.zip))).toContain(`${P}.signature`);
  });
});

describe('ETS-Projekt (Routen)', () => {
  let t: TestApp;
  let a: CompanyFixture;
  beforeEach(async () => {
    t = await createTestApp();
    a = await createCompanyFixture(t.app, await setupAdmin(t.app), 'Firma A');
  });
  afterEach(async () => {
    await t.close();
  });

  it('liest das Projekt ein und schreibt die Verknüpfungen zurück', async () => {
    const p = (await a.member.post('/api/projects', { name: 'EFH Müller' })).json();
    const upload = Buffer.from(etsProject());
    const headers = { 'content-type': 'application/octet-stream' };
    const read = await a.member.request(
      'POST',
      `/api/projects/${p.id}/import/ets`,
      upload,
      headers,
    );
    expect(read.statusCode, read.body).toBe(200);
    const info = read.json() as EtsProjectInfo;
    expect(info.devices[0]!.physicalAddress).toBe('1.1.5');

    const saved = await a.member.request('PUT', `/api/projects/${p.id}/plan`, {
      plan: planFor(info),
      revision: 0,
    });
    expect(saved.statusCode, saved.body).toBe(200);

    const res = await a.member.request(
      'POST',
      `/api/projects/${p.id}/export/ets-merge?keepSignature=0`,
      upload,
      headers,
    );
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['content-disposition']).toContain('.knxproj');
    const report = JSON.parse(
      decodeURIComponent(String(res.headers[KNXPROJ_REPORT_HEADER])),
    ) as KnxprojReport;
    expect(report.devices).toBe(1);
    expect(Object.keys(unzipSync(res.rawPayload))).not.toContain(`${P}.signature`);

    const bad = await a.member.request(
      'POST',
      `/api/projects/${p.id}/import/ets`,
      Buffer.from('nö'),
      headers,
    );
    expect(bad.statusCode).toBe(400);
    expect(bad.json().code).toBe('ets_invalid');

    const other = await a.admin.request(
      'POST',
      `/api/projects/${p.id}/import/ets`,
      upload,
      headers,
    );
    expect(other.statusCode).toBe(404);
  });
});
