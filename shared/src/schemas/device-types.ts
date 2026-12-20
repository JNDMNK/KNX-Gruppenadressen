/** Aktortypen für die Kanalplanung */
export const DEVICE_TYPES = [
  'switch',
  'dimmer',
  'dali',
  'blind',
  'heating',
  'input',
  'sensor',
  'system',
  'other',
] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];
