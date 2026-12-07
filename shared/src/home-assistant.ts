import { generatePlan, type PlannedAddress, type PlanResult } from './planning.js';
import type { Plan } from './schemas/projects.js';
import type { TemplateIcon } from './schemas/templates.js';

/**
 * Export der geplanten Funktionen als YAML für die KNX-Integration von Home Assistant
 * (Abschnitt `knx:` in der configuration.yaml).
 *
 * Die Zuordnung der Gruppenadressen zu den Feldern der Integration erfolgt über den
 * Datenpunkttyp und Schlüsselwörter in Bezeichnung und Suffix der Objekte (z. B.
 * „Rückmeldung“, „_RM“, „Status“ für Statusadressen). Was nicht sicher zuzuordnen ist,
 * wird ausgelassen und in `skipped` gemeldet.
 */

export type HaPlatform =
  'light' | 'switch' | 'cover' | 'climate' | 'binary_sensor' | 'sensor' | 'fan';

export interface HaEntity {
  platform: HaPlatform;
  name: string;
  /** Feld → Gruppenadresse(n) als Text, z. B. { address: '1/1/0' } */
  fields: Record<string, string | string[]>;
  /** Raumangabe für den Kommentar */
  area: string;
}

export interface HaExportOptions {
  /** Raum an den Namen anhängen, wenn er noch nicht darin vorkommt */
  appendRoom?: boolean;
}

export interface HaExport {
  yaml: string;
  entities: HaEntity[];
  /** Funktionsinstanzen ohne verwertbare Adressen */
  skipped: string[];
}

/** Home-Assistant-Sensortypen nach DPT (Auszug der häufigsten) */
const SENSOR_TYPES: Record<string, string> = {
  'DPST-5-1': 'percent',
  'DPST-5-4': 'percentU8',
  'DPST-5-10': 'pulse',
  'DPST-6-1': 'percentV8',
  'DPST-7-1': 'pulse_2byte',
  'DPST-7-12': 'current',
  'DPST-7-13': 'brightness',
  'DPST-9-1': 'temperature',
  'DPST-9-2': 'temperature_difference_2byte',
  'DPST-9-4': 'illuminance',
  'DPST-9-5': 'wind_speed_ms',
  'DPST-9-6': 'pressure_2byte',
  'DPST-9-7': 'humidity',
  'DPST-9-8': 'ppm',
  'DPST-9-20': 'voltage',
  'DPST-9-21': 'current',
  'DPST-12-1': 'pulse_4_ucount',
  'DPST-13-1': 'pulse_4byte',
  'DPST-13-10': 'active_energy',
  'DPST-13-13': 'active_energy_kwh',
  'DPST-14-19': 'electric_current',
  'DPST-14-27': 'electric_potential',
  'DPST-14-33': 'frequency',
  'DPST-14-56': 'power',
  'DPST-14-68': 'temperature',
  'DPST-14-76': 'volume',
  'DPST-17-1': 'scene_number',
  'DPST-20-102': 'string',
};

const STATE_RE = /(r(ü|ue)ckmeld|status|zustand|\bstate\b|(^|[_\s-])rm([_\s-]|$)|feedback)/i;
const TILT_RE = /(lamell|tilt|winkel|(^|[_\s-])lam([_\s-]|$))/i;
const TARGET_RE = /(soll|setpoint|target|ziel)/i;
const STEP_RE = /(stop|stopp|schritt|step|lamell)/i;

interface Obj {
  a: PlannedAddress;
  dpt: string;
  main: number;
  state: boolean;
  tilt: boolean;
  target: boolean;
}

function toObj(a: PlannedAddress): Obj {
  // Suffix steckt im Namen; Beschreibung ist die Objektbezeichnung aus der Vorlage
  const text = `${a.description} ${a.name}`;
  const m = /^DPS?T-(\d+)/.exec(a.dpt);
  return {
    a,
    dpt: a.dpt,
    main: m ? Number(m[1]) : 0,
    state: STATE_RE.test(text),
    tilt: TILT_RE.test(text),
    target: TARGET_RE.test(text),
  };
}

const isSwitch = (o: Obj) => o.dpt === 'DPST-1-1' || (o.main === 1 && o.dpt === 'DPT-1');
const isPercent = (o: Obj) => o.dpt === 'DPST-5-1' || o.dpt === 'DPT-5';
const isTemp = (o: Obj) => o.dpt === 'DPST-9-1' || o.dpt === 'DPST-14-68';

function first(list: Obj[], pred: (o: Obj) => boolean): string | undefined {
  return list.find(pred)?.a.text;
}

