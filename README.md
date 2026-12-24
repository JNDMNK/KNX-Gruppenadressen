# GA-Planer

Web-App zum Planen von **KNX-Gruppenadressen** nach eigenen Richtlinien (Vorlagen). Adressen werden automatisch erzeugt, lassen sich nachbearbeiten und als **ETS-importierbare CSV** exportieren. Mehrbenutzerfähig mit Firmen und Rollen, läuft als Docker-Container, z. B. auf Unraid hinter Nginx Proxy Manager.

> **Stand 0.9.1:** Setup-Assistent, Lizenzen mit Testversion, Paketen (Module) und Lizenzanfragen, Hilfe-Button mit Support-Anfragen und Push-Benachrichtigungen, Login mit Zwei-Faktor-Anmeldung (Authenticator-App, Passkeys, Wiederherstellungscodes), Profil, Firmen und Rollen, Einladungen per E-Mail, SMTP-Einstellungen, „Passwort vergessen“, Vorlagen mit Raumvorlagen und JSON-Export/-Import, Projekte mit Raum-Konfigurator (alle Räume oder Einzelraum), Statuszeile mit offenen Hinweisen, automatischer Adressvergabe und CSV-Export/-Import für die ETS, Import von ETS-Projekten (.knxproj) mit Gruppenadressen, Geräten und Verknüpfungen samt Abgleich mit der Planung, JSON-Export für eine ETS-App, YAML-Export für Home Assistant, Adressliste mit Suche, Filtern und Massenbearbeitung, Geräte- und Kanalplanung (Hinzufügen mit Katalogsuche, physikalischer Adresse und Verteilerauswahl) mit Aktoren, Sensoren/Tastern und Systemgeräten (z. B. Gira X1, S1) mit Zuordnung von Gruppenadressen zu ihren Objekten, samt Stückliste, Topologie mit Linien, automatischer Vergabe der physikalischen Adressen (auch nach Nummernbereichen je Gerätetyp, als Vorlage in der Richtlinie) und Buslast, DALI-Gateways (bis zu 4 DALI-Linien mit eigener Gruppen-/EVG-Zahl, 64er-Prüfung, Objekte je EVG aus der Produktdatei), Preisen und Verteiler-Etiketten, Geräte-Katalog mit Filter nach Quelle (vorgefertigt, Firma, persönlich), Favoriten, Sortierung, Firmenpreisen und Übernahme vorgefertigter Artikel, CSV-Import und KNX-Produktdateien, Verknüpfungsliste Gruppenadresse → Kommunikationsobjekt (Objekt von Hand änderbar, weitere Objekte verknüpfbar), Projekt-Versionen mit Vergleich, Kunden-Links mit Anmerkungen, offene Punkte pro Raum, Druck/PDF der Adressliste, Raumbuch für Kunden und Taster-Beschriftung, Plausibilitätsprüfung, Hinweis bei gleichzeitiger Bearbeitung, Admin-Bereich mit „Zu erledigen“, Zählern und lesbarem Audit-Log, automatische Backups mit Wiederherstellung sowie Installation als App (siehe [CHANGELOG](CHANGELOG.md)).

- Image: `ghcr.io/jndmnk/knx-gruppenadressen` (Tags `latest` und z. B. `0.0.1`, für `linux/amd64` und `linux/arm64`)
- Port `8085`, Daten unter `/data`

---

## Installation auf Unraid

### Variante A: Template (empfohlen)

1. Unraid → **Docker** → unten **Add Container**.
2. Bei **Template** die URL eintragen und übernehmen:
   ```
   https://raw.githubusercontent.com/JNDMNK/knx-gruppenadressen/main/unraid/ga-planer.xml
   ```
   Alternativ die Datei `unraid/ga-planer.xml` nach `/boot/config/plugins/dockerMan/templates-user/my-ga-planer.xml` kopieren; dann erscheint „GA-Planer“ in der Template-Auswahl.
3. Werte prüfen:
   - **WebUI-Port:** `8085` (oder ein freier Port auf dem Host)
   - **Daten:** `/mnt/user/appdata/ga-planer`
   - **PUBLIC_URL:** die externe Adresse, z. B. `https://ga.meinedomain.de`
   - **APP_SECRET:** langes Zufallsgeheimnis (siehe unten) oder leer lassen; dann wird es beim ersten Start erzeugt
   - **TRUST_PROXY:** `true`, wenn Nginx Proxy Manager davor sitzt
4. **Apply**. Danach die WebUI öffnen und im Setup-Assistenten das **Server-Admin-Konto** anlegen.

### Variante B: manuell

**Add Container** ohne Template:

| Feld             | Wert                                                                       |
| ---------------- | -------------------------------------------------------------------------- |
| Repository       | `ghcr.io/jndmnk/knx-gruppenadressen:latest`                                |
| Port             | Host `8085` → Container `8085` (TCP)                                       |
| Pfad             | Host `/mnt/user/appdata/ga-planer` → Container `/data`                     |
| Variablen        | `PUBLIC_URL`, `APP_SECRET`, `TRUST_PROXY=true` (siehe unten)               |
| Extra Parameters | `--restart unless-stopped` (für den Neustart nach einer Wiederherstellung) |

### docker run / docker compose

```bash
docker run -d --name ga-planer -p 8085:8085 -v /mnt/user/appdata/ga-planer:/data -e PUBLIC_URL=https://ga.meinedomain.de -e APP_SECRET="$(openssl rand -base64 48)" -e TRUST_PROXY=true --restart unless-stopped ghcr.io/jndmnk/knx-gruppenadressen:latest
```

Oder mit der mitgelieferten [`docker-compose.yml`](docker-compose.yml):

```bash
docker compose up -d
```

---

## Umgebungsvariablen

| Variable      | Default                 | Beschreibung                                                                                                                                                                                                                                                                                                                      |
| ------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`  | `http://localhost:8085` | Externe Adresse, wie sie im Browser steht. Daraus entstehen die Links in E-Mails sowie WebAuthn-RP-ID und -Origin für Passkeys. **Muss** zur Domain im Proxy passen.                                                                                                                                                              |
| `APP_SECRET`  | –                       | Geheimer Schlüssel, mindestens 32 Zeichen. Damit werden u. a. das SMTP-Passwort und die 2FA-Secrets in der DB verschlüsselt. Ist er nicht gesetzt, wird beim ersten Start einer erzeugt und in `/data/app_secret` gespeichert (Warnung im Log). **Nicht nachträglich ändern**, sonst sind verschlüsselte Daten nicht mehr lesbar. |
| `TRUST_PROXY` | `false`                 | `true` hinter einem Reverse Proxy: `X-Forwarded-For` (Client-IP für Rate-Limit und Logs) und `X-Forwarded-Proto` (Secure-Cookies) werden ausgewertet. Nur aktivieren, wenn der Container **nicht** direkt aus dem Internet erreichbar ist.                                                                                        |
| `PORT`        | `8085`                  | Port im Container                                                                                                                                                                                                                                                                                                                 |
| `TZ`          | `Europe/Berlin`         | Zeitzone (Logs, Backups)                                                                                                                                                                                                                                                                                                          |
| `LOG_LEVEL`   | `info`                  | `fatal`, `error`, `warn`, `info`, `debug`, `trace`; die Logs sind JSON                                                                                                                                                                                                                                                            |
| `PUID`/`PGID` | `99`/`100`              | Benutzer/Gruppe, unter der die App läuft und `/data` beschreibt (Unraid: `nobody:users`)                                                                                                                                                                                                                                          |
| `BACKUP_KEEP` | `14`                    | Anzahl täglicher automatischer Backups in `/data/backups`, die aufbewahrt werden. `0` schaltet automatische Backups ab.                                                                                                                                                                                                           |
| `DATA_DIR`    | `/data`                 | Datenverzeichnis (normalerweise nicht ändern)                                                                                                                                                                                                                                                                                     |

