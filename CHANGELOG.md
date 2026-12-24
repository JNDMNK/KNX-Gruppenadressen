# Changelog

Alle nennenswerten Änderungen am GA-Planer. Versionsschema: `MAJOR.MINOR.PATCH`, Git-Tags ohne „v“.
Ab 0.1.0: **MAJOR** für größere Umbauten, **MINOR** für Erweiterungen, **PATCH** für Fehlerbehebungen und Anpassungen.

## [0.9.3] – 2026-12-24

### Geändert

- **Node 24:** Image, CI und Entwicklung laufen auf Node 24 statt 22.
- **Weitere Hauptversionen:** nodemailer 11 (E-Mail-Versand), ESLint 10 und das aktuelle Svelte; die Oberfläche wurde auf die neuen Svelte-Schreibweisen umgestellt. nodemailer 11 lehnt fehlerhaft geschriebene E-Mail-Adressen ab, statt sie zu reparieren. An der Bedienung ändert sich nichts.

## [0.9.2] – 2026-12-24

### Geändert

- **Build- und Testwerkzeuge auf neue Hauptversionen:** SvelteKit 3, Vite 8, Vitest 5 und TypeScript 6. Damit sind die kritischen und der hohe Fund aus `npm audit` behoben; offen bleiben 4 mittlere im Datenbank-Werkzeug `drizzle-kit`, das nur in der Entwicklung läuft. Svelte bleibt vorerst auf 5.60, weil neuere Versionen Umbauten an der Prüf-Werkzeugkette verlangen. An der Bedienung ändert sich nichts.

## [0.9.1] – 2026-12-24

### Geändert

- **Abhängigkeiten aktualisiert:** Kleine Updates ohne Versionssprünge, u. a. Fastify 5.12.10, SimpleWebAuthn 14.2, argon2 0.45.3 und nodemailer 10.6.11. An der Bedienung ändert sich nichts.

## [0.9.0] – 2026-12-21

### Neu

- **Taster: Funktionen ohne feste Objektnummer:** Bei Tastern mit Funktionsbausteinen (z. B. Gira Tastsensor 4) kennt die Produktdatei nur die Voreinstellung „Schalten“; Dimmen, Wert, Jalousie usw. legt die ETS erst beim Parametrieren an. Die Objektauswahl der Verknüpfungsliste bietet deshalb zusätzlich allgemeine Funktionen an (Schalten, Rückmeldung, Dimmen relativ, Helligkeitswert, Jalousie, Szene …). Sie werden automatisch nach Datentyp zugeordnet (z. B. 3.007 → „Dimmen relativ“) und mit „Objektnummer vergibt die ETS“ gekennzeichnet. In CSV und Druck bleibt die Nummer leer; der ETS-App-Export führt sie als „ohne Objektnummer“ auf.

## [0.8.1] – 2026-12-21

### Behoben

- **Taster: Befehl und Rückmeldung richtig erkannt:** Bei Sensoren/Tastern ist „Ausgang“ der gesendete Befehl und „Eingang“ die Rückmeldung (bisher umgekehrt, deshalb wurde z. B. „Rocker 1 – Ausgang – Schalten“ nicht automatisch zugeordnet). Außerdem gilt „RM“ in Namen wie „Licht_RM_S“ jetzt als Rückmeldung.
- **DALI-Gateways ohne Schrittweite in der Produktdatei:** Enthält die Datei nur die Objekte der ersten Gruppe bzw. des ersten EVG, wird dieser Objektblock jetzt für alle weiteren Kanäle der Linie fortlaufend vervielfacht (Schrittweite = Spanne der Objektnummern des ersten Kanals, nur bei dicht liegenden Objekten bis 64). Produktdateien mit Schrittweiten (z. B. Gira DALI-Gateway Colour) brauchen das nicht; ein früher importierter Artikel ohne Schrittweiten muss dafür neu importiert werden. Bisher gab es für die weiteren Kanäle keine Verknüpfungen. Abweichende Nummern lassen sich weiterhin von Hand wählen.

## [0.8.0] – 2026-12-21

### Geändert

- **Admin-Bereich gegliedert:** Die Reiter stehen in zwei Gruppen, „Kunden“ (Firmen, Nutzer, Lizenzen, Support) und „Betrieb“ (E-Mail, Backups, Protokoll). Offene Lizenzanfragen und wartende Support-Anfragen stehen als Zahl am Reiter. Auf dem Handy gibt es eine Auswahlliste statt der abgeschnittenen Reiterleiste.
- **Übersicht mit „Zu erledigen“:** Wartende Support-Anfragen, offene Lizenzanfragen, fehlender E-Mail-Versand, fehlendes oder über zwei Tage altes Backup, fehlgeschlagene Anmeldungen, gesperrte Konten und offene Einladungen, jeweils mit Link. Die Kennzahlen stehen auf dem Handy 2×2.
- **Einladungen im Reiter „Nutzer“:** Der eigene Reiter entfällt (alte Links leiten weiter). „+ Nutzer einladen“ steht oben an der Nutzerliste.
- **Nutzerliste kompakter:** „Bearbeiten“ direkt am Nutzer, die übrigen Aktionen im Menü „⋯“. Auf dem Handy eine kurze Liste statt großer Karten.
- **Protokoll lesbar:** Details aufbereitet (Lizenz, Plätze, Ablaufdatum, Module, Rolle, Anmeldeverfahren …) statt Rohdaten mit IDs und Zeitstempeln, Einträge nach Tagen gegliedert, Bereiche mit deutschen Namen, „Anmeldungen ausblenden“ (Standard). Auf dem Handy Einträge als kompakte Liste; die Seite ist dort rund fünfmal kürzer.
- **Firma:** Überschrift „Firma · Name“ statt nur des Firmennamens. „Mitglied einladen“ und „Einladungen“ sind getrennte Karten, die Mitglieder-Aktionen stehen im Menü „⋯“.
- **Profil:** Die Karten „Push-Benachrichtigungen“ und „App installieren“ sind zuklappbar.

### Behoben

- **Profil auf dem Handy:** Der Hinweis „Zwei-Faktor-Anmeldung nicht eingerichtet“ wurde abgeschnitten, das Feld „Name des Passkeys“ ragte aus der Karte.

## [0.7.1] – 2026-12-21

### Geändert

- **Mehr Objekte je Funktionsvorlage:** Eine Funktionsvorlage darf jetzt bis zu 255 Objektzeilen (Reserven mitgezählt) haben statt 64. Mehr passt bei 3-stufiger Adressierung nicht in eine Mittelgruppe. Passen nicht alle Instanzen einer Funktion in einen Block, meldet die Planung wie bisher einen Überlauf.

## [0.7.0] – 2026-12-20

### Neu

- **Gerätenummern nach Gerätetyp:** Physikalische Adressen werden nicht mehr nur fortlaufend ab 1 vergeben. Im Reiter „Topologie“ legst du Bereiche je Gerätetyp fest, z. B. Aktoren 10–100 und Sensoren 120–200, oder feiner Schaltaktoren 50–69 und Heizungsaktoren 70–89. Bereiche dürfen ineinander liegen, es gilt die genaueste Regel. Ist ein Bereich voll, geht es mit Nummern außerhalb aller Bereiche weiter.
- **Vorlagen für die Bereiche:** „Einfach“ (System 1–9, Aktoren 10–100, Sensoren 120–200) und „Detailliert“ (je Aktortyp ein eigener Bereich). Eine Vorschau zeigt, welche Nummern jeder Gerätetyp bekommt.
- **Bereiche in der Richtlinie:** Eine Richtlinie kann Bereiche enthalten. Neue Projekte übernehmen sie, ebenso Export und Import der Richtlinie.
- Die Bereiche gelten beim Zuordnen zu einer Linie, bei „Fehlende Adressen vergeben“, bei „Neu nummerieren“ und für den Adressvorschlag beim Hinzufügen eines Geräts. Der Vorschlag folgt dem gewählten Gerätetyp.
- Geräte außerhalb ihres Bereichs werden in der Topologie markiert. „Neu nummerieren“ sortiert sie ein.

### Behoben

- Ein Teil-Update einer Richtlinie über die API setzte nicht mitgeschickte Felder (Beschreibung, Schema, Hauptgruppen) auf ihre Standardwerte zurück.
- Topologie: Die Auswahl „Alle in Linie …“ ist nicht mehr über die ganze Breite gezogen.

## [0.6.2] – 2026-12-20

### Geändert

- **Reiter „Projekt“ aufgeräumt:** Die Angaben stehen in klaren Abschnitten (Projektdaten, Richtlinie und Freigabe, Adressierung, Hauptgruppen, Namen der Mittelgruppen, Verwalten). Felder nebeneinander sind oben bündig, Hinweise unter einem Feld verschieben das Nachbarfeld nicht mehr. Auf großen Bildschirmen ist der Bereich auf eine lesbare Breite begrenzt.
- **Auswahllisten einheitlich:** Auswahllisten haben überall dieselbe Höhe wie Eingabefelder und einen eigenen Pfeil. In Safari waren sie bisher flacher.

## [0.6.1] – 2026-12-20

### Behoben

- **Katalog auf dem Handy:** Bei vorgefertigten Artikeln lief die Aktionszeile (Firmenpreise, Übernehmen, Bearbeiten, Löschen) links aus der Karte heraus. Jetzt steht „Bearbeiten“ als Button in der Karte, die übrigen Aktionen im Menü „⋯“ wie am PC. Die Infozeile (Hersteller · Typ · Quelle) steht linksbündig neben dem Stern statt mittig.

## [0.6.0] – 2026-12-18

### Hinzugefügt

