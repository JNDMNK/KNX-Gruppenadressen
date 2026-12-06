import sys, json, xml.etree.ElementTree as ET
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from de import MAIN, SUB
r = ET.parse(sys.argv[1]).getroot()
mains = {}
subs = []
for t in r.iter('DatapointType'):
    n = int(t.get('Number')); mains[n] = int(t.get('SizeInBit'))
    for st in t.iter('DatapointSubtype'):
        s = int(st.get('Number'))
        units = [e.get('Unit') for e in st.iter() if e.get('Unit')]
        unit = units[0] if len(units) == 1 else ''
        if unit in ('counter pulses', 'pulses', 'fan stage', 'None'): unit = ''
        subs.append((n, s, st.get('Name').strip(), unit))
extra_main = {28: 0, 207: 16, 243: 64, 253: 32}
for k, v in extra_main.items(): mains.setdefault(k, v)
extra = [(1,1200,'DPT_ConsumerProducer',''),(1,1201,'DPT_EnergyDirection',''),(14,80,'DPT_Value_ApparentPower','VA'),
 (21,1002,'DPT_Security_Report',''),(21,1200,'DPT_VirtualContactStatus',''),(21,1201,'DPT_PhaseStatus',''),
 (28,1,'DPT_UTF-8',''),(207,100,'DPT_StatusBUC',''),(207,101,'DPT_LockSign',''),(207,102,'DPT_ValueDemBOC',''),
 (207,104,'DPT_ActPosDemAbs',''),(207,105,'DPT_StatusAct',''),(234,2,'DPT_RegionCodeAlpha2_ASCII',''),
 (238,1,'DPT_SceneConfig',''),(243,600,'DPT_Colour_Transition_xyY',''),(253,600,'DPT_Relative_Control_xyY','')]
have = {(a,b) for a,b,_,_ in subs}
subs += [e for e in extra if (e[0],e[1]) not in have]
subs.sort(key=lambda x: (x[0], x[1]))
missing = [f'{a}-{b}' for a,b,_,_ in subs if f'{a}-{b}' not in SUB] + [str(m) for m in mains if m not in MAIN]
if missing: sys.exit('missing de: ' + ' '.join(missing))
js = lambda v: json.dumps(v, ensure_ascii=False)
out = ["// Automatisch erzeugt – nicht von Hand bearbeiten.",
"// Quelle: KNX-Stammdaten (DatapointTypes der ETS-Masterdaten), ergänzt um neuere",
"// Standard-Typen aus xknx 4.1.1. Deutsche Bezeichnungen: GA-Planer.",
"",
"/** Haupttypen: [Nummer, Größe in Bit (0 = variabel), deutsche Bezeichnung] */",
"export const DPT_MAIN_DATA: readonly (readonly [number, number, string])[] = ["]
for m in sorted(mains): out.append(f"  [{m}, {mains[m]}, {js(MAIN[m])}],")
out += ["];", "",
"/** Subtypen: [Haupttyp, Subtyp, KNX-Name, deutsche Bezeichnung, Einheit] */",
"export const DPT_SUB_DATA: readonly (readonly [number, number, string, string, string])[] = ["]
for a,b,name,unit in subs: out.append(f"  [{a}, {b}, {js(name)}, {js(SUB[f'{a}-{b}'])}, {js(unit)}],")
out += ["];", ""]
open(sys.argv[2], 'w').write('\n'.join(out))
print(len(mains), 'main', len(subs), 'sub')
