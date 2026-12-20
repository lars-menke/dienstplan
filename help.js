/* Anleitung – eigene Seite unter Mehr → Hilfe (openPage('help')).
 * Zeigt nur, was die eigene Rolle auch nutzen kann; Suche filtert die Themen.
 * Inhalte hier pflegen, wenn sich die App ändert (Spezifikation Kapitel 9.15). */

/** Kleines Symbol im Text – so sieht der Knopf in der App aus. */
const hIc = (name, size = 16) => `<span class="kbd-ic" aria-hidden="true">${icon(name, size)}</span>`;

/** Wer darf was – für die Auswahl der Themen. */
function helpWho() {
  const admin = can('admin') && !!ROLE_RANK[state.role];
  return {
    read: true,
    write: can('write'),
    admin,
    book: admin || !!state.canBook,
    account: !!state.account,
    team: !!state.team,
    wide: tableAllowed(),
  };
}

const HELP_GROUPS = [
  ['start', 'Erste Schritte'],
  ['look', 'Dienstplan ansehen'],
  ['edit', 'Termine pflegen'],
  ['fz', 'Fahrzeuge'],
  ['more', 'Mitteilungen, Ausgabe und Darstellung'],
  ['admin', 'Verwaltung (Admin)'],
  ['faq', 'Wenn etwas nicht klappt'],
];