- **Gerät hinzufügen neu:** Gut sichtbarer Button „+ Gerät hinzufügen“ oben im Reiter „Geräte“. Aus dem Katalog wählst du per Suche (Hersteller, Bezeichnung, Artikelnummer, Typ, Beschreibung) aus einer Trefferliste, Favoriten und zuletzt verwendete zuerst. Danach sind nur noch Bezeichnung, physikalische Adresse und Verteiler (bzw. Raum, bei DALI zusätzlich die Linien) nötig. Die übrigen Angaben kommen aus dem Katalog. „Ohne Katalog“ zeigt wie bisher alle Felder.
- **Physikalische Adresse beim Anlegen:** mit Prüfung auf Format und doppelte Vergabe und Vorschlag der nächsten freien Adresse je Linie.
- **Verteiler anlegen und auswählen:** Verteiler werden aus einer Liste gewählt oder über „+ Neuer Verteiler …“ angelegt, auch bevor Geräte darin sind. Leere Verteiler lassen sich entfernen.

## [0.5.0] – 2026-12-18

### Hinzugefügt

- **DALI-Linien:** DALI-Gateways haben 1 bis 4 Linien mit eigener Anzahl Gruppen bzw. EVG (z. B. Linie 1 mit 6 EVG, Linie 2 mit 15 EVG). Die Aufteilung lässt sich beim Anlegen und später auf der Gerätekarte ändern, Linien lassen sich hinzufügen und entfernen. Bei Gateways aus dem Katalog mit KNX-Produktdatei ergibt sich die Zahl der Linien aus der Datei. Kanäle heißen bei mehreren Linien `1E1`, `2E1` usw.
- **Objekte je DALI-Gruppe/EVG:** Aus Produktdateien, die nur die erste Gruppe bzw. das erste EVG je Linie beschreiben (z. B. Gira DALI Gateway Colour), berechnet der GA-Planer die Objektnummern aller weiteren Gruppen und EVG. Die Verknüpfungsliste ordnet so auch `E2` … `E64` zu.
- **Objekt von Hand ändern:** In der Verknüpfungsliste lässt sich je Gruppenadresse ein anderes Objekt des Kanals wählen, wenn die automatische Zuordnung falsch ist oder keine gefunden hat. „automatisch“ hebt die Wahl wieder auf.
- **Weitere Objekte verknüpfen:** Aktoren und Sensoren haben wie Systemgeräte eine Objektliste je Kanal, in der sich Objekten beliebige Gruppenadressen zuordnen lassen.

### Geändert

- Platzhalter ohne Standardtext in Produktdateien (z. B. „...“) erscheinen nicht mehr in Kanal- und Objektnamen.
- Höchstzahl Kanäle je Gerät auf 256 erhöht (4 DALI-Linien à 64 EVG).

## [0.4.1] – 2026-12-18

### Geändert

- **Katalog am PC kompakter:** Die Aktionen eines Artikels (Firmenpreise, Übernehmen, Bearbeiten, Löschen) stehen jetzt im Menü „⋯“ statt untereinander in der Zeile. Bisher waren Zeilen vorgefertigter Artikel sehr hoch und die Aktionsspalte wurde rechts abgeschnitten. Die Beschreibung ist in der Tabelle nur noch einzeilig angerissen, und die Infozeile zeigt „Vorgefertigt“ statt „Vorgefertigter Katalog“.

## [0.4.0] – 2026-12-18

### Hinzugefügt

- **Katalog-Favoriten:** Artikel mit dem Stern als Standardsortiment markieren (je Nutzer), Filter „Nur Favoriten“. In „Aus Katalog“ im Projekt stehen Favoriten und zuletzt verwendete Artikel oben.
- **Übernehmen:** Vorgefertigte Artikel lassen sich in den Firmen- oder eigenen Katalog kopieren (mit KNX-Objektliste und den geltenden Preisen) und dort anpassen.
- **Firmenpreise:** Firmen-Admins hinterlegen eigene EK/LP für vorgefertigte Artikel. Mitglieder sehen diese Preise in Katalog, Geräteauswahl und CSV-Export.
- **Firmen-Standard:** Firmen-Admins legen fest, welche Katalogquelle Mitglieder zuerst sehen.
- **Doppelte ausblenden:** Gleiche Artikel aus mehreren Quellen erscheinen unter „Alle“ nur einmal (Firma vor vorgefertigt vor persönlich), abschaltbar.
- **Sortieren:** Katalog nach Hersteller, Bezeichnung, Gerätetyp, Kanälen, EK oder LP sortieren (Spaltenköpfe, auf dem Handy Auswahlfeld).

## [0.3.1] – 2026-12-18

### Geändert

- **Katalog filtern:** Auf der Katalogseite lässt sich die Quelle wählen: alle, vorgefertigt, Firma oder persönlich, jeweils mit Anzahl. Dazu kommen Filter nach Gerätetyp und „Nur mit KNX-Objektliste“. Filter, die es in der neuen Quelle nicht gibt, werden beim Wechsel zurückgesetzt.
- **Geräte aus dem Katalog übernehmen:** Im Reiter „Geräte“ steht vor „Aus Katalog“ ein Feld „Katalog“ mit derselben Quelle. Bei „Alle Kataloge“ steht die Quelle hinter jedem Eintrag. Die zuletzt gewählte Quelle merkt sich der Browser.

## [0.3.0] – 2026-12-18

### Hinzugefügt

- **Gruppenadressen für Systemgeräte:** Systemgeräte wie Gira S1 oder X1 zeigen in der Geräteplanung ihre Kommunikationsobjekte je Funktionsblock. Über „+ GA“ wird einem Objekt eine Gruppenadresse des Projekts zugeordnet (Suche nach Adresse oder Name, passender DPT zuerst). Objekte, deren Nummer erst die Parametrierung vergibt, lassen sich unter „Weiteres Objekt zuordnen“ frei eintragen.
- Die Zuordnungen stehen in der Verknüpfungsliste, im CSV und im JSON-Export für die ETS-App (neue Herkunft `manual`).

### Geändert

- Ein erneuter ETS-Import ersetzt bei einem Gerät nur noch die Verknüpfungen aus der ETS. Von Hand zugeordnete Verknüpfungen bleiben erhalten.

## [0.2.4] – 2026-12-18

### Hinzugefügt

- **KNX-Produktdatei bei Systemgeräten:** Für Geräte wie Gira S1 oder X1 liest der GA-Planer jetzt alle Funktionsblöcke der Applikation mit ihren Kommunikationsobjekten aus: „Allgemein“ (geräteweite Objekte wie Fehler, Fernzugriff oder VPN), „Zeitserver“, „Datenlogger“ sowie die erste Instanz von Bausteinen wie „Benachrichtigung 1“ und „Aufzeichnung 1“, mit den Objektnummern, die die ETS vergibt. Die Vorschau im Import zeigt alle Blöcke.

## [0.2.3] – 2026-12-18

### Behoben

- **KNX-Produktdatei:** Steht ein Produkt in mehreren Rubriken des Herstellerkatalogs (z. B. Gira S1), wurde es mehrfach aufgelistet und die Auswahl konnte nicht angezeigt werden. Jedes Produkt erscheint jetzt nur einmal.

## [0.2.2] – 2026-12-17

### Behoben

- **Handy:** Lange Werte (E-Mail-Adressen, Dateinamen, Firmen- und Gerätenamen, Pfade) machten Seiten breiter als den Bildschirm, die Ansicht ließ sich seitlich verschieben, z. B. die Administrations-Übersicht. Lange Wörter brechen jetzt um, Spalten dürfen schmaler werden und Kennzeichnungen werden mit „…“ gekürzt. Geprüft auf allen Seiten mit iPhone 13 und iPhone SE.
- Administrations-Übersicht: „Letzte Ereignisse“ auf schmalen Bildschirmen untereinander.
- Adressen im Projekt: Namensspalte bricht um, DPT-Spalte auf dem Handy schmaler.
- Protokoll: Lizenz- und Support-Ereignisse mit deutscher Bezeichnung.

## [0.2.1] – 2026-12-17

### Behoben

- **Handy (iPhone/iPad):** Nach dem Antippen eines Eingabefelds und dem Speichern (z. B. Firmenname) blieb die Seite vergrößert und wirkte nach rechts verschoben, Schaltflächen waren abgeschnitten. Ursache war der automatische Zoom von Safari bei Feldern mit weniger als 16 px Schrift. Eingabefelder, Auswahllisten und Textfelder haben auf Touch-Geräten jetzt überall mindestens 16 px.

## [0.2.0] – 2026-12-17

### Neu

- **Hilfe-Button** („?“ oben rechts bzw. „Hilfe“ in der Seitenleiste) mit kurzen Tipps passend zur aktuellen Seite und direktem Weg zum Support.
- **Support-Anfragen:** Nutzer schreiben dem Server-Admin aus der App (Fehler, Frage, Wunsch, Lizenz), optional mit Bildschirmfoto (wird im Browser verkleinert) und technischen Angaben (Version, Seite, Browser, Projekt). „Meine Anfragen“ zeigt den Verlauf; neue Antworten werden am Hilfe-Button markiert und per E-Mail gemeldet. Funktioniert auch bei abgelaufener Lizenz.
- **Administration → Support:** Postfach mit Filter, Angaben zur Anfrage, Antworten mit Bild und Status (offen, in Bearbeitung, erledigt). Schreibt ein Nutzer zu einer erledigten Anfrage, öffnet sie sich wieder.
- **Push-Benachrichtigungen** (Web-Push) je Gerät, einschaltbar unter Administration → Support und im Profil: Server-Admins bei Lizenzanfragen, Registrierungen und Support-Nachrichten, Nutzer bei Antworten vom Support. Die Schlüssel (VAPID) erzeugt der Server selbst; der private Schlüssel liegt verschlüsselt in der Datenbank. Auf iPhone/iPad nur in der zum Home-Bildschirm hinzugefügten App.

## [0.1.0] – 2026-12-17

### Neu