SMTP-Zugangsdaten werden **nicht** über Umgebungsvariablen gesetzt, sondern vom Server-Admin in der Oberfläche gepflegt (**Administration → E-Mail**, mit Button „Testmail senden“). Ohne SMTP funktioniert die App trotzdem: Einladungslinks werden dann zum Kopieren angezeigt, „Passwort vergessen“ ist aber nicht verfügbar.

Ein `APP_SECRET` erzeugen:

```bash
openssl rand -base64 48
```

### Inhalt von `/data`

| Datei/Ordner         | Inhalt                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------- |
| `ga-planer.db`       | SQLite-Datenbank (plus `-wal`/`-shm` im laufenden Betrieb)                             |
| `app_secret`         | automatisch erzeugtes `APP_SECRET`, falls keines gesetzt ist                           |
| `backups/`           | Datenbank-Backups (automatisch täglich, manuell, hochgeladen)                          |
| `restore-pending.db` | nur vorübergehend: vorgemerkte Wiederherstellung, wird beim nächsten Start eingespielt |

## Rollen

| Rolle            | Darf                                                                                                                                                                                           |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Server-Admin** | Firmen anlegen, umbenennen und löschen; alle Nutzer verwalten (Rolle, Firma, sperren, löschen); Einladungen für alle Firmen; SMTP-Einstellungen. Projektinhalte anderer Nutzer sieht er nicht. |
| **Firmen-Admin** | Mitglieder der eigenen Firma einladen, befördern, herabstufen und entfernen; Firmeneinstellungen; Firmenvorlagen anlegen und ändern. Jede Firma behält mindestens einen Firmen-Admin.          |
| **Benutzer**     | Eigene Projekte und Vorlagen; immer Mitglied einer Firma. Einzelnutzer haben eine eigene Firma mit einem Platz und sind dort Firmen-Admin.                                                     |

Alle Berechtigungen werden serverseitig geprüft. Jeder Nutzer gehört zu genau einer Firma; so verwaltet der Server-Admin Lizenzen immer nur für Firmen. Ein Mitglied, das aus einer Firma entfernt wird, bekommt mit seinen privaten Daten eine eigene Firma (Testversion). Wird ein Einzelnutzer einer anderen Firma zugeordnet, verschwindet seine leere eigene Firma, sofern ihr keine Vorlagen oder Katalogeinträge gehören.

## Lizenzen

Lizenzen hängen an der Firma. Der Server-Admin verwaltet sie unter **Administration → Firmen** (je Firma „Lizenz ändern“) und **Administration → Lizenzen** (Anfragen, Einstellungen).

| Lizenz          | Plätze         | Laufzeit                              |
| --------------- | -------------- | ------------------------------------- |
| **Testversion** | 5              | 14 Tage, unter „Lizenzen“ einstellbar |
| **Solo**        | 1              | bis Datum oder unbegrenzt             |
| **Firma**       | 5, erweiterbar | bis Datum oder unbegrenzt             |
| **Individuell** | frei           | frei                                  |

- **Module (Pakete):** Die Planung ist immer enthalten. Zubuchbar je Lizenz: **Exporte** (CSV für die ETS, Home Assistant, CSV der Verknüpfungsliste), **Ausdrucke** (Druck/PDF), **vorgefertigte Kataloge** (vom Server-Admin gepflegt, im Katalog als Bereich „Vorgefertigter Katalog“) und **ETS-App-Export**. Vorgefertigte Kataloge prüft der Server; Exporte und Ausdrucke entstehen im Browser und werden in der Oberfläche gesperrt.
- **Plätze:** Mitglieder und offene Einladungen zählen. Sind alle belegt, sind keine weiteren Einladungen möglich.
- **Ablauf:** 7 Tage und 1 Tag vorher bekommen die Firmen-Admins eine E-Mail, im Programm erscheint ein Hinweis. Danach lassen sich Projekte nur noch ansehen; Anmeldung, Profil und die Firmenseite (Mitglieder, Lizenzanfrage) bleiben nutzbar. Es werden keine Daten gelöscht. Server-Admins sind von allen Prüfungen ausgenommen.
- **Lizenz anfragen:** Unter **Firma → Lizenz** wählt der Firmen-Admin Solo, Firma oder Individuell, Plätze und Module. Der Server-Admin bekommt eine E-Mail und schaltet die Anfrage unter **Administration → Lizenzen** mit einem Ablaufdatum frei oder lehnt sie ab. Bezahlt wird außerhalb des GA-Planers.
- **Testversion selbst starten:** Unter **Administration → Lizenzen** lässt sich die Selbst-Registrierung einschalten (benötigt E-Mail-Versand). Auf der Anmeldeseite erscheint dann „Kostenlos testen“; nach Bestätigung der E-Mail-Adresse hat der neue Nutzer eine eigene Firma mit Testversion. Der Server-Admin bekommt eine E-Mail.
- **Bestand:** Beim Update auf 0.1.0 bleiben bestehende Firmen unbegrenzt mit allen Modulen (mindestens so viele Plätze wie Mitglieder); Einzelnutzer bekommen eine eigene Firma „Solo“, unbegrenzt.

## Hilfe, Support und Push

- **Hilfe-Button:** „?“ in der Kopfzeile (Handy) bzw. „Hilfe“ in der Seitenleiste. Zeigt Tipps zur aktuellen Seite und führt zu „Nachricht an den Support“ und „Meine Anfragen“ (`/support`).
- **Anfrage schreiben:** Kategorie (Fehler, Frage, Wunsch, Lizenz), Betreff, Nachricht, optional ein Bildschirmfoto (JPEG/PNG, im Browser auf höchstens 1,5 MB verkleinert, der Server prüft den Dateiinhalt) und auf Wunsch Version, Seite, Browser und Projektname. Anfragen sind auch bei abgelaufener Lizenz möglich.
- **Administration → Support:** Postfach aller Anfragen mit Filter. Antworten gehen per E-Mail und Push an den Nutzer und erscheinen unter „Meine Anfragen“; am Hilfe-Button zeigt ein Zähler ungelesene Antworten (Nutzer) bzw. wartende Anfragen (Admin).
- **Push-Benachrichtigungen:** je Gerät unter Administration → Support oder im Profil einschalten („Test senden“ prüft die Zustellung). Server-Admins erhalten Lizenzanfragen, Registrierungen und Support-Nachrichten, Nutzer die Antworten des Supports. Voraussetzungen: HTTPS (`PUBLIC_URL`), ein Browser mit Web-Push; auf iPhone/iPad muss der GA-Planer zum Home-Bildschirm hinzugefügt sein. Der Server muss die Push-Dienste der Browser (z. B. `fcm.googleapis.com`, `*.push.apple.com`, `*.push.services.mozilla.com`) per HTTPS erreichen. Die VAPID-Schlüssel erzeugt der Server beim ersten Gebrauch.

## Anmeldung und Sicherheit

Unter **Profil → Sicherheit** richtet jeder Nutzer seine Zwei-Faktor-Anmeldung (2FA) selbst ein:

- **Authenticator-App (TOTP):** QR-Code scannen oder Schlüssel eintippen, dann einen Code bestätigen. Das funktioniert mit allen gängigen Apps, etwa Google/Microsoft Authenticator, 1Password oder Aegis.
- **Passkeys:** Anmeldung mit Face ID, Touch ID, Windows Hello oder einem Sicherheitsschlüssel. Mit „Mit Passkey anmelden“ geht es ganz ohne Passwort. Nach einer Passwort-Anmeldung zählt ein Passkey außerdem als zweiter Faktor.
- **Wiederherstellungscodes:** Mit der ersten 2FA-Methode entstehen 10 Einmal-Codes. Sie sind für den Fall gedacht, dass Handy oder Passkey verloren gehen. Neue Codes lassen sich jederzeit erzeugen (Passwort nötig); die alten werden dann ungültig.

Mit eingerichteter 2FA fragt die Anmeldung nach dem Passwort den zweiten Faktor ab. Falsche Codes zählen wie falsche Passwörter zur Login-Sperre (5 Versuche, 15 Minuten). Jeder TOTP-Code ist nur einmal gültig.