function setIf(fields: HaEntity['fields'], key: string, value: string | undefined) {
  if (value) fields[key] = value;
}

/** Erzeugt Entitäten für eine Funktionsinstanz */
function entitiesFor(icon: TemplateIcon, name: string, objs: Obj[], area: string): HaEntity[] {
  const cmd = objs.filter((o) => !o.state);
  const st = objs.filter((o) => o.state);
  const out: HaEntity[] = [];
  const entity = (platform: HaPlatform, fields: HaEntity['fields'], n = name) =>
    out.push({ platform, name: n, fields, area });

  const switchLike = (platform: 'light' | 'switch' | 'fan') => {
    const f: HaEntity['fields'] = {};
    setIf(f, 'address', first(cmd, isSwitch));
    setIf(f, 'state_address', first(st, isSwitch));
    if (platform === 'light') {
      setIf(f, 'brightness_address', first(cmd, isPercent));
      setIf(f, 'brightness_state_address', first(st, isPercent));
    }
    if (platform === 'fan') {
      // Lüfter: Stufe/Drehzahl in Prozent, Ein/Aus optional
      setIf(f, 'switch_address', f.address as string | undefined);
      setIf(f, 'switch_state_address', f.state_address as string | undefined);
      delete f.address;
      delete f.state_address;
      setIf(f, 'address', first(cmd, isPercent));
      setIf(f, 'state_address', first(st, isPercent));
      if (!f.address && !f.switch_address) return false;
      if (!f.address) {
        // Ohne Drehzahl als Schalter exportieren
        const s: HaEntity['fields'] = { address: f.switch_address! };
        setIf(s, 'state_address', f.switch_state_address as string | undefined);
        entity('switch', s);
        return true;
      }
      entity('fan', f);
      return true;
    }
    if (!f.address) {
      // Nur Helligkeit ohne Schalten: als Licht über den Wert schalten geht nicht zuverlässig
      return false;
    }
    entity(platform, f);
    return true;
  };

  switch (icon) {
    case 'light':
    case 'dimmer':
      if (switchLike('light')) return out;
      break;
    case 'socket':
      if (switchLike('switch')) return out;
      break;
    case 'fan':
      if (switchLike('fan')) return out;
      break;
    case 'blind': {
      const f: HaEntity['fields'] = {};
      setIf(
        f,
        'move_long_address',
        first(cmd, (o) => o.dpt === 'DPST-1-8'),
      );
      setIf(
        f,
        'move_short_address',
        first(cmd, (o) => o.dpt === 'DPST-1-7' || (o.main === 1 && STEP_RE.test(o.a.description))),
      );
      setIf(
        f,
        'stop_address',
        first(cmd, (o) => o.dpt === 'DPST-1-17'),
      );
      setIf(
        f,
        'position_address',
        first(cmd, (o) => isPercent(o) && !o.tilt),
      );
      setIf(
        f,
        'position_state_address',
        first(st, (o) => isPercent(o) && !o.tilt),
      );
      setIf(
        f,
        'angle_address',
        first(cmd, (o) => isPercent(o) && o.tilt),
      );
      setIf(
        f,
        'angle_state_address',
        first(st, (o) => isPercent(o) && o.tilt),
      );
      if (f.move_short_address && f.move_short_address === f.stop_address) delete f.stop_address;
      if (f.move_long_address || f.position_address) {
        entity('cover', f);
        return out;
      }
      break;
    }
    case 'heating': {
      const temps = objs.filter(isTemp);
      const current = temps.find((o) => !o.target);
      const targetState = temps.find((o) => o.target && o.state);
      const target = temps.find((o) => o.target && !o.state);
      const f: HaEntity['fields'] = {};
      setIf(f, 'temperature_address', current?.a.text);
      setIf(f, 'target_temperature_address', target?.a.text);
      // Pflichtfeld: ohne Rückmeldung den Sollwert selbst als Status verwenden
      setIf(f, 'target_temperature_state_address', (targetState ?? target)?.a.text);
      setIf(
        f,
        'operation_mode_address',
        first(cmd, (o) => o.dpt === 'DPST-20-102'),
      );
      setIf(
        f,
        'operation_mode_state_address',
        first(st, (o) => o.dpt === 'DPST-20-102'),
      );
      if (f.temperature_address && f.target_temperature_state_address) {
        entity('climate', f);
        return out;
      }
      break;
    }
    default:
      break;
  }

  // Allgemein: Schalten → switch, sonst Sensoren je Objekt
  if (icon !== 'window' && icon !== 'sensor' && icon !== 'meter' && cmd.some(isSwitch)) {
    switchLike('switch');
    return out;
  }
  const values = st.length ? st : objs;
  for (const o of values) {
    const n = values.length > 1 ? `${name} ${o.a.description || o.a.name}`.trim() : name;
    if (o.main === 1) {
      entity('binary_sensor', { state_address: o.a.text }, n);
    } else if (SENSOR_TYPES[o.dpt]) {
      entity('sensor', { state_address: o.a.text, type: SENSOR_TYPES[o.dpt]! }, n);
    }
  }
  return out;
}