- **Lizenzen** je Firma: Testversion (14 Tage, einstellbar), Solo (1 Platz), Firma (5 Plätze, erweiterbar) und Individuell, jeweils mit Ablaufdatum oder unbegrenzt.
  - **Module (Pakete):** Exporte (CSV für die ETS, Home Assistant, Verknüpfungsliste), Ausdrucke, vorgefertigte Kataloge und ETS-App-Export lassen sich je Lizenz zu- oder abwählen. Die Planung ist immer enthalten.
  - **Plätze:** Einladungen sind nur möglich, solange Plätze frei sind.
  - **Ablauf:** Hinweis im Programm und E-Mail an die Firmen-Admins 7 Tage und 1 Tag vorher. Danach nur noch Lesen; keine Daten werden gelöscht.
  - **Firma → Lizenz:** Übersicht (Lizenz, Laufzeit, belegte Plätze, Module) und Lizenzanfrage mit Lizenzart, Plätzen, Modulen und Nachricht.
  - **Administration → Lizenzen:** offene Anfragen mit aktuellem und gewünschtem Stand, Freischalten mit Ablaufdatum oder Ablehnen; Dauer der Testversion; Selbst-Registrierung ein/aus. Neue Anfragen und Registrierungen meldet eine E-Mail an die Server-Admins.
  - **Administration → Firmen:** Spalte „Lizenz“ und je Firma ein Lizenz-Editor mit Schnellwahl (+14 Tage, +30 Tage, +1 Jahr, unbegrenzt).
- **Testversion selbst starten** („Kostenlos testen“ auf der Anmeldeseite), mit Bestätigung per E-Mail.
- **Vorgefertigte Kataloge:** Der Server-Admin pflegt Katalogeinträge für alle; sichtbar für Firmen mit dem Modul „Kataloge“.
- Firmen-Admins können den Namen ihrer Firma ändern.

### Geändert

- **Jeder Nutzer gehört zu einer Firma.** Einzelnutzer haben eine eigene Firma mit einem Platz und sind dort Firmen-Admin. Bestehende Einzelnutzer bekommen beim Update eine eigene Firma „Solo“, unbegrenzt; bestehende Firmen bleiben unbegrenzt mit allen Modulen.
- Wer aus einer Firma entfernt wird (oder deren Firma gelöscht wird), bekommt eine eigene Firma mit Testversion. Einzelnutzer können einer anderen Firma zugeordnet werden; die leere eigene Firma wird dann entfernt.
- Neue Versionierung: MAJOR für größere Umbauten, MINOR für Erweiterungen, PATCH für Fehlerbehebungen.

## [0.0.53] – 2026-12-17

### Geändert

- **Geräte-Katalog auf dem Handy übersichtlicher:** Statt der aufgelösten Tabelle mit unbeschrifteten Werten zeigt jede Karte oben Hersteller, Typ und KNX-Kennzeichen, darunter die Bezeichnung in voller Breite, die Artikelnummer und die Angaben als beschriftete Felder („2 Kanäle“, „4 TE“, „12 mA“, „EK …“, „LP …“). Leere Angaben entfallen, Bearbeiten/Löschen stehen kompakt unten rechts. Keine Karte mehr in der Karte; Suche in voller Breite, Werkzeug-Knöpfe im 2er-Raster.

## [0.0.52] – 2026-12-17

### Neu

- **Abgleich nach ETS-Import:** Der Dialog „ETS-Projekt importieren“ vergleicht das eingelesene Projekt vor der Übernahme mit der Planung und zeigt gleiche Adressen, Adressen nur in der ETS, nur in der Planung, mit anderem Namen und mit anderem Datenpunkttyp (Planung → ETS), jeweils mit Raum. Passt die Adressdarstellung nicht (zwei-/dreistufig), wird das angezeigt.

## [0.0.51] – 2026-12-17

### Neu

- **Raumbuch für Kunden** (Drucken / PDF → „Raumbuch für Kunden“): Funktionen Geschoss für Geschoss und Raum für Raum mit Anzahl, Bezeichnungen und Hinweisen, dazu die Bedienelemente (Taster, Sensoren) des Raums. Keine Gruppenadressen, keine Adressanzahl und keine Richtlinie im Kopf; Bezeichnungen, Hinweise, Bedienelemente und Projektnotizen sind abwählbar.
- **Taster-Beschriftung** (Drucken / PDF → „Taster-Beschriftung“): je Tastsensor ein Raster aus Beschriftungsfeldern mit der Funktion jeder Taste, nach Raum gegliedert. Der Raumname wird weggelassen („Licht dimmbar“ statt „Licht dimmbar Wohnen“). Spalten je Taster sowie Breite und Höhe der Felder in mm sind einstellbar; Texte lassen sich vor dem Drucken direkt anklicken und ändern (nur für den Ausdruck).

## [0.0.50] – 2026-12-17

### Neu

- **Reiter „Topologie“:** Bereiche und Linien mit Bezeichnung und Spannungsversorgung (160/320/640/1280 mA) anlegen. Geräte gehören über ihre physikalische Adresse zu einer Linie.
  - **Physikalische Adressen automatisch:** Geräte einzeln oder alle ohne Adresse einer Linie zuordnen, dabei die nächste freie Gerätenummer ab 1 vergeben; fehlende Nummern ergänzen oder die Linie neu nummerieren. Spannungsversorgungen bekommen keine Nummer und zählen nicht als Teilnehmer.
  - **Teilnehmer je Linie** mit Balken „x / 64“; mehr als 64 Geräte meldet die Plausibilitätsprüfung (Linienverstärker nötig).
  - **Buslast je Linie:** Summe der Stromaufnahmen gegen die Spannungsversorgung, Hinweis ab 80 %, Warnung bei Überlast. Geräte ohne Angabe werden gezählt und angezeigt. Ohne eingetragene Versorgung wird sie aus dem Namen eines Systemgeräts gelesen (z. B. „Spannungsversorgung 640 mA“).
  - Neue Prüfungen: volle Linie, Überlast, hohe Auslastung, Buslast ohne Spannungsversorgung, doppelte und ungültige physikalische Adressen.
- **Stromaufnahme (mA)** je Gerät und Katalogeintrag: aus KNX-Produktdateien und ETS-Projekten (`BusCurrent` der Hardware), in der Katalog-CSV als Spalte „Busstrom (mA)“, von Hand im Katalog, im Reiter „Geräte“ und in der Topologie.
- **ETS-Import** übernimmt die Linien der ETS-Topologie mit ihren Namen.

## [0.0.49] – 2026-12-17

### Geändert

- **Bearbeiten großer Projekte deutlich schneller.** Gemessen mit 20.000 Adressen und 60 Aktoren, vier Adressen nacheinander umbenennen:

  | | vorher | jetzt |
  | --- | --- | --- |
  | Umbenennen bis zur fertigen Ansicht | 0,33–1,2 s | 0,12–0,16 s |
  | Blockierte Oberfläche insgesamt | 3,4 s | 0,35 s |
  | Gesendete Daten beim Speichern | 15 MB | 0,6 KB |

  - **Rückgängig ohne Vollkopie:** Ein Rückgängig-Schritt kopiert nur die geänderten Einträge (z. B. eine Adresse), alles andere teilt er mit dem vorigen Stand. Die Adressen werden nach jeder Änderung aus dieser Kopie berechnet statt über die reaktiven Daten.
  - **Speichern nur des Geänderten:** Statt des ganzen Plans (bei 20.000 Adressen ~4 MB je Speichern) gehen nur die geänderten Einträge an den Server (`PATCH /api/projects/:id/plan`). Der Server ergänzt den Rest aus dem gespeicherten Stand derselben Revision und prüft danach den ganzen Plan wie bisher.
  - **Reiter „Geräte“:** Die Auswahllisten der Kanäle werden erst beim Öffnen (Klick, Tippen oder Tastatur-Fokus) gefüllt. Bei vielen Geräten und Funktionen spart das zehntausende Einträge auf der Seite.

## [0.0.48] – 2026-12-16

### Geändert

- **Große Projekte laden viel schneller.** Gemessen mit 20.000 Adressen und 60 Aktoren, im Browser vom Klick bis zur fertigen Ansicht:

  | | vorher | jetzt |
  | --- | --- | --- |
  | Projekt öffnen | 2,4 s | 0,15 s |
  | Seite neu laden | 3,8 s | 0,24 s |
  | Reiter „Adressen“ | 0,97 s | 0,05 s |
  | Reiter „Räume“ | 1,8 s | 0,08 s |
  | Reiter „Geräte“ | 0,6 s | 0,19 s |

  - Die Adressliste zeichnet zuerst 100 Adressen und lädt beim Scrollen automatisch nach (oder über „Weitere … anzeigen“). Suche, Filter und Massenauswahl gelten weiter für alle Adressen.
  - Eigene Adressen im Raum-Konfigurator: zuerst 20 je Raum, der Rest auf Knopfdruck.
  - Die Adressen werden direkt nach dem Laden ohne den Umweg über die reaktiven Daten berechnet; die Plausibilitätsprüfung läuft nur noch einmal.
  - Der Server komprimiert seine Antworten (brotli/gzip): ein Projekt mit 20.000 Adressen sind statt ~4 MB nur noch einige hundert KB.
  - Der Server hält den geprüften Plan der zuletzt geöffneten Projekte im Speicher und liest für Rechteprüfungen (z. B. das Lebenszeichen alle 20 s) den Plan nicht mehr aus der Datenbank.

## [0.0.47] – 2026-12-16

### Behoben

- **ETS-Import: Kanäle blieben „frei“.** Nach dem Import eines ETS-Projekts standen die Verknüpfungen nur in der Verknüpfungsliste, die Kanal-Auswahl zeigte „frei (Reserve)“. Jetzt gilt:
  - Gehören die verknüpften Gruppenadressen eines Kanals zu einer geplanten Funktion, wird der Kanal beim Import mit dieser Funktion belegt.
  - Sonst zeigt die Auswahl die ETS-Verknüpfung, z. B. „ETS: 1/1/0 Küche Decke (+2)“, und der Kanal zählt als belegt.
  - „Automatisch belegen“ übernimmt die Zuordnung auch für schon importierte Geräte.

