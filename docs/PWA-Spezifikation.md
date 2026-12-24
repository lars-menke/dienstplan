# 🚒 Dienstplan AchtzehnZwo – PWA-Spezifikation

> **Stand:** 09.11.2026 · Version 3 (Google Kalender ist Master) · Schnittstelle 6.0 · Tabellenansicht · Serien
> Diese Datei fasst Version 1, die Ergänzung „Version 2“ und die Ergänzung „Version 3“ zusammen und beschreibt den **heutigen Stand** der App. Sie ist die Grundlage für Weiterentwicklung und Design. Herleitung, Umstellung und Notfall-Rückweg von V3 stehen weiter in `docs/PWA-Spezifikation-V3.md`.
> **Design-Vorlage:** Canvas „Dienstplan – neues Design“ (Claude Design). Die Artboards liegen als Referenz-Markup unter `docs/design/` (`*.dc.html`, `*-Dunkel.dc.html` = dunkle Variante).

---

## Inhalt

1. [Überblick](#1-überblick)
2. [Nutzer & Nutzungssituation](#2-nutzer--nutzungssituation)
3. [Systemarchitektur](#3-systemarchitektur)
4. [Rollen & Rechte](#4-rollen--rechte)
5. [Zugangscodes](#5-zugangscodes)
6. [Datenmodell](#6-datenmodell)
7. [Status-Logik](#7-status-logik)
8. [Kategorien – App und Kalender](#8-kategorien--app-und-kalender)
9. [Screens & Abläufe](#9-screens--abläufe)
10. [Gesten](#10-gesten)
11. [Darstellung: Hell, Dunkel, Systemeinstellung](#11-darstellung-hell-dunkel-systemeinstellung)
12. [Design-Tokens](#12-design-tokens)
13. [Komponenten](#13-komponenten)
14. [Zustände: Laden, Leer, Fehler, Offline](#14-zustände-laden-leer-fehler-offline)
15. [Texte & Tonalität](#15-texte--tonalität)
16. [Schnittstelle (API)](#16-schnittstelle-api)
17. [Sheet: Backup, Wiederherstellen, Menü](#17-sheet-backup-wiederherstellen-menü)
18. [PWA-Technik](#18-pwa-technik)
19. [Sicherheit](#19-sicherheit)
20. [Barrierefreiheit](#20-barrierefreiheit)
21. [Technische Rahmenbedingungen](#21-technische-rahmenbedingungen)
22. [Bereitstellung & Betrieb](#22-bereitstellung--betrieb)
23. [Bekannte Grenzen & offene Punkte](#23-bekannte-grenzen--offene-punkte)
24. [Dateien](#24-dateien)
25. [Historie](#25-historie)

---

## 1. Überblick

Die **Dienstplan-PWA** ist eine Handy-App, mit der die Termine einer freiwilligen Feuerwehr (Übungsdienste, Besprechungen, Traditionstermine …) gepflegt werden – unterwegs am Handy, am Laptop auch als Tabelle.

**Leitidee (seit V3):** Der **Google Kalender ist der Master.** Die App liest und schreibt über Apps Script direkt im Kalender; jede Änderung steht sofort dort, wo die Mannschaft sie sieht. Was die App zusätzlich braucht (Status, Kategorie, Verknüpfung verschobener Termine, letzte Änderung), liegt unsichtbar in privaten Zusatzfeldern des Termins. Das Google Sheet ist nur noch **nächtliches Backup** und Papierkorb (Blatt „Gelöscht“).

| Funktion | Kurzbeschreibung |
|---|---|
| Termine ansehen | Liste (gruppiert: Heute, Diese Woche, Später, Monate), Wochenansicht, Tabelle (Laptop/Tablet) |
| Termin anlegen / bearbeiten | mit Vorlagen, Kategorie-Chips und Wiederholung (z. B. „jeden Monat am 1. Samstag“) |
| Absagen | Termin bleibt sichtbar, als abgesagt markiert (auch per Wischen, mit Rückgängig) |
| Verschieben | alter Termin bleibt markiert, neuer wird automatisch angelegt (Schnellwahl +1/+2 Wochen) |
| Wieder aktivieren | macht Absage/Verschiebung rückgängig |
| Löschen | sichert den Termin im Blatt „Gelöscht“ und entfernt ihn aus dem Kalender (nur Admin) |
| Tabelle | direkt in der Zelle bearbeiten, Mehrfachauswahl, Sortieren, Filtern (Schreiben/Admin, ab 768 px) |
| Kategorien verwalten | Name und Kalenderfarbe (nur Admin) |
| Termine importieren | Excel, CSV oder ICS mit Vorschau und Dubletten-Prüfung (nur Admin), standardmäßig als Entwurf |
| Entwürfe | Termine vorbereiten, die die Mannschaft erst nach „Freigeben“ sieht (anlegen und freigeben: Admin) |
| Termine exportieren | sichtbare oder ausgewählte Termine der Tabelle als Excel/CSV, leere Vorlage (nur Admin) |
| Zugangscodes verwalten | persönliche Codes mit Rolle, Mannschafts-Code (nur Admin) |
| Backup und Wiederherstellen | nachts ins Sheet; gelöschte Termine per Menü zurückholen |

---

## 2. Nutzer & Nutzungssituation

| Nutzer | Rolle | Typische Aufgaben |
|---|---|---|
| Person, die den Dienstplan pflegt | Admin | alles, inkl. Verwaltung |
| Führungskräfte (Gruppenführer, Ausbilder) | Schreiben | Termine anlegen, absagen, verschieben |
| Mannschaft | Lesen (gemeinsamer Mannschafts-Code) | Termine ansehen |

**Nutzungssituation:** fast nur Smartphone, unterwegs, einhändig, Aufgaben unter 30 Sekunden. Deutschsprachig, Zeitzone Europe/Berlin. Nutzer sind keine IT-Profis.

**Design-Ziele**
1. Häufige Aktionen (absagen, verschieben) in höchstens 3 Taps bzw. einer Wischgeste.
2. Status eines Termins auf einen Blick (aktiv / abgesagt / verschoben) – nie nur über Farbe.
3. Keine versehentlichen Löschungen: Bestätigungen, Rückgängig, Löschen nur für Admins.
4. Klares Feedback, weil jede Speicherung 2–6 Sekunden dauert.
5. Was die Rolle nicht darf, wird gar nicht erst angeboten.

---

## 3. Systemarchitektur

```
┌──────────────────────────┐   HTTPS POST (JSON, text/plain)   ┌───────────────────────────┐
│  PWA                     │ ────────────────────────────────► │  Google Apps Script        │
│  GitHub Pages            │ ◄──────────────────────────────── │  Web-App „Jeder“           │
│  lars-menke.github.io/   │          JSON-Antwort             │  WebApp.gs (Schnittstelle) │
│  dienstplan/             │                                   │  Kalender.gs (Logik)       │
└──────────────────────────┘                                   └──────┬──────────────┬─────┘
   localStorage: Code, Liste,                          liest/schreibt │              │ nachts 03:00,
   Darstellung, Ansicht                                       sofort  ▼              ▼ beim Löschen
   Service Worker: App-Dateien               ┌───────────────────────────┐   ┌───────────────────────────┐
                                             │ Google Kalender            │   │ Google Sheet (Backup)      │
                                             │ Termine + Zusatzfelder     │   │ DataSheet · Categories ·   │
                                             │ ← Master, Mannschaft       │   │ Gelöscht (geschützt)       │
                                             └───────────────────────────┘   └───────────────────────────┘
   Script-Eigenschaften: Zugangscodes (nur Hash), Kategorien (KATEGORIEN_V3), Einheiten (EINHEITEN_V1). Script-Cache: Terminliste.
```

| Teil | Technik | Ort |
|---|---|---|
| Oberfläche | HTML, CSS, Vanilla-JavaScript, kein Framework, kein Build | Repository `lars-menke/dienstplan`, GitHub Pages |
| Schnittstelle | Apps Script `doPost`, ausgeführt als Besitzer | `apps-script/WebApp.gs` (Kopie im Repo) |
| Logik | Termine und Kategorien im Kalender, Backup, Wiederherstellen | `apps-script/Kalender.gs`, Hilfsfunktionen in `apps-script/Dienstplan-Sync.gs` |
| Daten | Google Kalender (Gruppenkalender) mit `extendedProperties.private` | Google Calendar (Advanced Service Calendar v3) |
| Einstellungen | Kategorien, Zugangscodes | Script-Eigenschaften des Apps-Script-Projekts |
| Backup | Google Sheet, Blätter `DataSheet`, `Categories`, `Gelöscht` | Google Drive (gebunden an das Script) |

**Schreibrechte im Google Kalender** hat nur der Besitzer (unter dem das Script läuft); alle anderen haben Lesezugriff. Das wird in den Kalendereinstellungen eingerichtet, nicht im Code.

---

## 4. Rollen & Rechte

| Aktion | Lesen | Schreiben | Admin |
|---|:-:|:-:|:-:|
| Liste, Woche, Details ansehen | ✓ | ✓ | ✓ |
| Termin anlegen, bearbeiten | | ✓ | ✓ |
| Absagen, verschieben, wieder aktivieren | | ✓ | ✓ |
| **Löschen** | | | ✓ |
| Kategorien verwalten | | | ✓ |
| Zugangscodes verwalten | | | ✓ |
| Tabellenansicht, Mehrfachaktionen | | ✓ | ✓ (Löschen nur Admin) |
| Entwürfe sehen und bearbeiten | | ✓ | ✓ |
| Entwürfe anlegen und freigeben | | | ✓ |
| Darstellung umschalten | ✓ | ✓ | ✓ |

**Regeln**
- Die Rolle hängt am Zugangscode.
- **Der Server prüft die Rolle bei jeder Anfrage** (die Schnittstelle ist öffentlich erreichbar). Die App blendet zusätzlich aus, was nicht erlaubt ist.
- Unerlaubte Aktion → `{ "ok": false, "error": "Dafür fehlen dir die Rechte.", "forbidden": true }`; die App zeigt einen Toast und meldet **nicht** ab.

**Was die App je Rolle zeigt**

| Element | Lesen | Schreiben | Admin |
|---|---|---|---|
| FAB „+ Termin“ | – | ✓ | ✓ |
| Detail-Sheet | Infos, Hinweis „Du kannst Termine ansehen …“, [Schließen] | Absagen, Verschieben, Bearbeiten | + [Löschen] |
| Wischgesten auf Karten | – | ✓ | ✓ |
| Umschalter „Tabelle“ | – | ✓ (ab 768 px) | ✓ (ab 768 px) |
| „Weitere Aktionen“ | Name, Darstellung, Abmelden | wie Lesen | + Kennzeichen ADMIN, Verwaltung |

---

## 5. Zugangscodes

### 5.1 Datenmodell (Script-Eigenschaft `ZUGANGSCODES_V2`)

| Feld | Beispiel | Bedeutung |
|---|---|---|
| `id` | `c_8f3a…` | interne ID |
| `name` | `Gruppenführer 1` | erscheint bei „Letzte Änderung“ |
| `role` | `admin` · `write` · `read` | Rolle |
| `team` | `true` | Mannschafts-Code (gemeinsam, Rolle immer `read`), höchstens einer |
| `hash` | SHA-256 (hex) des normalisierten Codes | der Code selbst wird **nicht** gespeichert |
| `hint` | `K7QM…H2XP` | erste und letzte 4 Zeichen, nur zur Anzeige |
| `blocked` | `false` / ISO-Zeit | gesperrt seit |
| `created`, `lastUsed` | ISO-Zeit | `lastUsed` höchstens stündlich geschrieben |
| `login` | `lars.muster` | Anmeldename (klein, eindeutig, 3–30 Zeichen `a-z0-9._-`) |
| `pw` | `{salt, hash, iter}` | Kennwort nur als gesalzener, 2000-fach verketteter HMAC-SHA-256 |
| `setup` | `{hash, exp}` | offener Einrichtungs-Link (nur Hash, einmalig, 14 Tage) |
| `tv` | `3` | Zähler; erhöhen meldet alle Geräte ab |
| `fails`, `lockUntil` | | nach 5 Fehlversuchen 15 Minuten gesperrt |

- Gespeichert gestückelt: `ZUGANGSCODES_V2_TEILE = n`, Teile `ZUGANGSCODES_V2_1 … _n` (je höchstens 8000 Zeichen; eine Script-Eigenschaft fasst nur ~9 KB). `ZUGANGSCODES_V2` selbst bleibt als Markierung „migriert“ (`[]`); das alte Einzelformat wird weiter gelesen.

- Format: 20 Zeichen aus 31 eindeutig lesbaren Zeichen (ohne 0/O, 1/I/L), angezeigt als `XXXX-XXXX-XXXX-XXXX-XXXX`.
- Der **vollständige Code ist nur direkt nach dem Erstellen sichtbar** (auch der Link). Danach nur noch der Hinweis.
- Anmelde-Link: `<App-Adresse>#code=XXXX-XXXX-XXXX-XXXX-XXXX` – meldet beim Öffnen direkt an; der Code wird aus der Adresse entfernt. Die App baut Links und QR-Codes mit der Adresse, unter der sie gerade läuft (eigene Domain).
- Im Anmeldefeld darf statt des Codes auch der ganze Link stehen (wird erkannt).

### 5.1a Anmeldename und Kennwort (Backend 9.0, `Konten.gs`)
- **Persönliche Zugänge** melden sich mit Anmeldename + Kennwort an (mind. 8 Zeichen, darf den Anmeldenamen nicht enthalten). Die **Mannschaft** bleibt beim gemeinsamen Lese-Link (`#code=`).
- **Einrichtungs-Link** `<App-Adresse>#setup=XXXX-…` (Admin erzeugt ihn, einmalig, 14 Tage): zeigt „Zugang einrichten für <Name>“, Vorschlag für den Anmeldenamen (`lars.muster`), Kennwort zweimal. Danach ist das Gerät angemeldet, alle anderen Geräte sind abgemeldet. Derselbe Link setzt ein vergessenes Kennwort zurück (das alte gilt bis dahin weiter).
- **Anmeldung auf dem Gerät:** signiert `S1.<daten>.<HMAC>` (Schlüssel `SITZUNG_SCHLUESSEL` in den Script-Eigenschaften, beim ersten Mal erzeugt), gilt 365 Tage und wird ab weniger als 180 Tagen Restlaufzeit mit einer Antwort (`session`) erneuert. Steht in der App dort, wo früher der Code stand.
- **Offene Aktionen** (ohne Anmeldung): `login {login, password}`, `setupInfo {setup}`, `setupAccount {setup, login, password}`.
- **Eigenes Konto** (Mehr): „Kennwort ändern“ (`changePassword`, bisheriges Kennwort nötig), „Auf allen anderen Geräten abmelden“ (`logoutEverywhereSelf`). Wer noch mit Code angemeldet ist, sieht „Kennwort festlegen“ (Anmeldename wählen; der Code ist der Nachweis).
- **Admin:** `createSetup {id}`, `logoutEverywhere {id}`, `setCodeLogin {enabled}`. „Person anlegen“ (`createCode`) erzeugt keinen Code mehr, sondern gleich einen Einrichtungs-Link.
- **Stichtag** (Backend 9.1): `setCodeDeadline {date: 'JJJJ-MM-TT' | ''}` speichert `CODES_STICHTAG`; ab diesem Tag (Europe/Berlin) gelten persönliche Codes nicht mehr, ganz ohne weiteres Zutun. Setzen nur mit eigenem Kennwort, Datum muss in der Zukunft liegen. Bis dahin enthält jede Antwort an Code-Nutzer `pwDue` (Stichtag); die App zeigt beim Öffnen „Bitte Kennwort festlegen“ mit [Später] (blendet 20 Stunden aus, `dienstplan.pwLater`) – in den letzten 7 Tagen ohne [Später], ohne Schließen-Knopf, Escape/Daneben-Tippen/Zurück schließen nicht. Steht der Anmeldename schon fest, ist das Feld gesperrt. Nach dem Stichtag: Fehlermeldung nennt den Anmeldenamen bzw. verweist auf den Einrichtungs-Link.
- **Harter Schnitt sofort:** `setCodeLogin {enabled:false}` setzt `CODES_PERSOENLICH_AUS = 1` → persönliche Codes werden abgewiesen („Bitte mit Anmeldename und Kennwort anmelden“), der Mannschafts-Code gilt weiter. Abschalten geht nur, wenn der Admin selbst schon ein Kennwort hat (sonst Aussperren).
- **Anmeldeseite:** Anmeldename + Kennwort (für Passwort-Manager `autocomplete`), darunter „Mit Zugangscode anmelden“ (Mannschaft, Übergang) und „Kennwort vergessen?“. Eingefügte `#code=`- und `#setup=`-Links werden erkannt.
- Auf anderem Gerät anmelden (QR des eigenen Links) gibt es nur noch für Code-Anmeldungen (v. a. Mannschaft).

### 5.2 Schutzregeln
- Den **eigenen Code** kann man weder sperren, herabstufen noch löschen.
- Der **letzte aktive Admin** bleibt immer Admin (nicht sperr-, herabstuf- oder löschbar).
- Gesperrte Codes werden wie ungültige behandelt (`auth: true`).
- Falsche Codes werden serverseitig um ca. 0,8 s ausgebremst.

### 5.3 Mannschafts-Code
- Gemeinsamer Lese-Code für die Mannschaft. **Neu erzeugen** macht den alten sofort ungültig und liefert neuen Code samt Link (mit Bestätigung).
- Wird nicht gesperrt, sondern neu erzeugt oder gelöscht.
- Weil nur der Hash gespeichert ist, gibt es den Link **nur direkt nach dem Erzeugen**; die Karte weist darauf hin.

---

## 6. Datenmodell

### 6.1 Termin (wie die App ihn bekommt)

| Feld | Typ | Beispiel | Bedeutung |
|---|---|---|---|
| `eventId` | Text | `"a1b2…"` | ID des Kalendertermins – **einzige Kennung** in der API |
| `subject` | Text | `"Übungsdienst: Atemschutz"` | Titel ohne Status-Präfix (Pflicht, max. 200 Zeichen) |
| `date`, `endDate` | ISO-Datum | `"2026-11-12"` | Beginn, Ende (= `date` bei eintägig) |
| `allDay` | Ja/Nein | `false` | ganztägig |
| `start`, `end` | `HH:MM` | `"19:30"` | Uhrzeiten (leer bei ganztägig; ohne Ende = 60 Min.) |
| `location` | Text | `"Feuerwehrhaus"` | Ort |
| `description` | Text | `"PA mitbringen"` | Beschreibung ohne Kategorie-Zeile und Status-Hinweis |
| `category` | Text | `"Übung"` | Kategorie (siehe Kapitel 8) |
| `status` | Text | `"AKTIV"` | siehe Kapitel 7 |
| `recurring` | Ja/Nein | `false` | Serientermin |
| `recurrence` | Text | `"RRULE:FREQ=MONTHLY;BYDAY=1SA"` | Wiederholungsregel (leer = keine) |
| `verschobenAuf` | Text | `"19.11.2026, 19:00 Uhr"` | Ziel der Verschiebung |
| `folgetermin` | Ja/Nein | `true` | neuer Termin bereits angelegt |
| `synced` | Ja/Nein | `true` | immer `true` (Termine stehen direkt im Kalender) |
| `draft` | Ja/Nein | `false` | Entwurf (liegt im privaten Entwurfs-Kalender); wird an Lesen nie geliefert |
| `lastChange` | Text | `"06.11.2026 18:12 · Lars"` | letzte Änderung über die App mit Name; sonst Zeit von Google, ggf. „· direkt im Kalender“ |
| `units` | Text | `"g1,z1"` · `"alle"` · `""` | im Formular gewählte Einheiten (Kapitel 9.14); leer = aus dem Titel erkennen. Beim Speichern: fehlt das Feld, bleibt der gespeicherte Wert |

Geliefert werden alle Termine ab **1. Januar des Vorjahres**, ein Eintrag pro Serie. Typische Mengen: 150–300 Termine/Jahr, 3 Kategorien.

### 6.2 Termin im Kalender
**Sichtbar** (für die Mannschaft, gebaut von `buildEventResource_`): Titel mit Status-Präfix (`❌ ABGESAGT: …`, `↪️ VERSCHOBEN auf 19.11. 19:00: …`), Farbe der Kategorie bzw. des Status, Beschreibung (Status-Hinweis, eigentliche Beschreibung, zum Schluss `Kategorie: …`), Ort, Zeiten, Wiederholung (RRULE; Ausnahmen wie EXDATE aus Google bleiben beim Ändern erhalten).

**Private Zusatzfelder** (`extendedProperties.private`, unsichtbar):

| Schlüssel | Beispiel | Bedeutung |
|---|---|---|
| `dp` | `3` | „von der Dienstplan-App verwaltet“ + Schema-Version |
| `subject` | `Übungsdienst: Atemschutz` | Betreff ohne Status-Präfix |
| `desc` | `PA und Maske mitbringen.` | Beschreibung ohne Kategorie-Zeile und Status-Hinweis (entfällt bei über 1024 Zeichen) |
| `cat` | `Übung` | Kategorie-Name (leer = keine) |
| `status` | `AKTIV` · `ABGESAGT` · `VERSCHOBEN` | Status |
| `movedTo` / `movedToText` | `<eventId>` / `2026-11-13T19:30` | beim verschobenen Termin: Folgetermin und Ziel |
| `movedFrom` | `<eventId>` | beim Folgetermin: Ursprung |
| `changed` | `05.11.2026 18:12 · Lars` | letzte Änderung über die App |
| `sync` | ISO-Zeit | wann das Script zuletzt geschrieben hat (spätere Änderung kam direkt aus Google) |
| `rem` | `{"useDefault":true}` | gemerkte Erinnerungen, solange der Termin abgesagt/verschoben ist |
| `units` | `g1,z1` · `alle` | ausdrücklich gewählte Einheiten (fehlt = aus dem Titel erkennen) |

Titel und Beschreibung werden **immer aus den Zusatzfeldern neu gebaut**.

**Termine ohne Zusatzfelder** (direkt in Google angelegt) zeigt die App trotzdem: Status aus dem Titel-Präfix, Betreff ohne Präfix, Kategorie aus der Zeile `Kategorie: …` oder einer eindeutigen Farbe, Beschreibung ohne Kategorie-Zeile, Status-Hinweis und alte Markierung „#Dienstplan 2026“. Beim ersten Speichern aus der App bekommen sie die Zusatzfelder.

**Serien:** ein Eintrag pro Serie; Status-Aktionen und Änderungen gelten für die ganze Serie. Einzelne, direkt in Google geänderte Termine einer Serie zeigt die App nicht gesondert.

**Entwürfe** liegen in einem zweiten, **privaten Google Kalender** „Dienstplan – Entwürfe (nicht freigegeben)“, den nur der Besitzer sieht. Das Script legt ihn beim ersten Entwurf selbst an und merkt sich die ID in der Script-Eigenschaft `ENTWURF_KALENDER` (wurde er von Hand gelöscht, wird er beim nächsten Entwurf neu angelegt). Die App liest beide Kalender; Termine aus dem Entwurfs-Kalender haben `draft: true`. **Freigeben** verschiebt den Termin mit `Events.move` (gleiche ID, `sendUpdates: none`) in den Dienstplan-Kalender. Alle Aktionen (bearbeiten, absagen, verschieben, löschen, wiederherstellen, Kategorie nachziehen) wirken in dem Kalender, in dem der Termin liegt; der Folgetermin beim Verschieben entsteht im selben Kalender.

### 6.3 Sheet (nur Backup)
Siehe Kapitel 17: `DataSheet` (nachts alle Termine), `Categories` (Kategorien), `Gelöscht` (jeder gelöschte Termin sofort). Änderungen im Sheet haben **keine Wirkung** auf Kalender oder App.

---

## 7. Status-Logik

| Status | Bedeutung | Im Kalender | In der App |
|---|---|---|---|
| **AKTIV** | normaler Termin | Kategoriefarbe | rote/gelbe Datumskachel, Badge „● Aktiv“ im Detail |
| **ABGESAGT** | fällt aus, bleibt sichtbar | „❌ ABGESAGT: …“, Graphit (8), Hinweis in der Beschreibung | graue Kachel, Titel durchgestrichen, Badge „Abgesagt“ |
| **VERSCHOBEN** | verlegt | „↪️ VERSCHOBEN auf 19.11. 19:00: …“, Mandarine (6) | orange Kachel, Badge „Verschoben auf Di 17.11.“ |
| **LÖSCHEN** | Aktion (nur Admin) | wird zuerst im Blatt „Gelöscht“ gesichert, dann aus dem Kalender entfernt | verschwindet aus der Liste |

```
            Absagen (auch Wischen ←)          Löschen (Admin)
  AKTIV ─────────────────────► ABGESAGT ───────────────────► gelöscht (Blatt „Gelöscht“)
    │  ▲                          │                             ▲
    │  └── Wieder aktivieren / Rückgängig                       │
    │  Verschieben (+ neues Datum, auch Wischen →)              │
    └────────────────────► VERSCHOBEN ──────────────────────────┘
                              └─► legt automatisch einen NEUEN Termin (AKTIV) an
```

- Der neue Termin bekommt in der Beschreibung „(verschoben vom 12.11.2026)“; ohne neue Uhrzeit übernimmt er Uhrzeit und Dauer. Beide Termine sind über `movedTo`/`movedFrom` verknüpft.
- **Erinnerungen:** Abgesagte Termine und der alte, als verschoben markierte Termin haben keine Erinnerungen mehr (der neue Termin hat die normalen). Die bisherigen Erinnerungen merkt sich das Zusatzfeld `rem`; „Wieder aktivieren“ stellt sie wieder her. Google speichert Erinnerungen je Person – das wirkt für das Konto, unter dem das Script läuft. Wer den Kalender abonniert hat, behält seine eigenen Standard-Erinnerungen für diesen Kalender.
- Wieder aktivieren eines verschobenen Termins: Der neue Termin bleibt bestehen (Hinweis per Bestätigung).
- Serientermine: Änderungen gelten für die ganze Serie.
- Absagen ist der Normalfall, Löschen die Ausnahme.

---

## 8. Kategorien – App und Kalender

### 8.1 Speicherort und Bestand
Script-Eigenschaft **`KATEGORIEN_V3`**: `[{ "name": "Übung", "colorId": 11 }, …]`. Gepflegt wird nur in der App (Verwaltung → Kategorien). Das Blatt `Categories` ist eine Kopie im nächtlichen Backup.

**Festgelegte Kategorien (bewusst nur drei):**

| Kategorie | Farbe | Beispiele |
|---|---|---|
| Übung | Tomate (11) | 1. Gruppe, Übungsdienst, Atemschutz, Maschinist |
| Besprechung | Pfau (7) | Ortskommando, Stadtkommando, Gruppenführer-Dienstbesprechung |
| Tradition | Banane (5) | Himmelfahrt, Gildefest, Jahreshauptversammlung, Volkstrauertag |

Termine ohne passende Kategorie bleiben ohne; nachtragen geht schnell in der Tabelle („Kategorie setzen…“ für mehrere Termine).

### 8.2 Farben
Erlaubt sind die Google-Kalender-Farben; **Mandarine (6) und Graphit (8) sind reserviert** für „Verschoben“ und „Abgesagt“.

| ColorId | Name | Hex (Hell) | Punkt im Dunkelmodus |
|---|---|---|---|
| 1 | Lavendel | `#7986cb` | `#7986cb` |
| 2 | Salbei | `#33b679` | `#33b679` |
| 3 | Weintraube | `#8e24aa` | `#8e24aa` |
| 4 | Flamingo | `#e67c73` | `#e67c73` |
| 5 | Banane | `#f6bf26` | `#f6bf26` |
| 6 | Mandarine | `#f4511e` | – reserviert – |
| 7 | Pfau | `#039be5` | `#039be5` |
| 8 | Graphit | `#616161` | – reserviert – |
| 9 | Heidelbeere | `#3f51b5` | `#7986cb` |
| 10 | Basilikum | `#0b8043` | `#33b679` |
| 11 | Tomate | `#d50000` | `#ff5a4f` |

In der Farbauswahl stehen immer die echten Google-Farben; nur die Punkte in Liste und Woche werden im Dunkelmodus aufgehellt.

### 8.3 Kategorie im Kalender
1. **Terminfarbe** = ColorId (nur in Google Kalender sichtbar; Apple Kalender/iCal-Abos zeigen keine Farben).
2. **Letzte Zeile der Beschreibung:** erst Status-Hinweis und Beschreibung (Thema, Verantwortlich …), Leerzeile, zum Schluss `Kategorie: Übung`. Sie entsteht beim Schreiben in den Kalender; maßgeblich ist das Zusatzfeld `cat`. Beim Lesen wird die Zeile oben (alter Aufbau) und unten erkannt. Umstellung bestehender Termine: einmalig im Hintergrund nach dem ersten Laden (`BESCHREIBUNG_AUFBAU` = `2`, `v3RefreshCalendar_`); Termine, deren Beschreibung direkt im Google Kalender bearbeitet wurde, bleiben unangetastet.
3. Der Titel bleibt ohne Kategorie.

### 8.4 Ändern, Umbenennen, Löschen
- **Neu:** Name Pflicht, eindeutig (Groß/Klein egal), max. 40 Zeichen; Farbe Pflicht.
- **Farbe ändern / Umbenennen:** Die Kategorienliste ändert sich sofort; die App zeigt den neuen Namen gleich (Umbenennungen liegen bis zum Nachziehen in `KATEGORIEN_V3_UMBENENNUNGEN`). Die betroffenen Kalendertermine schreibt ein **einmaliger Trigger nach ca. 1 Minute** neu (`runScheduledRefresh`); läuft er länger als 5 Minuten, plant er sich für den Rest neu ein. Meldung: „Gespeichert. Der Kalender wird in den nächsten Minuten aktualisiert.“
- **Löschen:** nur wenn kein Termin sie nutzt, sonst „Wird von 12 Terminen genutzt – erst die Termine umstellen.“

---

## 9. Screens & Abläufe

Unter-Screens sind **Bottom Sheets** über der Liste; die Verwaltung (Kategorien, Zugangscodes) sind eigene **Seiten** mit Zurück-Knopf. Sheets und Seiten legen einen Eintrag im Browser-Verlauf an und schließen mit der Zurück-Taste (siehe Kapitel 10).

### 9.1 Anmeldung (`Anmeldung`)
Rote Vollfläche, unabhängig vom Theme. Logo (Kalender mit Haken), Titel als Logo-Schriftzug (Kapitel 12.1: Kicker „DIENSTPLAN“ 18 px, `#ffe1e1`, Sperrung .32em; darunter „AchtzehnZwo“ 40 px, weiß, Abstand 2 px), darunter „Alle Termine der Feuerwehr Wildeshausen auf einen Blick.“, Feld „Zugangscode“ (Monospace, Großbuchstaben, Bindestriche egal), [Anmelden]. Fehlermeldung unter dem Knopf. Alternativ Anmelde-Link `#code=…`.

### 9.2 Terminliste (`Main`)
- **Kopfzeile:** Logo, Titel als Logo-Schriftzug (Kicker „DIENSTPLAN“ 11 px, `--muted`, Sperrung .28em; „AchtzehnZwo“ 22 px in `--accent-text` – hell Feuerwehrrot, dunkel Signalgelb; bis 360 px Breite 19 px), darunter Sync-Stand (12 px) („✓ Im Kalender · Stand 08:31“ bzw. „Wird gespeichert…“ / „Offline · Stand …“), Knöpfe ↻ (neu laden, zeigt auch Ziehen-zum-Aktualisieren) und ⋯ (Weitere Aktionen).
- Umschalter **Liste | Woche | Tabelle** (gemerkt in `dienstplan.view`; Tabelle nur Schreiben/Admin ab 768 px, Kapitel 9.11) und Knopf **Heute**.
- Suchfeld (Titel, Ort, Beschreibung, Kategorie; durchsucht auch vergangene Termine).
- Gelber Offline-Streifen bei veraltetem Stand.
- Liste: Textknopf **„Vergangene Termine“** (klappt vergangene Monate oberhalb auf), einmaliger Wisch-Hinweis (Schreiben/Admin), Gruppen **HEUTE** (Akzent-Etikett + Datum), **DIESE WOCHE**, **SPÄTER IM <MONAT>**, danach Monate.
- Karte von heute: Akzentrahmen, volle Akzent-Datumskachel.
- Badges: Kategorie mit Farbpunkt, Serie, „Verschoben auf …“, „vom … verschoben“ (Folgetermin).
- FAB „+ Termin“ (Schreiben/Admin).

### 9.3 Wochenansicht (`Woche`)
- Wochennavigation ‹ › mit „9.–15. November“ und „KW 46 · nächste Woche“ (diese/letzte Woche, in/vor n Wochen).
- Tagesstreifen Mo–So mit bis zu 3 Punkten (Kategorie- bzw. Statusfarbe); gewählter Tag mit Akzent gefüllt, heute in Akzentfarbe.
- Darunter alle 7 Tage: „Kein Termin“ oder kompakte Karten („Zeit · Ort“ bzw. „· Verschoben auf …“ / „· Abgesagt“). Tippen öffnet Details.
- Startet mit der Woche von heute; „Heute“ springt zurück; Tag antippen springt zum Tag.
- „+ Termin“ übernimmt den gewählten Tag als Datum.
- Waagerechtes Wischen wechselt die Woche (Kapitel 10).

### 9.3a Monatsansicht (`Monat`)
- Dritter Eintrag im Umschalter **Liste | Woche | Monat | Tabelle** (gemerkt wie die anderen Ansichten).
- Kopf ‹ „Dezember 2026“ · „dieser Monat“ ›; darunter das Raster Mo–So (4–6 Wochen, Tage der Nachbarmonate blass). Handy: Tageszahl mit bis zu 3 Punkten (Farbe wie in der Woche). Ab 768 px: Kästchen mit bis zu 3 Kurztiteln (Farbstreifen links, abgesagt/verschoben durchgestrichen, Entwurf gestrichelt) und „+n weitere“.
- Tag antippen wählt ihn (Handy: rot gefüllt, Laptop: Rahmen); darunter „Donnerstag, 17. Dezember 2026“ mit den Terminen des Tags als Karten wie in der Woche (Antippen → Details) oder „Kein Termin“.
- Waagerecht wischen oder ‹ › wechselt den Monat (Auswahl: heute bzw. der 1.), „Heute“ springt zurück. „+ Termin“ übernimmt den gewählten Tag. Filter „Meine Einheiten“ wie in Liste und Woche; keine Suche.

### 9.4 Details (`Details`, `DetailsLesen`)
- Oben Status-Badge („● Aktiv“, „Abgesagt“ …), Kategorie, Serie; Titel 22 px; Schließen-Knopf.
- Fakten: Datum („Heute · Freitag, 6. November 2026“), Uhrzeit, Ort, Personenkreis („Für 1. Gruppe, Zug 1“; ohne Eintrag „Für alle“, sobald Einheiten eingerichtet sind), Beschreibung; Hinweis-Kästen (Serie, abgesagt, verschoben auf …).
- **Schreiben/Admin, AKTIV:** Kacheln **Absagen** | **Verschieben** | **Kopieren** (72 px), **Bearbeiten** (primär), unten „Letzte Änderung …“ und [Löschen] (nur Admin).
- **ABGESAGT/VERSCHOBEN:** [Wieder aktivieren] (primär), [Bearbeiten] · [Kopieren].
- **Kopieren:** öffnet das Formular „Termin kopieren“ mit allen Angaben (Titel, Zeit, Dauer, Ort, Kategorie, Für, Beschreibung) und dem Hinweis „Kopie von … – bitte das neue Datum wählen“; ohne Vorlagen. Angelegt wird ein neuer Einzeltermin – Wiederholung, Status, Entwurf und Verschiebungs-Verknüpfung werden nicht übernommen. Abbrechen führt zurück zu den Details.
- **Lesen:** Hinweis „Du kannst Termine ansehen. Änderungen macht, wer den Dienstplan pflegt.“, [Schließen], „Letzte Änderung …“.

### 9.5 Verschieben (`Verschieben`)
Schnellwahl **+1 Woche** (vorgewählt, mit Zieldatum) · **+2 Wochen** · **Anderer Tag**; Felder neues Datum und Uhrzeit; **Vorschau** „Alter Termin bleibt sichtbar – als ‚Verschoben auf 13.11.‘“ / „Neuer Termin wird angelegt – 19:30–21:30 Uhr · Ort“; Hauptknopf „Auf Fr 13.11. verschieben“. Hinweis, falls schon ein Folgetermin existiert.

### 9.6 Neuer Termin / Bearbeiten (`Formular`)
- **Vorlagen** (nur bei „Neuer Termin“) als Chips, fest in `config.js` → `TEMPLATES`:

  | Vorlage | Titel-Anfang | Zeit | Ort | Kategorie |
  |---|---|---|---|---|
  | Übungsdienst | „Übungsdienst: “ | 19:30–21:30 | Feuerwehrhaus | Übung |
  | Gruppendienst | „Gruppendienst: “ | 09:00–12:00 | Feuerwehrhaus | Ausbildung* |
  | Besprechung | „Besprechung: “ | 19:00 | Schulungsraum | Besprechung |
  | Leer | – | 19:00–21:00 | – | – |

  \* Gibt es die Kategorie nicht (mehr), bleibt sie leer.
- Titel, Schalter „Ganztägig“, Datum/Bis, Beginn/Ende, **Wiederholung**, Ort, **Kategorie als Farb-Chips** (aus `categoryList`, plus „Keine“), **Für** (Einheiten, Kapitel 9.14), Beschreibung.
- **Für:** Chip „Alle“ und die Einträge aus Kapitel 9.14, nach Obergruppen (mehrere möglich). Zuerst automatisch aus dem Titel erkannt und beim Tippen nachgeführt („Aus dem Titel erkannt.“); wer einen Chip antippt, legt die Auswahl fest („Selbst gewählt. Wieder aus dem Titel erkennen“). Gespeichert wird nur eine selbst gewählte Auswahl (`units`, „Alle“ = `alle`).
- **Wiederholung** (Baukasten, ergibt eine RRULE): Keine · Täglich · Wöchentlich (Wochentage Mo–So wählbar, mehrere) · Monatlich („am 1./2./3./4./letzten <Wochentag>“, auch mehrere wie „2. + 4. Dienstag“, oder „am Tag X“) · Jährlich – jeweils „alle n …“. Ende: ohne · endet am Datum · endet nach n Terminen. Darunter eine Vorschau in Klartext („Jeden Monat am 1. Samstag“). Passt das Startdatum nicht zur Regel, wird es auf den ersten passenden Tag gelegt („Erster Termin: Sa 05.12.2026 (Datum wird angepasst)“). Regeln, die im Google Kalender anders eingestellt wurden, bleiben als „Eigene Regel (aus Google Kalender)“ unverändert, solange nichts anderes gewählt wird.
- [Abbrechen] und [Anlegen]/[Speichern] fest am unteren Rand.

### 9.7 Weitere Aktionen (`Aktionen`)
Bereich **Anzeige** (oben): **Meine Einheiten** › mit der aktuellen Auswahl (Kapitel 9.14).

Avatar mit Initiale, „Angemeldet als **Lars**“ (+ „ADMIN“); **Darstellung** Hell · Dunkel · Systemeinstellung („Gilt nur auf diesem Gerät.“); **Verwaltung** (Admin): Kategorien (Anzahl) ›, Einheiten (Anzahl) ›, Zugangscodes (Anzahl) ›; [Abmelden] mit Bestätigung.

### 9.8 Kategorien (`Kategorien`, `KategorieBearbeiten`)
Seite: Liste mit Farbkreis, Name, „Tomate · 38 Termine“ bzw. „nicht genutzt“; gestrichelter Knopf [Kategorie hinzufügen]; Info-Kasten (Farbe + Beschreibungszeile).
Sheet: Name; Farbraster (6 Spalten, Auswahl mit Ring + Haken; Mandarine/Graphit gestrichelt und gesperrt); Hinweis zu betroffenen Terminen; [Abbrechen] [Speichern]; [Löschen] deaktiviert, solange genutzt.

### 9.9 Zugänge (`Zugangscodes`, `CodeNeu`)
- **Mannschaft:** Badge „Lesen“, Hinweis `K7QM-····-····-····-H2XP`, „Gemeinsamer Code · zuletzt genutzt …“, Hinweis zum Link, [Neu erzeugen] (mit Bestätigung) und [Bearbeiten] (Name, Löschen). Ohne Mannschafts-Code: [Mannschafts-Code erzeugen].
- **Personen:** Punkt für den Stand (grün = Kennwort, gelb = Einrichtung offen, Ring = nur Code, grau = noch nichts), Name (durchgestrichen, wenn gesperrt), Anmeldename bzw. Stand · „zuletzt …“ / „du“, Rollen-Badge.
- Antippen: Anmeldename/Stand, zuletzt angemeldet, ggf. „alter Code … gilt noch“; Name, Rolle, Buchungsrecht, [Speichern], [Einrichtungs-Link erzeugen] bzw. [Kennwort zurücksetzen (Link)], [Auf allen Geräten abmelden] (nur mit Kennwort), [Sperren]/[Entsperren], [Löschen]. Bei sich selbst nur Name/Rolle (Kennwort über Mehr).
- **Umstellung auf Kennwort:** „n von m haben ein Kennwort“, ggf. Stichtag mit Resttagen, [Stichtag festlegen/ändern] (Datum, Vorgabe in 30 Tagen, [Stichtag entfernen]), [Sofort abschalten] (Bestätigung nennt, wie viele noch kein Kennwort haben); abgeschaltet: [Persönliche Codes wieder erlauben] (entfernt auch den Stichtag).
- [Person hinzufügen] (gestrichelt unter der Liste): „Für wen?“, Rolle, Buchungsrecht, [Anlegen] → Einrichtungs-Link als QR-Code, [Link teilen], [Fertig].

### 9.10 Bestätigungen
Einheitliches Sheet: Titel, ein erklärender Satz, [Aktion] (primär), [Zurück]. Für: Absagen (aus Details), Löschen (einzeln und mehrere aus der Tabelle), Wieder aktivieren mit Folgetermin, Abmelden, Kategorie löschen, Person sperren/löschen/überall abmelden, persönliche Codes abschalten, Mannschafts-Code neu erzeugen/löschen.

### 9.11 Tabellenansicht (`Tabelle`, Schreiben/Admin, ab 768 px)
- Vierter Eintrag im Umschalter; auf schmalen Geräten und für Lesen ausgeblendet (wird das Fenster schmaler, springt die App zur Liste). Inhalt bis 1240 px breit; die Tabelle scrollt in sich, die Kopfzeile bleibt stehen.
- Spalten: ☐ · Datum · Beginn · Ende · Titel · Serie · Ort · Kategorie · Status · Letzte Änderung.
- Die Tabelle behält beim Neuzeichnen (Bearbeiten, Speichern, Laden) ihre Scrollposition.
- **Direkt bearbeiten:** Klick in Titel, Ort, Datum, Beginn, Ende oder Kategorie macht die Zelle zum Eingabefeld (Kategorie als Auswahl). Enter oder Verlassen speichert über `saveEvent`, Esc bricht ab. Während des Speicherns Kreisel in der Zeile; bei Fehler alter Wert mit rotem Rahmen und Toast. Beginn ändern verschiebt das Ende mit (Dauer bleibt), Datum ändern behält die Länge mehrtägiger Termine. Speichern läuft nacheinander.
- Datum/Zeit einer Serie, Zeiten ganztägiger Termine und die Spalte **Serie** öffnen das normale Formular (Serie: direkt bei „Wiederholung“). Status und „Letzte Änderung“ öffnen die Details.
- **Mehrfachauswahl:** Kästchen, Shift+Klick (Bereich), „Alle“ im Kopf. Aktionsleiste unten (statt „+ Termin“): „Absagen (n)“, „Wieder aktivieren (n)“ (`setStatusBulk`), „Kategorie setzen…“ (`saveEvents`, in Paketen zu 50), „Löschen (n)“ (nur Admin, mit Bestätigung, nacheinander über `setStatus`), „Auswahl aufheben“.
- **Sortieren** per Spaltenkopf (zweiter Klick dreht um, `aria-sort`); **Filter** Zeitraum („Ab heute“ – laufende Serien immer dabei – / „Alle“), Kategorie (inkl. „Ohne“), Status; Suche wie in der Liste.
- **Tastatur:** Pfeile wechseln die Zelle (Roving-Tabindex, `role="grid"`), Pos1/Ende, Strg+Pos1/Ende, Bild auf/ab, Enter oder F2 bearbeitet, Leertaste wählt die Zeile, Esc hebt die Auswahl auf.
- **Exportieren** (nur Admin): Menü „Daten“ über der Tabelle → „Exportieren“ exportiert genau die sichtbaren Termine (Filter, Suche, Sortierung); bei Mehrfachauswahl „Exportieren (n)“ in der Aktionsleiste nur die ausgewählten. Sheet mit Umfang („12 Termine · wie in der Tabelle (ab heute, Kategorie Übung)“) und Wahl **Excel (.xlsx)** oder **CSV**. Spalten wie beim Import: Titel, Datum, Beginn, Ende, Enddatum, Ganztägig, Ort, Kategorie, Beschreibung, Wiederholung (RRULE ohne „RRULE:“) und Status (nur zur Info, wird beim Import nicht gelesen). Excel mit echten Datums- (`dd.mm.yyyy`) und Uhrzeitzellen (`hh:mm`), Autofilter und Spaltenbreiten; CSV mit Semikolon, UTF-8 mit BOM. Dateiname `dienstplan-export-JJJJ-MM-TT`. Damit lässt sich z. B. das Vorjahr als Vorlage nehmen: exportieren, Daten in Excel ändern, wieder importieren.
- Heute-Zeile in Akzent-Hintergrund, vergangene Termine gedämpft, Abgesagt durchgestrichen. Hell/Dunkel über die Tokens aus Kapitel 12.


### 9.12 Termine importieren (`Import`, Admin)
Tabelle → Menü „Daten“ → **Termine importieren** (ohne Tabelle, schmaler als 768 px: Mehr → Verwaltung) öffnet eine Seite mit vier Schritten (Anzeige 1 Datei · 2 Spalten · 3 Vorschau · 4 Import):
1. **Datei** wählen oder hineinziehen: `.xlsx`, `.xls`, `.csv`, `.ics`. Gelesen wird nur im Browser. Excel mit mehreren Blättern: Blatt wählen. Darunter **Vorlage für eine neue Liste**: „Vorlage Excel“ / „Vorlage CSV“ (Kopfzeile wie beim Export plus zwei Beispielzeilen, Datei `dienstplan-vorlage`).
2. **Spalten zuordnen:** Titel und Datum Pflicht; Beginn, Enddatum, Ende, Ganztägig, Ort, Beschreibung, Kategorie, Wiederholung optional. Übliche Namen (Subject/Betreff/Titel, Start Date/Datum, Beginn/Uhrzeit, Ort/Location …) werden automatisch zugeordnet, die Zuordnung wird gemerkt (`dienstplan.importMap`). Unter jeder Auswahl steht als Beispiel der Wert aus der ersten Zeile. Das bisherige Excel-Format und ICS-Dateien überspringen diesen Schritt.
3. **Vorschau** als Tabelle: ✓ neu · ⚠ möglicherweise doppelt (gleiches Datum, gleicher Beginn bzw. beide ganztägig, ähnlicher Titel – gegen den Kalender und frühere Zeilen der Datei; standardmäßig abgewählt) · ✗ Fehler mit Grund (nicht wählbar). Knöpfe „Nur neue“, „Alle wählbaren“, „Keine“. Unbekannte Kategorien: je Kategorie „neu anlegen“ (Farbe wählbar, Vorschlag: noch freie Farbe) oder „ohne Kategorie“.
4. **Import:** neue Kategorien anlegen, dann Termine in Paketen zu 50 über `saveEvents`, mit Fortschrittsbalken; Zusammenfassung „32 angelegt, 3 übersprungen, 1 Fehler“ mit Fehlerliste; [Weitere Datei] · [Fertig].

Datumsformate `TT.MM.JJJJ` (auch `T.M.JJ`), `JJJJ-MM-TT`, Excel-Seriennummern, Datum mit Uhrzeit in einer Zelle; Zeiten `HH:MM`, `HH.MM`, „19 Uhr“, Excel-Bruchteile. Ohne Uhrzeit = ganztägig, ohne Ende = +60 Minuten. Excel liest SheetJS (`vendor/xlsx.full.min.js`, erst bei Bedarf geladen), CSV und ICS eigener Code. Beispieldatei: `docs/beispiele/import-beispiel.csv`.


### 9.13 Entwürfe
- **Kennzeichen:** Badge „✎ Entwurf“ (violett) an Karte, Wochenkarte, Details und Tabelle; Karten 2 px gestrichelt, Datumskachel in Entwurfsfarbe; in der Tabelle violetter Balken links und gestrichelte Trennlinie. Tokens `--draft` / `--draft-bg` / `--draft-line` (hell `#5b3cc4` / `#efeafd` / `#7c5ce0`, dunkel `#c5b8ff` / `#2a2456` / `#9d8cf0`).
- **Liste:** oben ein Hinweis „12 Entwürfe noch nicht freigegeben“ (Schreiben/Admin), für Admins mit [Freigeben…] → Sheet mit allen Entwürfen (alle vorausgewählt, abwählbar) → „n Termine freigeben“.
- **Details:** Hinweis „Entwurf – die Mannschaft sieht den Termin erst nach ‚Freigeben‘ …“; Admin: [Freigeben – für alle sichtbar] mit Bestätigung.
- **Formular:** bei neuen Terminen (Admin) Schalter „Als Entwurf anlegen“.
- **Tabelle:** Status-Filter „Entwürfe“, Aktionsleiste „Freigeben (n)“ (Admin).
- **Import:** Schalter „Als Entwurf importieren“ (Standard: an).
- **Backup / Gelöscht / Export:** Status mit Zusatz „(ENTWURF)“ bzw. „(Entwurf)“; Wiederherstellen legt solche Zeilen wieder als Entwurf an.

### 9.14 Meine Einheiten (Obergruppen, vom Admin gepflegt)
Jeder stellt auf seinem Gerät ein, welche Termine ihn interessieren – z. B. nur die 1. Gruppe, Zug 1 und alles, was für die ganze Wehr ist. **Was** es zur Auswahl gibt, legt der Admin fest. Im Code steht nichts, was auf eine bestimmte Wehr zugeschnitten ist: Die App **findet im Kalender**, was nach Einheiten aussieht, und schlägt es vor (modular – jede Wehr bekommt ihre eigenen Gruppen).

- **Aufbau:** **Obergruppen** mit **Einträgen**; jeder Eintrag hat einen Namen, **Suchbegriffe**, den Schalter „Nur am Titelanfang erkennen“ und optional **Kategorien** (alle Termine dieser Kategorie gehören dazu). Script-Eigenschaft **`EINHEITEN_V1`**:
  `[{ "id": "einheiten", "name": "Einheiten", "items": [{ "id": "g1", "name": "1. Gruppe", "keys": ["1. Gruppe", "Gruppe 1", "Gruppe I"] }, …] }, { "id": "fuehrung", "name": "Führung", "items": [{ "id": "ok", "name": "Ortskommando", "keys": ["Ortskommando"] }] }]`
  Fehlt die Eigenschaft, ist noch nichts eingerichtet (kein Filter). `getData` liefert die Liste als `unitGroups`, für Admins zusätzlich `unitIgnored` (ignorierte Vorschläge, Script-Eigenschaft `EINHEITEN_V1_IGNORIERT`). Das nächtliche Backup schreibt die Liste ins Blatt **„Einheiten“** (eine Zeile je Eintrag). Grenzen: 12 Obergruppen, 60 Einträge, 20 Suchbegriffe je Eintrag, Namen bis 40 Zeichen. IDs bleiben beim Umbenennen gleich; neue Einträge bekommen eine zufällige ID (`u…`).
- **Vorschläge aus dem Kalender** (`unitSuggestions` in `app.js`, läuft über die geladenen Termine): gesucht wird nach Mustern, nicht nach festen Namen.

  | Muster | Beispiel | Vorschlag (Obergruppe) |
  |---|---|---|
  | nummerierte Einheit – ein Wort mit mindestens zwei Nummern, je Nummer mindestens zwei Termine | „1. Gruppe“, „Gruppe II“, „1. & 2. Gruppe“, „Zug 1“ | je Nummer ein Eintrag mit „1. Gruppe“, „Gruppe 1“, „Gruppe I“ (Einheiten) |
  | gleicher Titelanfang vor „:“, mindestens zweimal | „Ortskommando: …“, „TM2: …“ | Eintrag mit dem Titelanfang |
  | Wort auf -gruppe, -abteilung, -kommando | „Hygienegruppe“, „ELW Gruppe“, „Alters- und Ehrenabteilung“, „Stadtkommando“ | Eintrag (…gruppe → Einheiten, …abteilung → Abteilungen, …kommando → Führung, sonst Weitere) |
  | sonstiger Titel, der mehrmals vorkommt | „MGA“, „EM 7 LKO“, „Probealarm“ | Eintrag mit dem Titel – unter „Weitere“ |

  Nicht berücksichtigt werden Titel mit „alle:“, „nach Einteilung:“, „nach Anmeldung:“, „Info:“, „Hinweis:“, „Blocker:“ und Status-Vorsätze. Steht das Wort auch in Klammern („Himmelfahrt (Aktive + Altersabteilung)“), wird „Nur am Titelanfang“ vorgeschlagen. Gleiche Suchbegriffe aus zwei Mustern werden zusammengelegt; was ein Eintrag oder ein stärkerer Vorschlag schon abdeckt („TM2“ deckt „TM2-Gruppe“), wird nicht noch einmal vorgeschlagen.
- **Erkennung am Titel** (`unitsFromTitle` in `app.js`, `unitsFromTitle_` in `Einheiten.gs`, gleiche Regeln): Titel und Suchbegriff werden vereinheitlicht – Groß-/Kleinschreibung egal, Bindestriche und Satzzeichen wie Leerzeichen, Ziffern von Buchstaben getrennt („TM2-Gruppe“ = „tm 2 gruppe“, „Ü50“ = „ü 50“), Aufzählungen aufgelöst („1. & 2. Gruppe“ = „1. Gruppe“ und „2. Gruppe“; auch „und“, „+“, „,“, „/“). Ein Suchbegriff trifft nur **ganze Wörter** („Gruppe I“ trifft nicht „Gruppe II“, „Zug 1“ nicht „Zug 10“); mit **\*** am Ende genügt der Wortanfang („Gruppenführer\*“ → „Gruppenführerdienstbesprechung“). „Nur am Titelanfang“ verhindert Treffer wie „Himmelfahrt (Aktive + Altersabteilung)“ oder „Blocker: JF-Jubiläum“ – die gelten für alle.
  Ein Termin kann mehrere Einträge haben. Titel, die mit **„alle:“** beginnen, gelten immer für alle. Ohne Treffer gilt ein Termin **für alle** (z. B. Probealarm, Sonderdienst, Erste Hilfe, „nach Einteilung: Tannenbaumaktion“).
- **Im Formular gewählt** (Feld `units`: Eintrags-IDs oder `alle`) geht vor der Erkennung. Wird ein Eintrag gelöscht, zählt er bei solchen Terminen nicht mehr; bleibt keiner übrig, gilt der Termin für alle.
- **Kategorie oder Einheit?** Die Kategorie sagt, **was** ein Termin ist (genau eine, gibt die Farbe im Kalender und in Abos). Die Einheit sagt, **für wen** er ist (beliebig viele, steuert Filter und Mitteilungen). Beides ist unabhängig: „Gruppendienst 1. Gruppe“ ist Kategorie Übung / Dienst und Für 1. Gruppe, „Ortskommando“ Kategorie Besprechung und Für Ortskommando. Obergruppen ordnen nur die Auswahl (z. B. Züge, Gruppen, Führung, Lehrgänge) und haben keine Farbe; die Einträge darunter sind **Personenkreise**. Termine, die alle betreffen (Volkstrauertag, Jahreshauptversammlung, Gesamtübung, Sonderdienst), bekommen **keinen** Eintrag – sonst sähe sie nur, wer diesen Eintrag gewählt hat. Einheiten werden nur am Titel erkannt, nie an der Kategorie.
- **Beim Import** (Kapitel 9.12, Schritt 3 Vorschau): Kasten **„Einheiten in dieser Datei“** mit denselben Vorschlagskarten – gesucht wird in den Zeilen der Datei zusammen mit den vorhandenen Terminen, gezeigt wird nur, was mindestens eine Zeile der Datei betrifft; einzeln übernehmen, ignorieren oder alle übernehmen, ohne die Vorschau zu verlassen. Sobald Einheiten eingerichtet sind, zeigt die Vorschau-Tabelle die Spalte **„Für“** (erkannte Einträge, sonst „alle“). Nach dem Import weist ein Hinweis auf noch offene Vorschläge hin („Einheiten ansehen“).
- **Verwaltung → Einheiten** (Admin, eigene Seite): oben **„Im Kalender gefunden“** – je Vorschlag eine Karte (Name, Anzahl Termine, Suchbegriffe, Beispieltitel) mit [Ignorieren] und [Übernehmen] (öffnet den Eintrag vorausgefüllt, Obergruppe vorgeschlagen oder „Neue Obergruppe …“ mit Namen); [Alle n übernehmen] für die Hauptvorschläge (mit Bestätigung, fehlende Obergruppen werden angelegt); aufklappbar „Weitere wiederkehrende Titel“. Darunter je Obergruppe die Einträge mit Suchbegriffen und Anzahl passender Termine, [Eintrag in „…“], [Obergruppe bearbeiten] (Name, Nach oben/unten, Löschen mit Bestätigung), [Obergruppe hinzufügen], **Termine ohne Einheit** (Anzahl; Sheet mit Titeln und Anzahl, ein Titel lässt sich direkt als Eintrag anlegen oder mit ✕ **ausblenden**, wenn er zu keiner Einheit passt – er fehlt dann hier und in den Vorschlägen; gespeichert als `titel:<titel klein>` in `unitIgnored`; „Ausgeblendete Titel wieder zeigen (n)“), „Ignorierte Vorschläge wieder zeigen (n)“. Eintrag bearbeiten: Name, Obergruppe (verschieben), Suchbegriffe (einer pro Zeile), Schalter „Nur am Titelanfang erkennen“, **Vorschau** „n Termine gehören dazu, z. B. …“ (live beim Tippen), [Löschen] mit Bestätigung. Gespeichert wird die ganze Liste mit `saveUnits` (beim Ignorieren zusätzlich `ignored`); gilt sofort für alle Geräte.
- **Auswahl:** Nur was ausgewählt ist, zählt. Wer „1. Gruppe“ und „Zug 1“ gewählt hat, sieht die Termine der 1. Gruppe und die nur für Zug 1 – nicht die der 2. Gruppe.
- **Einstellen:** Mehr → Anzeige → Meine Einheiten (Sheet mit Chips je Obergruppe, mehrere wählbar, wirkt sofort; je Obergruppe „Alle“/„Keine“ für die ganze Obergruppe; [Alle Termine zeigen]; [Fertig]). Gespeichert in `localStorage` `dienstplan.units` – nur dieses Gerät. Ohne Auswahl: alle Termine (Standard).
- **Wirkung:** Liste, Woche, Suche und die Zähler „neu/geändert“ zeigen nur Termine der gewählten Einheiten und Termine für alle. Über der Liste steht dann die Pille „Nur **1. Gruppe** + Termine für alle · Ändern“ (öffnet das Sheet). **Nicht** gefiltert: Tabellenansicht (Pflege-Werkzeug), Entwürfe-Hinweis, PDF, Fahrzeuge.
- **Mitteilungen:** Die Auswahl wird mit dem Push-Abo gespeichert (`prefs.units`) und beim Ändern bzw. beim Öffnen von „Mehr“ nachgezogen. Änderungen am Dienstplan und Erinnerungen kommen nur für die gewählten Einheiten und Termine für alle.
- **Details:** Zeile „Für 1. Gruppe“ (Personen-Symbol), wenn der Termin Einheiten hat.

### 9.15 Anleitung (`Hilfe`, alle Rollen)
- **Aufruf:** Mehr → Hilfe → **Anleitung** (eigene Seite mit Zurück-Knopf, Untertitel „Was die App kann – Schritt für Schritt“). `openHelp(thema)` öffnet die Seite mit einem aufgeklappten Thema.
- **Inhalt** in `help.js` (`helpTopics`), gegliedert in: Erste Schritte · Dienstplan ansehen · Termine pflegen · Fahrzeuge · Mitteilungen, Ausgabe und Darstellung · Verwaltung (Admin) · Wenn etwas nicht klappt. Jedes Thema klappt auf (`details`), mit kurzen Schritten und den Knopf-Symbolen aus der App.
- **Je Rolle:** Es erscheint nur, was die Person nutzen kann (Lesen 20 Themen, Admin 35). Texte passen sich an: Mannschafts-Link, Anmeldename/Kennwort, „Fahrzeuge buchen“, Tabelle nur ab Tablet-Breite.
- **Suche** über Titel und Text; Treffer sind aufgeklappt.
- **Pflege:** Ändert sich eine Funktion, das passende Thema in `help.js` mit anpassen.

---

## 10. Gesten

| Geste | Wo | Wirkung | Regeln |
|---|---|---|---|
| Karte **nach links** wischen | Liste, Schreiben/Admin, aktive Termine | sofort **Absagen**, Toast „Termin abgesagt.“ mit **[Rückgängig]** (6 s → `setStatus AKTIV`) | Schwelle 35 % der Kartenbreite; Karte zeigt „Wird abgesagt…“, Kopf „Wird gespeichert…“ |
| Karte **nach rechts** wischen | wie oben | **Verschieben**-Dialog | – |
| Waagerecht wischen | Wochenansicht (Streifen und Tagesliste) | Woche vor/zurück | ab 60 px; Inhalt folgt dem Finger, federt sonst zurück |
| **Nach unten ziehen** | ganz oben in Liste und Woche | neu laden | Inhalt rutscht mit (45 % Widerstand); auslösen erst ab ≈ 210 px Fingerweg **und** 0,25 s Halten; schnelles Wischen löst nie aus; Anzeige am ↻-Knopf (hell → voll gefärbt → dreht beim Laden) |
| Sheet nach unten ziehen | alle Sheets | schließen | ab ca. 25 % der Sheet-Höhe bzw. 140 px **oder** schneller Wisch (> 0,11 px/ms, ab 24 px); nach oben über den Anfang hinaus gedämpft (höchstens ≈ 12 px) statt harter Stopp |
| Zurück-Taste / Zurück-Geste | Android, Browser | schließt Sheet bzw. Verwaltungsseite | History API (`pushState`/`popstate`); während des Speicherns bleibt das Sheet offen |

- Achsensperre bei 10 px: senkrechtes Scrollen wird nie blockiert.
- Karten-Wischen gibt es nur in der Liste (in der Woche wechselt Wischen die Woche) und nicht für Lesen.
- **Bewegung reduzieren:** selbstlaufende Animationen aus, Gesten bleiben.
- iPhone-App vom Startbildschirm hat keine System-Zurück-Geste → dort Sheet nach unten ziehen.

---

## 11. Darstellung: Hell, Dunkel, Systemeinstellung
- In „Weitere Aktionen“ → Darstellung; gespeichert in `localStorage` `dienstplan.theme` = `light` · `dark` · (fehlt = `system`). Gilt nur auf diesem Gerät.
- `data-theme="light|dark"` am `<html>`; bei System entscheidet `prefers-color-scheme` (mit Listener). `theme-color` wird passend gesetzt.
- Ein kleines Inline-Script im `<head>` setzt das Theme **vor dem ersten Rendern** (kein Aufblitzen).
- Dunkelmodus: **Nachtblau mit Signalgelb**. Die Anmeldung bleibt immer rot.

---

## 12. Design-Tokens

Schrift: Systemschrift (`Inter` wird genutzt, falls installiert; nicht mitgeliefert). Maße und Radien siehe Kapitel 13.

### 12.1 Titel „Dienstplan AchtzehnZwo“ (Logo-Schriftzug)

Der Titel ist ein zweizeiliger Schriftzug – auf der Anmeldung und in der Kopfzeile gleich aufgebaut. **Nur hier** werden eigene Schriften verwendet; der Rest der App bleibt bei der Systemschrift.

```html
<h1 aria-label="Dienstplan AchtzehnZwo">
  <span class="title-kicker" aria-hidden="true">Dienstplan</span>
  <span class="title-script" aria-hidden="true">AchtzehnZwo</span>
</h1>
```

| Teil | Schrift | Anmeldung | Kopfzeile |
|---|---|---|---|
| Kicker „DIENSTPLAN“ | Barlow Condensed 600, Versalien, gesperrt | 18 px, Sperrung .32em, `#ffe1e1` | 11 px, Sperrung .28em, `--muted`, Zeilenhöhe 1.2 |
| Schriftzug „AchtzehnZwo“ | Permanent Marker 400, kein Umbruch | 40 px, Zeilenhöhe 1.2, weiß | 22 px (≤ 360 px Breite: 19 px), Zeilenhöhe 1.15, `--accent-text` |

- „AchtzehnZwo“ in einem Wort, A und Z groß.
- Schriften liegen in `fonts/` (`permanent-marker.woff2` – Apache 2.0, `barlow-condensed-600.woff2` – SIL OFL; Lizenztexte daneben), eingebunden per `@font-face` mit `font-display: swap`, im Service Worker für offline zwischengespeichert.
- Screenreader lesen „Dienstplan AchtzehnZwo“ (`aria-label`), die Einzelteile sind `aria-hidden`.
- Name: `<title>` und Manifest-`name` „Dienstplan AchtzehnZwo“; `short_name` und `apple-mobile-web-app-title` bleiben „Dienstplan“ (unter dem Homescreen-Icon würde Längeres abgeschnitten).

| Token | Hell | Dunkel | Verwendung |
|---|---|---|---|
| `--bg` | `#f4f3f0` | `#0b1530` | Seitenhintergrund |
| `--surface` | `#ffffff` | `#141f40` | Karten, Sheets |
| `--surface-2` | `#f6f6f4` | `#1a2650` | Felder, Standard-Buttons |
| `--chip` / `--chip-ink` | `#f1f0ec` / `#3d3d3d` | `#1d2a55` / `#d4dae9` | Badges, Info-Kästen |
| `--segment` | `#e9e8e3` | `#18234a` | Segment-Umschalter |
| `--text` | `#1b1b1b` | `#eef1f8` | Haupttext |
| `--text-2` | `#4a4a4a` | `#c3cbe0` | Abschnittsüberschriften, Labels |
| `--muted` | `#5f5f5f` | `#a7b2cf` | Nebentext |
| `--line` / `--line-strong` | `#e4e2dd` / `#d6d4ce` | `#263463` / `#33447a` | Rahmen |
| `--accent` | `#c62828` | `#e8ff2b` | Feuerwehrrot / Signalgelb |
| `--accent-ink` | `#ffffff` | `#0b1530` | Text auf Akzent |
| `--accent-soft` / `-line` | `#fdecec` / `#f3c9c9` | `#2c3414` / `#5a661d` | Datumskachel, Heute-Knopf |
| `--accent-text` | `#b71c1c` | `#e8ff2b` | Akzent als Text |
| `--today-line` | `#ef9a9a` | `#e8ff2b` | Rahmen der heutigen Karte |
| `--focus` | `#c62828` | `#e8ff2b` | Fokusrahmen |
| `--warn` / `--warn-bg` / `--warn-line` | `#9a4300` / `#fff1df` / `#f5cf9f` | `#ffaa5c` / `#3a2a14` / `#6e4a1e` | Verschoben |
| `--warn-solid` / `-ink` | `#a74a00` / `#ffffff` | `#ff9a3c` / `#0b1530` | Verschieben-Button, Wisch-Hintergrund |
| `--off` / `--off-bg` / `--off-title` | `#616161` / `#ececea` / `#6b6b6b` | `#9aa5c4` / `#1b2547` / `#8d98b8` | Abgesagt |
| `--danger` | `#b3261e` | `#ff7b72` | Löschen |
| `--ok` / `--ok-bg` / `--ok-ink` | `#2e7d32` / `#e8f5e9` / `#1b5e20` | `#5fd38a` / `#123a26` / `#8fe3a8` | „Im Kalender“, „Aktiv“ |

Design **„Dunkel“** (`data-palette="ink"`, invertiertes Hell) nutzt Grau statt Nachtblau und als Akzent `#d32f2f` (weiße Schrift darauf 4,98:1; das frühere `#e53935` lag mit 4,2:1 unter dem Ziel), Akzent als Text `#ff6b63`.
| `--toast` / `--toast-ink` | `#1b1b1b` / `#ffffff` | `#eef1f8` / `#0b1530` | Toast: im hellen Schema dunkel, im dunklen hell (Kontrast zur Seite ≥ 15:1) |
| `--toast-icon` | `#8fe3a8` | `#1b7a3d` | Haken im Erfolgs-Toast |
| `--toast-err` / `--toast-err-ink` | `#b3261e` / `#ffffff` | `#ff7b72` / `#0b1530` | Fehler-Toast |
| `--offline-bg` / `-ink` | `#fff6d6` / `#5c4a00` | `#2f2c0e` / `#f2e58a` | Offline-Streifen |
| `--role-admin-bg` / `-ink` | `#1b1b1b` / `#ffffff` | `#e8ff2b` / `#0b1530` | Badge Admin |
| `--role-write-bg` / `-ink` | `#e3f2fd` / `#0d47a1` | `#16305e` / `#9cc4ff` | Badge Schreiben |
| `--swipe-cancel` | `#5a5a5a` | `#3b4a7a` | Wisch-Hintergrund Absagen |
| `--undo-ink` | `#ffcdd2` | `#0b1530` | „Rückgängig“ im Toast |

Alle Text-/Hintergrund-Paare erreichen mindestens **4,5:1**.

**Datumskachel nach Status:** Aktiv = `--accent-soft` + `--accent-text`; Heute = volle Akzentfläche + Akzentrahmen; Verschoben = `--warn-bg` + `--warn`; Abgesagt = `--off-bg` + `--off`, Titel durchgestrichen.

**Icons:** Inline-SVG (`icons.js`), 24er-Raster, 1,5 px Strich (auf dunklem Grund mit 1 px zu schwach), runde Enden, `currentColor`, `aria-hidden` an dekorativen Icons, `aria-label` an Icon-Buttons. Aktiv wird nicht dicker gezeichnet: die Reiter Dienstplan und Mehr legen im aktiven Zustand eine leichte Fläche hinter den Strich; der Ansicht-Umschalter (Liste, Woche, Monat, Tabelle) zeigt die Auswahl nur über das markierte Feld, ohne Füllung (`ICON_FILLS`, `icon(name, size, { filled: true })`, Deckkraft .22); der aktive Reiter bekommt zusätzlich eine weiche Pille hinter dem Icon (60 × 32 px, Radius 16, `--accent-soft`, Laptop 38 × 30 px), Beschriftung `--accent-text`. Vorhanden: Kalender, Kalender-Haken, Haken, Neu laden, Mehr, Suche, Chevrons, Serie, Pfeil rechts, Kreuz, Plus, Ort, Notiz, Verbot, Stift, Sonne, Mond, Handy, Info, Schlüssel, Kategorien, Teilen, Auge, WLAN-aus, Abmelden; Navigation `navDienstplan`, `navFahrzeuge` (Symbolfahrzeug ELW aus `fzpics.js` – kastig und als Symbol gut erkennbar, eng zugeschnitten, 1,45 × so breit wie das Raster und seitlich übers Raster hinausragend, damit der Text daneben nicht verrutscht; auch für „Fahrzeuge allgemein“ in Menüs und Filter), `navMehr`; Ansicht `viewListe`, `viewWoche`, `viewMonat`, `viewTabelle` (20 px). App-Icon und Anmelde-Logo bleiben „Kalender mit Haken“.

**Fahrzeuge als Piktogramme** (`fzpics.js`, `vehiclePic(typ, breite, ariaLabel?)`, Höhe = Breite × 126/192): eigenes Silhouetten-Set (10 Bilder, MTW und JF-Bus teilen sich den Bus), gefüllt in `currentColor`, Farbe `--text` (im aktiven Fahrzeug-Filter die Schrift des Knopfs). `vTag(id, breite)` = Bild mit Bezeichnung darunter (11 px, fett). Fahrzeugwahl im Formular: Bild 52 px mit Bezeichnung (Kachel 64 px hoch; gewählt 2 px Rahmen `--accent`, Hintergrund `--accent-soft`). Buchungskarten und Details: 44 px mit Bezeichnung. Belegungsplan 40 px mit Bezeichnung. Filter-Auswahl und Verwaltung 48 px (Name daneben), Piktogramm-Auswahl 64 px. Die taktischen Zeichen (`tz.js`), die Schrift Roboto Slab und der Quellenhinweis auf „Mehr“ sind entfallen.

---

## 13. Komponenten

| Komponente | Maße / Verhalten |
|---|---|
| Terminkarte | Kachel 52 px (Wochentag 11 px, Tag 22 px, Monat 11 px), Titel 16 px/600, Meta 14 px, Badges 24 px hoch; Radius 14 px |
| Wochenkarte | kompakt: Meta 12 px/700, Titel 15 px/600, Radius 12 px |
| Tagesstreifen | 7 Spalten, Knöpfe 62 px hoch, Punkte 6 px |
| Bottom Sheet | max. 92 % Höhe, Radius 20 px oben, Griff, Fokus wandert hinein und zurück, Fokusfalle, Escape/Zurück/nach unten ziehen schließt |
| Seite (Verwaltung) | eigene Kopfzeile mit Zurück-Knopf, Untertitel „Nur für Admins“ |
| Buttons | primär (Akzent), Warnung (Verschieben), Standard, Text/Gefahr, Kacheln 72 px, Icon 44×44, FAB 56 px; alle ≥ 44 px |
| Formularfelder | 46 px, Radius 10 px, 16 px Schrift, Fokus mit 2-px-Rahmen in Akzentfarbe |
| Schalter | 46×28 px, Rolle `switch` |
| Chips | Kategorie: 44 px, Radius 10, Farbpunkt; Vorlage: 44 px, Pille, Auswahl in Akzent |
| Toast | **oben** mittig (unter der Statusleiste, max. 520 px), immer mit Symbol (Haken bzw. Hinweis), 15 px/600, Schatten; 3 s (Erfolg) bzw. 6 s (Fehler, Rückgängig), optional mit Aktionsknopf; Fehler mit `role="alert"`; die Zeit läuft nicht weiter, solange die App im Hintergrund ist |

Seitenrand 16 px, Inhalt max. 680 px breit (Sheets 640 px).

### 13.1 Leitlinien: Bewegung, Gesten und Barrierefreiheit

Baut auf dem Design-Review (Schritte 1–4) auf und ersetzt nichts davon – iOS-Federkurve, Druck-Feedback, Einblenden beim Bereichswechsel, Milchglas und „Bewegung reduzieren = aus“ bleiben. Neue Bewegung richtet sich nach diesen Regeln:

| Regel | Umsetzung |
|---|---|
| Häufige Aktionen schnell | Bereichs-/Ansichtswechsel blendet in 140 ms ein; Druck-Feedback 160–180 ms |
| Öffnen ruhig, Schließen kürzer | Sheet öffnet in 380 ms, schließt in 220 ms – beides mit der iOS-Kurve `cubic-bezier(.32,.72,0,1)`, nie mit Ease-in |
| Was den Bildschirm verlässt, startet schnell | Karte beim Absagen: 200 ms `cubic-bezier(.23,1,.32,1)`; Toast geht in 150 ms, kommt in 200–250 ms |
| Halbhoch → ganz | Höhenwechsel des Sheets in 250 ms |
| Druck-Feedback überall, wo getippt wird | Knöpfe, Chips, Vorlagen `scale(.96)`, Icon-Knöpfe `scale(.94)`, Karten `scale(.985)` |
| Gesten mit Tempo | Sheet schließt auch bei schnellem Wisch; Grenzen werden gedämpft statt hart gestoppt |
| Hover nur mit Maus | Hover-Effekte nur unter `@media (hover: hover) and (pointer: fine)` |
| Nur `transform`/`opacity` animieren | Fortschrittsbalken über `scaleX` statt Breite |
| Unverändert | Karten-Wischen ab 35 %, Ziehen-zum-Aktualisieren (schnelles Wischen löst nie aus), Woche wischen ab 60 px |
| Barrierefreiheit | Kontrast ≥ 4,5:1 in allen Designs (axe-core), Tippziele ≥ 44 px, Karten-Label nennt alle Plaketten, Landmarken für alle Inhalte, Toast läuft im Hintergrund nicht ab |

---

## 14. Zustände: Laden, Leer, Fehler, Offline

| Zustand | Darstellung |
|---|---|
| Erstes Laden | Kreisel + „Lade Termine…“ |
| Hintergrund-Laden | gespeicherte Liste sofort sichtbar, ↻ dreht sich |
| Leer | „Keine kommenden Termine.“ / „Keine Treffer.“ / Woche: „Kein Termin“ je Tag |
| Fehler ohne Daten | Hinweis + [Nochmal versuchen] |
| Offline / veraltet | gelber Streifen „Offline – du siehst den Stand von 08:31. Änderungen gehen erst wieder mit Verbindung.“, Kopf „Offline · Stand …“ |
| Speichern | Kreisel im Button bzw. auf der Karte, Sheet gesperrt, Kopf „Wird gespeichert…“ |
| Speichern fehlgeschlagen | Sheet bleibt offen, roter Toast |
| Kalender antwortet nicht | Toast „Google Kalender hat gerade nicht geantwortet. Bitte gleich nochmal versuchen.“ |
| Keine Rechte | Toast „Dafür fehlen dir die Rechte.“, Anzeige wird angepasst |
| Abgemeldet | Code ungültig/gesperrt → Anmeldung mit Meldung |

---

## 15. Texte & Tonalität
Du-Form, freundlich, knapp, keine Technikbegriffe („Zugangscode“ statt „Token“). Datum TT.MM.JJJJ, Uhrzeit HH:MM Uhr. Bestätigungen erklären die Folge in einem Satz; Fehlermeldungen sagen, was zu tun ist. Status-Begriffe (verbindlich, auch im Kalender und im Backup): **Aktiv · Abgesagt · Verschoben · Löschen/Gelöscht**.

---

## 16. Schnittstelle (API)

**Endpunkt:** Apps-Script-Web-App, Link in `config.js` (`API_URL`, endet auf `/exec`). `GET` liefert `{ ok, info, version }` – damit lässt sich prüfen, welche Version bereitgestellt ist.

**Anfrage**
```http
POST <API_URL>
Content-Type: text/plain;charset=utf-8

{ "action": "<aktion>", "code": "<ZUGANGSCODE>", "data": { … } }
```
`text/plain` vermeidet die CORS-Vorabfrage, die Apps Script nicht beantwortet.

**Jede Antwort** enthält `ok`, bei erfolgreicher Anmeldung zusätzlich `role` (`admin`·`write`·`read`), `userName` und `user` (= Name).

| `action` | Rolle | `data` | Antwort / Wirkung |
|---|---|---|---|
| `getData` | Lesen | `{ fresh? }` | `events`, `categoryList: [{ name, colorId, count }]`, `unitGroups` (Kapitel 9.14), `today`; für Admins `unitIgnored`, für Admins `codeCount`. `fresh: true` (Herunterziehen, ↻) holt Änderungen sofort aus dem Kalender |
| `saveEvent` | Schreiben (mit `draft`: Admin) | `{ eventId?, subject, date, endDate, allDay, start, end, location, description, category, recurrence?, draft? }` | ohne `eventId` neu (mit `draft: true` als Entwurf), sonst ändern. `recurrence`: RRULE; fehlt das Feld, bleibt die Wiederholung, `''` entfernt sie. Wie `getData` + `message` |
| `saveEvents` | Schreiben (mit `draft`: Admin) | `{ events: [ … ], draft? }` (je wie `saveEvent`, bis 100) | `created`, `updated`, `failed: [{ index, error }]` + Liste; `draft: true` legt neue Termine als Entwurf an |
| `publishEvents` | Admin | `{ eventIds: [ … ] }` (bis 100) | Entwürfe freigeben (in den Dienstplan-Kalender verschieben); `published`, `failed` + Liste |
| `deleteEvents` | Admin | `{ eventIds: [ … ] }` (bis 100) | mehrere Termine löschen: alle zuerst in einem Schreibzugriff ins Blatt „Gelöscht“, dann löschen; `deleted`, `failed` + Liste |
| `setStatus` | Schreiben, **LÖSCHEN nur Admin** | `{ ref: { eventId }, status, newDate?, newTime? }` | `ABGESAGT` · `VERSCHOBEN` (+`newDate`, optional `newTime`; legt den Folgetermin an) · `AKTIV` · `LÖSCHEN` (erst Blatt „Gelöscht“, dann Kalender) |
| `setStatusBulk` | Schreiben | `{ eventIds: [ … ], status }` (bis 100) | nur `ABGESAGT` und `AKTIV`; `updated`, `failed` + Liste |
| `saveCategory` | Admin | `{ oldName?, name, colorId }` | anlegen bzw. ändern/umbenennen (Kapitel 8.4); wie `getData` + `message` |
| `saveUnits` | Admin | `{ groups: [{ id?, name, items: [{ id?, name, keys, start? }] }], ignored? }` | Einheiten-Liste ersetzen, optional ignorierte Vorschläge (Kapitel 9.14); wie `getData` + `message` |
| `deleteCategory` | Admin | `{ name }` | löschen, wenn `count = 0` |
| `syncAll` | Admin | – | nur noch für ältere App-Stände: `message: "Nicht mehr nötig – Änderungen stehen sofort im Kalender."` |
| `listCodes` | Admin | – | `codes: [{ id, name, role, team, hint, blocked, created, lastUsed, self }]`, `codeCount` |
| `createCode` | Admin | `{ name, role }` | `code`, `link` (nur in dieser Antwort) + Liste |
| `updateCode` | Admin | `{ id, name?, role?, blocked? }` | ändern, sperren, entsperren (Schutzregeln Kapitel 5.2) |
| `deleteCode` | Admin | `{ id }` | Code endgültig entfernen (nicht der eigene, nicht der letzte Admin) |
| `rotateTeamCode` | Admin | – | neuer Mannschafts-Code, alter sofort ungültig → `code`, `link`; legt einen an, falls keiner existiert |

Änderungen an Terminen liefern die komplette aktuelle Liste zurück. Für die Rolle Lesen filtert der Server Entwürfe aus jeder Antwort heraus. Schreibende Aktionen laufen über `LockService` nacheinander.

**Tempo:** Die Terminliste liegt im Script-Cache (bis 6 Stunden, in Teilen unter 90 KB). Ist sie älter als 5 Minuten oder kommt `fresh`, holt der Server nur die seit dem letzten Lesen geänderten bzw. gelöschten Termine (`updatedMin`, ein schneller Aufruf); komplett gelesen wird nur ohne Cache oder nach 6 Stunden – und dann nur mit den Feldern, die die App braucht. Nach dem Speichern werden die geschriebenen Termine direkt in die gespeicherte Liste übernommen – auch wenn Google sie beim Neu-Lesen noch nicht liefert (frisch angelegte Termine erscheinen in Googles Liste manchmal erst nach Sekunden). **Mehrere Termine** (`saveEvents` beim Anlegen, `setStatusBulk`, `publishEvents`, `deleteEvents`) gehen **parallel** an die Calendar API (`UrlFetchApp.fetchAll`, je 20 gleichzeitig; bei „zu viele Anfragen“ einzeln wiederholt). Welcher Kalender einen Termin enthält, weiß das Backend aus der gespeicherten Liste – so entfallen vergebliche Abfragen. Anfragen der App öffnen die Tabelle nicht (Zeitzone wird nur am Script geprüft).

**Fehler**

| Fall | Antwort | App-Verhalten |
|---|---|---|
| Code ungültig/gesperrt | `{ ok:false, error, auth:true }` | abmelden, Anmeldung zeigen |
| Rolle reicht nicht | `{ ok:false, error:"Dafür fehlen dir die Rechte.", forbidden:true }` | Toast, kein Abmelden |
| Validierung | `{ ok:false, error:"Diese Kategorie gibt es schon." }` | Toast, Sheet bleibt offen |
| Google Kalender antwortet nicht | `{ ok:false, error:"Google Kalender hat gerade nicht geantwortet. Bitte gleich nochmal versuchen." }` | Toast |

---

## 17. Sheet: Backup, Wiederherstellen, Menü

Das Sheet (dieselbe Datei wie früher) ist seit V3 **nur noch Rückfallebene**:

- **Nächtliches Backup** (`backupToSheet`, Trigger täglich gegen 03:00 Uhr, eingerichtet mit `enableNightlyBackup()`): Blatt **`DataSheet`** – Zeile 1 Hinweis „Backup vom 09.11.2026, 03:00 – Änderungen hier haben keine Wirkung. Termine bitte in der App bearbeiten.“, Zeile 2 Kopfzeile, darunter alle Termine mit `Subject`, `Start Date`, `Start Time`, `End Date`, `End Time`, `All Day Event`, `Description`, `Location`, `Category`, `Status`, `Verschoben auf`, `Recurrence`, `EventId`, `Letzte Änderung`, `Folgetermin-ID`. Blatt **`Categories`**: `Category`, `ColorId`, `Farbe` (mit Farbvorschau). Keine Zugangscodes im Sheet. Ältere Stände über „Datei → Versionsverlauf“.
- **Blatt `Gelöscht`:** Jeder Löschvorgang hängt **vor** dem Löschen eine Zeile an (Spalten wie im Backup plus `Gelöscht am`, `Gelöscht von`). So ist auch ein Termin wiederherstellbar, der nach dem letzten Backup angelegt und gelöscht wurde.
- **Schutz:** `DataSheet`, `Categories` und `Gelöscht` sind geschützt – nur der Eigentümer (und damit das Script) darf schreiben.
- **Wiederherstellen:** Zeile in `Gelöscht` oder `DataSheet` markieren → Menü „Termin aus Backup wiederherstellen…“. Steht der Termin noch im Kalender: „Dieser Termin ist noch im Kalender.“ Sonst wird er mit allen Zusatzfeldern neu angelegt; Verknüpfungen verschobener Termine zeigen auf den neuen Termin; die neue EventId wird in der Zeile vermerkt.

**Sheet-Menü „📅 Dienstplan“:** Termin aus Backup wiederherstellen… · Backup jetzt erstellen · 🔑 Zugangscode erstellen… (mit Rolle) · 🔑 Zugangscodes verwalten… (Übersicht, Rolle, sperren, entsperren, gesperrte löschen) · 📱 Link der App-Schnittstelle anzeigen. Der frühere Sheet-Sync (15-Minuten-Sync, Import, Cleanup, Hard Delete, Sheet einrichten, Kategorien-Vorschläge) ist seit Schnittstelle 6.0 entfernt.

**Editor-Funktionen:** `enableNightlyBackup()` / `disableNightlyBackup()` · `backupToSheet()` · `aufraeumenEtappe3()` (einmalig nach dem Update auf 6.0: alte Trigger und Eigenschaft `DATENQUELLE` entfernen) · `erinnerungenBeiAbsagenEntfernen()` (einmalig nach 6.0.1: Erinnerungen aus schon abgesagten/verschobenen Terminen entfernen) · `migrateCodesV2()` (alte Klartext-Codes → Hash-Modell; erledigt) · `setAdmin(name)` (Code zum Admin machen).

---

## 18. PWA-Technik

| Thema | Umsetzung |
|---|---|
| Manifest | `manifest.webmanifest`: „Dienstplan AchtzehnZwo“ / „Dienstplan“, `standalone`, Theme `#c62828`, Icons 192/512 (`any`) und `icon-maskable-512.png` (`maskable`, mit mehr Rand für Android) |
| App-Icon | Kalender mit Haken, weiß auf Feuerwehrrot `#c62828` – dasselbe Zeichen wie das Logo auf der Anmeldung; Dateien `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` (180 px), `favicon.png` (64 px) |
| iOS | `apple-touch-icon.png` (180 px), `apple-mobile-web-app-capable` |
| Service Worker | `sw.js`, Cache `dienstplan-v12` (inkl. `table.js`, `import.js` und Schriften in `fonts/`; der Excel-Leser in `vendor/` wird erst beim Import geladen); erst Netz, dann Speicher; API-Anfragen laufen durch; entfernt beim Aktivieren alte Caches (auch `dienstplan-beta-*`) |
| Lokaler Speicher | `dienstplan.code` (Zugangscode), `dienstplan.data` (letzte Liste), `dienstplan.theme`, `dienstplan.view` (`list`/`week`/`table`), `dienstplan.swipeHintSeen` |
| Aktualisierung | nach Änderungen an App-Dateien die Cache-Version in `sw.js` erhöhen |
| Offline | App öffnet mit letztem Stand; Änderungen offline nicht möglich |
| Aufräumen Beta | `beta/sw.js` meldet sich selbst ab und löscht den Beta-Cache; `beta/index.html` leitet (mit `#code=…`) zur App weiter; die App entfernt beim Start Beta-Registrierungen und -Daten. Beide Dateien können nach einigen Wochen gelöscht werden. |

---

## 19. Sicherheit
- Schnittstelle öffentlich erreichbar („Zugriff: Jeder“), beantwortet aber nur Anfragen mit gültigem Code; Rolle wird bei jeder Anfrage geprüft.
- Codes nur als SHA-256-Hash in den Script-Eigenschaften; vollständiger Code nur einmal sichtbar.
- Im Repository stehen keine Termine, Codes oder Passwörter. Öffentlich sichtbar sind der Schnittstellen-Link (`config.js`) und die Kalender-ID im Script – beide ohne Code bzw. Kalenderfreigabe wertlos.
- Jede Änderung über die App wird am Termin mit Zeit und Namen vermerkt („Letzte Änderung“, Zusatzfeld `changed`); gelöschte Termine stehen mit Zeit und Namen im Blatt „Gelöscht“.
- Im Google Kalender darf nur der Besitzer schreiben; die Mannschaft hat Lesezugriff.

---

## 20. Barrierefreiheit
- Echte Buttons, `aria-label` an Icon-Buttons und Karten (Titel, Datum, Zeit, Ort und alle Plaketten: Neu, Geändert, Entwurf, Abgesagt/Verschoben, Kategorie, Serie, Angefragt, Abgelehnt, Doppelt belegt), `aria-pressed` an Umschaltern und Chips, `role="dialog"` + `aria-modal` an Sheets, `aria-live` für Toast und Sync-Stand.
- Fokus wandert ins Sheet (Titel bzw. erstes Feld) und beim Schließen zurück zur auslösenden Karte; Fokusfalle im Sheet; Hintergrund `inert`.
- Sichtbarer Fokusrahmen (3 px) in Akzentfarbe.
- Kontraste ≥ 4,5:1 in Hell und Dunkel; Status nie nur über Farbe.
- Tippziele ≥ 44 px (auch Chips, Reiter im Querformat, „Ansehen“); 16 px Grundschrift (kein Zoom auf iOS).
- Landmarken: Kopf, „Ansicht und Suche“, Inhalt, Tab-Leiste. `scroll-padding` hält per Tastatur fokussierte Elemente frei von Kopf- und Tab-Leiste.
- „Bewegung reduzieren“ wird berücksichtigt.
- Wischgesten haben immer einen Weg ohne Geste (Details, Pfeile, ↻).

---

## 21. Technische Rahmenbedingungen

| Rahmenbedingung | Folge |
|---|---|
| Jede Anfrage 2–3 s (Apps Script + Kalender) | Ladezustände Pflicht |
| Script-Laufzeit max. 6 Min. | Nachziehen nach Kategorie-Änderung und Mehrfachaktionen hören nach 5 Min. sauber auf |
| Server liefert immer die ganze Liste | einfache Datenhaltung |
| Statisches Hosting ohne Build | Vanilla HTML/CSS/JS; keine externen Abhängigkeiten |
| Keine Push-Mitteilungen | Neues nur beim Öffnen/Aktualisieren |
| Einzeltermine von Serien nicht bearbeitbar | Hinweis „gilt für die ganze Serie“ |
| Status-Präfixe im Kalender sichtbar | Begriffe nur gemeinsam mit der Ableitung (Kapitel 6.2) ändern |
| Zusatzfelder max. 1024 Zeichen je Wert | lange Beschreibungen werden aus dem sichtbaren Text gelesen |

---

## 22. Bereitstellung & Betrieb
- **App:** Änderungen ins Repository `lars-menke/dienstplan` (Branch `main`); GitHub Pages veröffentlicht nach 1–2 Minuten. Cache-Version in `sw.js` erhöhen.
- **Schnittstelle (automatisch, seit Etappe 6):** Jeder Push auf `main` mit Änderungen unter `apps-script/` startet die GitHub Action `.github/workflows/apps-script.yml`: `clasp push --force` (Code + `appsscript.json` ins bestehende Projekt) und `clasp deploy --deploymentId …` (neue Version, bestehende Bereitstellung – die `/exec`-Adresse bleibt). Secrets: `CLASPRC_JSON`, `SCRIPT_ID`, optional `DEPLOYMENT_ID`. **Im Apps-Script-Editor nichts mehr direkt ändern** – der nächste Lauf überschreibt es. Erhöhe bei Änderungen `WEBAPP.VERSION`, dann zeigt der Workflow am Ende die neue Version.
- **Schnittstelle (von Hand, Rückfall):** die drei Dateien `apps-script/WebApp.gs`, `Kalender.gs`, `Dienstplan-Sync.gs` ins Apps-Script-Projekt kopieren (Advanced Service „Google Calendar API“ v3 muss aktiv sein), speichern, dann **Bereitstellungen verwalten → bestehende Bereitstellung → Stift → Version „Neue Version“ → Bereitstellen** (sonst ändert sich die `/exec`-URL bzw. die alte Version bleibt aktiv). Kontrolle: `GET` auf die `/exec`-Adresse zeigt `version`.
- **Reihenfolge bei inkompatiblen Änderungen:** erst die App veröffentlichen, dann die Schnittstelle bereitstellen.

---

## 23. Bekannte Grenzen & offene Punkte
1. **Vorlagen** stehen fest in `config.js`; Pflege im Sheet bzw. in der App wäre möglich.
2. **Schrift:** Für den Titel werden Permanent Marker und Barlow Condensed mitgeliefert; für den Rest bleibt es bei der Systemschrift (Inter nur, falls installiert).
3. **Akzentfarbe:** Feuerwehrrot (Hell) / Signalgelb (Dunkel) – bewusst so entschieden.
4. **Mannschafts-Code verteilen:** Weg festlegen (z. B. WhatsApp-Community).
5. Termine ohne Kategorie lassen sich in der Tabelle gesammelt zuordnen („Kategorie setzen…“).
6. Vorlage „Gruppendienst“ verweist auf die nicht vorhandene Kategorie „Ausbildung“.
7. Keine Offline-Änderungen, keine Push-Mitteilungen.

---

## 24. Dateien

| Datei | Inhalt |
|---|---|
| `index.html` | Grundgerüst, Theme-Script im `<head>` |
| `app.css` | Styling, Design-Tokens Hell/Dunkel |
| `app.js` | gesamte Logik (Anmeldung, API, Liste, Woche, Sheets, Gesten, Verwaltung) |
| `table.js` | Tabellenansicht (Kapitel 9.11), wird vor `app.js` geladen |
| `help.js` | Anleitung (Kapitel 9.15), wird nach `app.js` geladen |
| `import.js` | Termine importieren und exportieren, Vorlage (Kapitel 9.11, 9.12), wird vor `app.js` geladen |
| `vendor/` | SheetJS `xlsx.full.min.js` 0.20.3 (Apache-2.0, Lizenz und Herkunft in `vendor/README.md`), nur für den Excel-Import |
| `docs/beispiele/` | Beispieldatei für den Import |
| `icons.js` | Inline-SVG-Icons |
| `config.js` | `API_URL`, `TEMPLATES` |
| `manifest.webmanifest`, `*.png` | Name und App-Icon (Kalender mit Haken) |
| `sw.js` | Service Worker |
| `fonts/` | Titel-Schriften (Permanent Marker, Barlow Condensed 600) mit Lizenzen |
| `beta/` | nur noch Weiterleitung + Aufräum-Service-Worker der früheren Testversion |
| `apps-script/Dienstplan-Sync.gs` | Konfiguration, Sheet-Menü, Hilfsfunktionen (Titel/Beschreibung bauen, Datum) |
| `apps-script/Kalender.gs` | Termine und Kategorien im Google Kalender, Backup, Wiederherstellen |
| `apps-script/WebApp.gs` | Schnittstelle, Rollen, Zugangscodes |
| `apps-script/Einheiten.gs` | Einheiten: Obergruppen speichern (`EINHEITEN_V1`, ignorierte Vorschläge), aus dem Titel erkennen, Sichtbarkeit für Mitteilungen, Backup-Blatt – gleiche Erkennung wie in `app.js` |
| `apps-script/Fahrzeuge.gs` | Fahrzeugbuchung: Kalender „Fahrzeuge 18-2“ lesen, Fahrzeuge im Titel erkennen (`docs/Fahrzeugbuchung-Spezifikation.md`) |
| `apps-script/appsscript.json` | Manifest (Zeitzone, Calendar v3, Web-App-Einstellungen) |
| `.claspignore`, `.clasp.json.example` | clasp-Einstellungen; `.clasp.json` selbst steht nicht im Repo |
| `.github/workflows/apps-script.yml` | stellt das Backend bei Änderungen automatisch bereit |
| `docs/PWA-Spezifikation.md` | dieses Dokument |
| `docs/Fahrzeugbuchung-Spezifikation.md` | Fahrzeugbuchung (V4): Ziele, Regeln, Etappen |
| `docs/PWA-Spezifikation-V3.md` | Herleitung V3, Umstellung, Etappen, Notfall-Rückweg |
| `docs/design/` | Design-Artboards (Referenz) |

---

## 25. Historie

| Datum | Stand |
|---|---|
| 05.11.2026 | Version 1: PWA auf GitHub Pages, Apps-Script-Schnittstelle, persönliche Codes, alle Rechte gleich |
| 06.11.2026 | Spezifikation V2 als Ergänzung; Etappe 1: Rollen, Hash-Codes, `categoryList`, Kategorie im Kalender; Code-Übersicht im Sheet; Kategorien Übung/Besprechung/Tradition |
| 07.11.2026 | Etappen 2–4 als Testversion unter `beta/`: neues Design, Hell/Dunkel, Verwaltung in der App, Wochenansicht, Vorlagen |
| 08.11.2026 | Etappe 5: Wischgesten, Zurück-Taste, Ziehen zum Aktualisieren; Codes in der App löschen |
| 08.11.2026 | Etappe 6: neue Oberfläche freigegeben, `beta/` abgebaut, Feld `categories` entfernt (Schnittstelle 4.0), Spezifikationen zusammengeführt |
| 08.11.2026 | Anmeldung entschlackt (neuer Satz, Hinweis entfernt), neues App-Icon „Kalender mit Haken“, Cache `dienstplan-v5` |
| 08.11.2026 | Titel „Dienstplan AchtzehnZwo“ als Logo-Schriftzug (Permanent Marker + Barlow Condensed), Cache `dienstplan-v6` |
| 09.11.2026 | V3 Etappe 1: Google Kalender ist Master, Zusatzfelder, Kategorien in Script-Eigenschaften, Umstellung mit Schalter `DATENQUELLE` (Schnittstelle 5.0); danach schnelleres Laden (Cache, nur Änderungen nachholen) |
| 09.11.2026 | V3 Etappe 2: nächtliches Backup, Blattschutz, Blatt „Gelöscht“, Wiederherstellen, Menü „📅 Dienstplan“ (5.1) |
| 09.11.2026 | V3 Etappe 4: Tabellenansicht, Wiederholungen im Formular (n-ter Wochentag, Ende), „Letzte Änderung“ immer gefüllt (5.2, Cache bis `dienstplan-v11`) |
| 09.11.2026 | V3 Etappe 3: alter Sheet-Weg, 15-Minuten-Sync, Marker und `LastSyncHash` entfernt, Schalter `DATENQUELLE` entfällt; V3 in diese Spezifikation eingearbeitet (6.0) |
| 09.11.2026 | V3 Etappe 5: Termine importieren (Excel/CSV/ICS, SheetJS 0.20.3 in `vendor/`), dazu Export aus der Tabelle und Vorlage (nur Admin), Cache `dienstplan-v12` |
| 16.11.2026 | Abgesagte und verschobene Termine ohne Erinnerungen, Wieder aktivieren stellt sie her (Schnittstelle 6.0.1) |
| 17.11.2026 | Toast oben und kontraststark (hell → dunkel, dunkel → hell), immer mit Symbol; Cache `dienstplan-v13` |
| 19.11.2026 | Entwürfe: Import (Standard) und Formular legen Termine im privaten Entwurfs-Kalender an, „Freigeben“ macht sie sichtbar (Schnittstelle 6.2, Cache `dienstplan-v14`) |
| 20.11.2026 | Schneller: mehrere Termine parallel (Import, Freigeben, Mehrfach-Absagen/-Löschen), `deleteEvents`; frisch Importiertes sofort sichtbar; Tabelle behält Scrollposition; Entwürfe deutlicher gestrichelt (Schnittstelle 6.3, Cache `dienstplan-v15`) |
| 23.11.2026 | V3 Etappe 6: Backend als clasp-Projekt, GitHub Action stellt bei Änderungen automatisch bereit (Schnittstelle 6.4) |
| 24.11.2026 | V4 Etappe 1: Ansicht „Fahrzeuge“ – Belegung aus dem Kalender „Fahrzeuge 18-2“, Filter je Fahrzeug, Erkennung der Fahrzeuge im Titel, nicht zugeordnete Einträge für Admins (Schnittstelle 7.0, Cache `dienstplan-v16`) |
| 24.11.2026 | V4 Etappe 2: Fahrzeuge anfragen, bestätigen, ablehnen, zurückziehen; Konfliktprüfung im Backend; Berechtigung „Fahrzeuge buchen“ je Code (Schnittstelle 7.1, Cache `dienstplan-v17`) |
| 24.11.2026 | Fahrzeuge: Titel ohne Namen, „Reserviert durch“ in der Beschreibung; keine Doppelbuchungen mehr (auch nicht für Admins), Bestand mit Überschneidung wird markiert (Schnittstelle 7.2, Cache `dienstplan-v18`) |
| 24.11.2026 | Fahrzeuge: Beschreibung im Kalender nur noch „Reserviert durch“ und Stand der Bestätigung (Schnittstelle 7.3) |
| 24.11.2026 | V4 Etappe 3: alte Fahrzeug-Einträge vereinheitlichen (Vorschau, Backup-Blatt), Belegungsplan je Fahrzeug und Woche (Schnittstelle 7.4, Cache `dienstplan-v19`) |
| 24.11.2026 | Optik: Piktogramme im Ansicht-Umschalter (ab 375 px), Fahrzeug-Filter als Auswahlfeld statt Chip-Leiste, Fahrzeugwahl im Formular als 4er-Raster (Cache `dienstplan-v21`) |
| 24.11.2026 | Service Worker fragt bei jedem Laden nach neuen Dateien (am 10-Minuten-Zwischenspeicher von GitHub Pages vorbei), Updates sind nach einem Neustart der App sofort da (Cache `dienstplan-v22`) |
| 24.11.2026 | Neu/Geändert seit dem letzten Besuch: Zähler an den Reitern Liste und Fahrzeuge, Markierung an den Karten, Leiste „n neu · m geändert“ mit Filter „Nur Neues“, Zahl am App-Symbol (wo unterstützt); Stand je Gerät (Schnittstelle 7.5 liefert `updatedAt`, Cache `dienstplan-v23`) |
| 04.12.2026 | Import: Kategorie je Zeile wählbar, Vorschläge aus gleichnamigen Terminen, „Kategorie setzen für …“ (ohne Kategorie / alle ausgewählten). Tabelle: Zeitraum diese Woche, dieser/nächster Monat, dieses/nächstes Jahr, eigener Zeitraum von–bis (Cache `dienstplan-v25`) |
| 05.12.2026 | PDF-Export für alle Rollen („Weitere Aktionen → Dienstplan als PDF“): A4 mit Logo und Schriftzug, Zeitraum/Kategorie wählbar, Serien als einzelne Termine, abgesagte/verschobene optional (grau), Fußzeile mit Stand (Datum, Uhrzeit) und Seitenzahl; jsPDF 4.2.1 + AutoTable 5.0.9 in `vendor/`, erst bei Bedarf geladen (Cache `dienstplan-v26`) |
| 05.12.2026 | Tabelle: Spalte „Beschreibung“ (zweizeilig gekürzt, ganzer Text als Tooltip), direkt bearbeitbar; Shift+Enter = neue Zeile (Cache `dienstplan-v27`) |
| 05.12.2026 | Tabelle eine Schriftstufe kleiner (13 px, Kopf 11 px), Zeilen etwas niedriger (Cache `dienstplan-v28`) |
| 08.12.2026 | Design-Review Schritt 1: Schrift folgt der Textgröße des Geräts (alle Größen in rem, iOS über `font: -apple-system-body`, Standard 17 pt), Wortmarke bleibt fest; bei großer Schrift bricht die Werkzeugzeile um und die Navigation wächst nur begrenzt mit; Trefferflächen mindestens 44 pt; deutsche Silbentrennung für Titel (Cache `dienstplan-v29`) |
| 08.12.2026 | Design-Review Schritt 2: Navigation im iOS-Stil – schwebende Tab-Leiste „Dienstplan · Fahrzeuge · Mehr“ (ab 768 px oben mittig), schmale feste Leiste (Logo, darüber klein „AchtzehnZwo“, darunter der Bereichstitel; rechts „Heute“ und „＋“), die sich beim Scrollen nicht verändert – nur der Inhalt bewegt sich; Abschnitts-Überschriften („Diese Woche“, „Januar 2027“ …) kleben unter der Leiste (wie iOS Kalender); Liste/Woche, Stand und Suche stehen am Anfang des Inhalts, „Heute“ und „＋“ in der Titelzeile (schwebender Knopf entfällt), Umschalter „Liste · Woche · Tabelle“ nur Text, „Mehr“ als eigener Bereich, Darstellung in „Mehr“ wählbar: Auto (folgt dem Gerät: Hell/Dunkel), Hell, Dunkel (Hell invertiert: Graphit mit Rot), Blau (Nachtblau mit Neongelb), Wortmarke nur noch auf Anmeldung, in „Mehr“ und im PDF (Cache `dienstplan-v38`) |
| 09.12.2026 | Design-Review Schritt 3: Farbdisziplin – Akzentfarbe (Rot bzw. Neongelb im Design „Blau“) nur noch für „heute“, die eine Hauptaktion und die Marke; Datumskacheln neutral grau; „Neu“ als blauer Punkt oben rechts an der Karte, „Geändert“ und Hinweisleiste in Systemblau; gewählte Filter neutral; „Verschieben“ neutral statt orange; Zähler an den Reitern Systemrot (Cache `dienstplan-v39`) |
| 09.12.2026 | Design-Review Schritt 4: Feinschliff – Formulare „Termin“ und „Fahrzeug buchen“ mit Kopfzeile „Abbrechen · Titel · Anlegen/Sichern“ (iOS-Sheets); Details mit Hauptaktionen fest am unteren Rand, bei langem Inhalt öffnen sie auf 70 % Höhe und gehen beim Hochziehen oder Scrollen ganz auf; Sheets mit iOS-Federkurve, Druck-Feedback auf Knöpfen, Bereichswechsel blendet ein; reduzierte Bewegung abgeschaltet; Milchglas auf Tab- und Kopfleiste – der deckende Verlauf unten entfällt, der Inhalt läuft sichtbar darunter durch; bei „Transparenz reduzieren“ deckend (Cache `dienstplan-v41`) |
| 09.12.2026 | Eigene Push-Mitteilungen (Schnittstelle 7.6, `Push.gs`): je Gerät unter Mehr → Mitteilungen einschaltbar – Änderungen am Dienstplan (aus der App nach wenigen Sekunden, direkt in Google nach spätestens 10 Minuten; wer selbst geändert hat, bekommt nichts), Erinnerung am Vorabend oder 2 Stunden vorher (ohne Serientermine), Fahrzeug-Anfragen an Admins und die Entscheidung an den Anfragenden. Web Push ohne Inhalt: der Service-Worker holt den Text über die geheime Push-Adresse ab; VAPID-Schlüssel nur in den Script-Eigenschaften; nur bekannte Push-Dienste; Geräte gesperrter Codes fallen heraus; Abmelden meldet das Gerät ab. Installations-Assistent je Plattform (iPhone/iPad, Android, Rechner; Installieren-Knopf wo der Browser es erlaubt) nach der Anmeldung bzw. beim ersten Start, danach in der installierten App die Frage nach Mitteilungen (Cache `dienstplan-v42`) |
| 09.12.2026 | Push schneller (Schnittstelle 7.7): Änderungen aus der App werden am Ende der Anfrage sofort gesendet statt über einen Zeitauslöser (der bei Google oft erst nach Minuten startet; bleibt nur als Ersatz), Abgleich mit Änderungen direkt in Google alle 5 statt 10 Minuten, Zustellung mit hoher Dringlichkeit |
| 09.12.2026 | Verschobene Termine (Schnittstelle 7.8): der alte Termin hängt am neuen – in den Details des alten nur „Zum neuen Termin“ und (Admin) „Verschieben rückgängig“ (löscht den neuen, der alte ist wieder aktiv); Löschen nur beim neuen, dann entfallen beide (auch in der Tabellenansicht); ändert sich Datum/Uhrzeit des neuen, zieht „verschoben auf …“ beim alten mit. Fahrzeug-Piktogramme nach Vorlage „Feuerwehr Piktogramme V2“ (LF, HLF, TLF, DLK, RW, GW-P, GW-L, MTW, ELW, KdoW, JF-Bus) in Liste, Details, Auswahl und Belegungsplan (Cache `dienstplan-v44`) |
| 09.12.2026 | Fahrzeuge verwalten: Admins legen Fahrzeuge unter Mehr → Verwaltung → Fahrzeuge selbst an – Bezeichnung (nach dem Anlegen fest, Buchungen verweisen darauf), Funkrufname, Piktogramm aus 11 Typen, weitere Schreibweisen für die Erkennung von Einträgen direkt aus Google; Reihenfolge änderbar; Entfernen nur ohne kommende Buchungen. Gespeichert in der Script-Eigenschaft `FAHRZEUGE_LISTE` (ohne sie gilt die bisherige Liste). Funkrufnamen in Filter-Menü und Buchungsdetails; Fahrzeug-Filter als eigenes Menü mit Piktogrammen; Fahrzeug-Symbol fährt nach links (Cache `dienstplan-v47`) |
| 09.12.2026 | Neue Piktogramme für Fahrzeuge, Navigation und Kategorien; Strich 1 px (Reiterleiste, Ansicht-Umschalter mit Icon, Fahrzeug-Piktogramm über dem Kürzel in der Fahrzeugwahl und klein im Label, Kategorie-Piktogramm in Chips, Details und Tabelle; Cache `dienstplan-v51`) |
| 09.12.2026 | Fahrzeuge als taktische Zeichen (`tz.js`, nach Jonas Köritz, CC BY 4.0; Schrift Roboto Slab), neue Navigations-Icons mit aktivem Zustand (Pille + Füllung statt dickerem Strich), Kategorie-Plaketten; Quellenhinweis unter „Mehr“ (Cache `dienstplan-v52`) |
| 09.12.2026 | Icons etwas kräftiger: Strich 1,5 px statt 1 px, weil sie auf dunklem Hintergrund kaum zu sehen waren (Cache `dienstplan-v53`) |
| 09.12.2026 | Kategorien ohne Piktogramm: Plaketten und Kategorie-Icons wieder entfernt, Kategorien nur mit Farbpunkt (Cache `dienstplan-v54`) |
| 10.12.2026 | Feinschliff Bewegung und Barrierefreiheit (Leitlinien Kapitel 13.1): Sheets schließen mit der iOS-Kurve in 220 ms (öffnen 380 ms, halbhoch → ganz 250 ms), schneller Wisch schließt, Hochziehen gedämpft; Karte beim Absagen mit Ease-out; Einblenden 140 ms; Druck-Feedback auch für Icon-Knöpfe, Vorlagen und Karten; Toast geht schneller und pausiert im Hintergrund; Hover nur mit Maus; Import-Balken über `scaleX`. Akzent „Dunkel“ `#d32f2f` (Kontrast), Chips, Reiter im Querformat und „Ansehen“ 44 px, vollständige Karten-Labels, Landmarken, `scroll-padding` (Cache `dienstplan-v55`) |
| 10.12.2026 | Taktische Zeichen: DLK mit drei Rädern (schwer), GW-P mit zwei Rädern (leicht) (Cache `dienstplan-v56`) |
| 11.12.2026 | Meine Einheiten (Schnittstelle 7.9, `Einheiten.gs`): je Gerät unter Mehr wählbar (1.–4. Gruppe, Zug 1/2, Atemschutz (AGT), MGA, Lehrgänge / Einteilung, ELW-Gruppe, Hygienegruppe, Ü50-Gruppe, Alters- und Ehrenabteilung, Ortskommando; Erkennung auch „Gruppe I–IV“, „alle:“ = für alle); Liste, Woche und Mitteilungen zeigen nur deren Termine und die für alle; Gruppe und Zug getrennt wählbar (mit der Gruppe wird ihr Zug vorausgewählt: Zug 1 = 1. + 2. Gruppe, Zug 2 = 3. + 4. Gruppe). Einheit eines Termins aus dem Titel erkannt oder im Formular unter „Für“ gewählt (Zusatzfeld `units`); Details zeigen „Für …“ (Cache `dienstplan-v57`) |
| 12.12.2026 | Einheiten konfigurierbar: Obergruppen mit Einträgen und Suchbegriffen pflegt der Admin unter Verwaltung → Einheiten (`saveUnits`, Script-Eigenschaft `EINHEITEN_V1`, Backup-Blatt „Einheiten“, `getData` → `unitGroups`); Vorgabe Einheiten · Führung · Lehrgänge · Atemschutz · Abteilungen; Erkennung über ganze Wörter, „\*“ für Wortanfang, „Nur am Titelanfang“; Auswahl je Obergruppe ganz an/aus; kein automatisches Mitwählen des Zugs mehr (Cache `dienstplan-v58`) |
| 14.12.2026 | Einheiten-Vorgabe überarbeitet: ohne „Führungskräfte“; Lehrgänge nur MGA und EM 07; neue Obergruppe „Veranstaltungen“ mit „Tradition“. Einträge können zusätzlich an der **Kategorie** erkannt werden (`cats`, Chips im Eintrag; Push merkt sich die Kategorie mit) (Cache `dienstplan-v59`) |
| 14.12.2026 | Einheiten modular: keine feste Vorgabe mehr im Code. Verwaltung → Einheiten schlägt vor, was im Kalender nach Einheiten aussieht (nummerierte Einheiten, Titelanfänge, Wörter auf -gruppe/-abteilung/-kommando, Kategorien, wiederkehrende Titel) – übernehmen, einzeln oder alle, oder ignorieren (`EINHEITEN_V1_IGNORIERT`, `unitIgnored`); „Termine ohne Einheit“ zum Durchsehen (Cache `dienstplan-v60`) |
| 14.12.2026 | Import erkennt Einheiten: Vorschau mit „Einheiten in dieser Datei“ (einzeln oder alle übernehmen) und Spalte „Für“; Hinweis nach dem Import (Cache `dienstplan-v61`) |
| 14.12.2026 | Kategorien werden nicht mehr als Einheiten vorgeschlagen: Kategorie = **was** ein Termin ist (Farbe), Einheit = **für wen** (Filter); von Hand lässt sich eine Kategorie weiter an einen Eintrag hängen (Cache `dienstplan-v62`) |
| 14.12.2026 | **Obergruppen = Kategorien** (Backend 8.0): Obergruppe hat Name + Farbe und legt Kategorie/Farbe fest, Eintrag = für wen; Obergruppen ohne Einträge für Termine für alle; Seite „Kategorien“ und Kategorie-Chips im Formular entfallen („Für wen / Art“); einmalige automatische Umstellung beim ersten Admin-Laden, Kalender wird im Hintergrund nachgezogen; Einträge ohne `cats` (Cache `dienstplan-v63`) |
| 14.12.2026 | Sheets: lange Listen scrollen (Inhalt wird nicht mehr gestaucht); „Termine ohne Einheit“: Titel ausblenden und wieder zeigen, ausgeblendete Titel fließen nicht in Vorschläge ein (Cache `dienstplan-v65`) |
| 15.12.2026 | **Kategorien und Einheiten wieder getrennt** (Backend 8.2): Obergruppe = Kategorie wird zurückgenommen – Kategorien sind wieder die eigene Liste (Verwaltung → Kategorien, `KATEGORIEN_V3`), **was** ein Termin ist; Einheiten nur noch **für wen** (Filter, Mitteilungen), Obergruppen ohne Farbe; Einträge werden nur am Titel erkannt (kein `cats` mehr). Rückschaltung beim ersten Laden (`unitsUndoCategories_`): `EINHEITEN_SIND_KATEGORIEN` wird gelöscht, Farben an den Obergruppen entfernt; Kategorien an den Terminen bleiben (Cache `dienstplan-v67`) |
| 15.12.2026 | **Beschreibung: Kategorie am Schluss** (Backend 8.3): In der Google-Beschreibung stehen zuerst Status-Hinweis und Beschreibung, die Zeile `Kategorie: …` zum Schluss; bestehende Termine werden einmalig im Hintergrund umgeschrieben (direkt in Google bearbeitete Beschreibungen ausgenommen). Details zeigen „Für alle“, wenn ein Termin keiner Einheit zugeordnet ist (Cache `dienstplan-v68`) |
| 15.12.2026 | **Neue Fahrzeug-Piktogramme**: eigenes Silhouetten-Set (`fzpics.js`) statt der taktischen Zeichen; Bezeichnung unter dem Bild auf Karten, im Belegungsplan und im Formular; `tz.js`, Roboto Slab und Quellenhinweis entfernt (Cache `dienstplan-v69`) |
| 15.12.2026 | Symbolfahrzeug ELW für Reiter „Fahrzeuge“ und Menüs (statt Strich-Icon nach dem taktischen Zeichen); Liste/Woche/Tabelle ohne Füllung im aktiven Zustand (Cache `dienstplan-v73`) |
| 15.12.2026 | **PDF neu gestaltet**: je Monat ein Block mit rotem Monatsnamen und Terminzahl; Datum nur beim ersten Termin eines Tages, Linien nur zwischen Tagen, Wochenenden leicht hinterlegt; Titel fett, darunter klein und grau Beschreibung und Ort (Spalte „Ort“ entfällt); Kategorie mit Farbpunkt. Seitenumbruch selbst berechnet: ein Tag wird nie getrennt, kein Monatsname allein am Seitenende, Fortsetzungen („Februar 2027 (Fortsetzung)“) mit mindestens drei Terminen, ein Monat beginnt oben auf einer neuen Seite, wenn er dort ganz Platz hat und hier weniger als ein Drittel frei ist (Cache `dienstplan-v74`) |
| 15.12.2026 | **PDF-Filter**: Schalter „Serientermine mitdrucken“ (Standard aus) und Auswahl der Einheiten (Chips je Obergruppe, Standard alle; Termine für alle immer dabei). Die Auswahl merkt sich das Gerät (`dienstplan.pdfFilter`); im PDF-Kopf steht, was fehlt („ohne Serientermine · ohne Alters- und Ehrenabteilung“) (Cache `dienstplan-v75`) |
| 15.12.2026 | Import-Vorschau: Spalte „Hinweis“ breiter (260–360 px), nur der Vorschau-Schritt bis 1320 px breit (Datei, Spalten und Import in der normalen, mittigen Seitenbreite), Spalte „Ort“ nur, wenn die Datei Orte enthält – der Hinweis wird nicht mehr abgeschnitten; Schritt „Spalten“: Bezeichnung links, Auswahl rechts, Beispielwert klein darunter („z. B. …“), Knöpfe bündig mit der Auswahl; auf dem Handy schmale Bezeichnungsspalte und Schrittleiste in einer Zeile. Hinweistexte korrigiert: Kategorie steht in der letzten Zeile der Beschreibung, Einheiten werden nur am Titel erkannt (Cache `dienstplan-v80`) |
| 15.12.2026 | **Farbe bei Freigabe** (Backend 8.4): Google lässt beim Verschieben aus dem Entwürfe-Kalender die Terminfarbe fallen; die Freigabe setzt danach Kategorie- bzw. Statusfarbe neu. Bereits freigegebene Termine ohne Farbe werden einmalig im Hintergrund nachgezogen (`BESCHREIBUNG_AUFBAU` = '3') |
| 15.12.2026 | Tabelle: Knopf „Exportieren“ ersetzt durch Menü **„Daten“** (nur Admin) mit „Exportieren“ (Termine wie gefiltert, Excel oder CSV) und „Termine importieren“; Tastatur: Pfeile, Pos1/Ende, Esc, Klick daneben schließt. Unter Mehr → Verwaltung steht „Termine importieren“ nur noch, wo es keine Tabelle gibt (schmaler als 768 px) (Cache `dienstplan-v82`) |
| 17.12.2026 | Installations-Hinweis iPhone/Safari: neuer erster Schritt „Tippe unten in der Adressleiste auf ☰ (je nach Ansicht auch ···)“, erst danach „Teilen“ – in der aktuellen Safari-Leiste ist „Teilen“ nicht direkt sichtbar (Cache `dienstplan-v83`) |
| 17.12.2026 | **Anmeldung einfacher** (Backend 8.5): Mehr → „Auf anderem Gerät anmelden“ mit QR-Code, Kopieren und Teilen; Admin kann persönlichen Codes einen neuen Link geben (`rotateCode`, ID und Mitteilungen bleiben, eigener Code wird auf dem Gerät übernommen); QR-Code auch nach dem Erstellen; Anmeldeseite mit „Code vergessen?“ und erkennt eingefügte Links; Antworten melden `team` (Mannschafts-Code). QR-Bibliothek `vendor/qrcode.js` (qrcode-generator 1.4.4, MIT) (Cache `dienstplan-v84`) |
| 17.12.2026 | **Anmeldename und Kennwort** (Backend 9.0, `Konten.gs`): persönliche Zugänge mit Kennwort statt Code, Einrichtungs-Link `#setup=` (einmalig, 14 Tage, auch zum Zurücksetzen), signierte Geräte-Anmeldung (365 Tage, erneuert sich), Sperre nach 5 Fehlversuchen, Kennwort ändern / überall abmelden, Admin-Seite „Zugänge“ mit Stand je Person, harter Schnitt „Persönliche Codes abschalten“ (Mannschafts-Link bleibt); Code-Speicher gestückelt; `rotateCode` entfällt (Cache `dienstplan-v85`) |
| 17.12.2026 | **Stichtag für persönliche Codes** (Backend 9.1): Admin legt unter Zugänge einen Stichtag fest; bis dahin werden alle Code-Nutzer beim Öffnen gebeten, ein Kennwort festzulegen ([Später] einmal am Tag, letzte 7 Tage Pflicht); ab dem Stichtag gelten persönliche Codes automatisch nicht mehr (Cache `dienstplan-v86`) |
| 17.12.2026 | Zugänge: [Person hinzufügen] als Knopf unter der Personenliste (der schwebende Knopf war ausgeblendet) (Cache `dienstplan-v87`) |
| 17.12.2026 | Installations-Anleitung erscheint nach jeder neuen Anmeldung wieder (Abmelden, Anmelde-Link mit anderem Code, Anmeldeseite) – vorher blieb sie aus, wenn auf dem Gerät schon jemand angemeldet gewesen war (z. B. Mannschaft) (Cache `dienstplan-v88`) |
| 17.12.2026 | Installations-Anleitung: jeder Schritt zeigt rechts groß das gesuchte Symbol (☰, Teilen, Zum Home-Bildschirm, ⋮), Symbole im Text rot umrandet; nach „Verstanden“ erscheint in der Terminliste der Streifen „Als App installieren · [Anleitung] · ✕“ (✕ blendet 14 Tage aus, `dienstplan.installBarHidden`), nur auf Handys und solange nicht installiert; Android-Hinweis für WhatsApp & Co. (Cache `dienstplan-v89`) |
| 17.12.2026 | Installations-Anleitung auf Handys im Browser bei jedem Öffnen (auch beim Zurückwechseln in den Tab), höchstens alle 6 Stunden (`dienstplan.installShownAt`); unten „Nicht mehr anzeigen – ich bleibe im Browser“ (`installSeen = never`, dann nur noch Streifen und Mehr); am Rechner weiter nur einmal (Cache `dienstplan-v90`) |
| 17.12.2026 | **Start-Animation** (nur installierte App): roter Hintergrund wie die Anmeldung, Logo federt herein, Haken zeichnet sich, „DIENSTPLAN · AchtzehnZwo · Feuerwehr Wildeshausen“ gleitet herein; ~1,25 s, dann weiches Ausblenden (Logo zoomt leicht). Reines CSS in `index.html` (steht sofort), Sicherheitsnetz 3 s, bei „Bewegung reduzieren“ ohne Bewegung (0,5 s). Statusleiste währenddessen rot, Fragen (Mitteilungen, Kennwort) erst danach; Schriften per `preload`; Manifest `background_color` rot (Android-Startbild ohne Farbsprung). Test im Browser mit `?splash=1` (Cache `dienstplan-v91`) |
| 17.12.2026 | Start-Animation: Übergang zur App weicher – Inhalt (eigene Hülle `.splash-inner`) gleitet leicht nach oben und verblasst, danach blendet der rote Grund aus (nur opacity/transform), Seitenhintergrund bleibt in der Theme-Farbe, Statusleiste wechselt erst am Ende, frische Daten werden erst nach der Animation eingesetzt (Cache `dienstplan-v92`) |
| 17.12.2026 | Start-Animation: Ausblenden langsamer als echte Blende – Inhalt 0,7 s (Bewegung 0,95 s), roter Grund 0,9 s ab 0,25 s, zusammen ~1,15 s (Cache `dienstplan-v93`) |
| 17.12.2026 | Start-Animation: Statusleiste und Systemleiste unten (`theme-color`) blenden im Takt der Blende von Rot zur App-Farbe über (Schritt für Schritt per requestAnimationFrame), statt am Ende umzuschalten (Cache `dienstplan-v94`) |
| 17.12.2026 | Start-Animation: roter Rand oben/unten behoben – Splash-Grundfarbe selbst blendet aus (Verlauf als eigene Ebene), Seitenhintergrund läuft im selben Takt von Rot zur App-Farbe (Safari färbt seine Leisten danach) (Cache `dienstplan-v95`) |
| 17.12.2026 | Start-Animation: Leistenfarbe und roter Seitenhintergrund nur in der installierten App (`html.splash-bar`) – Safari im Browser hielt die rote Leiste sonst fest (Test mit `?splash=1` zeigt nur die Animation) (Cache `dienstplan-v96`) |
| 17.12.2026 | Start-Animation: Leistenfarbe (`theme-color`) wird nicht mehr verändert – das iPhone übernimmt sie beim Start der installierten App und hielt die rote Leiste fest; Statusleiste bleibt von Anfang an in der App-Farbe (Cache `dienstplan-v97`) |
| 18.12.2026 | Start-Animation hell: Grund in der App-Farbe (`var(--bg)`, folgt Hell/Dunkel), rotes Logo-Feld mit weißem Symbol, Schriftzug in Akzentfarbe; Manifest `background_color`/`theme_color` `#f4f3f0` – das iPhone hielt das Rot für die Statusleiste fest (Cache `dienstplan-v98`) |
| 18.12.2026 | **Anleitung** unter Mehr → Hilfe: alle Funktionen Schritt für Schritt, nach Rolle gefiltert, mit Suche (`help.js`, Cache `dienstplan-v99`) |
| 19.12.2026 | Leistenfarbe (`theme-color`) steht nicht mehr fest im HTML, sondern wird vom Kopf-Skript gleich in der Theme-Farbe angelegt – das iPhone hielt den hellen Startwert fest, bei Dunkel/Blau blieb oben ein heller Rand (Cache `dienstplan-v100`) |
| 20.12.2026 | **Monatsansicht** (Raster mit Punkten bzw. Kurztiteln, Termine des gewählten Tags darunter, Wischen wechselt den Monat) und **Termin kopieren** aus den Details; Anleitung ergänzt (Cache `dienstplan-v101`) |
| 24.12.2026 | **Ruhigeres Erscheinungsbild:** Monats- und Wochentagsüberschriften ohne Versalien, Kategorie und Serie als schlichter Text statt Pille, kein „Aktiv“-Abzeichen mehr in den Details, neutraler Fokusrahmen in Formularfeldern, leere Wochentage leiser, Hinweise über der Liste kompakter, breitere Spalte ab 1024 px, Zähler in der Desktop-Leiste neben dem Wort (Cache `dienstplan-v102`) |
