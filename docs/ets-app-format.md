# Austauschformat GA-Planer → ETS-App (`ga-planer/ets-app`, Version 1)

Der GA-Planer exportiert im Export-Dialog unter **ETS-App (JSON)** eine Datei `ets-app-<projekt>.json`. Eine ETS-App liest sie im geöffneten ETS-Projekt ein, legt die Gruppenadressen an und verknüpft die Kommunikationsobjekte der Geräte.

Erzeugt wird die Datei von `buildEtsAppExport()` in [`shared/src/ets-app-export.ts`](../shared/src/ets-app-export.ts). Die TypeScript-Typen dort sind die verbindliche Definition. Ein Test mit Beispieldaten steht in `shared/src/ets-app-export.test.ts`.

## Aufbau

```json
{
  "format": "ga-planer/ets-app",
  "version": 1,
  "generator": "GA-Planer 0.0.44",
  "exportedAt": "2026-12-14T10:00:00.000Z",
  "project": { "name": "EFH Müller", "customer": "" },
  "addressScheme": "three_level",
  "groupRanges": [
    { "main": 1, "name": "Licht", "middles": [{ "middle": 1, "name": "Erdgeschoss" }] }
  ],
  "groupAddresses": [
    {
      "address": "1/1/3",
      "value": 2307,
      "main": 1,
      "middle": 1,
      "sub": 3,
      "name": "Licht schalten Wohnen 2_S",
      "description": "Schalten",
      "dpt": "DPST-1-1",
      "reserve": false,
      "label": "Licht schalten Wohnen 2"
    }
  ],
  "devices": [
    {
      "id": "k3j9x0",
      "name": "SA1",
      "physicalAddress": "1.1.5",
      "manufacturer": "Gira",
      "orderNumber": "5005 00",
      "product": "Schaltaktor 2fach 16 A",
      "application": "Switching v2.1",
      "type": "switch",
      "cabinet": "UV EG",
      "room": "",
      "links": [
        {
          "groupAddress": "1/1/3",
          "object": 620,
          "objectText": "A2 - Eingang",
          "objectFunction": "Schalten",
          "channel": "A2",
          "source": "channel"
        }
      ],
      "unlinked": [{ "groupAddress": "1/1/5", "channel": "A3", "reason": "no_object" }]
    }
  ]
}
```

## Felder

| Feld                        | Bedeutung                                                                                                                                                                                                                                                                                    |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`, `version`         | Kennung und Version. Die App lehnt andere Formate und höhere Versionen ab.                                                                                                                                                                                                                   |
| `addressScheme`             | `three_level` (Haupt/Mittel/Unter) oder `two_level` (Haupt/Unter). Bei `two_level` ist `middle` immer `null` und `middles` leer.                                                                                                                                                             |
| `groupRanges`               | Haupt- und Mittelgruppen mit Namen. Es sind nur Gruppen enthalten, in denen exportierte Adressen liegen.                                                                                                                                                                                     |
| `groupAddresses[].address`  | Adresse als Text, `"1/2/3"` bzw. `"1/3"`. Eindeutig in der Datei.                                                                                                                                                                                                                            |
| `groupAddresses[].value`    | 16-Bit-Wert wie im ETS-Projekt: dreistufig `main<<11 \| middle<<8 \| sub`, zweistufig `main<<11 \| sub`.                                                                                                                                                                                     |
| `groupAddresses[].dpt`      | Datenpunkttyp in der Schreibweise der ETS: `DPST-<Haupt>-<Unter>` oder `DPT-<Haupt>`. Leer = kein DPT.                                                                                                                                                                                       |
| `groupAddresses[].reserve`  | Reserveadresse. Nur enthalten, wenn beim Export „Reserven“ gewählt war.                                                                                                                                                                                                                      |
| `devices[].physicalAddress` | Physikalische Adresse `Bereich.Linie.Gerät`. Darüber ordnet die App das Gerät im ETS-Projekt zu. Leer = nicht zuzuordnen.                                                                                                                                                                    |
| `devices[].type`            | Gerätetyp im GA-Planer: `switch`, `dimmer`, `dali`, `blind`, `heating`, `input`, `sensor` (Tastsensor, Präsenzmelder …), `system` (X1, S1, IP-Router …) oder `other`. Nur zur Information (seit 0.0.46).                                                                                     |
| `devices[].cabinet`, `room` | Verteiler bzw. Raum (Sensoren) des Geräts. Nur zur Information; `room` seit 0.0.46.                                                                                                                                                                                                          |
| `devices[].links`           | Verknüpfungen Objekt → Gruppenadresse. `object` ist die Objektnummer, wie die ETS sie anzeigt (bei Modulen bereits mit Basisnummer, z. B. Gira 598). `groupAddress` verweist auf `groupAddresses[].address`.                                                                                 |
| `links[].source`            | `channel`: aus der Kanalbelegung im GA-Planer (Zuordnung als Vorschlag); `ets`: aus einem importierten ETS-Projekt übernommen; `manual` (seit 0.3.0): im GA-Planer von Hand einem Objekt zugeordnet, z. B. bei Systemgeräten oder seit 0.5.0 als geändertes Objekt in der Verknüpfungsliste. |
| `devices[].unlinked`        | Gruppenadressen, die einem Kanal zugeordnet sind, für die es aber kein passendes Objekt gibt (`no_profile`: keine Objektdaten, `no_object`: kein Objekt gefunden). Die App zeigt sie nur im Bericht.                                                                                         |

Reihenfolge: Hängen an einem Objekt mehrere Gruppenadressen, steht die **sendende** zuerst. In der ETS ist das die erste Gruppenadresse der Verknüpfung.

## Erwartetes Verhalten der App

1. **Prüfen:** `format` und `version`. Bei abweichendem Adressschema (`addressScheme` gegenüber der Darstellung im ETS-Projekt) warnen.
2. **Gruppenbereiche:** Fehlende Haupt- und Mittelgruppen mit `name` anlegen. Vorhandene Gruppen nicht umbenennen.
3. **Gruppenadressen:** Fehlende Adressen mit Name, Beschreibung und DPT anlegen. Vorhandene Adressen (gleicher `value`) bleiben unverändert; optional kann die App anbieten, Name und DPT zu aktualisieren.
4. **Geräte:** Jedes Gerät über `physicalAddress` im Projekt suchen. Nicht gefundene Geräte im Bericht nennen, nichts anlegen.
5. **Verknüpfungen:** Am gefundenen Gerät das Kommunikationsobjekt mit der Nummer `object` suchen. Es muss in der ETS sichtbar sein, also durch die Parametrierung freigeschaltet. Dann die Gruppenadresse verknüpfen. Bestehende Verknüpfungen bleiben erhalten, doppelte werden nicht angelegt. Passt der DPT des Objekts nicht zur Gruppenadresse, im Bericht warnen.
6. **Bericht:** Angelegte und vorhandene Adressen, gesetzte Verknüpfungen, nicht gefundene Geräte oder Objekte sowie `unlinked`.

Die App darf mehrfach laufen (idempotent): Ein zweiter Lauf mit derselben Datei ändert nichts.