/** Alle Themen; `who` entscheidet, ob es für diese Person angezeigt wird. */
function helpTopics(w) {
  return [
    /* ---------- Erste Schritte ---------- */
    {
      id: 'aufbau', group: 'start', icon: 'navDienstplan', title: 'So ist die App aufgebaut',
      body: `<p>Unten (am Laptop oben) liegt die Leiste mit drei Bereichen:</p>
        <ul>
          <li><b>Dienstplan</b> – alle Termine als Liste, Woche, Monat${w.wide ? ' oder Tabelle' : ''}.</li>
          <li><b>Fahrzeuge</b> – wann welches Fahrzeug belegt ist${w.book ? ' und Fahrzeuge anfragen' : ''}.</li>
          <li><b>Mehr</b> – deine Einstellungen: Einheiten, Mitteilungen, PDF, Darstellung${w.admin ? ', Verwaltung' : ''} und diese Anleitung.</li>
        </ul>
        <p>Oben rechts: ${hIc('refresh')} lädt neu${w.write || w.book ? `, ${hIc('plus')} legt einen neuen Termin bzw. eine Fahrzeug-Anfrage an` : ''}.</p>
        <p>Die Termine kommen direkt aus dem Google Kalender der Feuerwehr. Was hier steht, sieht die ganze Mannschaft genauso.</p>`,
    },
    {
      id: 'install', group: 'start', icon: 'download', title: 'Als App auf den Home-Bildschirm',
      body: `<p>Installiert startet der Dienstplan wie eine richtige App: ohne Adressleiste, schneller, auch ohne Netz – und nur so bekommst du auf dem iPhone Mitteilungen.</p>
        <ol>
          <li>Unter <b>Mehr → App installieren</b> steht die Anleitung für dein Gerät.</li>
          <li>iPhone: in Safari ${hIc('menuLines')} bzw. ${hIc('share')} <b>Teilen</b> → <b>Zum Home-Bildschirm</b>.</li>
          <li>Android: im Chrome-Menü ${hIc('menuDots')} → <b>App installieren</b>.</li>
        </ol>
        <p class="help-hint">Nach dem Installieren meldest du dich in der App einmal neu an – sie hat ihren eigenen Speicher.</p>
        ${typeof platformInfo === 'function' && !platformInfo().standalone ? `<button class="btn small" type="button" data-help-act="install">${icon('download', 18)}Anleitung für dieses Gerät</button>` : ''}`,
    },
    {
      id: 'anmelden', group: 'start', icon: 'key', title: 'Anmelden und Kennwort',
      body: w.team
        ? `<p>Du bist über den <b>Mannschafts-Link</b> angemeldet. Damit kannst du alle Termine und die Fahrzeugbelegung ansehen.</p>
           <p>Auf einem weiteren Gerät öffnest du einfach denselben Link noch einmal – oder unter <b>Mehr → Auf anderem Gerät anmelden</b> den QR-Code scannen.</p>`
        : `<p>Persönliche Zugänge melden sich mit <b>Anmeldename und Kennwort</b> an – auf jedem Gerät, ohne Code.</p>
          <ul>
            <li>Neue Personen bekommen vom Admin einen <b>Einrichtungs-Link</b>. Darüber legen sie Anmeldenamen und Kennwort selbst fest. Der Link gilt einmal und 14 Tage.</li>
            <li><b>Mehr → Kennwort ändern</b>${w.account ? '' : ' (bzw. <b>Kennwort festlegen</b>, solange du noch mit Code angemeldet bist)'}.</li>
            <li>Handy verloren? <b>Mehr → Auf allen anderen Geräten abmelden</b>.</li>
            <li>Kennwort vergessen? Der Admin schickt dir unter Zugänge einen neuen Link.</li>
          </ul>`,
    },

    /* ---------- Dienstplan ansehen ---------- */
    {
      id: 'liste', group: 'look', icon: 'viewListe', title: 'Liste',
      body: `<p>Die Liste beginnt mit <b>Heute</b>, danach <b>Diese Woche</b>, der Rest des Monats und die folgenden Monate. Der heutige Termin ist farbig umrandet.</p>
        <ul>
          <li><b>Vergangene Termine</b> ganz oben klappt frühere Monate auf.</li>
          <li>Antippen öffnet die <b>Details</b> mit Ort, Zeit, Beschreibung und für wen der Termin ist.</li>
          <li>Kleine Kennzeichen an der Karte: Kategorie (Farbpunkt), ${hIc('series', 14)} Serie, „Verschoben auf …“.</li>
        </ul>`,
    },
    {
      id: 'woche', group: 'look', icon: 'viewWoche', title: 'Woche',
      body: `<p>Oben der Streifen Mo–So: Punkte zeigen, an welchem Tag etwas ist. Darunter alle sieben Tage untereinander.</p>
        <ul>
          <li><b>Waagerecht wischen</b> oder ‹ › wechselt die Woche.</li>
          <li>Tag antippen springt zu diesem Tag, <b>Heute</b> zurück zur aktuellen Woche.</li>
          ${w.write ? '<li>Ein neuer Termin übernimmt den gewählten Tag als Datum.</li>' : ''}
        </ul>`,
    },
    {
      id: 'monat', group: 'look', icon: 'viewMonat', title: 'Monat',
      body: `<p>Der ganze Monat auf einen Blick. Am Handy zeigen Punkte, an welchem Tag etwas ist, am Tablet und Laptop stehen die Titel direkt im Kästchen.</p>
        <ul>
          <li>Tag antippen – darunter stehen die Termine dieses Tags. Antippen öffnet die Details.</li>
          <li><b>Waagerecht wischen</b> oder ‹ › wechselt den Monat, <b>Heute</b> springt zurück.</li>
          ${w.write ? '<li>Ein neuer Termin übernimmt den gewählten Tag als Datum.</li>' : ''}
        </ul>`,
    },
    {
      id: 'suche', group: 'look', icon: 'search', title: 'Suchen',
      body: `<p>Das Suchfeld über der Liste durchsucht Titel, Ort, Beschreibung und Kategorie – auch vergangene Termine. Zum Beispiel „Atemschutz“ oder „Schulungsraum“.</p>`,
    },
    {
      id: 'status', group: 'look', icon: 'info', title: 'Abgesagt, verschoben, Serie – was bedeutet was?',
      body: `<ul>
          <li><b>Abgesagt:</b> Der Termin bleibt sichtbar, ist aber durchgestrichen und grau. So weiß jeder, dass er ausfällt.</li>
          <li><b>Verschoben:</b> Der alte Termin zeigt „Verschoben auf …“, am neuen Datum steht der neue Termin mit „vom … verschoben“.</li>
          <li><b>Serie</b> ${hIc('series', 14)}: wiederholt sich regelmäßig, z. B. jeden 1. Samstag im Monat.</li>
          ${w.write ? '<li><b>✎ Entwurf</b> (violett, gestrichelt): vorbereitet, für die Mannschaft noch nicht sichtbar.</li>' : ''}
          <li><b>Neu / Geändert:</b> Seit deinem letzten Besuch neue oder geänderte Termine sind markiert. Die Leiste „3 neu · 1 geändert“ zeigt mit <b>Nur Neues</b> nur diese.</li>
        </ul>`,
    },
    {
      id: 'einheiten', group: 'look', icon: 'user', title: 'Nur meine Termine: Meine Einheiten',
      body: `<p>Unter <b>Mehr → Meine Einheiten</b> wählst du, welche Gruppen dich betreffen – z. B. 1. Gruppe und Zug 1. Mehrere sind möglich.</p>
        <ul>
          <li>Du siehst dann nur deren Termine <b>und alle Termine, die für alle sind</b> (Dienstversammlung, Sonderdienst …).</li>
          <li>Über der Liste steht „Nur 1. Gruppe + Termine für alle · Ändern“.</li>
          <li>Mitteilungen und Erinnerungen richten sich auch danach.</li>
          <li>Die Auswahl gilt nur auf diesem Gerät. <b>Alle Termine zeigen</b> hebt sie auf.</li>
        </ul>`,
    },
    {
      id: 'laden', group: 'look', icon: 'refresh', title: 'Aktualisieren und offline',
      body: `<ul>
          <li>Die App lädt beim Öffnen von selbst. Von Hand: ${hIc('refresh')} oben, oder ganz oben in der Liste <b>nach unten ziehen und kurz halten</b>.</li>
          <li>Unter dem Titel steht der Stand, z. B. „✓ Im Kalender · Stand 08:31“.</li>
          <li>Ohne Netz zeigt die App den letzten Stand mit gelbem Hinweis „Offline“. Ändern geht dann nicht.</li>
        </ul>`,
    },

    /* ---------- Termine pflegen ---------- */
    {
      id: 'neu', group: 'edit', icon: 'plus', title: 'Termin anlegen', who: w.write,
      body: `<ol>
          <li>${hIc('plus')} oben rechts tippen.</li>
          <li>Eine <b>Vorlage</b> wählen (Übungsdienst, Gruppendienst, Besprechung) – füllt Titel, Zeit, Ort und Kategorie vor.</li>
          <li>Titel, Datum und Zeit prüfen, <b>Kategorie</b> antippen.</li>
          <li><b>Anlegen</b> – der Termin steht sofort im Google Kalender.</li>
        </ol>
        <p><b>Für</b> (Einheiten): wird aus dem Titel erkannt, z. B. „Gruppendienst 1. Gruppe“ → 1. Gruppe. Antippen legt es selbst fest. Termine für die ganze Wehr bekommen <b>Alle</b> – sonst sieht sie nur, wer diese Einheit gewählt hat.</p>
        <p><b>Kategorie oder Einheit?</b> Die Kategorie sagt, <i>was</i> es ist (Übung, Besprechung … – gibt die Farbe). Die Einheit sagt, <i>für wen</i>.</p>
        ${w.admin ? '<p>Admins können mit <b>Als Entwurf anlegen</b> erst vorbereiten und später freigeben.</p>' : ''}`,
    },
    {
      id: 'serie', group: 'edit', icon: 'series', title: 'Wiederkehrende Termine (Serie)', who: w.write,
      body: `<p>Im Formular unter <b>Wiederholung</b>: täglich, wöchentlich (Wochentage wählbar), monatlich („am 1. Samstag“, auch „2. + 4. Dienstag“) oder jährlich – jeweils „alle n …“, mit oder ohne Ende.</p>
        <p>Darunter steht in Klartext, was herauskommt, z. B. „Jeden Monat am 1. Samstag“. Passt das Datum nicht zur Regel, wird es auf den ersten passenden Tag gelegt.</p>`,
    },
    {
      id: 'absagen', group: 'edit', icon: 'ban', title: 'Absagen', who: w.write,
      body: `<ul>
          <li><b>Schnell:</b> In der Liste die Karte <b>nach links wischen</b>. Danach erscheint kurz <b>Rückgängig</b>.</li>
          <li>Oder Termin öffnen → <b>Absagen</b> → bestätigen.</li>
          <li>Der Termin bleibt sichtbar, als „Abgesagt“. <b>Wieder aktivieren</b> in den Details macht es rückgängig.</li>
        </ul>`,
    },
    {
      id: 'verschieben', group: 'edit', icon: 'arrowRight', title: 'Verschieben', who: w.write,
      body: `<ul>
          <li>Karte <b>nach rechts wischen</b> oder in den Details <b>Verschieben</b>.</li>
          <li>Schnellwahl <b>+1 Woche</b>, <b>+2 Wochen</b> oder anderer Tag, Uhrzeit anpassen.</li>
          <li>Der alte Termin bleibt als „Verschoben auf …“ stehen, der neue wird automatisch angelegt.</li>
        </ul>`,
    },
    {
      id: 'kopieren', group: 'edit', icon: 'copy', title: 'Termin kopieren', who: w.write,
      body: `<ol>
          <li>Termin öffnen → <b>Kopieren</b>.</li>
          <li>Alles ist übernommen – Titel, Zeit, Ort, Kategorie, Für und Beschreibung. Nur noch das <b>neue Datum</b> wählen.</li>
          <li><b>Anlegen</b>.</li>
        </ol>
        <p>Die Kopie ist ein eigener, neuer Termin. Eine Wiederholung (Serie) wird nicht mitkopiert – bei Bedarf neu wählen.</p>`,
    },
    {
      id: 'bearbeiten', group: 'edit', icon: 'pencil', title: 'Bearbeiten und löschen', who: w.write,
      body: `<ul>
          <li>Termin öffnen → <b>Bearbeiten</b> → ändern → <b>Speichern</b>.</li>
          <li>Unten in den Details steht, wer zuletzt geändert hat.</li>
          ${w.admin ? '<li><b>Löschen</b> (nur Admin) entfernt den Termin aus dem Kalender. Er wird vorher gesichert und kann zurückgeholt werden. Für die Mannschaft ist <b>Absagen</b> meist besser – dann sieht jeder, dass er ausfällt.</li>' : '<li>Löschen kann nur ein Admin. Absagen reicht meistens – dann sieht jeder, dass der Termin ausfällt.</li>'}
        </ul>`,
    },
    {
      id: 'tabelle', group: 'edit', icon: 'viewTabelle', title: 'Tabelle (Tablet und Laptop)', who: w.write,
      body: `<p>Ab Tablet-Breite gibt es neben Liste und Woche die <b>Tabelle</b> – praktisch, um viele Termine auf einmal zu pflegen.</p>
        <ul>
          <li>In eine Zelle klicken (Titel, Ort, Datum, Zeit, Kategorie) und direkt ändern. Enter speichert, Esc bricht ab.</li>
          <li>Kästchen links (Shift+Klick für einen Bereich) wählen mehrere Termine: dann unten <b>Absagen</b>, <b>Wieder aktivieren</b>, <b>Kategorie setzen</b>${w.admin ? ', <b>Löschen</b>, <b>Freigeben</b>' : ''}.</li>
          <li>Spaltenkopf sortiert, oben filtern nach Zeitraum, Kategorie und Status.</li>
          ${w.admin ? '<li>Menü <b>Daten</b>: Termine als Excel/CSV <b>exportieren</b> oder <b>importieren</b>.</li>' : ''}
        </ul>
        ${w.wide ? '' : '<p class="help-hint">Auf diesem Gerät ist der Bildschirm dafür zu schmal.</p>'}`,
    },
    {
      id: 'entwurf', group: 'edit', icon: 'pencil', title: 'Entwürfe', who: w.write,
      body: `<p>Entwürfe sind vorbereitete Termine (z. B. der Plan fürs nächste Jahr), die die Mannschaft <b>noch nicht sieht</b>. Sie sind violett und gestrichelt.</p>
        ${w.admin
          ? `<ul><li>Anlegen: im Formular <b>Als Entwurf anlegen</b>, beim Import ist es voreingestellt.</li>
             <li>Freigeben: oben in der Liste <b>Freigeben…</b> (alle auf einmal) oder einzeln in den Details.</li></ul>`
          : '<p>Du kannst Entwürfe ansehen und bearbeiten. Freigeben macht ein Admin.</p>'}`,
    },

    /* ---------- Fahrzeuge ---------- */
    {
      id: 'fz-sehen', group: 'fz', icon: 'navFahrzeuge', title: 'Fahrzeugbelegung ansehen',
      body: `<ul>
          <li>Reiter <b>Fahrzeuge</b>: alle Buchungen ab heute, nach Tagen.</li>
          <li><b>Belegungsplan</b> zeigt eine Woche als Raster – freie Zeiten auf einen Blick.</li>
          <li>Oben <b>Alle Fahrzeuge</b> antippen, um nur ein Fahrzeug zu sehen.</li>
          <li>Gestrichelt = angefragt, noch nicht bestätigt.</li>
        </ul>`,
    },
    {
      id: 'fz-anfragen', group: 'fz', icon: 'plus', title: w.admin ? 'Fahrzeug buchen' : 'Fahrzeug anfragen', who: w.book,
      body: `<ol>
          <li>Im Reiter Fahrzeuge ${hIc('plus')} tippen.</li>
          <li>Fahrzeug(e) wählen, Datum, Zeit, Zweck und wer reserviert.</li>
          <li>${w.admin ? '<b>Buchen</b> – gilt sofort.' : '<b>Anfragen</b> – ein Admin bestätigt oder lehnt ab. Mit Mitteilungen erfährst du es sofort.'}</li>
        </ol>
        <p>Ist ein Fahrzeug zu der Zeit schon belegt, sagt die App das gleich. Doppelbuchungen sind nicht möglich.</p>
        ${w.admin ? '' : '<p>Unter <b>Meine</b> stehen deine Anfragen. Solange sie offen sind, kannst du sie ändern oder zurückziehen.</p>'}`,
    },
    {
      id: 'fz-bestaetigen', group: 'fz', icon: 'check', title: 'Anfragen bestätigen', who: w.admin,
      body: `<p>Offene Anfragen zeigt die Leiste „n Anfragen warten“ bzw. der Filter <b>Offen</b>. Anfrage öffnen → <b>Bestätigen</b> oder <b>Ablehnen</b> (mit Grund). Die anfragende Person bekommt eine Mitteilung, wenn sie sie eingeschaltet hat.</p>`,
    },

    /* ---------- Mitteilungen, Ausgabe, Darstellung ---------- */
    {
      id: 'push', group: 'more', icon: 'bell', title: 'Mitteilungen',
      body: `<p>Unter <b>Mehr → Mitteilungen</b> einschalten. Dann bekommst du:</p>
        <ul>
          <li><b>Änderungen am Dienstplan</b> – neue, geänderte und abgesagte Termine.</li>
          <li><b>Erinnerung</b> am Vorabend oder 2 Stunden vorher (Serientermine ausgenommen).</li>
          ${w.book ? `<li><b>${w.admin ? 'Fahrzeug-Anfragen' : 'Meine Fahrzeug-Anfragen'}</b> – ${w.admin ? 'neue Anfragen zum Bestätigen' : 'wenn bestätigt oder abgelehnt wird'}.</li>` : ''}
        </ul>
        <p>Mit <b>Meine Einheiten</b> kommen nur Mitteilungen für deine Gruppen und für alle.</p>
        <p class="help-hint">iPhone/iPad: Mitteilungen gibt es nur in der installierten App (Home-Bildschirm). Mit <b>Test-Mitteilung senden</b> prüfst du, ob alles ankommt.</p>`,
    },
    {
      id: 'pdf', group: 'more', icon: 'note', title: 'Dienstplan als PDF',
      body: `<p><b>Mehr → Dienstplan als PDF</b>: Zeitraum (Monat, Quartal, Halbjahr oder eigene Daten), Kategorie und ob abgesagte Termine, Serien und Beschreibungen mit drauf sollen. Ergebnis zum Ausdrucken oder Weiterschicken – z. B. für den Aushang.</p>`,
    },
    {
      id: 'darstellung', group: 'more', icon: 'moon', title: 'Hell, Dunkel, Blau',
      body: `<p><b>Mehr → Darstellung</b>: <b>Auto</b> folgt dem Handy (tagsüber hell, abends dunkel), außerdem Hell, Dunkel und Blau (Nachtblau mit Signalgelb). Gilt nur auf diesem Gerät.</p>`,
    },
    {
      id: 'geraet', group: 'more', icon: 'phone', title: 'Auf einem weiteren Gerät anmelden',
      body: w.account
        ? `<p>Einfach die App auf dem anderen Gerät öffnen und mit <b>Anmeldename und Kennwort</b> anmelden.</p>`
        : `<p><b>Mehr → Auf anderem Gerät anmelden</b> zeigt einen QR-Code. Mit dem anderen Handy scannen – fertig. Oder den Link schicken.</p>`,
    },

    /* ---------- Verwaltung (Admin) ---------- */
    {
      id: 'zugaenge', group: 'admin', icon: 'key', title: 'Zugänge: Personen und Mannschafts-Link', who: w.admin,
      body: `<p><b>Mehr → Verwaltung → Zugänge</b></p>
        <ul>
          <li><b>Person hinzufügen</b> (unten): Name, Rolle (Lesen, Schreiben, Admin), ggf. <b>Fahrzeuge buchen</b> → es entsteht ein Einrichtungs-Link mit QR-Code. Teilen – die Person legt Anmeldenamen und Kennwort selbst fest.</li>
          <li>Der Punkt vor dem Namen zeigt den Stand: grün = Kennwort, gelb = Einrichtung offen, Ring = nur alter Code, grau = noch nichts.</li>
          <li>Person antippen: Rolle ändern, <b>Kennwort zurücksetzen (Link)</b>, auf allen Geräten abmelden, sperren oder löschen.</li>
          <li><b>Mannschafts-Link:</b> ein gemeinsamer Link nur zum Ansehen. Neu erzeugen macht den alten ungültig.</li>
          <li><b>Umstellung auf Kennwort:</b> Stichtag festlegen – danach gelten alte persönliche Codes nicht mehr. Wer noch keins hat, wird vorher erinnert.</li>
        </ul>`,
    },
    {
      id: 'kategorien', group: 'admin', icon: 'tags', title: 'Kategorien', who: w.admin,
      body: `<p><b>Mehr → Verwaltung → Kategorien</b>: Name und Farbe. Die Farbe bekommt der Termin auch im Google Kalender. Umbenennen ändert alle Termine mit. Löschen geht erst, wenn kein Termin sie mehr nutzt.</p>`,
    },
    {
      id: 'einheiten-admin', group: 'admin', icon: 'user', title: 'Einheiten einrichten', who: w.admin,
      body: `<p><b>Mehr → Verwaltung → Einheiten</b> legt fest, was unter „Meine Einheiten“ zur Auswahl steht.</p>
        <ul>
          <li><b>Im Kalender gefunden:</b> Die App schlägt aus den Titeln Einheiten vor (1. Gruppe, Zug 1, Ortskommando …). <b>Übernehmen</b> oder <b>Ignorieren</b>.</li>
          <li>Obergruppen (z. B. Gruppen, Züge, Führung) ordnen die Einträge. Jeder Eintrag hat <b>Suchbegriffe</b>, an denen Termine erkannt werden. Die Vorschau zeigt sofort, welche Termine dazugehören.</li>
          <li><b>Termine ohne Einheit</b> gelten für alle. Dort siehst du, ob etwas fehlt.</li>
        </ul>`,
    },
    {
      id: 'fahrzeuge-admin', group: 'admin', icon: 'navFahrzeuge', title: 'Fahrzeuge verwalten', who: w.admin,
      body: `<p><b>Mehr → Verwaltung → Fahrzeuge</b>: Bezeichnung, Funkrufname, Bild und weitere Schreibweisen (damit Einträge direkt aus Google erkannt werden). Reihenfolge änderbar, entfernen nur ohne kommende Buchungen.</p>`,
    },
    {
      id: 'import', group: 'admin', icon: 'download', title: 'Termine importieren und exportieren', who: w.admin,
      body: `<ul>
          <li><b>Importieren:</b> Excel, CSV oder ICS. Spalten zuordnen, Vorschau prüfen (⚠ = vielleicht schon vorhanden), dann importieren – standardmäßig als <b>Entwurf</b>. Eine Vorlage zum Ausfüllen gibt es im ersten Schritt.</li>
          <li><b>Exportieren:</b> in der Tabelle über <b>Daten → Exportieren</b> – genau die sichtbaren bzw. ausgewählten Termine.</li>
          <li>Tipp fürs neue Jahr: Vorjahr exportieren, Daten in Excel anpassen, wieder importieren, prüfen, freigeben.</li>
        </ul>
        ${w.wide ? '' : '<p class="help-hint">Am Handy: Mehr → Verwaltung → Termine importieren. Export gibt es nur in der Tabelle.</p>'}`,
    },

    /* ---------- Wenn etwas nicht klappt ---------- */
    {
      id: 'faq-alt', group: 'faq', icon: 'wifiOff', title: 'Termine sind nicht aktuell',
      body: `<p>Oben ${hIc('refresh')} tippen oder in der Liste nach unten ziehen. Steht dort „Offline“, hat das Gerät gerade kein Netz. Änderungen direkt im Google Kalender sind nach dem Neuladen da.</p>`,
    },
    {
      id: 'faq-fehlt', group: 'faq', icon: 'eye', title: 'Ein Termin fehlt',
      body: `<ul>
          <li>Prüfe <b>Meine Einheiten</b>: Dann siehst du nur deine Gruppen und Termine für alle. Über der Liste steht der Hinweis mit <b>Ändern</b>.</li>
          <li>Vergangene Termine liegen hinter <b>Vergangene Termine</b> ganz oben.</li>
          <li>Entwürfe sieht die Mannschaft erst nach dem Freigeben.</li>
        </ul>`,
    },
    {
      id: 'faq-push', group: 'faq', icon: 'bellOff', title: 'Mitteilungen kommen nicht',
      body: `<ul>
          <li>iPhone: nur in der installierten App vom Home-Bildschirm.</li>
          <li>In den Einstellungen des Handys müssen Mitteilungen für die App erlaubt sein.</li>
          <li><b>Mehr → Mitteilungen → Test-Mitteilung senden</b>. Kommt sie nicht, Schalter einmal aus- und wieder einschalten.</li>
        </ul>`,
    },
    {
      id: 'faq-login', group: 'faq', icon: 'key', title: 'Abgemeldet oder Kennwort vergessen',
      body: `<p>Melde dich beim Admin. Er schickt dir einen neuen Link, mit dem du ein neues Kennwort festlegst. ${w.team ? 'Für den Mannschafts-Link reicht es, den Link noch einmal zu öffnen.' : ''}</p>`,
    },
    {
      id: 'faq-version', group: 'faq', icon: 'refresh', title: 'Die App sieht anders aus als beschrieben',
      body: `<p>Neue Versionen lädt die App von selbst. Wenn nicht: App ganz schließen und neu öffnen. ${w.admin ? 'Was du nicht sehen kannst, ist für deine Rolle nicht freigeschaltet.' : 'Manches sehen nur Personen mit mehr Rechten.'}</p>`,
    },
  ].filter(t => t.who === undefined || t.who);
}