## [0.0.46] – 2026-12-16

### Neu

- **Sensoren und Taster:** neuer Gerätetyp „Sensor / Taster“ für Tastsensoren, Präsenzmelder, Wetterstationen und Raumtemperaturregler.
  - Ein Sensor gehört zu einem Raum statt zu einem Verteiler und wird nach Raum gruppiert.
  - Seine Kanäle dürfen Funktionen belegen, die schon ein Aktor schaltet. Die Verknüpfungen erscheinen in der Verknüpfungsliste und im ETS-App-Export.
  - „Automatisch belegen“ ordnet die Funktionen des eigenen Raums zu.
- **Systemgeräte:** neuer Gerätetyp für Gira X1, Gira S1, IP-Router, Spannungsversorgung und Koppler. Ohne Kanäle, aber mit TE, Preisen und Stückliste.
- Typerkennung beim Import aus KNX-Produktdateien und ETS-Projekten sowie im Katalog-CSV (`Sensor`, `Systemgerät`).
- ETS-App-Export: je Gerät zusätzlich `type` und `room`.

### Geändert

- Der Reiter „Aktoren“ heißt jetzt „Geräte“, der Katalog „Geräte-Katalog“.

## [0.0.45] – 2026-12-14

### Geändert

- **Große Projekte:** Ein Projekt kann jetzt bis zu 20.000 eigene Adressen haben (vorher 5.000). Größere ETS-Projekte und CSV-Dateien lassen sich damit importieren.

### Behoben

- **Langsame Raumansicht bei vielen eigenen Adressen:** Mit 20.000 Adressen dauerte das Öffnen eines Projekts über eine Minute, weil die Raumansicht für jede Adresse die ganze Liste durchsuchte. Jetzt dauern Import und Öffnen wenige Sekunden.

## [0.0.44] – 2026-12-14

### Neu

- **Export für eine ETS-App (JSON):** neues Ziel „ETS-App (JSON)“ im Export-Dialog.
  - Enthält Haupt- und Mittelgruppen, Gruppenadressen mit DPT und je Aktor die Verknüpfungen Objektnummer → Gruppenadresse samt physikalischer Adresse.
  - Grundlage für eine ETS-App, die Adressen und Verknüpfungen direkt in der ETS anlegt. Formatbeschreibung: `docs/ets-app-format.md`.

## [0.0.43] – 2026-12-14

### Neu

- **ETS-Projekt importieren:** „Import → ETS-Projekt importieren“ (auch im Reiter „Aktoren“) übernimmt aus einer `.knxproj`:
  - die Gruppenadressen mit Name, DPT, Beschreibung und den Namen der Haupt- und Mittelgruppen; schon belegte Adressen werden übersprungen oder überschrieben,
  - die Geräte wie in 0.0.42,
  - die Verknüpfungen Objekt → Gruppenadresse. Sie erscheinen in der Verknüpfungsliste des Aktors, im Druck und in der CSV.

### Entfernt

- **Export als ETS-Projekt (.knxproj)** und **Verknüpfungen in ein ETS-Projekt schreiben:** Die ETS lehnt solche Dateien ab („Projektdatei hat keine gültige Signatur“). Eine gültige Signatur kann nur die ETS selbst erzeugen. Zurück in die ETS geht es über den CSV-Export und die Verknüpfungsliste.

### Behoben

- Die Verknüpfungsliste stürzte ab, wenn eine Gruppenadresse an mehreren Objekten desselben Aktors hing.

## [0.0.42] – 2026-12-14

### Neu

- **Aktoren aus einem ETS-Projekt übernehmen:** Im Reiter „Aktoren“ liest „Aus ETS-Projekt übernehmen“ eine aus der ETS exportierte `.knxproj` (ab ETS 5.7, ohne Passwort).
  - Je Gerät werden physikalische Adresse, Hersteller, Bestellnummer, Breite und die Kanäle mit genau den Objekten übernommen, die in der ETS mit der aktuellen Parametrierung sichtbar sind.
  - Auch Objekte in Modulen (Gira-Schaltaktoren, DALI-Gateways) mit ihren echten Objektnummern.
  - Je Gerät: neu anlegen, mit vorhandenem Aktor verbinden oder überspringen. Die Datei wird nicht gespeichert.
- **Verknüpfungen ins ETS-Projekt zurückschreiben, experimentell:** Im Export-Dialog „ETS-Projekt“ gibt es den Modus „In mein ETS-Projekt schreiben“.
  - Er ergänzt das ETS-Projekt um fehlende Gruppenadressen (mit Haupt- und Mittelgruppen) und trägt die Verknüpfungen an den Objekten ein. Die Geräte werden über die physikalische Adresse zugeordnet.
  - Parameter, Topologie und Vorhandenes bleiben unverändert. Ein Bericht nennt fehlende Geräte und nicht sichtbare Objekte.
  - Die ETS-Signatur passt nach der Änderung nicht mehr und wird entfernt (zum Ausprobieren optional beibehalten). Ob die ETS die Datei annimmt, ist noch nicht getestet.

### Geändert

- Gleich benannte Kanäle aus der ETS (z. B. Gruppe 1 auf DALI-Linie 1 und 2) bekommen den Präfix des Objektnamens, z. B. „[S1.1]“ und „[S2.1]“.

## [0.0.41] – 2026-12-13

### Neu

- **Export als ETS-Projekt (.knxproj), experimentell:** neues Ziel „ETS-Projekt“ im Export-Dialog.
  - Enthält Gebäude, Gruppenadressen und Aktoren mit physikalischer Adresse und Verknüpfungen.
  - Die Produktdateien der Aktoren werden beim Export erneut ausgewählt und nicht gespeichert.
  - Ein Bericht zeigt, was übernommen wurde und was fehlt.
  - Grenzen: Die Datei ist nicht von der ETS signiert und nur mit xknxproject (Home Assistant) geprüft. Unterstützt wird nur das Datenformat ETS 5.7 (Schema 20). Objekte in Modulen und erst nach Parametrierung sichtbare Objekte werden nicht verknüpft. Parameter werden nicht gesetzt.
- **Mehrere Instanzen auf einmal belegen:** Wird einem Aktorkanal eine Funktion mit Anzahl > 1 zugeordnet (z. B. „Licht dimmbar“ ×5 an einem DALI-Gateway), verteilt der GA-Planer die übrigen Instanzen auf die folgenden freien Kanäle. Ein Hinweis nennt die belegten Kanäle.

## [0.0.40] – 2026-12-08

### Geändert

- **Große Monitore:** Die Projektansicht war auf 1400 Pixel Breite begrenzt, auf einem 27"-Monitor blieb rechts viel Platz leer. Jetzt nutzt sie die ganze Breite.
  - Ab 1800 Pixel bekommen die Räume mehr Platz als die Adressliste.
  - Bei „Alle Räume“ stehen die Raumkarten auf breiten Bildschirmen in mehreren Spalten.
  - Andere Seiten wie die Projektliste behalten ihre Breite.

## [0.0.39] – 2026-12-08

### Neu

- **Einzelraum-Ansicht im Reiter „Räume“:** Umschalter „Alle Räume / Einzelraum“.
  - In der Einzelraum-Ansicht stehen oben alle Räume je Geschoss als Auswahl, mit Adresszahl und einem Punkt bei offenen Punkten. Darunter steht nur der gewählte Raum. Neue Räume lassen sich direkt dort anlegen und werden gleich ausgewählt.
  - Ab 8 Räumen startet der GA-Planer in dieser Ansicht. Die Wahl merkt sich der Browser.
- **Statuszeile im Projektkopf:** Neben der Adresszahl stehen Konflikte, Hinweise der Plausibilitätsprüfung, Funktionen ohne Aktorkanal und offene Punkte. Ein Klick führt direkt hin, Hinweise klappen die Prüfung auf.

### Geändert

- **Handy:**
  - Der Zurück-Pfeil steht neben dem Projektnamen.
  - Die Reiter liegen in einer wischbaren Zeile statt in zwei, der aktive Reiter bleibt sichtbar.
- **Gebäude am PC:** Die Eingabefelder sind nicht mehr bildschirmbreit.

## [0.0.38] – 2026-12-08

### Geändert

- **Übersichtlichere Projektansicht am PC:**
  - Die Adressliste steht nur noch im Reiter „Räume“ rechts daneben. Dort kann man sie mit „Adressliste ausblenden“ abschalten, die Einstellung merkt sich der Browser.
  - Gebäude, Aktoren, Versionen & Links und Projekt nutzen jetzt die volle Breite. So passen z. B. das Formular für neue Aktoren und die Raumliste in eine Zeile.
  - Der Reiter „Adressen“ ist auch am PC sichtbar und zeigt die Adressliste in voller Breite.
  - Die Reiter bleiben beim Scrollen oben stehen.
- **Handy:** Der Hinweis „Projekt auch in einem anderen Tab geöffnet“ ist kompakter, und der Abstand unter den Reitern ist kleiner.

## [0.0.37] – 2026-12-08

### Behoben

- **KNX-Produktdateien von MDT und ABB:** Bisher wurden die Produkte erkannt, aber ohne Kommunikationsobjekte.
  - **MDT** legt in der Applikation keine Kanäle an. Die Kanäle werden jetzt aus dem Objektnamen gebildet („Kanal A: Rollladen Auf/Ab“).
  - **ABB** verweist je Gerät auf zwei Applikationen, von denen eine nur die Firmware enthält. Jetzt wird die Applikation mit den Objekten genommen. Gerätekanäle wie „Manuelle Bedienung“ werden nicht mehr als Ausgang gezählt.
  - Die Zuordnung Gruppenadresse → Objekt hielt bei ABB jedes Objekt für eine Rückmeldung, weil der Kanal „Ausgang A“ heißt. Das ist korrigiert.
  - Geprüft mit MDT JAL-xx.02 (Applikation 3.8), ABB JRA/S x.230.5.2 und Gira-Schaltaktoren. Bei einer Jalousie werden jeweils Auf/Ab, Stopp/Lamelle, Position, Lamellenposition und beide Rückmeldungen zugeordnet.