**2FA erzwingen:** Firmen-Admins (oder der Server-Admin) können in den Firmeneinstellungen „Zwei-Faktor-Anmeldung erzwingen“ einschalten. Ein Firmen-Admin muss dazu zuerst selbst 2FA nutzen. Mitglieder ohne 2FA erreichen danach nur noch ihr Profil, bis sie eine Methode eingerichtet haben. Die letzte Methode lässt sich dann nicht mehr entfernen.

**Zurücksetzen:** Verliert jemand Handy und Codes, setzt ein Firmen-Admin (Firma → Mitglieder) oder der Server-Admin (Admin → Nutzer) die 2FA mit „2FA zurücksetzen“ zurück. Alle Vorgänge stehen im Audit-Log.

## Vorlagen

Unter **Vorlagen** werden die Regeln gepflegt, nach denen der GA-Planer später Gruppenadressen erzeugt.

- **Richtlinie:** Adressschema (3-stufig HG/MG/UG oder 2-stufig HG/UG), Beschreibung und die Namen der Hauptgruppen (z. B. 1 = Licht, 2 = Jalousie). Sie enthält beliebig viele Funktionsvorlagen.
- **Funktionsvorlage** (z. B. „Licht dimmbar“):
  - Name, Kürzel, Farbe, Symbol
  - Hauptgruppe; Mittelgruppe fest, pro Geschoss, pro Raum oder frei wählbar
  - Bis zu 255 Objektzeilen (Reserven mitgezählt; eine Mittelgruppe hat 256 Untergruppen, passen nicht alle Instanzen in einen Block, meldet die Planung einen Überlauf)
  - Objekte mit Suffix, Beschreibung, Datenpunkttyp (Auswahlliste mit Suche über alle 337 Subtypen der KNX-Stammdaten, deutsche Bezeichnungen), optionalen Flags K/L/S/Ü/A und Hinweis
  - Reserven als eigene Zeilen in der Objektliste: frei platzierbar zwischen und hinter den Objekten (Reihenfolge = Adressreihenfolge je Instanz), optional mit eigenem Namen (wörtlich übernommen, ohne Namensmuster, Suffix oder Nummer; leer = „Reserve“ + Beschriftung)
  - Reserve am Blockende (einmal nach der letzten Instanz), ebenfalls mit optionalen Namen
  - Namensmuster mit den Platzhaltern `{name}` `{suffix}` `{nr}` `{raum}` `{geschoss}` `{gewerk}` `{kuerzel}` `{beschreibung}` (Objektbeschreibung, z. B. „Schalten“) und Live-Vorschau
- **Persönliche und Firmenvorlagen:** Firmenvorlagen sehen alle Mitglieder, ändern dürfen sie nur Firmen-Admins. Mitglieder können sie als persönliche Kopie übernehmen. Mit der Firmeneinstellung „Nur Firmenvorlagen erlauben“ sind persönliche Vorlagen in Projekten gesperrt.
- **Kopieren, Duplizieren, Sortieren:** Richtlinien kopieren (persönlich oder in die Firma), Funktionsvorlagen duplizieren und per Ziehen oder Pfeiltasten sortieren.
- **Raumvorlagen:** Raumtypen mit ihren Funktionen (Anzahl, optionale Beschriftungen) je Richtlinie. Sie verweisen über den Namen auf die Funktionsvorlagen und lassen sich im Raum-Konfigurator auf Räume anwenden, beim Anlegen eines Raums wählen oder aus einem fertigen Raum speichern. API: `PUT /api/templates/guidelines/:id/room-templates`.
- **Export/Import:** Richtlinien (inklusive Raumvorlagen) und einzelne Funktionsvorlagen als JSON-Datei mit `schemaVersion`. Beim Import gibt es eine Vorschau und bei Namenskonflikten die Wahl zwischen _Als Kopie anlegen_, _Überschreiben_ und _Überspringen_.
- Der Button **Beispielrichtlinie anlegen** erzeugt eine fertige Richtlinie (Licht, Jalousie, Heizung, Steckdosen) als Ausgangspunkt.

## Projekte und Planung

