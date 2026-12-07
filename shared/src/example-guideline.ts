import type { GuidelineExportData } from './templates-export.js';
import type { TemplateObject } from './schemas/templates.js';

const o = (suffix: string, description: string, dpt: string): TemplateObject => ({
  kind: 'object',
  suffix,
  description,
  dpt,
  flags: null,
  note: '',
});

/**
 * Beispielrichtlinie (Seed-Daten): HG = Gewerk, MG = Geschoss.
 * Wird für `npm run seed` und den Button „Beispielrichtlinie anlegen“ verwendet.
 */
export function exampleGuideline(): GuidelineExportData {
  return {
    name: 'Beispielrichtlinie',
    description:
      'Beispiel: Hauptgruppe = Gewerk, Mittelgruppe = Geschoss. Je Licht/Jalousie/Heizung eine Reserveadresse nach jeder Instanz.',
    addressScheme: 'three_level',
    mainGroups: [
      { number: 1, name: 'Licht' },
      { number: 2, name: 'Jalousie' },
      { number: 3, name: 'Heizung' },
      { number: 4, name: 'Steckdosen' },
    ],
    functions: [
      {
        name: 'Licht schalten',
        abbreviation: 'LS',
        color: '#E0B000',
        icon: 'light',
        mainGroup: 1,
        middleGroupMode: 'per_floor',
        middleGroup: null,
        middleGroupName: '',
        objects: [o('_S', 'Schalten', 'DPST-1-1'), o('_RM_S', 'Rückmeldung Schalten', 'DPST-1-1')],
        reservePerInstance: 1,
        reserveAtEnd: 0,
        reserveNames: [],
        reserveEndNames: [],
        namePattern: '{name}{suffix}',
      },
      {
        name: 'Licht dimmbar',
        abbreviation: 'LD',
        color: '#F2C94C',
        icon: 'dimmer',
        mainGroup: 1,
        middleGroupMode: 'per_floor',
        middleGroup: null,
        middleGroupName: '',
        objects: [
          o('_S', 'Schalten', 'DPST-1-1'),
          o('_RM_S', 'Rückmeldung Schalten', 'DPST-1-1'),
          o('_D', 'Dimmen relativ', 'DPST-3-7'),
          o('_W', 'Helligkeitswert', 'DPST-5-1'),
          o('_RM_W', 'Rückmeldung Helligkeitswert', 'DPST-5-1'),
        ],
        reservePerInstance: 1,
        reserveAtEnd: 0,
        reserveNames: [],
        reserveEndNames: [],
        namePattern: '{name}{suffix}',
      },
      {
        name: 'Jalousie',
        abbreviation: 'JA',
        color: '#4A90C2',
        icon: 'blind',
        mainGroup: 2,
        middleGroupMode: 'per_floor',
        middleGroup: null,
        middleGroupName: '',
        objects: [
          o('_AUF_AB', 'Auf/Ab', 'DPST-1-8'),
          o('_STOP', 'Stopp/Lamellenverstellung', 'DPST-1-7'),
          o('_POS', 'Position', 'DPST-5-1'),
          o('_LAM', 'Lamellenposition', 'DPST-5-1'),
          o('_RM_POS', 'Rückmeldung Position', 'DPST-5-1'),
          o('_RM_LAM', 'Rückmeldung Lamellenposition', 'DPST-5-1'),
        ],
        reservePerInstance: 1,
        reserveAtEnd: 0,
        reserveNames: [],
        reserveEndNames: [],
        namePattern: '{name}{suffix}',
      },
      {
        name: 'Heizung',
        abbreviation: 'HZ',
        color: '#D9534F',
        icon: 'heating',
        mainGroup: 3,
        middleGroupMode: 'per_floor',
        middleGroup: null,
        middleGroupName: '',
        objects: [
          o('_IST', 'Ist-Temperatur', 'DPST-9-1'),
          o('_SOLL', 'Sollwert', 'DPST-9-1'),
          o('_RM_SOLL', 'Rückmeldung Sollwert', 'DPST-9-1'),
          o('_BA', 'Betriebsart', 'DPST-20-102'),
          o('_STELL', 'Stellgröße', 'DPST-5-1'),
        ],
        reservePerInstance: 1,
        reserveAtEnd: 0,
        reserveNames: [],
        reserveEndNames: [],
        namePattern: '{name}{suffix}',
      },
      {
        name: 'Steckdose geschaltet',
        abbreviation: 'SD',
        color: '#7B8D8E',
        icon: 'socket',
        mainGroup: 4,
        middleGroupMode: 'per_floor',
        middleGroup: null,
        middleGroupName: '',
        objects: [o('_S', 'Schalten', 'DPST-1-1'), o('_RM_S', 'Rückmeldung Schalten', 'DPST-1-1')],
        reservePerInstance: 0,
        reserveAtEnd: 2,
        reserveNames: [],
        reserveEndNames: [],
        namePattern: '{name}{suffix}',
      },
    ],
    roomTemplates: [
      {
        name: 'Wohnzimmer',
        items: [
          { function: 'Licht dimmbar', count: 2, labels: ['Decke', 'Wand'] },
          { function: 'Jalousie', count: 2, labels: [] },
          { function: 'Heizung', count: 1, labels: [] },
          { function: 'Steckdose geschaltet', count: 1, labels: [] },
        ],
      },
      {
        name: 'Schlafzimmer',
        items: [
          { function: 'Licht schalten', count: 1, labels: [] },
          { function: 'Jalousie', count: 1, labels: [] },
          { function: 'Heizung', count: 1, labels: [] },
        ],
      },
      {
        name: 'Bad',
        items: [
          { function: 'Licht dimmbar', count: 1, labels: [] },
          { function: 'Licht schalten', count: 1, labels: ['Spiegel'] },
          { function: 'Heizung', count: 1, labels: [] },
        ],
      },
    ],
  };
}