- Die Breite aus der Produktdatei wird auf ganze TE gerundet. Der ABB JRA/S 12fach hat jetzt 12 statt 11,5 TE.

## [0.0.36] – 2026-12-08

### Neu

- **DALI-Gateways in der Aktor-Kanalplanung:** neuer Aktortyp „DALI-Gateway“ (Kürzel DG) für geschaltetes und dimmbares Licht.
  - Die Adressierung ist wählbar:
    - **DALI-Gruppen:** 16 je Linie, Kanäle „G1“ bis „G16“, bei zwei Linien „1G1“ … „2G16“.
    - **Einzelne EVG:** 64 je Linie, Kanäle „E1“ bis „E64“.
  - „Automatisch belegen“ ordnet Licht- und Dimmfunktionen zu.
  - Bei Gruppen lässt sich je Gruppe die Anzahl der EVG eintragen. Der GA-Planer zeigt daraus die Auslastung je Linie und warnt in der Plausibilitätsprüfung, wenn eine Linie mehr als 64 EVG hätte. Die EVG-Zahl erscheint auch im Druck der Kanalbelegung.
  - DALI wird beim Katalog-CSV (Typ „DALI-Gateway“) und beim Import von KNX-Produktdateien erkannt.

## [0.0.35] – 2026-12-08

### Neu

- **KNX-Produktdateien (.knxprod) im Aktoren-Katalog:** Im Katalog unter „KNX-Produktdatei“ die Datei des Herstellers hochladen, auch als ZIP verpackt.
  - Der GA-Planer liest alle Produkte der Datei mit Bezeichnung, Bestellnummer, Kanälen, Breite in TE und den Kommunikationsobjekten je Kanal, z. B. „598 A1 - Eingang · Schalten“. Ausgewertet wird der Auslieferungszustand der Applikation. Objekte, die erst nach Parametrierung erscheinen, werden als solche gekennzeichnet.
  - Vorschau mit Auswahl der Produkte und der Objekte je Kanal. Vorhandene Artikel werden aktualisiert, Preise und Beschreibung bleiben erhalten.
  - Gespeichert wird nur die Objektliste, nicht die Produktdatei.
- **Verknüpfungen Gruppenadresse → Kommunikationsobjekt:**
  - Ein aus dem Katalog übernommener Aktor bringt seine Objektliste mit. Der GA-Planer ordnet jeder Gruppenadresse eines belegten Kanals das passende Objekt zu (nach DPT, Richtung und Name).
  - Im Reiter „Aktoren“ zeigt jeder Aktor seine Verknüpfungen. Hinweise erscheinen bei Objekten, die erst nach Parametrierung sichtbar sind, und bei Gruppenadressen ohne passendes Objekt.
  - Neue Druckansicht „Verknüpfungsliste (ETS)“ zum Abhaken in der ETS sowie Export als CSV.
  - Der ETS-Export schreibt auf Wunsch Aktor, Kanal und Objektnummer in die Beschreibung der Gruppenadressen, z. B. „Schalten | SA1 (1.1.5) A1 · Obj. 598“.
  - Bei bestehenden Aktoren lässt sich die Objektliste aus dem Katalog nachträglich übernehmen.

## [0.0.34] – 2026-12-07

### Neu

- **Formatierte Beschreibungen im Aktoren-Katalog:** Die Beschreibung darf jetzt bis zu 20.000 Zeichen lang sein (vorher 1.000) und einfach formatiert werden: Überschriften, **fett**, *kursiv*, Aufzählungen, nummerierte Listen, Code und Links (z. B. zum Datenblatt).
  - Editor mit Formatierungsleiste (Strg+B, Strg+I, Strg+K), Umschalter „Schreiben/Vorschau“, Zeichenzähler und einem Feld, das mit dem Text mitwächst.
  - In der Katalogliste steht eine Vorschauzeile, die ganze Beschreibung klappt in voller Breite auf. Im Reiter „Aktoren“ lässt sich die Beschreibung des gewählten Katalogartikels anzeigen.
  - Mehrzeilige Beschreibungen bleiben beim CSV-Export und -Import erhalten.

## [0.0.33] – 2026-12-07

### Neu

- **Aktoren-Katalog:** neue Seite „Katalog“ für Aktoren und Geräte mit Hersteller, Bezeichnung, Artikelnummer, Typ, Kanälen, Breite (TE), EK, LP und Beschreibung, persönlich oder für die Firma.
  - CSV-Import mit Vorschau (neu/aktualisiert/übersprungen/fehlerhafte Zeilen), leere Vorlage zum Herunterladen und CSV-Export. Es werden keine Herstellerdaten mitgeliefert.
  - Im Reiter „Aktoren“ übernimmt „Aus Katalog“ alle Angaben in den neuen Aktor.
- **Aktoren mit Hersteller, TE und Preisen:** Felder beim Anlegen und Bearbeiten. Die Stückliste zeigt TE, EK und LP mit Summen, jeder Verteiler seine belegte Breite in TE.

### Geändert

- Der Button „Aktor hinzufügen“ ist nicht mehr auf Spaltenbreite gestreckt.
- Kunden-Links enthalten keine Aktoren (und damit keine Preise) mehr.

## [0.0.32] – 2026-12-07

### Neu

- **Offene Punkte pro Raum:**
  - Im Raum-Konfigurator lassen sich bei jedem Raum Klärungen und Aufgaben notieren („+ Offener Punkt“). Abhaken blendet sie aus.
  - Über den Räumen steht die Übersicht „Offene Punkte“ mit allen Punkten des Projekts in Gebäudereihenfolge. Allgemeine Punkte ohne Raum lassen sich dort ergänzen, erledigte Punkte auf Wunsch einblenden.
  - Offene Punkte gehören zum Planungsstand: Rückgängig/Wiederholen, Versionen und Autosave gelten auch für sie.
  - Anmerkungen von Kunden lassen sich mit einem Klick als offenen Punkt beim richtigen Raum übernehmen.
  - Die Druckansicht listet die offenen Punkte zum Abhaken (abschaltbar).
  - Über Kunden-Links sind offene Punkte nicht sichtbar.

## [0.0.31] – 2026-12-07

### Neu

- **Raumvorlagen:** Raumtypen mit ihren Funktionen in der Richtlinie speichern, z. B. „Wohnzimmer: 2× Licht dimmbar, 2× Jalousie, 1× Heizung“.
  - Im Raum-Konfigurator gibt es je Raum den Button „Raumvorlage“: Eine Vorlage anklicken fügt ihre Funktionen dem Raum hinzu. „Raum als Vorlage speichern“ übernimmt die Funktionen eines fertig geplanten Raums in die Richtlinie.
  - Beim Anlegen eines Raums lässt sich direkt eine Raumvorlage wählen.
  - Auf der Seite der Richtlinie werden Raumvorlagen angelegt, bearbeitet und gelöscht. Je Funktion lassen sich Anzahl und Beschriftungen festlegen, z. B. „Decke, Wand“. Im Projekt wird daraus „Licht dimmbar Wohnen Decke“.
  - Raumvorlagen sind Teil des JSON-Exports und -Imports von Richtlinien und werden beim Kopieren mitgenommen. Wird eine Funktion umbenannt, ziehen die Raumvorlagen mit.
  - Die Beispielrichtlinie enthält die Raumvorlagen Wohnzimmer, Schlafzimmer und Bad.

### Behoben

- Fehlermeldungen mit Platzhaltern zeigen jetzt die Werte an, z. B. „höchstens 20 Kunden-Links“.

## [0.0.30] – 2026-12-07

### Neu

- **Kunden-Links:** Im Reiter „Versionen & Links“ lassen sich Links zum Ansehen ohne Konto erstellen.
  - Ein Link zeigt entweder den aktuellen Planungsstand oder eine feste Version, z. B. „Angebot“.
  - Gültigkeit unbegrenzt oder 7, 30 bzw. 90 Tage. Ein Link lässt sich jederzeit widerrufen, Kopieren geht mit einem Klick.
  - Die Kundenansicht (`/s/…`) zeigt Raum für Raum die geplanten Funktionen, auf Wunsch mit Gruppenadressen. Sie ist für Handys optimiert und wird nicht von Suchmaschinen erfasst.
  - Kunden können pro Raum oder allgemein Anmerkungen hinterlassen. Das lässt sich je Link abschalten.
  - Im Projekt erscheinen die Anmerkungen mit Raum und Datum und lassen sich als erledigt markieren. Pro Link werden Aufrufe und offene Anmerkungen angezeigt.
  - Interne Projektnotizen sind über den Link nicht sichtbar. Erstellen und Widerrufen stehen im Audit-Log.

## [0.0.29] – 2026-12-07

### Neu

- **Home-Assistant-Export:** Der Export-Dialog hat neben „ETS (CSV)“ jetzt „Home Assistant (YAML)“. Er erzeugt den Abschnitt `knx:` für die KNX-Integration:
  - Lichter mit Schalten, Status und Helligkeit, Steckdosen als Schalter, Jalousien mit Auf/Ab, Stopp/Schritt, Position und Lamelle, Heizungen mit Ist-Temperatur, Sollwert und Betriebsart.
  - Sensoren und Binärsensoren für Messwerte und eigene Adressen.
  - Die Zuordnung erfolgt über den DPT und die Objektbezeichnung (z. B. „Rückmeldung“ oder „_RM“ für Statusadressen).
  - Nicht zuordenbare Funktionen werden genannt. Mit Vorschau, Kopieren in die Zwischenablage und Anleitung zum Einbinden. Optional wird der Raum an den Namen angehängt.

### Geändert