- **Projekt** mit Name, Kunde, Notizen und Richtlinie. Firmenvorlagen sind beim Anlegen vorausgewählt. Projekte lassen sich umbenennen, archivieren, löschen und duplizieren. Beim Duplizieren wählt man, was übernommen wird: alles, Gebäude und Funktionen ohne manuelle Änderungen, oder nur das Gebäude. Ein neues Projekt kann auch direkt aus einem bestehenden entstehen (Startpunkt im Dialog „Neues Projekt“), z. B. für ein ähnliches Haus.
- **Freigabe:** Projekte sind privat. Der Eigentümer kann sie für seine Firma freigeben, zum Lesen oder zum Bearbeiten. Verwalten (Freigabe, Archiv, Löschen) darf nur der Eigentümer. Verlässt er die Firma, endet die Freigabe.
- **Gebäude beim Anlegen:** Geschosse (KG, EG, OG, DG, Außen …) mit ihren Räumen gleich im Anlegen-Dialog erfassen; Räume per Vorschlag-Chips oder als Liste (Komma/Zeile). Im Reiter **Gebäude** lassen sich Kürzel, Reihenfolge und Mittelgruppen später anpassen.
- **Raum-Konfigurator:** Pro Raum nur noch die Funktionen anklicken (Licht, Jalousie, Heizung, Steckdose …). Die Gruppenadressen jeder Funktion kommen aus der Funktionsvorlage der gewählten Richtlinie. Mehrfaches Anklicken oder +/− erhöht die Anzahl (z. B. zwei Lichtkreise). Beschriftungen entstehen automatisch aus Funktion und Raum („Licht dimmbar Wohnen 1“) und lassen sich unter **Bearbeiten** ändern.
- **Eigene Adressen:** Mit **+ Eigene Adresse** freie Adressen mit Name und DPT anlegen, direkt im Raum oder im Bereich **Zentral / ohne Raum** (Zentralfunktionen, Szenen, Wetterstation).
- **Adressvergabe:** fortlaufend pro Hauptgruppe/Mittelgruppe ab der ersten Untergruppe (Standard 0, im Reiter „Projekt“ änderbar), in Gebäudereihenfolge: Zentral, dann Geschoss für Geschoss Raum für Raum. Reserven werden freigehalten, Konflikte (doppelte Adressen, Überlauf, fehlendes Geschoss/Raum) angezeigt.
- **Geräte:** Aktoren je Verteiler anlegen (Typ, Kanäle, Hersteller, Artikel, TE, Preise, physikalische Adresse, optional aus dem Geräte-Katalog), Kanäle mit Funktionen belegen (manuell oder automatisch nach Funktionsart), freie Reservekanäle sehen und eine Stückliste mit Summen erhalten. Dazu Sensoren/Taster je Raum und Systemgeräte wie Gira X1 oder S1 (siehe [Sensoren und Systemgeräte](#sensoren-und-systemgeräte)).
- **Massenbearbeitung:** mehrere Adressen auswählen, dann DPT setzen, in Namen suchen und ersetzen, fortlaufend neu nummerieren, manuelle Änderungen zurücksetzen oder löschen.
- **Plausibilitätsprüfung:** Hinweise auf fehlende oder unbekannte Datenpunkttypen, doppelte Namen, fast volle Mittelgruppen (weniger als 16 freie Adressen) und Räume ohne Funktionen. Betroffene Adressen lassen sich direkt anzeigen.
- **Gemeinsam arbeiten:** Ist ein Projekt freigegeben, zeigt die Projektseite, wer es gerade bearbeitet oder ansieht. Hat jemand anderes gespeichert, erscheint ein Hinweis mit „Neu laden“. Gleichzeitige Änderungen werden nicht zusammengeführt: Die Revisionsprüfung verhindert, dass ein Stand einen anderen unbemerkt überschreibt.
- **Versionen:** Planungsstände unter einem Namen speichern (z. B. „Angebot“, „Ausführung“), miteinander oder mit dem aktuellen Stand vergleichen (neu, entfernt, verschoben, umbenannt, DPT geändert) und wiederherstellen. Vor einer Wiederherstellung wird der aktuelle Stand automatisch gesichert.
- **Offene Punkte:** Klärungen und Aufgaben je Raum oder allgemein, mit Übersicht über den Räumen und Liste in der Druckansicht. Sie sind Teil des Plans (Rückgängig, Versionen) und für Kunden nicht sichtbar. Kunden-Anmerkungen lassen sich als offener Punkt übernehmen.
- **Kunden-Links:** Im Reiter „Versionen & Links“ einen Link zum Ansehen ohne Konto erstellen, wahlweise für den aktuellen Stand oder eine Version, unbegrenzt oder befristet gültig. Kunden sehen die Funktionen Raum für Raum und können Anmerkungen hinterlassen. Diese erscheinen im Projekt und lassen sich als erledigt markieren. Wer den Link kennt, kann die Planung sehen. Deshalb nicht öffentlich teilen und nicht mehr benötigte Links widerrufen. API: `GET /api/share/:token`, `POST /api/share/:token/comments` (öffentlich, mit Rate-Limit).
- **Drucken / PDF:** Druckansicht der Adressliste nach Gebäude (Geschoss, Raum) oder nach Gruppenadressen, mit wählbaren Spalten, optional mit Reserven und Notizen. Sind Aktoren geplant, gibt es zusätzlich die Verteiler-Belegung je Aktor und Beschriftungsetiketten zum Ausschneiden. Das **Raumbuch** zeigt für den Kunden die Funktionen Raum für Raum (Name, Anzahl, Bezeichnungen, Hinweise, Bedienelemente), ohne Gruppenadressen und technische Angaben. Die **Taster-Beschriftung** druckt je Tastsensor ein Raster mit den Funktionen seiner Tasten (Spalten und Feldgröße in mm einstellbar, Texte vor dem Druck änderbar), gegliedert nach Raum. Über „Als PDF speichern“ im Druckdialog entsteht ein PDF.
- **Adressliste** als Baum (HG → MG → UG) oder Tabelle. Die Suche verknüpft mehrere Begriffe mit UND. Filter gibt es nach Hauptgruppe, Geschoss, Raum und Funktion sowie für Konflikte, manuell geänderte Adressen, Objekte ohne DPT und freie Adressen.
- **Nachbearbeitung:** Adressen umbenennen, verschieben, löschen, DPT ändern, freie Adressen hinzufügen. Manuelle Änderungen hängen an der jeweiligen Adresse und bleiben bei jeder Neuberechnung erhalten. Mit **Adressen fixieren** werden alle aktuellen Adressen festgeschrieben, z. B. nach dem Import in die ETS.
- **Rückgängig/Wiederholen** (Strg+Z / Strg+Umschalt+Z) und automatisches Speichern. Bearbeiten zwei Personen gleichzeitig, wird das erkannt und nichts überschrieben. Gespeichert werden nur die geänderten Einträge (`PATCH /api/projects/:id/plan` mit `revision`, `parts` für ganze Bestandteile und `diffs` für einzelne Einträge einer Liste oder Zuordnung); `PUT` mit dem ganzen Plan bleibt möglich. Auch Rückgängig-Schritte kopieren nur Geändertes, deshalb bleibt das Bearbeiten auch bei 20.000 Adressen flüssig.
- Jede Funktion im Raum enthält eine Kopie ihrer Funktionsvorlage. Wird die Vorlage in der Richtlinie geändert, markiert der Raum-Konfigurator die betroffenen Funktionen; **Vorlage aktualisieren** (je Funktion oder „Alle aktualisieren“) übernimmt die neue Fassung, rückgängig machbar.

## Sensoren und Systemgeräte

Im Reiter „Geräte“ gibt es neben den Aktoren zwei weitere Typen:

- **Gerät hinzufügen:** Der Button „+ Gerät hinzufügen“ oben im Reiter „Geräte“ öffnet die Eingabe. **Aus Katalog:** Im Suchfeld nach Hersteller, Bezeichnung, Artikelnummer, Typ oder Beschreibung suchen (mehrere Wörter grenzen ein, Enter übernimmt den ersten Treffer). Ohne Suchtext stehen Favoriten und zuletzt verwendete Artikel oben. Nach der Auswahl fragt der GA-Planer nur noch Bezeichnung, physikalische Adresse und Verteiler (Sensoren: Raum) ab, bei DALI-Gateways zusätzlich Adressierung und Linien. Typ, Kanäle, Breite, Preise, Hersteller und Artikelnummer kommen aus dem Katalog. **Ohne Katalog:** alle Angaben von Hand. Die physikalische Adresse wird geprüft (Format, doppelt vergeben). Vorgeschlagen wird die nächste freie Adresse je Linie, nach dem Anlegen die nächste in derselben Linie.
- **Verteiler:** Verteiler werden aus einer Liste gewählt. Über „+ Neuer Verteiler …“ in der Liste legst du einen an, er erscheint dann auch ohne Geräte in der Geräteansicht und lässt sich dort, solange er leer ist, wieder entfernen.
- **Sensor / Taster:** Tastsensoren, Präsenz- und Bewegungsmelder, Wetterstationen, Raumtemperaturregler. Ein Sensor gehört zu einem **Raum** statt zu einem Verteiler und wird in der Geräteliste und im Druck nach Raum gruppiert. Seine Kanäle (Tasten bzw. Funktionen) dürfen jede Funktion belegen, auch eine, die schon ein Aktor schaltet: Der Taster „Licht Wohnen“ und der Schaltaktor-Kanal teilen sich dieselben Gruppenadressen. Die Auswahl zeigt die Funktionen des eigenen Raums zuerst. „Automatisch belegen“ ordnet die Funktionen des Raums zu, die noch kein Sensor bedient. Die Verknüpfungen erscheinen wie bei Aktoren in der Verknüpfungsliste und im ETS-App-Export. Funktionen mit dem Symbol „Sensor“ (z. B. Präsenz) gelten in der Plausibilitätsprüfung als versorgt, wenn ein Sensor sie liefert.
- **Objekt von Hand ändern:** In der Verknüpfungsliste eines Aktors oder Sensors mit KNX-Objektliste hat jede Gruppenadresse eine Objektauswahl. „automatisch“ zeigt die erkannte Zuordnung. Wählst du ein anderes Objekt des Kanals, gilt diese Wahl (Kennzeichen „von Hand“), auch im Druck, in der CSV und im ETS-App-Export (`source: "manual"`). Mit „automatisch“ hebst du sie wieder auf. Bei Tastern mit Funktionsbausteinen (z. B. Gira) stehen zusätzlich allgemeine **Funktionen ohne Objektnummer** zur Wahl (Dimmen relativ, Helligkeitswert, Jalousie …); die Nummer vergibt die ETS beim Parametrieren, sie erscheint nicht in CSV und ETS-App-Export. Unter „Weitere Objekte verknüpfen“ ordnest du wie bei Systemgeräten beliebigen Objekten der Kanäle eine Gruppenadresse zu, auch Objekten ohne Gegenstück in der Planung (frei mit Nummer und Name).
- **Systemgerät:** Gira X1, Gira S1, IP-Router/-Schnittstelle, Spannungsversorgung, Linienkoppler, Logikmodul. Systemgeräte haben keine Kanäle, zählen aber in Verteiler-Breite (TE), Stückliste und Preisen. Stattdessen zeigt die Gerätekarte ihre Kommunikationsobjekte je Funktionsblock (z. B. „Allgemein“, „Zeitserver“, „Benachrichtigung 1“), sobald eine KNX-Objektliste hinterlegt ist. Über „+ GA“ wird einem Objekt eine Gruppenadresse des Projekts zugeordnet (Suche nach Adresse oder Name, Adressen mit passendem DPT zuerst), mehrere je Objekt sind möglich. Objekte, deren Nummer erst die Parametrierung vergibt (z. B. „Benachrichtigung 2“), lassen sich unter „Weiteres Objekt zuordnen“ mit Nummer und Namen frei eintragen. Die Zuordnungen erscheinen in der Verknüpfungsliste, im CSV und im JSON-Export für die ETS-App (`source: "manual"`). Ein erneuter ETS-Import übernimmt die Verknüpfungen aus der ETS und behält die von Hand zugeordneten.

Beim Import aus KNX-Produktdateien und ETS-Projekten erkennt der GA-Planer den Typ am Produktnamen (z. B. „Tastsensor“, „Präsenzmelder“, „IP-Router“, „X1“). Im Katalog-CSV heißen die Typen `Sensor` und `Systemgerät`.

## Topologie und Buslast

Im Reiter **Topologie** werden Bereiche und Linien angelegt (z. B. `1.1 Erdgeschoss`), jeweils mit dem Nennstrom der Spannungsversorgung (160, 320, 640 oder 1280 mA). Ein Gerät gehört über seine **physikalische Adresse** zu einer Linie; `1.1.` bedeutet „Linie 1.1, Gerätenummer noch offen“.

- **Zuordnen und nummerieren:** Geräte ohne Adresse lassen sich einzeln oder alle auf einmal einer Linie zuordnen und bekommen dabei die nächste freie Gerätenummer ab 1 (Lücken werden genutzt). „Fehlende Adressen vergeben“ nummeriert Geräte ohne Nummer, „Neu nummerieren“ vergibt alle Nummern der Linie neu in Listenreihenfolge. Spannungsversorgungen (Systemgerät mit „Spannungsversorgung“ im Namen) sind keine Busteilnehmer: Sie bekommen keine Nummer und zählen nicht mit.
- **Gerätenummern nach Gerätetyp:** Statt fortlaufend ab 1 können Bereiche je Gerätetyp gelten, z. B. Systemgeräte 1–9, Aktoren 10–100, Sensoren 120–200, oder feiner Schaltaktoren 50–69 und Heizungsaktoren 70–89. Bereiche dürfen ineinander liegen, es gilt die genaueste Regel: Mit „Aktoren 10–100“ und „Schaltaktoren 50–69“ bekommt ein Schaltaktor 50–69, ein Dimmaktor 10–49 oder 90–100. Ist ein Bereich voll, geht es mit Nummern außerhalb aller Bereiche weiter. Die Bereiche stehen oben im Reiter „Topologie“ (mit den Vorlagen „Einfach“ und „Detailliert“ und einer Vorschau je Gerätetyp). Sie gelten beim Zuordnen zu einer Linie, bei „Fehlende Adressen vergeben“, bei „Neu nummerieren“ und für den Adressvorschlag beim Hinzufügen eines Geräts. Geräte außerhalb ihres Bereichs werden in der Linie markiert. In einer **Richtlinie** (Vorlagen) hinterlegte Bereiche übernimmt jedes neue Projekt; im Projekt lassen sie sich anpassen oder mit „Aus der Richtlinie“ zurückholen.
- **Teilnehmer je Linie:** Mehr als 64 Geräte in einer Linie meldet die Plausibilitätsprüfung (ohne Linienverstärker nicht zulässig).
- **Buslast:** Summe der Stromaufnahmen der Geräte gegen den Nennstrom der Spannungsversorgung, mit Hinweis ab 80 % und Warnung über 100 %. Die Stromaufnahme kommt aus dem Katalog (Spalte „Busstrom (mA)“), aus KNX-Produktdateien und ETS-Projekten (Angabe `BusCurrent` der Hardware) oder wird im Reiter „Topologie“ bzw. „Geräte“ eingetragen. Ist keine Spannungsversorgung eingetragen, liest der GA-Planer sie aus dem Namen eines Systemgeräts der Linie (z. B. „Spannungsversorgung 640 mA“).
- **Prüfungen:** doppelte und ungültige physikalische Adressen, volle Linien, Überlast, Linien mit Buslast ohne Spannungsversorgung.
- **ETS-Import:** übernimmt die Linien der ETS-Topologie mit Namen, dazu je Gerät Adresse und Stromaufnahme.

## DALI-Gateways

In der Aktor-Kanalplanung gibt es den Typ **DALI-Gateway**. Beim Anlegen wählst du die Adressierung:

- **DALI-Gruppen:** Jeder Kanal ist eine DALI-Gruppe (bis 16 je Linie, Kanäle `G1` bis `G16`). Je Gruppe kann die Anzahl der EVG/Leuchten eingetragen werden. Daraus zeigt der GA-Planer die Auslastung je Linie, und die Plausibilitätsprüfung warnt, wenn eine Linie mehr als 64 EVG hätte.
- **Einzelne EVG:** Jeder Kanal ist ein einzeln adressiertes Vorschaltgerät (bis 64 je Linie, `E1` bis `E64`).

**DALI-Linien:** Ein Gateway hat 1 bis 4 DALI-Linien (z. B. 2fach-Gateway = 2 Linien), jede mit eigener Anzahl Gruppen bzw. EVG: etwa Linie 1 mit 6 EVG und Linie 2 mit 15 EVG. Beim Anlegen gibst du die Zahl der Linien und die Anzahl je Linie an. Kommt das Gateway aus dem Katalog mit KNX-Produktdatei, ergibt sich die Zahl der Linien aus der Datei. Später änderst du die Anzahl je Linie direkt auf der Gerätekarte, fügst eine Linie hinzu oder entfernst sie. Fallen dabei belegte Kanäle weg, fragt der GA-Planer nach. Bei mehreren Linien steht die Linie vor dem Kanal (`1E1` … `1E6`, `2E1` … `2E15`).

**Objekte je Gruppe/EVG:** Manche Produktdateien (z. B. Gira DALI Gateway Colour) beschreiben nur die erste Gruppe bzw. das erste EVG je Linie. Die weiteren legt die ETS beim Parametrieren in festen Abständen an. Der GA-Planer liest diese Abstände aus der Datei und berechnet daraus die Objektnummern der weiteren Gruppen bzw. EVG. Die ETS vergibt die Nummern in der Reihenfolge, in der Gruppen und EVG angelegt werden. Weicht die Parametrierung ab (z. B. gemischt Gruppen und EVG), lässt sich das Objekt in der Verknüpfungsliste von Hand ändern.

Passende Funktionen für „Automatisch belegen“ sind Licht geschaltet und Licht dimmbar. Wird eine Funktion mit mehreren Instanzen (z. B. „Licht dimmbar“ mit Anzahl 5) einem Kanal zugeordnet, belegt der GA-Planer die übrigen Instanzen automatisch auf den folgenden freien Kanälen. Das gilt für alle Aktortypen. Die Gruppenadressen ändern sich durch den Aktortyp nicht: Schalten, Dimmen, Helligkeitswert und Rückmeldungen kommen wie bisher aus der Vorlage der Funktion.

## Geräte-Katalog

Unter **Katalog** (Navigation) werden Aktoren und andere Geräte gepflegt: Hersteller (z. B. ABB, Gira, MDT), Bezeichnung, Artikelnummer, Typ, Kanäle, Breite in TE, EK und LP netto sowie eine Beschreibung (bis 20.000 Zeichen, mit einfacher Formatierung: `# Überschrift`, `**fett**`, `*kursiv*`, `- Liste`, `1. Liste`, `` `Code` ``, `[Datenblatt](https://…)`; Editor mit Vorschau). Aus Sicherheitsgründen wird kein HTML übernommen, Links sind nur mit `https://`, `http://` oder `mailto:` erlaubt. Persönliche Einträge sieht nur der Ersteller. Firmen-Einträge sehen alle Mitglieder, bearbeiten dürfen sie Firmen-Admins.

**Filter:** Über der Liste wählt man die Quelle: „Alle“, „Vorgefertigt“ (Katalog des Server-Admins, mit Modul „Kataloge“), „Firma“ oder „Persönlich“, jeweils mit Anzahl. Es erscheinen nur Quellen, in denen es Einträge gibt. Dazu kommen Suche, Hersteller, Gerätetyp und „Nur mit KNX-Objektliste“. Hersteller- und Typliste richten sich nach der gewählten Quelle. Die Quelle merkt sich der Browser, sie gilt auch für die Auswahl „Aus Katalog“ im Projekt. Dort steht davor ein Feld „Katalog“, und bei „Alle Kataloge“ steht die Quelle hinter jedem Eintrag.

- **Favoriten:** Mit dem Stern markiert jeder Nutzer sein Standardsortiment. „Nur Favoriten“ filtert danach. In „Aus Katalog“ im Projekt stehen Favoriten oben, darunter die zuletzt in diesem Browser übernommenen Artikel.
- **Doppelte ausblenden:** Gibt es einen Artikel (Hersteller und Artikelnummer) in mehreren Quellen, zeigt „Alle“ nur einen: Firma vor vorgefertigt vor persönlich. Die Einstellung lässt sich abschalten und gilt auch für die Auswahl im Projekt.
- **Sortieren:** Klick auf die Spaltenköpfe Hersteller, Bezeichnung, Kanäle, EK oder LP, ein zweiter Klick dreht die Richtung. Leere Preise stehen immer am Ende. Auf dem Handy gibt es dafür ein Auswahlfeld, dort auch nach Gerätetyp.
- **Übernehmen:** Ein vorgefertigter Artikel lässt sich mit „Übernehmen“ in den Firmenkatalog (Firmen-Admin) bzw. in den eigenen Katalog kopieren, samt KNX-Objektliste und den gerade geltenden Preisen, und dort anpassen.
- **Firmenpreise:** Firmen-Admins hinterlegen unter „Firmenpreise“ eigene EK und LP für einen vorgefertigten Artikel, ohne ihn zu kopieren. Alle Mitglieder der Firma sehen dann diese Preise (gekennzeichnet mit „Firma“, der Katalogpreis steht im Tooltip), auch beim Übernehmen ins Projekt und im CSV-Export. Änderungen des Server-Admins an Bezeichnung und Daten kommen weiter an. „Katalogpreise verwenden“ entfernt die eigenen Preise.
- **Firmen-Standard:** Der Firmen-Admin legt mit „Als Firmen-Standard festlegen“ fest, welche Quelle Mitglieder zuerst sehen, z. B. nur den Firmenkatalog. Wer selbst eine Quelle wählt, behält seine Wahl.

Am PC stehen die Aktionen eines Artikels (Firmenpreise, Übernehmen, Bearbeiten, Löschen) im Menü „⋯“ am Zeilenende, die Beschreibung ist einzeilig angerissen und klappt per Klick auf. So bleibt jede Zeile kompakt. Auf dem Handy erscheint der Katalog als Kartenliste: Hersteller, Typ und KNX-Kennzeichen oben, darunter Bezeichnung und Artikelnummer und die Angaben als beschriftete Felder (Kanäle, TE, mA, EK, LP); leere Angaben werden weggelassen.

Im Projekt-Reiter **Aktoren** übernimmt „Aus Katalog“ Typ, Kanäle, Hersteller, Artikelnummer, TE und Preise in den neuen Aktor. Die Werte werden kopiert: Spätere Preisänderungen im Katalog ändern bestehende Projekte nicht. Die Stückliste zeigt TE und Preise mit Summen, jeder Verteiler die belegte Breite in TE. Über Kunden-Links gehen weder Aktoren noch Preise hinaus.

Der Katalog wird **nicht** mit Herstellerdaten vorbefüllt, weil sich Artikelnummern und Preise ändern. Herstellerlisten oder eigene Preislisten lassen sich als CSV importieren (Semikolon, UTF-8 oder Windows-1252, Dezimalkomma). Die Vorlage gibt es auf der Katalogseite:

```
Hersteller;Bezeichnung;Artikelnummer;Typ;Kanäle;TE;EK;LP;Beschreibung;Busstrom (mA)
```

Typ ist z. B. `Schaltaktor`, `Dimmaktor`, `DALI-Gateway`, `Jalousieaktor`, `Heizungsaktor`, `Binäreingang` oder `Sonstiges`. Vor dem Import zeigt eine Vorschau, was neu angelegt, aktualisiert oder übersprungen wird und welche Zeilen fehlerhaft sind. Gleiche Einträge (Hersteller + Artikelnummer, ohne Artikelnummer Hersteller + Bezeichnung) werden wahlweise aktualisiert oder übersprungen. Höchstens 5000 Einträge je Katalog.

### KNX-Produktdateien und Verknüpfungsliste

Unter „KNX-Produktdatei“ lässt sich die `.knxprod`-Datei eines Herstellers hochladen, direkt oder als ZIP, das sie enthält. Der GA-Planer liest daraus jedes Produkt mit Bezeichnung, Bestellnummer, Kanalzahl, Breite (TE, aus der Breite in mm), Stromaufnahme vom Bus (mA) und den **Kommunikationsobjekten je Kanal** mit Nummer, Name, Funktion, DPT und Richtung. Welche Kanäle und Objekte es gibt, hängt von den Parametern der Applikation ab. Ausgewertet wird der Auslieferungszustand. Objekte, die erst nach dem Aktivieren eines Parameters erscheinen (z. B. Sperrfunktion), werden mitgeliefert und gekennzeichnet. Bei Systemgeräten wie dem Gira S1 oder X1 gibt es keine Kanäle. Dort liest der GA-Planer stattdessen die **Funktionsblöcke** der Applikation, z. B. „Allgemein“, „Zeitserver“, „Datenlogger“, „Benachrichtigung 1“ und „Aufzeichnung 1“, jeweils mit den Objektnummern, die die ETS im Auslieferungszustand vergibt. Gespeichert wird nur diese Objektliste, nicht die Produktdatei.

Wird ein solcher Artikel im Projekt als Aktor übernommen, ordnet der GA-Planer jeder Gruppenadresse eines belegten Kanals das passende Objekt zu, nach DPT, Richtung (Eingang/Status) und Name. Ergebnis:

- je Aktor die Liste „Gruppenadresse → Objekt“ im Reiter „Aktoren“,
- die Druckansicht **Verknüpfungsliste (ETS)** mit Kästchen zum Abhaken und ein CSV-Export,
- im ETS-Export optional Aktor, Kanal und Objektnummer in der Beschreibung jeder Gruppenadresse.

Der Weg zurück in die ETS: Gruppenadressen per CSV importieren, Geräte in der ETS einfügen und anhand der Liste verknüpfen. Eine Projektdatei kann der GA-Planer nicht schreiben, weil die ETS nur von ihr selbst signierte Projektdateien annimmt. Die Zuordnung ist ein Vorschlag: Objektnummern und Parametrierung vor dem Programmieren in der ETS prüfen. Getestet ist der Import mit Produktdateien von Gira (Schaltaktoren), MDT (Jalousieaktoren JAL-xx.02) und ABB (Jalousieaktoren JRA/S). Die Kanäle stammen aus den Kanal-Elementen der Applikation. Fehlen diese (z. B. bei MDT), werden sie aus dem Objektnamen gebildet („Kanal A: …“). Bei anderen Herstellern kann die Zuordnung noch Lücken haben.

API: `POST /api/catalog/knxprod` (Rohdaten, `application/octet-stream`, max. 64 MB; liefert die Produkte zur Auswahl), `POST /api/catalog/knxprod/import`, `GET /api/catalog/:id/profile`.

API: `GET/POST /api/catalog`, `PUT/DELETE /api/catalog/:id`, `POST /api/catalog/import` (`dryRun` für die Vorschau), `GET /api/catalog/export.csv?scope=all|personal|company`.

## Austausch mit der ETS (CSV)

- **ETS-Export** (im Projekt oben rechts): erzeugt eine CSV-Datei für „Gruppenadressen → Importieren“ in der ETS 5/6.
  - Format **3/1** (Haupt-, Mittel- und Untergruppe in eigenen Spalten, empfohlen) oder **1/1** (ein Name je Zeile)
  - Trennzeichen Semikolon, Komma oder Tabulator; Kodierung UTF-8 mit BOM
  - Spalten: Name, Adresse, Beschreibung (Objektbeschreibung der Vorlage), Datenpunkttyp (`DPST-1-1`), Security `Auto`
  - Reserven nur auf Wunsch; gelöschte Adressen werden nicht exportiert. Konflikte, doppelte Adressen und Adressen außerhalb des KNX-Bereichs werden vorher angezeigt.
  - Die zuletzt gewählten Einstellungen merkt sich der Browser.
- **Home-Assistant-Export** (im selben Dialog, Ziel „Home Assistant (YAML)“): erzeugt den Abschnitt `knx:` für die KNX-Integration von Home Assistant. Unterstützt werden Lichter (`light`), Schalter (`switch`), Lüfter (`fan`), Jalousien (`cover`), Heizungen (`climate`), Sensoren (`sensor`) und Binärsensoren (`binary_sensor`). Die Zuordnung erfolgt über das Symbol der Funktion, den DPT und die Objektbezeichnung. Statusadressen erkennt der Export an „Rückmeldung“, „Status“ oder „_RM“, Lamellen an „Lamelle“ oder „_LAM“, Sollwerte an „Soll“. Das Ergebnis vor dem Einsatz prüfen.
- **Import:** liest einen Gruppenadressen-Export der ETS (3/1 oder 1/1, mit oder ohne Kopfzeile, englische oder deutsche Spaltennamen, UTF-8 oder Windows-1252) oder eine mit dem GA-Planer exportierte Datei.
  - Neue Adressen werden als eigene Adressen angelegt, Gruppennamen übernommen, wenn das Projekt noch keinen eigenen hat.
  - Bereits belegte Adressen: behalten oder Name und DPT aus der Datei übernehmen
  - Vorschau mit Hinweisen zu fehlerhaften Zeilen; der Import lässt sich rückgängig machen.
  - Das Adressschema (3- oder 2-stufig) wird nur in leeren Projekten umgestellt.
- **API:** `GET /api/projects/:id/export/ets.csv?format=3/1&delimiter=semicolon&reserves=0`

### ETS-App (JSON)

Im Export-Dialog erzeugt das Ziel **ETS-App (JSON)** eine Datei mit Haupt- und Mittelgruppen, Gruppenadressen (Name, Beschreibung, DPT) und je Aktor den Verknüpfungen Objektnummer → Gruppenadresse samt physikalischer Adresse. Sie ist für eine ETS-App gedacht, die im geöffneten ETS-Projekt die Adressen anlegt und die Objekte verknüpft. Weil die App in der ETS selbst arbeitet, gibt es kein Problem mit der Signatur der Projektdatei. Die App ist in Arbeit und nicht Teil dieses Repositorys. Das Format ist in [docs/ets-app-format.md](docs/ets-app-format.md) beschrieben.

### ETS-Projekt importieren (.knxproj)

Ein vorhandenes ETS-Projekt lässt sich in den GA-Planer übernehmen: über **Import → ETS-Projekt importieren** in der Projektansicht oder im Reiter **Geräte**. Die Datei wird in der ETS exportiert (Übersicht → Projekte → Exportieren), **ohne Passwort**.

Übernommen werden:

- **Gruppenadressen** mit Name, DPT und Beschreibung sowie die Namen der Haupt- und Mittelgruppen. Adressen, die im Projekt schon belegt sind, werden wie beim CSV-Import übersprungen oder überschrieben.
- **Geräte** mit physikalischer Adresse, Hersteller, Bestellnummer, Breite und den Kanälen mit genau den Objekten, die in der ETS mit der aktuellen Parametrierung sichtbar sind. Das gilt auch für Objekte in Modulen (z. B. Gira-Schaltaktoren, DALI-Gateways), mit den echten Objektnummern. Je Gerät wählst du: neu anlegen, mit einem vorhandenen Aktor verbinden (Vorschlag über physikalische Adresse oder Bestellnummer) oder überspringen.
- **Verknüpfungen** Objekt → Gruppenadresse. Sie stehen am Aktor in der Verknüpfungsliste, zusammen mit den Verknüpfungen aus der Kanalbelegung, und gehen in den Druck und die CSV der Verknüpfungsliste ein.
- **Kanalbelegung:** Gehören die verknüpften Gruppenadressen eines Kanals zu einer geplanten Funktion (z. B. weil das ETS-Projekt aus dem GA-Planer stammt), wird der Kanal mit dieser Funktion belegt. Sonst zeigt die Kanal-Auswahl die ETS-Verknüpfung (z. B. „ETS: 1/1/0 Küche Decke“), und der Kanal zählt als belegt. „Automatisch belegen“ wendet das auch auf früher importierte Geräte an.

**Abgleich mit der Planung:** Nach dem Einlesen und vor der Übernahme zeigt der Dialog, wie das ETS-Projekt zur Planung steht: gleiche Adressen, Adressen nur in der ETS, nur in der Planung, mit anderem Namen und mit anderem Datenpunkttyp, jeweils als aufklappbare Liste mit Raum. Verglichen wird über die Gruppenadresse; ein DPT ohne Untertyp (z. B. „1.xxx“) gilt als passend zu jedem Untertyp. Praktisch, wenn in der ETS weitergearbeitet wurde und das Projekt erneut importiert wird. Mit „überschreiben“ übernimmt der Import Name und DPT aus der ETS; Adressen, die nur in der Planung stehen, bleiben erhalten.

Die Datei wird nur gelesen und nicht gespeichert. Unterstützt werden Projekte ab ETS 5.7 (Schema 20 und neuer, auch ETS 6). Passwortgeschützte Projekte und ältere Formate werden abgelehnt.

**Zurück in die ETS** geht es über den CSV-Export der Gruppenadressen und die Verknüpfungsliste. Eine `.knxproj`-Datei schreibt der GA-Planer nicht: Die ETS nimmt nur Projektdateien mit gültiger, von ihr selbst erzeugter Signatur an („Projektdatei hat keine gültige Signatur“).

API: `POST /api/projects/:id/import/ets` (`.knxproj` als `application/octet-stream`, höchstens 256 MB; Antwort: Projektname, Adressschema, Gruppennamen, Gruppenadressen, Geräte mit Profil und Verknüpfungen). Übernommen wird im Browser über das normale Speichern des Plans.

---

## Nginx Proxy Manager

1. **Hosts → Proxy Hosts → Add Proxy Host**
   - **Domain Names:** `ga.meinedomain.de`
   - **Scheme:** `http`
   - **Forward Hostname / IP:** IP des Unraid-Servers (oder Containername, wenn NPM im selben Docker-Netzwerk läuft)
   - **Forward Port:** `8085` (bzw. der Host-Port aus dem Template)
   - **Block Common Exploits:** an
   - **Websockets Support:** an
2. Reiter **SSL**
   - **Request a new SSL Certificate** (Let's Encrypt), E-Mail eintragen, Bedingungen akzeptieren
   - **Force SSL:** an
   - **HTTP/2 Support:** an
   - **HSTS Enabled:** an (erst aktivieren, wenn HTTPS sicher funktioniert)
3. Reiter **Advanced** (optional, empfohlen):
   ```nginx
   client_max_body_size 20m;
   proxy_set_header X-Forwarded-Proto $scheme;
   proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
   proxy_set_header X-Real-IP $remote_addr;
   ```
   NPM setzt die `X-Forwarded-*`-Header normalerweise schon selbst; die Zeilen schaden aber nicht.
4. Im Container `PUBLIC_URL=https://ga.meinedomain.de` und `TRUST_PROXY=true` setzen und den Container neu starten.

Wichtig für **Passkeys**: Sie sind an die Domain aus `PUBLIC_URL` gebunden. Die App muss über genau diese Domain per HTTPS aufgerufen werden. Über die lokale IP funktionieren Passkeys nicht, Passwort-Login dagegen schon. Ein abweichender Port oder http/https-Wechsel am Proxy ist unkritisch, solange der Hostname stimmt. Stimmt die Adresse nicht, zeigt das Profil einen Hinweis mit beiden Adressen.

---

## Updates

- **Unraid:** Docker → beim Container **apply update** (oder „Check for Updates“). Die Datenbank wird beim Start automatisch migriert.
- **docker compose:**
  ```bash
  docker compose pull && docker compose up -d
  ```
- Wer eine bestimmte Version möchte, nimmt statt `latest` den Versions-Tag, z. B. `ghcr.io/jndmnk/knx-gruppenadressen:0.0.1`.
- Vor größeren Updates ein Backup anlegen (siehe unten).

## Backup und Restore

Alle Daten liegen in `/data` (Unraid: `/mnt/user/appdata/ga-planer`).

**Automatische Backups:** Einmal täglich legt der Server eine konsistente Kopie der Datenbank in `/data/backups` an. Dafür nutzt er die Online-Backup-Funktion von SQLite, ein Stopp ist nicht nötig. Aufbewahrt werden die letzten `BACKUP_KEEP` (Standard 14), ältere werden gelöscht. Manuelle und hochgeladene Backups löscht der Server nie selbst.

**In der Oberfläche (Administration → Backups):**

- **Backup jetzt erstellen**, z. B. vor einem Update
- **Herunterladen:** die Datenbank als `.db`-Datei, etwa für die Ablage auf einem anderen Rechner
- **Backup hochladen:** eine heruntergeladene `.db`-Datei wieder einspielen. Der Server prüft die Datei: lesbar, unbeschädigt, vom GA-Planer und nicht aus einer neueren Version.
- **Wiederherstellen:** Das Backup wird vorgemerkt und der Server startet neu. Beim Start wird die aktuelle Datenbank als `…-pre-restore.db` gesichert und das Backup eingespielt. Ältere Backups werden dabei automatisch auf den aktuellen Stand migriert. Alle Nutzer werden abgemeldet.

Für den Neustart braucht der Container eine Neustart-Richtlinie: `--restart unless-stopped`. Im Unraid-Template ist sie gesetzt, in `docker-compose.yml` auch. Ohne sie bleibt der Container nach „Jetzt neu starten“ gestoppt, und die Wiederherstellung greift beim nächsten manuellen Start.

> **Wichtig:** Das SMTP-Passwort und die 2FA-Schlüssel sind mit `APP_SECRET` verschlüsselt. Wer `APP_SECRET` nicht als Variable setzt, muss die Datei `/data/app_secret` mitsichern. Sonst sind nach einer Wiederherstellung auf einem neuen Server SMTP-Passwort und Authenticator-Apps unbrauchbar. Passkeys und Passwörter funktionieren weiterhin.

**Komplettsicherung von außen** (z. B. Unraid-Plugin „Appdata Backup“) oder per Hand:

```bash
docker stop ga-planer && tar czf ga-planer-backup-$(date +%F).tar.gz -C /mnt/user/appdata ga-planer && docker start ga-planer
```

**Restore von außen:** Container stoppen, den Inhalt von `/data` durch das Backup ersetzen (inklusive `app_secret`, falls `APP_SECRET` nicht als Variable gesetzt ist), Container starten. Einzelne Datenbankdateien aus `backups/` lassen sich auch so einspielen: als `restore-pending.db` nach `/data` kopieren und den Container neu starten.

## Administration

Der Server-Admin findet unter **Administration** die Reiter in zwei Gruppen: **Kunden** (Firmen, Nutzer, Lizenzen, Support) und **Betrieb** (E-Mail, Backups, Protokoll), dazu die Übersicht. Offene Lizenzanfragen und Support-Anfragen, die auf eine Antwort warten, stehen als Zahl am Reiter. Auf dem Handy ersetzt eine Auswahlliste die Reiterleiste.

- **Übersicht:** oben **Zu erledigen** mit direkten Links (wartende Support-Anfragen, offene Lizenzanfragen, fehlender E-Mail-Versand, fehlendes oder altes Backup, fehlgeschlagene Anmeldungen, gesperrte Konten, offene Einladungen). Darunter Nutzer (aktiv, mit 2FA, gesperrt), Firmen, Projekte mit Konflikten, aktive Sitzungen, Version, Datenbankgröße, letztes Backup und die letzten Ereignisse.
- **Nutzer:** Liste mit Suche; „Bearbeiten“ steht direkt am Nutzer, die übrigen Aktionen (Entsperren, 2FA zurücksetzen, Sperren, Löschen) im Menü „⋯“. Darunter die **Einladungen** mit „+ Nutzer einladen“ (der frühere Reiter „Einladungen“ leitet hierher).
- **Firmen, Lizenzen, Support, E-Mail:** Verwaltung wie unter „Rollen“ und „Lizenzen“ beschrieben
- **Backups:** siehe oben
- **Protokoll:** das Audit-Log aller sicherheitsrelevanten Vorgänge, nach Tagen gegliedert. Die Details sind lesbar aufbereitet (z. B. „Lizenz: Firma · Plätze: 5 · gültig bis: 31.12.2027 · Module: Exporte, Ausdrucke“), interne IDs werden ausgeblendet. Durchsuchbar nach E-Mail, IP oder Aktion, filterbar nach Bereich; Anmeldungen sind standardmäßig ausgeblendet. API: `GET /api/admin/audit?hideLogins=1`, Zähler unter `GET /api/admin/badges`.

## App installieren (PWA)

Der GA-Planer ist eine Progressive Web App und lässt sich wie eine App installieren:

- **iPhone/iPad:** in Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“
- **Android/Chrome/Edge:** im Menü „App installieren“ wählen, oder im Profil auf „Installieren“

Die installierte App öffnet sich im eigenen Fenster. Ohne Verbindung zum Server erscheint ein Hinweis, dass Änderungen gerade nicht gespeichert werden können. Nach einem Update auf dem Server meldet die App „Neue Version verfügbar“ und lädt sich auf Knopfdruck neu.

---

## Entwicklung

Voraussetzungen: Node.js 22, npm.

```bash
npm install
```

```bash
npm run build -w shared
```

Server (Port 8085, Daten unter `./data`):

```bash
DATA_DIR=./data NODE_ENV=development npm run dev:server
```

Frontend mit Hot-Reload (Port 5173, `/api` wird auf 8085 weitergeleitet):

```bash
npm run dev:web
```

Testdaten anlegen (Server-Admin `admin@example.com` / `admin-passwort` und eine Beispielrichtlinie; nur für die Entwicklung):

```bash
DATA_DIR=./data npm run seed
```

Tests, Lint und Typecheck:

```bash
npm test && npm run lint && npm run typecheck
```

Nach Änderungen am Datenbankschema (`server/src/db/schema.ts`) eine Migration erzeugen:

```bash
npm run db:generate
```

### Projektstruktur

```
server/   Fastify-API, Datenbank (Drizzle), Auth, Tests
web/      SvelteKit-PWA (Svelte 5), i18n unter web/src/lib/i18n
shared/   gemeinsame Schemas (zod), Typen, Adressvergabe und ETS-CSV-Logik
unraid/   Unraid-Template und Icon
docker/   Entrypoint (PUID/PGID)
```

### Versionen und Releases

- Version in `package.json` (Root), Schema `MAJOR.MINOR.PATCH`, angezeigt im Footer und in der Admin-Übersicht
- Jeder Push erhöht die Version, mit Eintrag in `CHANGELOG.md` und Git-Tag ohne „v“ (z. B. `0.1.0`):
  - **MAJOR** (`1.0.0`): größere Umbauten
  - **MINOR** (`0.1.0`): Erweiterungen, neue Funktionen
  - **PATCH** (`0.0.1`): Fehlerbehebungen und Anpassungen
- Jeder Push auf `main` startet `.github/workflows/docker.yml`: Lint, Typecheck, Tests, Build, danach das Image `ghcr.io/jndmnk/knx-gruppenadressen:{latest,<version>}` und ein GitHub Release

### GHCR-Package öffentlich machen (einmalig)

Damit Unraid das Image ohne Login ziehen kann, muss das Package öffentlich sein:

1. GitHub → Profil → **Packages** → `knx-gruppenadressen`
2. **Package settings** → **Danger Zone** → **Change visibility** → **Public**

Ist das Repository öffentlich, kann das Package gleich öffentlich sein. Ist es privat, muss es trotzdem einmalig manuell auf „Public“ gestellt werden. Alternativ in Unraid einen Registry-Login mit einem Personal Access Token (`read:packages`) hinterlegen.