const helpState = { q: '', open: new Set() };

function renderHelpPage() {
  const w = helpWho();
  const topics = helpTopics(w);
  const roleLabel = { admin: 'Admin', write: 'Schreiben', read: 'Lesen' }[state.role] || 'Lesen';
  const q = helpState.q.trim().toLowerCase();
  const plain = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').toLowerCase();
  const hits = q ? topics.filter(t => (t.title + ' ' + plain(t.body)).toLowerCase().includes(q)) : topics;

  const groups = HELP_GROUPS.map(([g, label]) => {
    const list = hits.filter(t => t.group === g);
    if (!list.length) return '';
    return `<section class="help-group"><h2 class="label">${esc(label)}</h2>
      <div class="group-box help-box">${list.map(t => `
        <details class="help-topic" data-help="${t.id}" ${q || helpState.open.has(t.id) ? 'open' : ''}>
          <summary class="opt">${icon(t.icon, 20)}<span class="grow">${esc(t.title)}</span>${icon('chevronDown', 18)}</summary>
          <div class="help-body">${t.body}</div>
        </details>`).join('')}</div></section>`;
  }).join('');

  pageEl.innerHTML = pageShell('Anleitung', `
    <div class="help-intro">
      <p>Hier steht, was du mit dem Dienstplan machen kannst. Du siehst die Themen für deine Rolle: <b>${esc(roleLabel)}</b>${w.book && !w.admin ? ' + Fahrzeuge buchen' : ''}.</p>
    </div>
    <label class="search help-search">${icon('search', 18)}<input type="search" id="helpQ" placeholder="Anleitung durchsuchen" value="${esc(helpState.q)}" autocomplete="off" enterkeyhint="search" aria-label="Anleitung durchsuchen"></label>
    ${groups || `<p class="empty" style="padding:24px 0">Nichts gefunden zu „${esc(helpState.q)}“.</p>`}
  `, '', 'Was die App kann – Schritt für Schritt');

  const qEl = $('#helpQ');
  qEl.oninput = () => {
    helpState.q = qEl.value;
    const pos = qEl.selectionStart;
    renderHelpPage();
    const n = $('#helpQ');
    n.focus();
    try { n.setSelectionRange(pos, pos); } catch (e) { /* egal */ }
  };
  pageEl.querySelectorAll('.help-topic').forEach(d => d.addEventListener('toggle', () => {
    if (d.open) helpState.open.add(d.dataset.help); else helpState.open.delete(d.dataset.help);
  }));
  pageEl.querySelectorAll('[data-help-act="install"]').forEach(b => (b.onclick = () => openInstall()));
  const back = $('#pageBack');
  if (back) back.onclick = closePage;
}

function openHelp(topic) {
  helpState.q = '';
  helpState.open = new Set(topic ? [topic] : []);
  openPage('help');
  if (topic) setTimeout(() => {
    const el = pageEl.querySelector(`[data-help="${topic}"]`);
    if (el) el.scrollIntoView({ block: 'start' });
  }, 60);
}
