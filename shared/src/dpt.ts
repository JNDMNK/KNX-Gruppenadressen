/**
 * Häufig verwendete KNX-Datenpunkttypen im ETS-Format (DPST-Haupttyp-Untertyp).
 * Die Liste dient der Auswahl mit Suche; andere gültige Werte im Format
 * DPST-x-y bzw. DPT-x sind ebenfalls erlaubt.
 */
export interface DptInfo {
  id: string;
  name: string;
  /** Größe des Datenpunkts, z. B. "1 Bit" */
  size: string;
}

const d = (id: string, name: string, size: string): DptInfo => ({ id, name, size });

export const DPT_LIST: readonly DptInfo[] = [
  d('DPST-1-1', 'Schalten (Ein/Aus)', '1 Bit'),
  d('DPST-1-2', 'Boolesch', '1 Bit'),
  d('DPST-1-3', 'Freigeben', '1 Bit'),
  d('DPST-1-5', 'Alarm', '1 Bit'),
  d('DPST-1-6', 'Binärwert', '1 Bit'),
  d('DPST-1-7', 'Schritt (Lamellen/Stopp)', '1 Bit'),
  d('DPST-1-8', 'Auf/Ab', '1 Bit'),
  d('DPST-1-9', 'Öffnen/Schließen', '1 Bit'),
  d('DPST-1-10', 'Start/Stopp', '1 Bit'),
  d('DPST-1-11', 'Zustand', '1 Bit'),
  d('DPST-1-17', 'Trigger', '1 Bit'),
  d('DPST-1-18', 'Belegung (Präsenz)', '1 Bit'),
  d('DPST-1-19', 'Fenster/Tür', '1 Bit'),
  d('DPST-1-21', 'Logische Funktion (ODER/UND)', '1 Bit'),
  d('DPST-1-22', 'Szene A/B', '1 Bit'),
  d('DPST-1-23', 'Jalousie-Modus', '1 Bit'),
  d('DPST-1-24', 'Tag/Nacht', '1 Bit'),
  d('DPST-1-100', 'Heizen/Kühlen', '1 Bit'),
  d('DPST-2-1', 'Schalten mit Zwangsführung', '2 Bit'),
  d('DPST-2-2', 'Boolesch mit Zwangsführung', '2 Bit'),
  d('DPST-2-8', 'Auf/Ab mit Zwangsführung', '2 Bit'),
  d('DPST-3-7', 'Dimmen (relativ)', '4 Bit'),
  d('DPST-3-8', 'Jalousie (relativ)', '4 Bit'),
  d('DPST-5-1', 'Prozent (0…100 %)', '1 Byte'),
  d('DPST-5-3', 'Winkel (0…360°)', '1 Byte'),
  d('DPST-5-4', 'Prozent (0…255 %)', '1 Byte'),
  d('DPST-5-5', 'Verhältnis (0…255)', '1 Byte'),
  d('DPST-5-6', 'Tarif (0…254)', '1 Byte'),
  d('DPST-5-10', 'Zählimpulse (0…255)', '1 Byte'),
  d('DPST-6-1', 'Prozent (−128…127 %)', '1 Byte'),
  d('DPST-6-10', 'Zählimpulse (−128…127)', '1 Byte'),
  d('DPST-7-1', 'Zählimpulse (16 Bit)', '2 Byte'),
  d('DPST-7-2', 'Zeitdauer (ms)', '2 Byte'),
  d('DPST-7-5', 'Zeitdauer (s)', '2 Byte'),
  d('DPST-7-6', 'Zeitdauer (min)', '2 Byte'),
  d('DPST-7-7', 'Zeitdauer (h)', '2 Byte'),
  d('DPST-7-12', 'Strom (mA)', '2 Byte'),
  d('DPST-7-13', 'Helligkeit (lux)', '2 Byte'),
  d('DPST-7-600', 'Farbtemperatur (K)', '2 Byte'),
  d('DPST-8-1', 'Zählimpulse (16 Bit, vorzeichenbehaftet)', '2 Byte'),
  d('DPST-8-10', 'Prozent (16 Bit, vorzeichenbehaftet)', '2 Byte'),
  d('DPST-9-1', 'Temperatur (°C)', '2 Byte'),
  d('DPST-9-2', 'Temperaturdifferenz (K)', '2 Byte'),
  d('DPST-9-3', 'Kelvin pro Stunde (K/h)', '2 Byte'),
  d('DPST-9-4', 'Helligkeit (lux)', '2 Byte'),
  d('DPST-9-5', 'Windgeschwindigkeit (m/s)', '2 Byte'),
  d('DPST-9-6', 'Luftdruck (Pa)', '2 Byte'),
  d('DPST-9-7', 'Luftfeuchte (%)', '2 Byte'),
  d('DPST-9-8', 'Luftqualität (ppm)', '2 Byte'),
  d('DPST-9-10', 'Zeit (s)', '2 Byte'),
  d('DPST-9-20', 'Spannung (mV)', '2 Byte'),
  d('DPST-9-21', 'Strom (mA)', '2 Byte'),
  d('DPST-9-24', 'Leistung (kW)', '2 Byte'),
  d('DPST-9-28', 'Windgeschwindigkeit (km/h)', '2 Byte'),
  d('DPST-9-29', 'Absolute Feuchte (g/m³)', '2 Byte'),
  d('DPST-10-1', 'Uhrzeit', '3 Byte'),
  d('DPST-11-1', 'Datum', '3 Byte'),
  d('DPST-12-1', 'Zählimpulse (32 Bit)', '4 Byte'),
  d('DPST-13-1', 'Zählimpulse (32 Bit, vorzeichenbehaftet)', '4 Byte'),
  d('DPST-13-10', 'Wirkenergie (Wh)', '4 Byte'),
  d('DPST-13-13', 'Wirkenergie (kWh)', '4 Byte'),
  d('DPST-14-19', 'Strom (A)', '4 Byte'),
  d('DPST-14-27', 'Spannung (V)', '4 Byte'),
  d('DPST-14-33', 'Frequenz (Hz)', '4 Byte'),
  d('DPST-14-56', 'Leistung (W)', '4 Byte'),
  d('DPST-14-68', 'Temperatur (°C, 4 Byte)', '4 Byte'),
  d('DPST-14-76', 'Volumen (m³)', '4 Byte'),
  d('DPST-14-77', 'Volumenstrom (m³/s)', '4 Byte'),
  d('DPST-16-0', 'Zeichen (ASCII)', '14 Byte'),
  d('DPST-16-1', 'Zeichen (ISO 8859-1)', '14 Byte'),
  d('DPST-17-1', 'Szenennummer', '1 Byte'),
  d('DPST-18-1', 'Szenensteuerung', '1 Byte'),
  d('DPST-19-1', 'Datum und Uhrzeit', '8 Byte'),
  d('DPST-20-102', 'HVAC-Betriebsart', '1 Byte'),
  d('DPST-20-105', 'HVAC-Reglermodus', '1 Byte'),
  d('DPST-232-600', 'RGB-Farbe', '3 Byte'),
  d('DPST-251-600', 'RGBW-Farbe', '6 Byte'),
];