/** Erzeugt die Entitäten aller geplanten Funktionen in Gebäudereihenfolge */
export function homeAssistantEntities(
  plan: Plan,
  result: PlanResult = generatePlan(plan),
  options: HaExportOptions = {},
): { entities: HaEntity[]; skipped: string[] } {
  const icons = new Map(plan.positions.map((p) => [p.id, p.template.icon]));
  const groups = new Map<string, PlannedAddress[]>();
  for (const a of result.addresses) {
    if (a.kind !== 'object' || !a.positionId) continue;
    const k = `${a.positionId}:${a.instance}`;
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  const entities: HaEntity[] = [];
  const skipped: string[] = [];
  for (const list of groups.values()) {
    const a0 = list[0]!;
    let name = a0.label || a0.functionName;
    if (options.appendRoom && a0.room && !name.toLowerCase().includes(a0.room.toLowerCase())) {
      name = `${name} ${a0.room}`;
    }
    const area = [a0.floor, a0.room].filter(Boolean).join(' · ');
    const found = entitiesFor(icons.get(a0.positionId!) ?? 'generic', name, list.map(toObj), area);
    if (found.length) entities.push(...found);
    else skipped.push(name);
  }
  // Eigene Adressen: Schalten → switch, Werte → Sensor
  for (const a of result.addresses) {
    if (a.kind !== 'free' || !a.name.trim()) continue;
    const o = toObj(a);
    const area = [a.floor, a.room].filter(Boolean).join(' · ');
    if (isSwitch(o) && !o.state) {
      entities.push({ platform: 'switch', name: a.name, fields: { address: a.text }, area });
    } else if (o.main === 1) {
      entities.push({
        platform: 'binary_sensor',
        name: a.name,
        fields: { state_address: a.text },
        area,
      });
    } else if (SENSOR_TYPES[o.dpt]) {
      entities.push({
        platform: 'sensor',
        name: a.name,
        fields: { state_address: a.text, type: SENSOR_TYPES[o.dpt]! },
        area,
      });
    }
  }
  return { entities, skipped };
}

const PLATFORM_ORDER: HaPlatform[] = [
  'light',
  'switch',
  'fan',
  'cover',
  'climate',
  'binary_sensor',
  'sensor',
];

const q = (s: string) => JSON.stringify(s);

/** YAML für den Abschnitt `knx:` der configuration.yaml */
export function buildHomeAssistantYaml(
  plan: Plan,
  result: PlanResult = generatePlan(plan),
  options: HaExportOptions & { projectName?: string; generatedAt?: Date } = {},
): HaExport {
  const { entities, skipped } = homeAssistantEntities(plan, result, options);
  const lines: string[] = [
    `# KNX-Konfiguration für Home Assistant – erzeugt mit GA-Planer`,
    ...(options.projectName ? [`# Projekt: ${options.projectName.replace(/\n/g, ' ')}`] : []),
    ...(options.generatedAt ? [`# Stand: ${options.generatedAt.toISOString()}`] : []),
    '# Vor dem Einsatz prüfen: Die Zuordnung erfolgt über DPT und Bezeichnung der Objekte.',
    'knx:',
  ];
  for (const platform of PLATFORM_ORDER) {
    const list = entities.filter((e) => e.platform === platform);
    if (!list.length) continue;
    lines.push(`  ${platform}:`);
    let area = '';
    for (const e of list) {
      if (e.area !== area) {
        area = e.area;
        if (area) lines.push(`    # ${area.replace(/\n/g, ' ')}`);
      }
      lines.push(`    - name: ${q(e.name)}`);
      for (const [k, v] of Object.entries(e.fields)) {
        if (Array.isArray(v)) {
          lines.push(`      ${k}:`);
          for (const x of v) lines.push(`        - ${q(x)}`);
        } else {
          lines.push(`      ${k}: ${q(v)}`);
        }
      }
    }
  }
  if (!entities.length) lines.push('  {}');
  return { yaml: lines.join('\n') + '\n', entities, skipped };
}

/** Dateiname, z. B. „knx-efh-schmidt.yaml“ */
export function haFileName(projectName: string): string {
  const slug = projectName
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `knx-${slug || 'projekt'}.yaml`;
}