- Der Button in der Projektleiste heißt jetzt „Export“.

## [0.0.28] – 2026-12-07

### Neu

- **Verteiler-Beschriftung drucken:** Die Druckansicht hat zwei neue Gliederungen, sobald Aktoren geplant sind.
  - **Verteiler-Belegung:** Je Verteiler und Aktor eine Tabelle mit Kanal, Funktion, Raum und Gruppenadresse. Freie Kanäle sind als Reserve markiert. Am Ende steht die Stückliste.
  - **Etiketten:** Beschriftungsstreifen je Aktor zum Ausschneiden. Jedes Feld zeigt Kanal, Funktion und Gruppenadresse. Die Feldbreite in mm lässt sich an das Raster des Aktors anpassen und wird gespeichert.

### Behoben

- Die Plausibilitätsprüfung „Funktionen ohne Kanal“ markierte in der Adressliste die falschen Adressen.

## [0.0.27] – 2026-12-07

### Neu

- **Aktor-Kanalplanung** (neuer Reiter „Aktoren“):
  - Aktoren mit Typ, Kanalzahl, Verteiler, Hersteller/Artikel und physikalischer Adresse anlegen. Typen sind Schalt-, Dimm-, Jalousie- und Heizungsaktor, Binäreingang und sonstige Geräte.
  - Jedem Kanal (A, B, C …) eine Funktion zuordnen. Passende Funktionen stehen oben in der Auswahl, z. B. dimmbares Licht auf einem Dimmaktor.
  - „Automatisch belegen“ verteilt alle noch freien Funktionen in Gebäudereihenfolge auf passende Kanäle.
  - Übersicht der belegten und freien Kanäle, gruppiert nach Verteiler, dazu eine Liste der Funktionen ohne Kanal und eine Stückliste (gleiche Aktoren zusammengefasst).
  - Im Raum-Konfigurator steht bei jeder Funktion ihr Kanal, z. B. „⚡ SA1 C“.
  - Die Plausibilitätsprüfung meldet Funktionen ohne Kanal und Kanäle, deren Funktion entfernt wurde. Solche Kanäle lassen sich mit einem Klick bereinigen.

### Geändert

- Auf schmalen Handys stehen die Projekt-Reiter jetzt in zwei Zeilen.

## [0.0.26] – 2026-12-07

### Neu

- **Massenbearbeitung in der Adressliste:** Über „Auswählen“ lassen sich mehrere Adressen markieren, einzeln oder mit „Alle angezeigten“ (zusammen mit Suche und Filtern). Danach gibt es diese Aktionen:
  - **DPT setzen** für alle markierten Adressen
  - **Suchen & Ersetzen** in den Namen, z. B. „Wohnen“ → „Wohnzimmer“, mit Vorschau und wahlweise mit Groß-/Kleinschreibung
  - **Neu nummerieren:** fortlaufend ab einer Startadresse; belegte Adressen werden übersprungen
  - **Änderungen zurücksetzen:** manuelle Namen, Adressen und DPTs zurück auf die erzeugten Werte
  - **Löschen**

  Alles lässt sich mit „Rückgängig“ zurücknehmen.

## [0.0.25] – 2026-12-07

### Behoben

- **Passkey hinzufügen schlug fehl** („Der Passkey konnte nicht bestätigt werden“), wenn die Adresse im Browser nur im Port oder Schema von `PUBLIC_URL` abwich. Das passiert z. B. bei `PUBLIC_URL` mit `:8085`, während der Aufruf über den Reverse-Proxy ohne Port erfolgt. Jetzt wird jede HTTPS-Adresse mit demselben Hostnamen wie in `PUBLIC_URL` akzeptiert; fremde Domains bleiben ausgeschlossen.

### Geändert

- **Klare Fehlermeldungen bei Passkeys:**
  - Passt die Domain nicht zu `PUBLIC_URL`, nennt die Meldung beide Adressen und sagt, was zu tun ist.
  - Der Aufruf über eine andere Domain oder die IP-Adresse wird erkannt.
  - Im Profil erscheint schon vorab ein Hinweis, wenn die App nicht über die Adresse aus `PUBLIC_URL` geöffnet ist.

## [0.0.24] – 2026-12-07

### Neu

- **Hinweis bei gleichzeitiger Bearbeitung:** Hat jemand anderes dasselbe Projekt geöffnet, erscheint oben ein Hinweis, z. B. „Max Mustermann bearbeitet dieses Projekt gerade (seit 10:12)“.
  - Wer nur Leserechte hat, wird dezent als „sieht sich dieses Projekt an“ angezeigt.
  - Auch das eigene Konto in einem zweiten Tab oder auf einem anderen Gerät wird erkannt.
- **Fremde Änderungen fallen sofort auf:** Hat jemand anderes inzwischen gespeichert, erscheint „Erika hat das Projekt um 10:15 geändert“ mit „Neu laden“, noch bevor es beim eigenen Speichern zum Konflikt kommt.
- Die Seite meldet sich etwa alle 20 Sekunden beim Server. Nach 45 Sekunden ohne Lebenszeichen verschwindet der Eintrag, beim Schließen der Seite sofort.

## [0.0.23] – 2026-12-07

### Neu

- **Plausibilitätsprüfung** in der Adressliste. Sie meldet Auffälligkeiten, die keine harten Konflikte sind:
  - Adressen ohne Datenpunkttyp oder mit unbekanntem Datenpunkttyp
  - Adressen ohne Namen
  - mehrfach vergebene Namen, z. B. „Alles aus“ auf 0/0/1 und 0/0/2
  - fast volle Mittelgruppen, z. B. „1/1 Erdgeschoss: nur noch 12 Adressen frei“
  - Räume ohne Funktionen (als Info)

  Mit „Anzeigen“ zeigt die Liste nur die betroffenen Adressen, „Alle anzeigen“ hebt das wieder auf. Ohne Auffälligkeiten erscheint ein grüner Haken.

## [0.0.22] – 2026-12-07

### Neu

- **Drucken / PDF der Adressliste:** Über den Button „Drucken“ im Projekt öffnet sich eine Druckansicht, z. B. für den Elektriker oder die Kundendokumentation. Ein PDF entsteht über „Als PDF speichern“ im Druckdialog.
  - Gliederung nach Gebäude (Zentral, dann Geschoss und Raum) oder nach Gruppenadressen (Haupt- und Mittelgruppe).
  - Spalten Funktion, Datenpunkttyp und Beschreibung lassen sich abwählen. Reserven und Projektnotizen können mitgedruckt werden.
  - Kopf mit Kunde, Planungsstand, Umfang und Richtlinie, dazu ein Hinweis, falls noch Konflikte bestehen.
  - Ausgabe auf A4 ohne Navigation, Tabellenköpfe wiederholen sich auf jeder Seite. Die gewählten Optionen bleiben im Browser gespeichert.

## [0.0.21] – 2026-12-07

### Neu

- **Projekt-Versionen** (neuer Reiter „Versionen“): Wichtige Planungsstände lassen sich unter einem Namen festhalten, z. B. „Angebot“ oder „Ausführung“, optional mit Notiz. Bis zu 100 Versionen pro Projekt.
- **Vergleich:** Zwei Versionen oder eine Version mit dem aktuellen Stand vergleichen. Die Übersicht zeigt z. B. „5 neu, 2 entfernt, 3 verschoben, 4 umbenannt, 1 DPT geändert“, dazu neue und entfernte Räume und die Reserven. Darunter steht jede Adresse mit altem und neuem Wert.
- **Wiederherstellen:** Ein Projekt lässt sich auf eine Version zurücksetzen. Der aktuelle Stand wird vorher automatisch als Version gesichert, und „Rückgängig“ funktioniert auch danach.
- Speichern, Wiederherstellen und Löschen von Versionen steht im Audit-Log. Rechte wie beim Projekt: Wer nur lesen darf, kann Versionen ansehen und vergleichen.

### Geändert

- Die Projekt-Reiter passen auf schmalen Handys jetzt ohne Scrollen in eine Zeile.

## [0.0.20] – 2026-12-07

### Neu

- **Filter in der Adressliste:** Hinter „Filter“ lässt sich die Liste eingrenzen.
  - Nach Hauptgruppe, Geschoss, Raum (auch „ohne Raum“) und Funktion.
  - Auf Wunsch nur Konflikte, nur manuell geänderte Adressen, nur Objekte ohne DPT oder nur freie Adressen.

  Die Zahl aktiver Filter steht am Button, „Zurücksetzen“ hebt alle auf.
- **Suche mit mehreren Begriffen:** Alle Wörter müssen passen (z. B. „Küche dimmen“). Durchsucht werden auch Beschreibungen.
- **Trefferzähler:** Unter dem Filter steht, wie viele Adressen angezeigt werden, z. B. „6 von 9 Adressen“.
- **Konflikte finden:** Der Konflikt-Hinweis hat einen Button „Betroffene Adressen anzeigen“.

## [0.0.19] – 2026-12-07

### Neu

- **Projekt duplizieren** mit Dialog: neuer Name und Kunde, und was übernommen wird:
  - alles
  - Gebäude und Funktionen ohne manuelle Änderungen
  - nur das Gebäude

  Notizen sind optional.
- **Neues Projekt aus bestehendem Projekt:** Im Dialog „Neues Projekt“ lässt sich ein vorhandenes Projekt als Startpunkt wählen, z. B. für ein ähnliches Haus. Richtlinie und Gebäude werden übernommen.

### Behoben

- Nach dem Duplizieren zeigte die Projektseite noch das ursprüngliche Projekt an, bis man neu lud.

## [0.0.18] – 2026-12-07

### Neu