const byId = new Map(DPT_LIST.map((x) => [x.id, x]));

/** Gültiges DPT-Format: leer, DPT-x oder DPST-x-y */
export const DPT_PATTERN = /^(DPST-\d{1,3}-\d{1,5}|DPT-\d{1,3})?$/;

export function findDpt(id: string | null | undefined): DptInfo | undefined {
  return id ? byId.get(id) : undefined;
}

/** Normalisiert Eingaben wie "1.001", "1.1", "DPT 1.001" oder "dpst-1-1" zu "DPST-1-1". */
export function normalizeDpt(input: string | null | undefined): string {
  const raw = (input ?? '').trim();
  if (!raw) return '';
  const m = raw.match(/^(?:DPST|DPT)?[\s-]*(\d{1,3})(?:[.\-\s]+(\d{1,5}))?$/i);
  if (!m) return raw.toUpperCase();
  const main = Number(m[1]);
  return m[2] !== undefined ? `DPST-${main}-${Number(m[2])}` : `DPT-${main}`;
}

/** Sucht in ID und Bezeichnung (z. B. "temp", "9-1", "9.001", "dimm"). */
export function searchDpts(query: string): DptInfo[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...DPT_LIST];
  const norm = normalizeDpt(q).toLowerCase();
  return DPT_LIST.filter(
    (x) =>
      x.id.toLowerCase().includes(q) ||
      x.id.toLowerCase() === norm ||
      x.name.toLowerCase().includes(q),
  );
}
