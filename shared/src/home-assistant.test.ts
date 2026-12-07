import { describe, expect, it } from 'vitest';
import { exampleGuideline } from './example-guideline.js';
import { buildHomeAssistantYaml, haFileName, homeAssistantEntities } from './home-assistant.js';
import { planSchema, type Plan } from './schemas/projects.js';

const ex = exampleGuideline();
const fn = (name: string) => ({ ...ex.functions.find((x) => x.name === name)!, sourceId: null });

function plan(): Plan {
  return planSchema.parse({
    addressScheme: 'three_level',
    mainGroups: ex.mainGroups,
    floors: [{ id: 'eg', name: 'Erdgeschoss', short: 'EG', middleGroup: 1 }],
    rooms: [{ id: 'wz', floorId: 'eg', name: 'Wohnen', short: 'WZ', middleGroup: 3 }],
    positions: ex.functions.map((f, i) => ({
      id: `p${i}`,
      template: fn(f.name),
      count: 1,
      roomId: 'wz',
    })),
    freeAddresses: [
      {
        id: 'f1',
        name: 'Außentemperatur',
        address: { main: 5, middle: 0, sub: 1 },
        dpt: 'DPST-9-1',
      },
    ],
  });
}

describe('Home-Assistant-Export', () => {
  it('ordnet die Objekte der Beispielrichtlinie den Feldern zu', () => {
    const { entities, skipped } = homeAssistantEntities(plan());
    expect(skipped).toEqual([]);
    const by = (p: string) => entities.filter((e) => e.platform === p);
    expect(by('light')).toHaveLength(2);
    const dimmer = by('light')[1]!;
    expect(Object.keys(dimmer.fields)).toEqual([
      'address',
      'state_address',
      'brightness_address',
      'brightness_state_address',
    ]);
    expect(by('cover')[0]!.fields).toMatchObject({
      move_long_address: expect.any(String),
      move_short_address: expect.any(String),
      position_address: expect.any(String),
      position_state_address: expect.any(String),
      angle_address: expect.any(String),
      angle_state_address: expect.any(String),
    });
    const climate = by('climate')[0]!.fields;
    expect(Object.keys(climate).sort()).toEqual(
      [
        'temperature_address',
        'target_temperature_address',
        'target_temperature_state_address',
        'operation_mode_address',
      ].sort(),
    );
    expect(climate.temperature_address).not.toBe(climate.target_temperature_address);
    expect(by('switch')).toHaveLength(1);
    expect(by('sensor')[0]).toMatchObject({
      name: 'Außentemperatur',
      fields: { state_address: '5/0/1', type: 'temperature' },
    });
  });

  it('schreibt gültiges YAML mit Adressen in Anführungszeichen', () => {
    const { yaml } = buildHomeAssistantYaml(plan(), undefined, { projectName: 'EFH' });
    expect(yaml).toContain(
      'knx:\n  light:\n    # Erdgeschoss · Wohnen\n    - name: "Licht schalten',
    );
    expect(yaml).toMatch(/address: "1\/1\/\d+"/);
    expect(yaml.endsWith('\n')).toBe(true);
  });

  it('hängt auf Wunsch den Raum an', () => {
    const p = plan();
    p.positions[0]!.labels = ['Decke'];
    const { entities } = homeAssistantEntities(p, undefined, { appendRoom: true });
    expect(entities[0]!.name).toBe('Decke Wohnen');
  });

  it('bildet einen Dateinamen', () => {
    expect(haFileName('EFH Müller')).toBe('knx-efh-mueller.yaml');
  });
});