- **Admin-Übersicht** (Administration → Übersicht): Kennzahlen zu Nutzern (aktiv, mit 2FA, gesperrt), Firmen, Projekten (mit Konflikten), aktiven Sitzungen und fehlgeschlagenen Logins; dazu Systeminfos (Version, Datenbankgröße, letztes Backup, E-Mail-Versand) und die letzten Ereignisse.
- **Protokoll:** Das Audit-Log ist jetzt in der Oberfläche einsehbar, durchsuchbar (E-Mail, IP, Aktion) und nach Bereich filterbar.
- **Backups:**
  - Täglich ein automatisches, konsistentes Backup der Datenbank nach `/data/backups`. Aufbewahrt werden die letzten `BACKUP_KEEP` (Standard 14).
  - Unter Administration → Backups: Backup erstellen, herunterladen, hochladen, löschen und wiederherstellen.
  - Eine Wiederherstellung wird beim Neustart eingespielt. Die bisherige Datenbank wird vorher gesichert.
- **Projektliste:** Projekte mit Konflikten sind markiert und lassen sich filtern. Dazu kommen eine Suche und eine Gesamtzahl der Adressen.
- **App (PWA):** Hinweis bei fehlender Verbindung und bei neuer Version („Neu laden“), „App installieren“ im Profil, Schnellzugriffe im App-Icon.
- Unraid-Template: Variable `BACKUP_KEEP` und Neustart-Richtlinie `--restart unless-stopped`.

## [0.0.17] – 2026-12-07

### Neu

- **Zwei-Faktor-Anmeldung** unter Profil → Sicherheit:
  - **Authenticator-App (TOTP):** Einrichtung per QR-Code oder Schlüssel. Jeder Code gilt nur einmal.
  - **Passkeys:** Anmeldung mit Face ID, Touch ID, Windows Hello oder Sicherheitsschlüssel, auch ganz ohne Passwort („Mit Passkey anmelden“). Nach dem Passwort zählt ein Passkey als zweiter Faktor. Passkeys lassen sich umbenennen und entfernen.
  - **Wiederherstellungscodes:** 10 Einmal-Codes, als Textdatei speicherbar und jederzeit neu erzeugbar.
- Die Anmeldung fragt nach dem Passwort den zweiten Faktor ab. Falsche Codes zählen zur Login-Sperre.
- **„2FA erzwingen“** in den Firmeneinstellungen wirkt jetzt: Mitglieder ohne 2FA werden ins Profil geleitet, bis sie eine Methode eingerichtet haben. Admins müssen vor dem Einschalten selbst 2FA nutzen.
- Firmen-Admins und Server-Admin können die 2FA eines Nutzers zurücksetzen. Die Nutzerlisten zeigen die eingerichteten Methoden.

## [0.0.16] – 2026-12-07

### Behoben

- Funktionsvorlage: Das Eingabefeld „Reserve am Blockende“ war riesig, weil es versehentlich eine bereits belegte CSS-Klasse nutzte. Es hat jetzt die normale Höhe der übrigen Felder.

## [0.0.15] – 2026-12-07

### Behoben

- Funktionsvorlagen, die vor 0.0.14 angelegt wurden, zeigten ihre Objekte ohne Eingabefelder und ließen sich nicht bearbeiten. Objekte aus älteren Versionen werden beim Lesen jetzt als normale Objekte erkannt; der Editor ist zusätzlich gegen fehlende Angaben abgesichert.

## [0.0.14] – 2026-12-07

### Geändert

- **Reserven frei platzierbar:** Reserven sind jetzt eigene Zeilen in der Objektliste einer Funktionsvorlage (Button „+ Reserve“). Mit ↑↓ lassen sie sich zwischen zwei Objekte oder dahinter schieben. Die Reihenfolge der Liste bestimmt die Reihenfolge der Adressen je Instanz. Jede Reserve kann einen eigenen Namen haben (wörtlich übernommen).
- Das Feld „Reserve je Instanz“ entfällt. Bestehende Vorlagen werden automatisch umgewandelt: Ihre Reserven stehen als Zeilen am Ende der Liste. Die erzeugten Adressen bleiben gleich, bestehende Projekte gelten nicht als geändert.
- „Reserve am Blockende“ (einmal nach der letzten Instanz) bleibt unverändert.

## [0.0.13] – 2026-12-07

### Neu

- Platzhalter **`{beschreibung}`** im Namensmuster der Funktionsvorlagen: setzt die Objektbeschreibung ein (z. B. „{name} {beschreibung}“ → „Licht Bad Schalten“).

### Geändert

- Mittelgruppen der Geschosse beginnen bei 0: das erste Geschoss bekommt Mittelgruppe 0, das zweite 1 usw. (beim Anlegen eines Projekts und bei „Geschoss hinzufügen“). Räume beginnen wie bisher bei 0. Bestehende Projekte bleiben unverändert; die Mittelgruppe lässt sich im Reiter „Gebäude“ anpassen.

## [0.0.12] – 2026-12-07

### Geändert

- Untergruppen beginnen in neuen Projekten bei 0 (z. B. 1/1/0). Bestehende Projekte behalten ihren gespeicherten Wert, damit sich bereits in die ETS übernommene Adressen nicht verschieben. Umstellen lässt sich das im Reiter „Projekt“ unter „Erste Untergruppe“.
- Vorschlag für neue eigene Adressen in leeren Projekten beginnt ebenfalls bei der ersten Untergruppe.

## [0.0.11] – 2026-12-07

### Neu

- **Eigene Namen für Reserveadressen** in Funktionsvorlagen, getrennt für Reserven je Instanz und am Blockende. Die Namen werden genau so übernommen, ohne Namensmuster, Suffix oder Nummer. Leere Felder behalten den Standardnamen „Reserve …“. Die Namen sind im JSON-Export/-Import der Vorlagen enthalten.

### Behoben

- **Vorlage aktualisieren** war seit dem Raum-Konfigurator (0.0.6) nicht mehr erreichbar. Geänderte Vorlagen werden jetzt an der Funktion markiert und lassen sich einzeln oder mit „Alle aktualisieren“ übernehmen.

## [0.0.10] – 2026-12-07

### Geändert

- Handy: Untere Menüleiste kompakter (56 statt 64 px) und mit kleinerem Abstand zum Home-Balken des iPhones. Auf Geräten mit Home-Balken ist die Leiste damit rund 22 px niedriger.

## [0.0.9] – 2026-12-07

### Behoben

- Handy: Die untere Menüleiste war mit sechs Einträgen breiter als der Bildschirm, dadurch ließ sich die ganze Seite seitlich verschieben.
  - Abmelden sitzt jetzt als Symbol oben rechts, unten bleiben höchstens fünf Einträge
  - Einträge gleich breit, kurze Beschriftung „Admin“, lange Texte werden gekürzt statt die Leiste zu verbreitern
- Kartenraster laufen auf sehr schmalen Geräten (320 px) nicht mehr über den Rand.
- Vorlagen: kleinerer Abstand bei „Keine Firmenvorlagen“, Button „+ Beispielrichtlinie anlegen“ bündig ausgerichtet.
- Auf sehr schmalen Geräten zeigt die Kopfzeile nur das Logo, damit nichts umbricht.

## [0.0.8] – 2026-12-07

CSV-Export und -Import für die ETS.

### Neu

- **ETS-Export** als CSV im Format 3/1 oder 1/1, wahlweise mit Semikolon, Komma oder Tabulator, UTF-8 mit BOM.
  - Haupt- und Mittelgruppen als eigene Zeilen, DPT im ETS-Format, Reserven optional
  - Warnung bei Konflikten, doppelten Adressen und Überlauf
  - Anleitung für den Import in die ETS im Dialog
  - API-Endpunkt `GET /api/projects/:id/export/ets.csv`
- **CSV-Import** in ein Projekt:
  - erkennt Format, Trennzeichen, Kopfzeile (englisch/deutsch) und Kodierung (UTF-8/Windows-1252)
  - neue Adressen als eigene Adressen, Gruppennamen werden übernommen
  - belegte Adressen behalten oder Name/DPT überschreiben
  - Vorschau mit Zeilenhinweisen, rückgängig machbar

## [0.0.7] – 2026-12-06

### Geändert

- README: Hinweis zur Vorlagen-Kopie an den Raum-Konfigurator angepasst.

## [0.0.6] – 2026-12-06

Raumorientierter Projekt-Konfigurator: Geschoss → Raum → Funktionen.

### Neu

- **Gebäude beim Anlegen:** Geschosse mit Räumen direkt im „Neues Projekt“-Dialog, mit Vorschlägen für Geschosse und Räume.
- **Raum-Konfigurator** als Hauptansicht im Projekt:
  - Räume nach Geschoss gruppiert, Geschosse einklappbar, neue Räume direkt hinzufügen
  - Funktionen pro Raum per Klick aus den Vorlagen der Richtlinie wählen, Anzahl per +/−
  - Bearbeiten, Duplizieren, Sortieren und Löschen je Funktion
  - Bereich „Zentral / ohne Raum“ für Zentralfunktionen
- **Eigene Adressen pro Raum:** freie Adressen lassen sich einem Raum zuordnen.

### Geändert

- Standardbeschriftung ist jetzt „Funktion Raum“ (z. B. „Licht dimmbar Wohnen“).
- Adressen werden in Gebäudereihenfolge vergeben (Zentral, dann Geschoss/Raum), unabhängig von der Reihenfolge der Eingabe.
- Die bisherige Positionsliste ist im Raum-Konfigurator aufgegangen.

## [0.0.5] – 2026-12-06

Projekte, Planung und automatische Generierung der Gruppenadressen; DPT-Auswahlliste aus den KNX-Stammdaten.

### Neu

- **Projekte:**
  - anlegen mit Name, Kunde, Notizen, Richtlinie (Firmenvorlagen vorausgewählt)
  - kopieren inklusive aller Positionen und Adressen, umbenennen, archivieren, löschen
  - Freigabe für die eigene Firma: lesen oder bearbeiten
