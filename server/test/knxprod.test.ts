import { zipSync, strToU8 } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { guessType, parseKnxprod, substText } from '../src/services/knxprod.js';
import {
  createCompanyFixture,
  createTestApp,
  setupAdmin,
  type CompanyFixture,
  type TestApp,
} from './helpers.js';

/** Minimale, selbst erzeugte Produktdatei im Aufbau einer echten .knxprod */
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
<Hardware Id="${M}_H-1" Name="Schaltaktor 2fach 16 A REG" BusCurrent="7.5">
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

function knxprod(): Uint8Array {
  return zipSync({
    'knx_master.xml': strToU8(master),
    [`${M}/Hardware.xml`]: strToU8(hardware),
    [`${M}/Catalog.xml`]: strToU8(catalog),
    [`${M}/${A}.xml`]: strToU8(application),
    [`${M}.signature`]: strToU8('x'),
  });
}

describe('parseKnxprod', () => {
  it('Systemgeräte: alle Funktionsblöcke inkl. Geräteobjekte und Allocator-Nummern', () => {
    const hw = hardware.replace('Schaltaktor 2fach 16 A REG', 'IP-Router REG');
    const app = application
      .replace(
        '<ComObjectTable>',
        `<Allocators><Allocator Id="${A}_L-1" Name="Base" Start="40" maxInclusive="60" /></Allocators><ComObjectTable>`,
      )
      .replace(
        `<NumericArg RefId="${MD}_A-1" Value="20" />`,
        `<NumericArg RefId="${MD}_A-1" AllocatorRefId="${A}_L-1" />`,
      )
      .replace(
        `<Argument Id="${MD}_A-1" Name="ObjBase" />`,
        `<Argument Id="${MD}_A-1" Name="ObjBase" Allocates="3" />`,
      );
    const file = zipSync({
      'knx_master.xml': strToU8(master),
      [`${M}/Hardware.xml`]: strToU8(hw.replace('Schaltaktor 2fach', 'IP-Router')),
      [`${M}/Catalog.xml`]: strToU8(catalog),
      [`${M}/${A}.xml`]: strToU8(app),
    });
    const p = parseKnxprod(file).products[0]!;
    expect(p.type).toBe('system');
    expect(p.channels).toBe(0);
    const blocks = p.profile.channels.map((c) => [c.label, c.objects.map((o) => o.number)]);
    expect(blocks).toEqual([
      ['Allgemein', [1]],
      ['Kanal A', [10, 11, 12]],
      ['Kanal B', [40, 41, 42]],
    ]);
    // Allocator: weitere Instanzen im Abstand von Allocates (feste Nummern ohne Schrittweite)
    expect(p.profile.channels[1]!.objects.map((o) => o.step)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(p.profile.channels[2]!.objects.map((o) => o.step)).toEqual([3, 3, 3]);
    // Geräteobjekt "Zentral" ist erst nach Parametrierung sichtbar
    expect(p.profile.channels[0]!.objects[0]).toMatchObject({ text: 'Zentral', visible: false });
  });

  it('lässt Platzhalter ohne Standardtext weg', () => {
    expect(substText('[S1.1] {{0:...}} - Eingang', null, new Map())).toBe('[S1.1] - Eingang');
    expect(substText('Kanal {{0:…}}', null, new Map())).toBe('Kanal');
    expect(substText('Kanal {{0:Licht}}', null, new Map())).toBe('Kanal Licht');
  });

  it('führt ein Produkt aus mehreren Katalog-Rubriken nur einmal', () => {
    const twice = catalog.replace(
      '</Catalog>',
      `<CatalogSection Id="${M}_CS-2" Name="Weitere">
  <CatalogItem Id="${M}_CI-2" Name="Switch" ProductRefId="${M}_H-1_P-1" Hardware2ProgramRefId="${M}_H-1_HP-1" />
</CatalogSection></Catalog>`,
    );
    const file = zipSync({
      'knx_master.xml': strToU8(master),
      [`${M}/Hardware.xml`]: strToU8(hardware),
      [`${M}/Catalog.xml`]: strToU8(twice),
      [`${M}/${A}.xml`]: strToU8(application),
    });
    const r = parseKnxprod(file);
    expect(r.products).toHaveLength(1);
    expect(new Set(r.products.map((p) => p.key)).size).toBe(1);
  });

  it('liest Produkt, Breite und die Objekte der aktiven Kanäle', () => {
    const r = parseKnxprod(knxprod());
    expect(r.manufacturer).toBe('Muster Elektro GmbH');
    expect(r.products).toHaveLength(1);
    const p = r.products[0]!;
    expect(p).toMatchObject({
      name: 'Schaltaktor 2fach',
      orderNumber: 'SA 2.16',
      te: 2,
      busMa: 7.5,
      type: 'switch',
      channels: 2,
    });
    expect(p.profile.application).toBe('Switch 2 v1.2');
    // Nur die zwei aktiven Kanäle (Parameter "Kanäle" = 2), Nummern = Basis + Objektnummer
    expect(p.profile.channels.map((c) => c.label)).toEqual(['Kanal A', 'Kanal B']);
    expect(p.profile.channels[0]!.objects).toEqual([
      {
        number: 10,
        text: 'Ausgang A',
        func: 'Schalten',
        dpt: 'DPST-1-1',
        size: '1 Bit',
        dir: 'in',
        visible: true,
      },
      expect.objectContaining({
        number: 11,
        func: 'Rückmeldung Schalten',
        dir: 'out',
        visible: true,
      }),
      // erst nach Parametrierung sichtbar
      expect.objectContaining({ number: 12, func: 'Disable', dpt: 'DPST-1-3', visible: false }),
    ]);
    expect(p.profile.channels[1]!.objects[0]).toMatchObject({ number: 20, text: 'Ausgang B' });
  });

  it('akzeptiert eine ZIP-Datei mit einer .knxprod darin und lehnt anderes ab', () => {
    const wrapped = zipSync({ 'Aktor.knxprod': knxprod() });
    expect(parseKnxprod(wrapped).products).toHaveLength(1);
    expect(() => parseKnxprod(strToU8('kein zip'))).toThrow('knxprod_invalid');
    expect(() => parseKnxprod(zipSync({ 'a.txt': strToU8('x') }))).toThrow('knxprod_invalid');
  });
});

describe('Katalog-Import aus KNX-Produktdatei', () => {
  let t: TestApp;
  let a: CompanyFixture;
  beforeEach(async () => {
    t = await createTestApp();
    a = await createCompanyFixture(t.app, await setupAdmin(t.app), 'Firma A');
  });
  afterEach(async () => {
    await t.close();
  });

  it('Datei hochladen, Produkte übernehmen, Profil abrufen; erneuter Import aktualisiert', async () => {
    const up = await a.member.request('POST', '/api/catalog/knxprod', Buffer.from(knxprod()), {
      'content-type': 'application/octet-stream',
    });
    expect(up.statusCode, up.body).toBe(200);
    const prod = up.json().products[0];
    const item = {
      manufacturer: 'Muster',
      name: prod.name,
      article: prod.orderNumber,
      type: prod.type,
      channels: prod.channels,
      te: prod.te,
      busMa: prod.busMa,
      profile: prod.profile,
    };
    const imp = await a.member.post('/api/catalog/knxprod/import', { items: [item] });
    expect(imp.json()).toEqual({ created: 1, updated: 0 });

    const list = (await a.member.get('/api/catalog')).json().items;
    expect(list[0]).toMatchObject({
      article: 'SA 2.16',
      te: 2,
      busMa: 7.5,
      profileInfo: { application: 'Switch 2 v1.2', channels: 2, objects: 6 },
    });
    expect(list[0].profile).toBeUndefined();
    const profile = (await a.member.get(`/api/catalog/${list[0].id}/profile`)).json();
    expect(profile.channels[1].objects[0].number).toBe(20);

    // Preis von Hand ergänzen, dann erneut importieren: Preis bleibt, Profil wird ersetzt
    await a.member.request('PUT', `/api/catalog/${list[0].id}`, {
      ...item,
      te: 2,
      priceBuy: 50,
      priceList: 80,
      description: 'eigene Notiz',
    });
    const again = await a.member.post('/api/catalog/knxprod/import', { items: [item] });
    expect(again.json()).toEqual({ created: 0, updated: 1 });
    const after = (await a.member.get('/api/catalog')).json().items[0];
    expect(after).toMatchObject({ priceList: 80, description: 'eigene Notiz' });
    expect(after.profileInfo.channels).toBe(2);

    const bad = await a.member.request('POST', '/api/catalog/knxprod', Buffer.from('nope'), {
      'content-type': 'application/octet-stream',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toBe('knxprod_invalid');
  });
});

describe('parseKnxprod: Aufbau anderer Hersteller', () => {
  // MDT-ähnlich: keine Kanal-Elemente, Kanal steht im Objektnamen ("Channel A: …").
  // ABB-ähnlich: je Gerät zwei Applikationen, die erste ohne Objekte (nur Firmware).
  const B = `${M}_A-0002-10-BEEF`;
  const PEI = `${M}_A-0002-20-F00D`;
  const hw = hardware
    .replace('Schaltaktor 2fach 16 A REG', 'Jalousieaktor 2fach')
    .replace(
      `<ApplicationProgramRef RefId="${A}" />`,
      `<ApplicationProgramRef RefId="${B}" /><ApplicationProgramRef RefId="${PEI}" />`,
    );
  const obj = (n: number, text: string, func: string, dpt: string, write = true) =>
    `<ComObject Id="${B}_O-${n}" Name="o${n}" Text="${text}" Number="${n}" FunctionText="${func}" ObjectSize="1 Bit" WriteFlag="${write ? 'Enabled' : 'Disabled'}" TransmitFlag="${write ? 'Disabled' : 'Enabled'}" DatapointType="${dpt}" />`;
  const objs = [
    obj(0, 'Central function', 'Up/Down', 'DPST-1-8'),
    obj(10, 'Channel A: {{1}}', 'Up/Down', 'DPST-1-8'),
    obj(11, 'Channel A:', 'Stop', 'DPST-1-17'),
    obj(12, 'Channel A:', 'Absolute position', 'DPST-5-1'),
    obj(13, 'Channel A:', 'Status current position', 'DPST-5-1', false),
    obj(20, 'Channel B: {{1}}', 'Up/Down', 'DPST-1-8'),
    obj(21, 'Channel B:', 'Stop', 'DPST-1-17'),
    obj(22, 'Channel B:', 'Absolute position', 'DPST-5-1'),
    obj(23, 'Channel B:', 'Status current position', 'DPST-5-1', false),
  ];
  const nums = [0, 10, 11, 12, 13, 20, 21, 22, 23];
  const ref = (n: number) => `<ComObjectRefRef RefId="${B}_O-${n}_R-${n}" />`;
  const app = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><ApplicationPrograms>
<ApplicationProgram Id="${B}" Name="Shutters 2-fold" ApplicationVersion="56">
  <Static>
    <Parameters><Parameter Id="${B}_P-1" Name="Pos" Value="0" /></Parameters>
    <ParameterRefs><ParameterRef Id="${B}_P-1_R-1" RefId="${B}_P-1" /></ParameterRefs>
    <ComObjectTable>${objs.join('')}</ComObjectTable>
    <ComObjectRefs>${nums.map((n) => `<ComObjectRef Id="${B}_O-${n}_R-${n}" RefId="${B}_O-${n}" />`).join('')}</ComObjectRefs>
  </Static>
  <Dynamic>
    <ChannelIndependentBlock><ParameterBlock Id="${B}_PB-1" Text="General">${ref(0)}</ParameterBlock></ChannelIndependentBlock>
    <ParameterBlock Id="${B}_PB-2" Text="Channel A">${ref(10)}${ref(11)}
      <choose ParamRefId="${B}_P-1_R-1"><when test="1">${ref(12)}${ref(13)}</when></choose>
    </ParameterBlock>
    <ParameterBlock Id="${B}_PB-3" Text="Channel B">${ref(20)}${ref(21)}
      <choose ParamRefId="${B}_P-1_R-1"><when test="1">${ref(22)}${ref(23)}</when></choose>
    </ParameterBlock>
  </Dynamic>
</ApplicationProgram>
</ApplicationPrograms>
<Languages><Language Identifier="de-DE"><TranslationUnit RefId="${B}">
  <TranslationElement RefId="${B}_O-10"><Translation AttributeName="FunctionText" Text="Auf/Ab" /></TranslationElement>
</TranslationUnit></Language></Languages>
</Manufacturer></ManufacturerData></KNX>`;
  const pei = `<?xml version="1.0" encoding="utf-8"?>
<KNX xmlns="${NS}"><ManufacturerData><Manufacturer RefId="${M}"><ApplicationPrograms>
<ApplicationProgram Id="${PEI}" Name="Shutters firmware" ApplicationVersion="32"><Static><Code /></Static></ApplicationProgram>
</ApplicationPrograms></Manufacturer></ManufacturerData></KNX>`;

  it('findet Kanäle über den Objektnamen und nimmt die Applikation mit Objekten', () => {
    const r = parseKnxprod(
      zipSync({
        'knx_master.xml': strToU8(master),
        [`${M}/Hardware.xml`]: strToU8(hw),
        [`${M}/Catalog.xml`]: strToU8(catalog),
        [`${M}/${B}.xml`]: strToU8(app),
        [`${M}/${PEI}.xml`]: strToU8(pei),
      }),
    );
    const p = r.products[0]!;
    expect(p.type).toBe('blind');
    expect(p.profile.application).toBe('Shutters 2-fold v3.8');
    expect(p.profile.channels.map((c) => c.label)).toEqual(['Channel A', 'Channel B']);
    expect(
      p.profile.channels[0]!.objects.map((o) => [o.number, o.text, o.func, o.visible]),
    ).toEqual([
      [10, 'Channel A', 'Auf/Ab', true],
      [11, 'Channel A', 'Stop', true],
      [12, 'Channel A', 'Absolute position', false],
      [13, 'Channel A', 'Status current position', false],
    ]);
    expect(p.profile.channels[1]!.objects.map((o) => o.number)).toEqual([20, 21, 22, 23]);
  });
});

describe('guessType: Sensoren und Systemgeräte', () => {
  it('erkennt Taster, Präsenzmelder und Systemgeräte vor den Aktortypen', () => {
    expect(guessType('Tastsensor 4 Komfort 1fach Dimmen Jalousie')).toBe('sensor');
    expect(guessType('Präsenzmelder Mini Komfort')).toBe('sensor');
    expect(guessType('Wetterstation')).toBe('sensor');
    expect(guessType('Gira X1')).toBe('system');
    expect(guessType('Gira S1 Fernzugriff')).toBe('system');
    expect(guessType('KNX IP-Router')).toBe('system');
    expect(guessType('Spannungsversorgung 640 mA')).toBe('system');
    expect(guessType('Tasterschnittstelle 4fach')).toBe('input');
    expect(guessType('Schaltaktor 8fach mit Stromerkennung')).toBe('switch');
    expect(guessType('Heizungsaktor 6fach')).toBe('heating');
  });
});
