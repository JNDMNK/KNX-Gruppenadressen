import { zipSync, strToU8 } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseKnxprod } from '../src/services/knxprod.js';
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
  it('liest Produkt, Breite und die Objekte der aktiven Kanäle', () => {
    const r = parseKnxprod(knxprod());
    expect(r.manufacturer).toBe('Muster Elektro GmbH');
    expect(r.products).toHaveLength(1);
    const p = r.products[0]!;
    expect(p).toMatchObject({
      name: 'Schaltaktor 2fach',
      orderNumber: 'SA 2.16',
      te: 2,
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
      profile: prod.profile,
    };
    const imp = await a.member.post('/api/catalog/knxprod/import', { items: [item] });
    expect(imp.json()).toEqual({ created: 1, updated: 0 });

    const list = (await a.member.get('/api/catalog')).json().items;
    expect(list[0]).toMatchObject({
      article: 'SA 2.16',
      te: 2,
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