- **Gebäudestruktur:** Geschosse und Räume mit Kürzel und Mittelgruppe.
- **Planungsansicht:**
  - Positionen mit Funktion, Anzahl und Beschriftungen, automatische Nummerierung
  - Zuordnung zu Geschoss/Raum, Mittelgruppe bei „frei wählbar“
  - Sortieren per Drag & Drop oder Pfeiltasten, Duplizieren, Strg+Enter zum Hinzufügen
  - Am PC zweispaltig (Positionen links, Adressen rechts), auf dem Handy mit Tabs
- **Generierung:**
  - Adressen fortlaufend pro HG/MG, Reserven je Instanz und am Blockende
  - Namensmuster mit allen Platzhaltern
  - Konflikte: doppelte Adressen, Überlauf, fehlendes Geschoss/Raum
- **Adressvorschau** als Baum (HG → MG → UG) und Tabelle, mit Suche und Reserven-Filter.
- **Nachbearbeitung:**
  - umbenennen, verschieben, löschen/wiederherstellen, DPT ändern, freie Adressen
  - Manuelle Änderungen bleiben bei Neuberechnung erhalten; verwaiste Änderungen werden angezeigt
  - „Adressen fixieren“ schreibt alle aktuellen Adressen fest
  - Namen der Mittelgruppen überschreibbar, erste Untergruppe einstellbar
- **Rückgängig/Wiederholen** mit Strg+Z / Strg+Umschalt+Z.
- **Speichern:** automatisch, mit Revisionsprüfung gegen paralleles Überschreiben.
- **Vorlagenkopie in Positionen:** Positionen speichern eine Kopie ihrer Funktionsvorlage. „Vorlage aktualisieren“ übernimmt Änderungen aus der Richtlinie.
- **Datenpunkttypen:**
  - Auswahlliste mit Suche (Nummer, Name, Einheit, KNX-Name), gruppiert nach Haupttyp, per Tastatur bedienbar, auf dem Handy als Vollbild-Liste
  - Datenbasis: alle 337 Subtypen und 58 Haupttypen der KNX-Stammdaten, ergänzt um neuere Typen aus xknx 4.1.1, mit deutschen Bezeichnungen
  - Generator unter `scripts/dpt/`
- Tests für Generierung, Projektrechte und Mandantentrennung (private Projekte, Freigaben, Firmenwechsel).

### Geändert

- Navigation: „Projekte“ ersetzt „Start“; die Startseite führt zur Projektliste.

## [0.0.4] – 2026-12-06

Vorlagen: Richtlinien und Funktionsvorlagen, JSON-Export/-Import.

### Neu

- **Richtlinien:** Name, Beschreibung, Adressschema (3-stufig oder 2-stufig) und benannte Hauptgruppen. Sie können persönlich oder als Firmenvorlage abgelegt werden.
- **Funktionsvorlagen:**
  - Name, Kürzel, Farbe, Symbol
  - Hauptgruppe; Mittelgruppe fest, pro Geschoss, pro Raum oder frei
  - bis zu 64 Objekte mit Suffix, Beschreibung, DPT (mit Suche, `1.001` → `DPST-1-1`), optionalen Flags und Hinweis
  - Reserve je Instanz und am Blockende
  - Namensmuster mit Platzhaltern `{name}{suffix}{nr}{raum}{geschoss}{gewerk}{kuerzel}`, Platzhalter-Buttons und Live-Vorschau
- **Bearbeiten:** Funktionsvorlagen per Drag & Drop oder Pfeiltasten sortieren und duplizieren; Richtlinien kopieren (persönlich oder in die Firma).
- **Firmenvorlagen:**
  - Alle Mitglieder sehen sie, nur Firmen-Admins ändern sie.
  - Mitglieder können eine persönliche Kopie anlegen.
  - Firmenvorlagen werden zuerst angezeigt.
  - Die Einstellung „Nur Firmenvorlagen erlauben“ markiert persönliche Vorlagen als in Projekten nicht verwendbar.
- **Export/Import (JSON, `schemaVersion` 1):**
  - Richtlinien oder einzelne Funktionsvorlagen
  - Vorschau vor dem Import
  - Namenskonflikte: als Kopie anlegen, überschreiben oder überspringen
  - Verständliche Fehlerliste bei ungültigen Dateien
- **Beispielrichtlinie** mit Licht schalten, Licht dimmbar, Jalousie, Heizung und Steckdose geschaltet.
- `npm run seed` legt für die Entwicklung einen Admin und eine Beispielrichtlinie an.
- Tests für Vorlagen-Berechtigungen und Mandantentrennung, Export/Import-Roundtrip und Konfliktbehandlung.

### Geändert

- README: Abschnitt „Rollen“ steht nicht mehr mitten in den Umgebungsvariablen; neuer Abschnitt „Vorlagen“.

## [0.0.3] – 2026-12-06

Firmen, Rollen, Einladungen per E-Mail, SMTP-Einstellungen.

### Neu

- **Firmen (Server-Admin):** anlegen, umbenennen, löschen, Firmeneinstellungen. Beim Anlegen kann direkt der erste Firmen-Admin angegeben werden: Ein bestehender Einzelnutzer wird zugeordnet, sonst wird er eingeladen. Beim Löschen werden die Mitglieder zu Einzelnutzern.
- **Nutzerverwaltung (Server-Admin):**
  - alle Nutzer mit Suche, Name, Rolle, Firma und Firmenrolle ändern
  - sperren und entsperren, wobei beim Sperren alle Sitzungen beendet werden
  - Login-Sperre aufheben, Nutzer löschen
  - Schutz vor dem Entfernen des letzten Server-Admins und vor Änderungen am eigenen Konto
- **Einladungen per E-Mail:**
  - einmaliger Link, 72 Stunden gültig
  - Status offen, abgelaufen, angenommen oder widerrufen
  - erneut senden (neuer Link), widerrufen
  - Der Server-Admin wählt Firma (oder keine) und Rolle, Firmen-Admins laden nur in die eigene Firma ein.
  - Ohne SMTP wird der Link zum Kopieren angezeigt.
- **Einladung annehmen:** Name und Passwort festlegen, danach automatisch angemeldet.
- **Firmen-Admin-Bereich:**
  - Mitglieder einladen, zum Firmen-Admin machen oder herabstufen, aus der Firma entfernen; das Konto bleibt als Einzelnutzer bestehen.
  - Firmeneinstellungen „2FA erzwingen“ und „Nur Firmenvorlagen erlauben“; wirksam werden sie mit den Paketen für 2FA bzw. Vorlagen.
  - Jede Firma behält mindestens einen Firmen-Admin.
- **SMTP-Einstellungen (Server-Admin):**
  - Host, Port, Verschlüsselung (keine, STARTTLS oder SSL/TLS), Benutzer, Passwort, Absendername und -adresse
  - Button „Testmail senden“
  - Das Passwort wird mit `APP_SECRET` (AES-256-GCM) verschlüsselt gespeichert und nie an das Frontend gegeben.
- **Passwort vergessen:** Reset-Link per E-Mail, 1 Stunde gültig und einmalig. Danach werden alle Sitzungen beendet. Die Antwort verrät nicht, ob eine Adresse existiert.
- Audit-Log-Einträge für Firmen, Einladungen, Rollenänderungen, Sperren, SMTP-Änderungen und Passwort-Resets
- Tests zur Mandantentrennung: Jede Admin- und Firmen-Route wird mit fremden Rollen und Firmen geprüft.

### Geändert

- GitHub Actions auf aktuelle Versionen aktualisiert (keine Node-20-Warnungen mehr)

## [0.0.2] – 2026-12-06

### Geändert

- Standard-Port von `8080` auf `8085` geändert: Container (`PORT`, `EXPOSE`, Healthcheck), Unraid-Template, `docker-compose.yml`, Entwicklungs-Proxy und README.
  **Hinweis für bestehende Installationen:** Im Unraid-Container die Port-Zuordnung auf `8085` → `8085` anpassen (oder `PORT=8080` setzen) und im Nginx Proxy Manager den Forward Port auf `8085` ändern.

## [0.0.1] – 2026-12-06

Grundgerüst.

### Neu

- Monorepo mit `server` (Fastify, TypeScript, Drizzle/SQLite), `web` (SvelteKit-PWA) und `shared` (gemeinsame zod-Schemas und Typen)
- Setup-Assistent: Beim ersten Aufruf ohne Nutzer wird das Server-Admin-Konto angelegt
- Login mit E-Mail und Passwort (argon2id), Abmelden, Profil (Name ändern, Passwort ändern; andere Sitzungen werden dabei abgemeldet)
- Sicherheit:
  - Sessions in der Datenbank, Cookies mit `httpOnly`, `SameSite=Lax` und `Secure` bei HTTPS bzw. `X-Forwarded-Proto`
  - CSRF-Schutz per Double-Submit-Token
  - Rate-Limit auf Login und Setup, Kontosperre nach 5 Fehlversuchen für 15 Minuten
  - Audit-Log für Setup, Login, fehlgeschlagene Logins, Sperren, Abmelden und Passwortänderungen
- Betrieb hinter einem Reverse Proxy: `PUBLIC_URL`, `TRUST_PROXY`, Healthcheck `/api/health`
- `APP_SECRET` wird, falls nicht gesetzt, beim ersten Start erzeugt und unter `/data/app_secret` gespeichert (mit Warnung im Log)
- Oberfläche: dunkelgrüne Farbwelt, helles und dunkles Theme (Standard folgt dem System), Seitenleiste am Desktop, Bottom-Navigation auf dem Handy, Texte in i18n-Dateien, installierbar als PWA
- Docker-Image (Multi-Stage, läuft als Nicht-Root-User mit `PUID`/`PGID`, Port 8080, Volume `/data`, `HEALTHCHECK`)
- `docker-compose.yml` und Unraid-Template `unraid/ga-planer.xml`
- GitHub Action: Lint, Typecheck, Tests und Build, danach Multi-Arch-Image (`linux/amd64`, `linux/arm64`) nach GHCR mit den Tags `latest` und Version, plus GitHub Release
