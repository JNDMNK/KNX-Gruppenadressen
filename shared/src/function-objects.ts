import type { ProfileObject } from './schemas/knx-profile.js';

/**
 * Funktionsobjekte ohne feste Nummer. Bei Tastern mit Funktionsbausteinen (z. B. Gira
 * Tastsensor) legt die ETS die Objekte je nach gewählter Funktion (Schalten, Dimmen, Wert, …)
 * erst bei der Parametrierung an; die Produktdatei kennt nur die Voreinstellung. Für diese
 * Objekte stehen hier allgemeine Funktionen zur Auswahl. Ihre Nummer ist „offen“: Sie liegt
 * oberhalb von OPEN_OBJECT_BASE und wird nie angezeigt oder exportiert.
 */
export const OPEN_OBJECT_BASE = 65500;

interface OpenFunction {
  func: string;
  dpt: string;
  size: string;
  dir: ProfileObject['dir'];
}

const OPEN_FUNCTIONS: OpenFunction[] = [
  { func: 'Schalten', dpt: 'DPST-1-1', size: '1 Bit', dir: 'out' },
  { func: 'Schalten Rückmeldung', dpt: 'DPST-1-1', size: '1 Bit', dir: 'in' },
  { func: 'Dimmen relativ', dpt: 'DPST-3-7', size: '4 Bit', dir: 'out' },
  { func: 'Helligkeitswert', dpt: 'DPST-5-1', size: '1 Byte', dir: 'out' },
  { func: 'Helligkeitswert Rückmeldung', dpt: 'DPST-5-1', size: '1 Byte', dir: 'in' },
  { func: 'Jalousie Auf/Ab', dpt: 'DPST-1-8', size: '1 Bit', dir: 'out' },
  { func: 'Jalousie Stopp/Lamelle', dpt: 'DPST-1-7', size: '1 Bit', dir: 'out' },
  { func: 'Jalousie Position', dpt: 'DPST-5-1', size: '1 Byte', dir: 'out' },
  { func: 'Szene', dpt: 'DPST-18-1', size: '1 Byte', dir: 'out' },
  { func: 'Wert 0…255', dpt: 'DPST-5-10', size: '1 Byte', dir: 'out' },
  { func: 'Temperatur', dpt: 'DPST-9-1', size: '2 Byte', dir: 'out' },
  { func: 'Betriebsart / Sollwert', dpt: 'DPST-20-102', size: '1 Byte', dir: 'out' },
];

/** Nummer ohne feste ETS-Objektnummer („offen“) */
export const isOpenObject = (number: number) => number >= OPEN_OBJECT_BASE;

/** Funktionsobjekte eines Tasterkanals (Nummer offen, nach Parametrierung in der ETS) */
export function openObjects(channelLabel: string): ProfileObject[] {
  return OPEN_FUNCTIONS.map((f, i) => ({
    number: OPEN_OBJECT_BASE + i,
    text: channelLabel ? `${channelLabel} – Funktion` : 'Funktion',
    func: f.func,
    dpt: f.dpt,
    size: f.size,
    dir: f.dir,
    visible: false,
  }));
}
