/******************************************************
 * Dienstplan V3 – Google Kalender ist Master
 * (docs/PWA-Spezifikation-V3.md)
 *
 * Gehört ins SELBE Apps-Script-Projekt wie WebApp.gs und Dienstplan-Sync.gs.
 * Die App liest und schreibt Termine direkt im Kalender; private Zusatzfelder
 * (extendedProperties.private) halten Status, Kategorie usw. Kategorien liegen
 * in der Script-Eigenschaft KATEGORIEN_V3.
 *
 * Im Apps-Script-Editor (Funktionen ohne Parameter, direkt startbar):
 *   enableNightlyBackup()           täglicher Trigger gegen 03:00 Uhr → backupToSheet
 *   disableNightlyBackup()          Trigger entfernen
 *   backupToSheet()                 Backup sofort (auch im Menü „Dienstplan“)
 *   restoreFromBackup()             Menü „Termin aus Backup wiederherstellen…“
 *   aufraeumenEtappe3()             einmalig nach dem Update auf 6.0 (alte Trigger/Eigenschaften weg)
 *   erinnerungenBeiAbsagenEntfernen() einmalig: Erinnerungen aus schon abgesagten/verschobenen Terminen
 ******************************************************/

const V3 = {
  SCHEMA: '3',
  PROP_CATEGORIES: 'KATEGORIEN_V3',
  PROP_RENAMES: 'KATEGORIEN_V3_UMBENENNUNGEN', // alt (klein) → neu, bis der Kalender nachgezogen ist
  PROP_DESC_LAYOUT: 'BESCHREIBUNG_AUFBAU',   // Stand des einmaligen Nachziehens: '2' Kategorie-Zeile am Schluss, '3' Farben nach Freigabe
  // Entwürfe: eigener, privater Kalender (nur der Besitzer sieht ihn); ID in der Script-Eigenschaft
  PROP_DRAFT_CAL: 'ENTWURF_KALENDER',
  DRAFT_CAL_NAME: 'Dienstplan – Entwürfe (nicht freigegeben)',
  DRAFT_MARK: 'ENTWURF',

  CACHE_KEY: 'dpv3data2', // 2: mit updatedAt (Neu/Geändert-Markierung)
  CACHE_SECONDS: 300,          // so alt darf die Liste werden, dann werden die Änderungen nachgeholt
  CACHE_KEEP_SECONDS: 6 * 3600, // so lange bleibt die Liste gespeichert (Höchstwert von Google)
  FULL_READ_MS: 6 * 3600 * 1000, // spätestens dann wird wieder komplett gelesen
  LIST_FIELDS: 'nextPageToken,items(id,status,updated,summary,description,location,start,end,colorId,recurrence,recurringEventId,eventType,extendedProperties)',
  CACHE_CHUNK_CHARS: 40000, // < 90 KB auch bei Umlauten (UTF-8)

  MAX_RUNTIME_MS: 5 * 60 * 1000,
  MAX_BULK: 100,
  MAX_PRIVATE_VALUE: 1024,

  DELETED_SHEET: 'Gelöscht',
  BACKUP_PREFIX: 'Backup vom ',
  BACKUP_HANDLER: 'backupToSheet',
  PROTECT_DESC: 'Dienstplan – nur das Script schreibt hier (V3 Kapitel 5.2)',
  BACKUP_HEADERS: ['Subject', 'Start Date', 'Start Time', 'End Date', 'End Time', 'All Day Event',
    'Description', 'Location', 'Category', 'Status', 'Verschoben auf', 'Recurrence', 'EventId',
    'Letzte Änderung', 'Folgetermin-ID'],

  MSG_CALENDAR_DOWN: 'Google Kalender hat gerade nicht geantwortet. Bitte gleich nochmal versuchen.',
  MSG_SYNC_OBSOLETE: 'Nicht mehr nötig – Änderungen stehen sofort im Kalender.',
};

/* =========================
   EINMALIG NACH DEM UPDATE AUF 6.0 (Etappe 3)
   ========================= */

/**
 * Räumt Reste der Sheet-Zeit weg: alte Trigger (15-Minuten-Sync), Script-Eigenschaft
 * DATENQUELLE und alte Umbenennungs-Reste. Legt das nächtliche Backup an, falls es fehlt.
 * Mehrfaches Ausführen schadet nicht.
 */
function aufraeumenEtappe3() {
  const log = [];
  const gone = ['syncSheetToCalendar', 'syncSheetToCalendar_'];
  ScriptApp.getProjectTriggers().forEach(t => {
    if (gone.includes(t.getHandlerFunction())) {
      ScriptApp.deleteTrigger(t);
      log.push(`Trigger entfernt: ${t.getHandlerFunction()}`);
    }
  });
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('DATENQUELLE') != null) {
    props.deleteProperty('DATENQUELLE');
    log.push('Script-Eigenschaft DATENQUELLE entfernt (der Kalender ist jetzt fest die Datenquelle).');
  }
  if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === V3.BACKUP_HANDLER)) {
    enableNightlyBackup();
    log.push('Nächtliches Backup war nicht eingerichtet – jetzt eingerichtet.');
  }
  if (props.getProperty(V3.PROP_CATEGORIES) == null) {
    log.push('ACHTUNG: KATEGORIEN_V3 fehlt – bitte die Kategorien in der App (Verwaltung) prüfen.');
  }
  v3CacheClear_();
  const msg = log.length ? log.join('\n') : 'Nichts zu tun – alles schon aufgeräumt.';
  Logger.log(msg);
  return msg;
}

/* =========================
   API
   ========================= */

/** Aktionen der App, die diese Datei beantwortet. */
const V3_ACTIONS = ['getData', 'saveEvent', 'setStatus', 'syncAll', 'saveCategory', 'deleteCategory', 'saveUnits', 'saveEvents', 'setStatusBulk', 'publishEvents', 'deleteEvents'];

function handleActionV3_(action, data, user) {
  v3IsKnownDraft_.ids = null; // Merkliste je Anfrage neu
  v3FetchAll_.noPermission = false;
  // Entwürfe anlegen und freigeben: nur Admin
  if ((action === 'saveEvent' || action === 'saveEvents') && data && data.draft) requireRole_(user, 'admin');
  // Verschieben rückgängig entfernt den neuen Termin → wie Löschen nur Admin
  if (action === 'setStatus' && data && data.undoMove) requireRole_(user, 'admin');
  // einmalig im Hintergrund nachziehen: '2' Kategorie-Zeile am Schluss, '3' Farben freigegebener Entwürfe
  if (action === 'getData') {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty(V3.PROP_DESC_LAYOUT) !== '3') {
      props.setProperty(V3.PROP_DESC_LAYOUT, '3');
      try { scheduleCalendarRefresh_(); } catch (e) { Logger.log('Beschreibungen umstellen: ' + errMsg_(e)); }
    }
  }
  // einmalig: „Obergruppen = Kategorien“ zurücknehmen (Einheiten.gs)
  if (action === 'getData' && PropertiesService.getScriptProperties().getProperty('EINHEITEN_SIND_KATEGORIEN')) {
    try { withWebLock_(() => unitsUndoCategories_()); } catch (e) { Logger.log('Rückschaltung Einheiten: ' + errMsg_(e)); }
  }
  const out = v3HandleAction_(action, data, user);
  // Push-Mitteilungen: Änderung vormerken, wird wenige Sekunden später gemeldet (Push.gs)
  if (action !== 'getData' && action !== 'syncAll') pushMarkChanged_(user);
  // Lesen-Rolle sieht keine Entwürfe
  if (out && out.events && user.role !== 'admin' && user.role !== 'write') out.events = out.events.filter(e => !e.draft);
  // Einheiten (Obergruppen mit Einträgen und Suchbegriffen) – für Filter und Formular
  if (out && out.events) {
    out.unitGroups = unitsConfig_();
    if (user.role === 'admin') out.unitIgnored = unitsIgnored_();
  }
  return out;
}

function v3HandleAction_(action, data, user) {
  switch (action) {
    case 'getData':
      // fresh: von Hand aktualisiert (Herunterziehen/Knopf) → direkt aus dem Kalender lesen
      return withAdminInfo_(v3GetAppData_(user.name, !!(data && data.fresh)), user);
    case 'saveEvent': return v3SaveEvent_(data, user.name);
    case 'setStatus': return v3SetStatus_(data, user.name);
    case 'publishEvents': return v3PublishEvents_(data, user.name);
    case 'deleteEvents': return v3DeleteEvents_(data, user.name);
    case 'syncAll': return Object.assign({ message: V3.MSG_SYNC_OBSOLETE }, v3GetAppData_(user.name));
    case 'saveCategory': return withAdminInfo_(v3SaveCategory_(data, user.name), user);
    case 'deleteCategory': return withAdminInfo_(v3DeleteCategory_(data, user.name), user);
    case 'saveUnits': return withAdminInfo_(v3SaveUnits_(data, user.name), user);
    case 'saveEvents': return v3SaveEvents_(data, user.name);
    case 'setStatusBulk': return v3SetStatusBulk_(data, user.name);
    default: throw new Error(`Unbekannte Aktion: ${action}`);
  }
}

/* --- Lesen --- */

/**
 * Terminliste für die App. Gelesen wird so wenig wie möglich:
 * - Zwischenspeicher jünger als 5 Minuten → direkt daraus
 * - älter, oder von Hand aktualisiert (fresh) → nur die seit dem letzten Lesen
 *   geänderten Termine aus dem Kalender holen (updatedMin, ein schneller Aufruf)
 * - kein Zwischenspeicher oder letztes komplettes Lesen > 6 Stunden → alles lesen
 */
function v3GetAppData_(userName, fresh) {
  let data = v3CacheGet_();
  const now = Date.now();
  if (data && (!data.fullAt || !data.listedAt || now - data.fullAt > V3.FULL_READ_MS)) data = null;
  if (data && (fresh || now - data.listedAt > V3.CACHE_SECONDS * 1000)) {
    data = v3CatchUp_(data);
    if (data) v3CachePut_(data);
  }
  if (!data) {
    const started = Date.now();
    const cats = v3Categories_();
    data = v3MergeEvents_({ events: [] }, v3ListAllEvents_({ forApp: true }), [], cats);
    data.fullAt = started;
    data.listedAt = started;
    v3CachePut_(data);
  }
  const out = Object.assign({}, data, { today: dateToIso_(new Date()), user: userName });
  delete out.listedAt;
  delete out.fullAt;
  return out;
}

/** Holt nur die Änderungen seit dem letzten Lesen nach. null → bitte komplett lesen. */
function v3CatchUp_(data) {
  const started = Date.now();
  let items;
  try {
    // 2 Minuten Puffer gegen Uhrzeit-Unterschiede; doppelt Geholtes schadet nicht
    items = v3ListAllEvents_({ forApp: true, updatedMin: new Date(data.listedAt - 2 * 60 * 1000).toISOString(), raw: true });
  } catch (e) {
    Logger.log('Nachholen fehlgeschlagen, lese komplett: ' + errMsg_(e));
    return null;
  }
  const changed = [];
  const removed = [];
  items.forEach(ev => {
    if (ev.recurringEventId) return; // Ausnahmen einer Serie: wie beim kompletten Lesen ignorieren
    if (ev.status === 'cancelled' || (ev.eventType || 'default').toLowerCase() !== 'default') removed.push(ev.id);
    else changed.push(ev);
  });
  // freigegeben = aus dem Entwurfs-Kalender verschoben: dort „gelöscht“, im Dienstplan neu – nicht entfernen
  const changedIds = new Set(changed.map(ev => ev.id));
  const out = v3MergeEvents_(data, changed, removed.filter(id => !changedIds.has(id)), v3Categories_());
  out.listedAt = started;
  return out;
}

/** Termine in die gespeicherte Liste einarbeiten, sortieren, Kategorien zählen. */
function v3MergeEvents_(data, changed, removedIds, cats) {
  const drop = {};
  (removedIds || []).forEach(id => { drop[id] = true; });
  const fresh = {};
  (changed || []).forEach(ev => {
    if (!ev || !ev.id) return;
    if (ev.status === 'cancelled') { drop[ev.id] = true; return; }
    fresh[ev.id] = v3ToApp_(ev, v3Fields_(ev, cats));
  });
  const events = (data.events || []).filter(e => !drop[e.eventId] && !fresh[e.eventId]);
  Object.keys(fresh).forEach(id => { if (!drop[id]) events.push(fresh[id]); });
  events.sort((a, b) => (a.date + (a.start || '00:00')).localeCompare(b.date + (b.start || '00:00')));
  const usage = {};
  events.forEach(e => {
    const k = (e.category || '').toLowerCase();
    if (k) usage[k] = (usage[k] || 0) + 1;
  });
  return Object.assign({}, data, {
    events,
    categoryList: cats.list.map(c => ({ name: c.name, colorId: c.colorId, count: usage[c.name.toLowerCase()] || 0 })),
  });
}

/**
 * Nach dem Schreiben: die geschriebenen Termine direkt in die gespeicherte Liste
 * übernehmen statt den Kalender neu zu lesen.
 * changed: geänderte/neue Kalendertermine (Antwort von insert/update), removedIds: gelöschte IDs.
 */
function v3AppDataAfterWrite_(userName, changed, removedIds, cats) {
  cats = cats || v3Categories_();
  changed = (changed || []).filter(ev => ev && ev.id);
  removedIds = removedIds || [];
  const data = v3CacheGet_();
  if (data && data.fullAt && data.listedAt) v3CachePut_(v3MergeEvents_(data, changed, removedIds, cats));
  const out = v3GetAppData_(userName);
  // Hat v3GetAppData_ neu gelesen, kann Google frisch Geschriebenes noch nicht liefern → hier sicher einarbeiten
  const have = new Set(out.events.map(e => e.eventId));
  const missing = changed.some(ev => !have.has(ev.id)) || removedIds.some(id => have.has(id));
  if (!missing) return out;
  const cached = v3CacheGet_();
  if (cached && cached.fullAt && cached.listedAt) {
    v3CachePut_(v3MergeEvents_(cached, changed, removedIds, cats));
    return v3GetAppData_(userName);
  }
  return Object.assign(out, v3MergeEvents_({ events: out.events }, changed, removedIds, cats), { today: out.today, user: out.user });
}

/**
 * Alle Termine ab 1. Januar des Vorjahres, ein Eintrag pro Serie.
 * opts.forApp: nur die Felder, die die App braucht (deutlich weniger Daten)
 * opts.updatedMin: nur seit diesem Zeitpunkt geänderte (inkl. gelöschte) Termine
 * opts.raw: ungefiltert zurückgeben (gelöschte, Ausnahmen, Sondertypen inklusive)
 */
function v3ListEvents_(opts) {
  opts = opts || {};
  const calId = opts.calendarId || CONFIG.CALENDAR_ID;
  const timeMin = new Date(new Date().getFullYear() - 1, 0, 1).toISOString();
  const out = [];
  let pageToken;
  do {
    const params = {
      timeMin,
      singleEvents: false,
      showDeleted: !!opts.updatedMin,
      maxResults: 2500,
      pageToken,
    };
    if (opts.forApp) params.fields = V3.LIST_FIELDS;
    if (opts.updatedMin) params.updatedMin = opts.updatedMin;
    const resp = v3Cal_(() => Calendar.Events.list(calId, params));
    (resp.items || []).forEach(ev => {
      v3Tag_(ev, calId);
      if (opts.raw) { out.push(ev); return; }
      if (ev.status === 'cancelled') return;
      if (ev.recurringEventId) return; // einzelne Ausnahmen einer Serie: bewusst nicht gesondert (V3 2.5)
      if ((ev.eventType || 'default').toLowerCase() !== 'default') return;
      out.push(ev);
    });
    pageToken = resp.nextPageToken;
  } while (pageToken);
  return out;
}

/** Dienstplan-Kalender und (falls vorhanden) Entwurfs-Kalender zusammen. */
function v3ListAllEvents_(opts) {
  const draft = v3DraftCal_(false);
  const main = v3ListEvents_(opts);
  if (!draft) return main;
  try {
    return main.concat(v3ListEvents_(Object.assign({}, opts, { calendarId: draft })));
  } catch (e) {
    // Entwurfs-Kalender von Hand gelöscht? Dann ohne Entwürfe weiter (beim nächsten Entwurf wird er neu angelegt)
    Logger.log('Entwurfs-Kalender nicht lesbar: ' + errMsg_(e));
    return main;
  }
}

/* --- Entwürfe --- */

/** ID des Entwurfs-Kalenders; create = beim ersten Entwurf anlegen (privat, nur der Besitzer sieht ihn). */
function v3DraftCal_(create) {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty(V3.PROP_DRAFT_CAL) || '';
  if (!id && create) {
    const cal = v3Cal_(() => Calendar.Calendars.insert({
      summary: V3.DRAFT_CAL_NAME,
      description: 'Entwürfe aus der Dienstplan-App. Nicht teilen – die Mannschaft sieht Termine erst nach „Freigeben“ im Dienstplan-Kalender.',
      timeZone: CONFIG.TIMEZONE,
    }));
    id = cal.id;
    props.setProperty(V3.PROP_DRAFT_CAL, id);
    Logger.log('Entwurfs-Kalender angelegt.');
  }
  return id;
}

/** Termin mit seinem Kalender verknüpfen (nur intern, wird nicht an Google geschickt). */
function v3Tag_(ev, calId) {
  if (ev && calId && calId !== CONFIG.CALENDAR_ID) ev.__cal = calId;
  return ev;
}

function v3CalOf_(ev) {
  return (ev && ev.__cal) || CONFIG.CALENDAR_ID;
}

/** { eventIds } – Entwürfe in den Dienstplan-Kalender verschieben (nur Admin). */
function v3PublishEvents_(data, userName) {
  const ids = Array.isArray(data.eventIds) ? data.eventIds : [];
  if (!ids.length) throw new Error('Keine Termine übergeben.');
  if (ids.length > V3.MAX_BULK) throw new Error(`Höchstens ${V3.MAX_BULK} Termine pro Aufruf.`);
  return withWebLock_(() => {
    const t0 = Date.now();
    const draft = v3DraftCal_(false);
    const cats = v3Categories_();
    const changed = [];
    const failed = [];
    let published = 0;
    if (!draft) throw new Error('Es gibt keine Entwürfe.');
    // direkt verschieben (ohne vorher zu suchen); nicht gefunden = evtl. schon freigegeben
    const res = v3FetchAll_(ids.map(id => ({ method: 'post', cal: draft, id, suffix: '/move', query: { destination: CONFIG.CALENDAR_ID } })));
    const moved = [];
    res.forEach((r, index) => {
      if (r.ok) { moved.push(r.data); published++; return; }
      if (r.gone && v3GetEvent_(ids[index])) return; // liegt schon im Dienstplan-Kalender
      failed.push({ index, error: r.error });
    });
    // Google lässt beim Verschieben zwischen Kalendern die Terminfarbe fallen → Kategorie- bzw. Statusfarbe neu setzen
    const fixes = moved.map(ev => {
      const want = String(v3Resource_(v3Fields_(ev, cats), cats).colorId || '');
      return String(ev.colorId || '') === want ? null : { ev, want };
    });
    const todo = fixes.filter(Boolean);
    const fixed = v3FetchAll_(todo.map(x => ({ method: 'patch', cal: CONFIG.CALENDAR_ID, id: x.ev.id, body: { colorId: x.want || null } })));
    const patched = {};
    todo.forEach((x, k) => {
      if (fixed[k] && fixed[k].ok && fixed[k].data) patched[x.ev.id] = fixed[k].data;
      else Logger.log(`Farbe nach Freigabe nicht gesetzt (${x.ev.id}): ${(fixed[k] && fixed[k].error) || '?'}`);
    });
    moved.forEach(ev => changed.push(patched[ev.id] || ev));
    if (Date.now() - t0 > V3.MAX_RUNTIME_MS) Logger.log('publishEvents: lange Laufzeit');
    const message = `${published} ${published === 1 ? 'Termin' : 'Termine'} freigegeben – jetzt für alle sichtbar${failed.length ? `, ${failed.length} Fehler` : ''}.`;
    return Object.assign({ published, failed, message, warning: failed.length > 0 },
      v3AppDataAfterWrite_(userName, changed, [], cats));
  });
}

/** { eventIds } – mehrere Termine löschen (nur Admin): erst alle ins Blatt „Gelöscht“, dann parallel löschen. */
function v3DeleteEvents_(data, userName) {
  const ids = Array.isArray(data.eventIds) ? data.eventIds : [];
  if (!ids.length) throw new Error('Keine Termine übergeben.');
  if (ids.length > V3.MAX_BULK) throw new Error(`Höchstens ${V3.MAX_BULK} Termine pro Aufruf.`);
  return withWebLock_(() => {
    const cats = v3Categories_();
    const evs = v3GetEvents_(ids);
    const failed = [];
    const found = [];
    const wanted = new Set(ids.map(String));
    evs.forEach((ev, index) => {
      if (!ev) { failed.push({ index, error: 'Termin nicht gefunden.' }); return; }
      const f = v3Fields_(ev, cats);
      // verschobener Termin hängt am neuen: allein nicht löschbar
      if (f.status === CONFIG.STATUS.VERSCHOBEN && f.movedTo && !wanted.has(f.movedTo) && v3LinkedFollow_(ev, f)) {
        failed.push({ index, error: MSG_DEPENDENT });
        return;
      }
      found.push({ index, ev });
      // neuer Termin: ursprünglichen mit löschen
      const origin = v3LinkedOrigin_(ev, f, cats);
      if (origin && !wanted.has(origin.ev.id)) { wanted.add(origin.ev.id); found.push({ index, ev: origin.ev }); }
    });
    // erst sichern (V3 5.3), dann löschen
    v3WriteDeletedMany_(found.map(x => ({ ev: x.ev, f: v3Fields_(x.ev, cats) })), userName);
    const removed = [];
    v3FetchAll_(found.map(x => ({ method: 'delete', cal: v3CalOf_(x.ev), id: x.ev.id }))).forEach((r, k) => {
      if (r.ok || r.gone) removed.push(found[k].ev.id);
      else failed.push({ index: found[k].index, error: r.error });
    });
    failed.sort((a, b) => a.index - b.index);
    const message = `${removed.length} ${removed.length === 1 ? 'Termin' : 'Termine'} gelöscht${failed.length ? `, ${failed.length} Fehler` : ''}.`;
    return Object.assign({ deleted: removed.length, failed, message, warning: failed.length > 0 },
      v3AppDataAfterWrite_(userName, [], removed, cats));
  });
}

/* --- Verschobene Termine: der alte hängt am neuen --- */

const MSG_DEPENDENT = 'Dieser Termin wurde verschoben und hängt am neuen Termin. Löschen geht nur dort – dann entfallen beide.';

/** Neuer Termin eines verschobenen → { ev, f } des ursprünglichen, wenn die Verknüpfung beidseitig stimmt. */
function v3LinkedOrigin_(ev, f, cats) {
  if (!f.movedFrom) return null;
  const o = v3GetEvent_(f.movedFrom);
  if (!o) return null;
  const of = v3Fields_(o, cats || v3Categories_());
  return of.movedTo === ev.id && of.status === CONFIG.STATUS.VERSCHOBEN ? { ev: o, f: of } : null;
}

/** Verschobener Termin → der neue Termin (oder null, wenn es ihn nicht mehr gibt). */
function v3LinkedFollow_(ev, f) {
  return f.movedTo ? v3GetEvent_(f.movedTo) : null;
}

/* --- Schreiben --- */

function v3SaveEvent_(data, userName) {
  return withWebLock_(() => {
    const input = validateEventInput_(data);
    const id = data.eventId || (data.ref && data.ref.eventId) || '';
    const cats = v3Categories_();
    const result = v3SaveOne_(id, input, cats, userName, { draft: !!data.draft });
    const created = result.kind === 'created' ? (data.draft ? 'Entwurf angelegt – erst nach „Freigeben“ für alle sichtbar.' : 'Termin angelegt.') : 'Gespeichert.';
    return Object.assign({ message: created, warning: false },
      v3AppDataAfterWrite_(userName, [result.ev].concat(result.extra || []), [], cats));
  });
}

/** Einen Termin anlegen (ohne id) oder ändern. → { kind: 'created'|'updated', ev } */
function v3SaveOne_(id, input, cats, userName, opts) {
  const values = {
    subject: input.subject,
    desc: input.description,
    cat: input.category,
    location: input.location,
    date: input.date,
    endDate: input.endDate,
    allDay: input.allDay,
    start: input.start,
    end: input.end,
    changed: v3Stamp_(userName),
  };
  if (input.recurrence !== undefined) values.recurrence = input.recurrence;
  if (input.units !== undefined) values.units = input.units; // fehlt das Feld (z. B. Tabelle), bleibt es
  if (id) {
    const ev = v3GetEvent_(id);
    if (!ev) throw new Error('Termin nicht gefunden – er wurde inzwischen gelöscht. Bitte neu laden.');
    const f = Object.assign(v3Fields_(ev, cats), values);
    const saved = v3Update_(ev, f, cats);
    // neuer Termin eines verschobenen: „verschoben auf …“ beim alten mitziehen
    const extra = [];
    const origin = v3LinkedOrigin_(ev, f, cats);
    if (origin) {
      const target = f.allDay || !f.start ? f.date : `${f.date}T${f.start}`;
      if (origin.f.movedToText !== target) {
        extra.push(v3Update_(origin.ev, Object.assign(origin.f, { movedToText: target, changed: values.changed }), cats));
      }
    }
    return { kind: 'updated', ev: saved, extra };
  }
  const f = Object.assign({
    status: CONFIG.STATUS.AKTIV, movedTo: '', movedToText: '', movedFrom: '', recurrence: '',
  }, values);
  const calId = opts && opts.draft ? v3DraftCal_(true) : CONFIG.CALENDAR_ID;
  return { kind: 'created', ev: v3Insert_(f, cats, calId) };
}

function v3SetStatus_(data, userName) {
  return withWebLock_(() => {
    const S = CONFIG.STATUS;
    const status = normalizeStatus_(data.status);
    const id = (data.ref && data.ref.eventId) || data.eventId;
    const ev = v3GetEvent_(id);
    if (!ev) throw new Error('Termin nicht gefunden – er wurde inzwischen gelöscht. Bitte neu laden.');
    const cats = v3Categories_();
    const f = v3Fields_(ev, cats);
    const stamp = v3Stamp_(userName);
    const changed = [];
    const removed = [];
    let message;

    switch (status) {
      case S.ABGESAGT:
        Object.assign(f, { status: S.ABGESAGT, changed: stamp });
        changed.push(v3Update_(ev, f, cats));
        message = 'Termin abgesagt.';
        break;

      case S.AKTIV: {
        const follow = f.status === S.VERSCHOBEN ? v3LinkedFollow_(ev, f) : null;
        if (follow && data.undoMove) {
          // Verschieben rückgängig: neuen Termin sichern und löschen, alten wieder aktiv
          v3WriteDeleted_(follow, v3Fields_(follow, cats), userName);
          v3Cal_(() => Calendar.Events.remove(v3CalOf_(follow), follow.id, { sendUpdates: 'none' }));
          removed.push(follow.id);
          Object.assign(f, { status: S.AKTIV, movedTo: '', movedToText: '', changed: stamp });
          changed.push(v3Update_(ev, f, cats));
          message = 'Verschieben rückgängig – der neue Termin ist entfernt.';
          break;
        }
        if (follow) throw new Error(MSG_DEPENDENT);
        Object.assign(f, { status: S.AKTIV, movedToText: '', changed: stamp });
        changed.push(v3Update_(ev, f, cats));
        message = 'Termin ist wieder aktiv.';
        break;
      }

      case S.VERSCHOBEN: {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(data.newDate || '')) throw new Error('Bitte ein neues Datum wählen.');
        const newTime = /^\d{2}:\d{2}$/.test(data.newTime || '') ? data.newTime : '';
        const target = newTime ? `${data.newDate}T${newTime}` : data.newDate;
        if (f.movedTo && v3GetEvent_(f.movedTo)) {
          Object.assign(f, { status: S.VERSCHOBEN, movedToText: target, changed: stamp });
          changed.push(v3Update_(ev, f, cats));
          message = 'Als verschoben markiert (neuer Termin war schon angelegt).';
        } else {
          const follow = v3FollowUpFields_(f, data.newDate, newTime, ev.id, stamp);
          const created = v3Insert_(follow, cats, v3CalOf_(ev));
          Object.assign(f, { status: S.VERSCHOBEN, movedTo: created.id, movedToText: target, changed: stamp });
          changed.push(created, v3Update_(ev, f, cats));
          message = 'Termin verschoben – der neue Termin ist angelegt.';
        }
        break;
      }

      case S.LOESCHEN: {
        // verschobener Termin hängt am neuen: nur über den neuen löschen
        if (f.status === S.VERSCHOBEN && v3LinkedFollow_(ev, f)) throw new Error(MSG_DEPENDENT);
        const origin = v3LinkedOrigin_(ev, f, cats);
        // erst sichern (V3 5.3), dann löschen – beim neuen Termin auch den ursprünglichen
        v3WriteDeleted_(ev, f, userName);
        v3Cal_(() => Calendar.Events.remove(v3CalOf_(ev), ev.id, { sendUpdates: 'none' }));
        removed.push(ev.id);
        if (origin) {
          v3WriteDeleted_(origin.ev, origin.f, userName);
          v3Cal_(() => Calendar.Events.remove(v3CalOf_(origin.ev), origin.ev.id, { sendUpdates: 'none' }));
          removed.push(origin.ev.id);
          message = 'Gelöscht – der ursprüngliche (verschobene) Termin ist mit entfallen.';
        } else {
          message = 'Termin gelöscht.';
        }
        break;
      }

      default:
        throw new Error(`Unbekannter Status: ${data.status}`);
    }

    return Object.assign({ message, warning: false }, v3AppDataAfterWrite_(userName, changed, removed, cats));
  });
}

/** { events: [...] } – bis 100 Termine anlegen/ändern (Import, Tabellenansicht). */
function v3SaveEvents_(data, userName) {
  const items = Array.isArray(data.events) ? data.events : [];
  if (!items.length) throw new Error('Keine Termine übergeben.');
  if (items.length > V3.MAX_BULK) throw new Error(`Höchstens ${V3.MAX_BULK} Termine pro Aufruf.`);
  return withWebLock_(() => {
    const t0 = Date.now();
    const cats = v3Categories_();
    let created = 0;
    let updated = 0;
    const failed = [];
    const changedEvents = [];
    const creates = []; // { index, body }
    const stamp = v3Stamp_(userName);
    items.forEach((item, index) => {
      if (Date.now() - t0 > V3.MAX_RUNTIME_MS) {
        failed.push({ index, error: 'Zeitlimit erreicht – bitte diesen Termin erneut senden.' });
        return;
      }
      try {
        const input = validateEventInput_(item || {});
        if (item && item.eventId) {
          const r = v3SaveOne_(item.eventId, input, cats, userName, {});
          changedEvents.push(r.ev, ...(r.extra || []));
          updated++;
        } else {
          const f = {
            subject: input.subject, desc: input.description, cat: input.category, location: input.location,
            date: input.date, endDate: input.endDate, allDay: input.allDay, start: input.start, end: input.end,
            recurrence: input.recurrence || '', status: CONFIG.STATUS.AKTIV, units: input.units || '',
            movedTo: '', movedToText: '', movedFrom: '', changed: stamp,
          };
          creates.push({ index, body: v3InsertBody_(f, cats) });
        }
      } catch (e) {
        failed.push({ index, error: errMsg_(e) });
      }
    });
    if (creates.length) {
      let calId = data.draft ? v3DraftCal_(true) : CONFIG.CALENDAR_ID;
      let res = v3FetchAll_(creates.map(c => ({ method: 'post', cal: calId, body: c.body })));
      // Entwurfs-Kalender von Hand gelöscht → neu anlegen und noch einmal
      if (data.draft && res.every(r => !r.ok && r.gone)) {
        PropertiesService.getScriptProperties().deleteProperty(V3.PROP_DRAFT_CAL);
        calId = v3DraftCal_(true);
        res = v3FetchAll_(creates.map(c => ({ method: 'post', cal: calId, body: c.body })));
      }
      res.forEach((r, k) => {
        if (r.ok) { changedEvents.push(v3Tag_(r.data, calId)); created++; }
        else failed.push({ index: creates[k].index, error: r.error });
      });
    }
    failed.sort((a, b) => a.index - b.index);
    const message = `${created} angelegt, ${updated} geändert${failed.length ? `, ${failed.length} Fehler` : ''}.`;
    return Object.assign({ created, updated, failed, message, warning: failed.length > 0 },
      v3AppDataAfterWrite_(userName, changedEvents, [], cats));
  });
}

/** { eventIds: [...], status } – nur ABGESAGT und AKTIV. */
function v3SetStatusBulk_(data, userName) {
  const S = CONFIG.STATUS;
  const status = normalizeStatus_(data.status);
  if (status !== S.ABGESAGT && status !== S.AKTIV) throw new Error('Mehrfach geht nur „Absagen“ und „Wieder aktivieren“.');
  const ids = Array.isArray(data.eventIds) ? data.eventIds : [];
  if (!ids.length) throw new Error('Keine Termine übergeben.');
  if (ids.length > V3.MAX_BULK) throw new Error(`Höchstens ${V3.MAX_BULK} Termine pro Aufruf.`);
  return withWebLock_(() => {
    const t0 = Date.now();
    const cats = v3Categories_();
    const stamp = v3Stamp_(userName);
    let updated = 0;
    const failed = [];
    const changedEvents = [];
    const evs = v3GetEvents_(ids);
    const puts = []; // { index, calId, body, id }
    evs.forEach((ev, index) => {
      if (!ev) { failed.push({ index, error: 'Termin nicht gefunden.' }); return; }
      const f = v3Fields_(ev, cats);
      f.status = status;
      f.changed = stamp;
      if (status === S.AKTIV) f.movedToText = '';
      const u = v3UpdateBody_(ev, f, cats);
      puts.push({ index, calId: u.calId, body: u.body, id: ev.id });
    });
    v3FetchAll_(puts.map(p => ({ method: 'put', cal: p.calId, id: p.id, body: p.body }))).forEach((r, k) => {
      if (r.ok) { changedEvents.push(v3Tag_(r.data, puts[k].calId)); updated++; }
      else failed.push({ index: puts[k].index, error: r.error });
    });
    if (Date.now() - t0 > V3.MAX_RUNTIME_MS) Logger.log('setStatusBulk: lange Laufzeit');
    const word = status === S.ABGESAGT ? 'abgesagt' : 'wieder aktiv';
    const message = `${updated} ${updated === 1 ? 'Termin' : 'Termine'} ${word}${failed.length ? `, ${failed.length} Fehler` : ''}.`;
    return Object.assign({ updated, failed, message, warning: failed.length > 0 },
      v3AppDataAfterWrite_(userName, changedEvents, [], cats));
  });
}

/* =========================
   KATEGORIEN (V3 Kapitel 3)
   ========================= */

/** [{ name, colorId }] aus der Script-Eigenschaft KATEGORIEN_V3. */
function v3LoadCategoryList_() {
  const raw = PropertiesService.getScriptProperties().getProperty(V3.PROP_CATEGORIES);
  if (raw == null) return [];
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    throw new Error('Kategorien sind beschädigt (Script-Eigenschaft KATEGORIEN_V3).');
  }
}

function v3SaveCategoryList_(list) {
  PropertiesService.getScriptProperties().setProperty(V3.PROP_CATEGORIES, JSON.stringify(list));
}

/** Kategorien für Termine: byName, byColor, canonical, names, list, renames. */
function v3Categories_(list) {
  // renames: einmal lesen statt pro Termin (Script-Eigenschaften sind langsam)
  const result = { byName: {}, byColor: {}, canonical: {}, names: [], list: [], renames: v3Renames_() };
  const colorCount = {};
  (list || v3LoadCategoryList_()).forEach(c => {
    const name = String(c.name || '').trim();
    const colorId = String(c.colorId || '').trim();
    if (!name) return;
    result.byName[name.toLowerCase()] = colorId;
    result.canonical[name.toLowerCase()] = name;
    result.names.push(name);
    result.list.push({ name, colorId: Number(colorId) || colorId });
    if (colorId) {
      colorCount[colorId] = (colorCount[colorId] || 0) + 1;
      result.byColor[colorId] = colorCount[colorId] === 1 ? name : null; // nur eindeutige Farben zählen
    }
  });
  return result;
}

function v3Renames_() {
  const raw = PropertiesService.getScriptProperties().getProperty(V3.PROP_RENAMES);
  try { return raw ? JSON.parse(raw) : {}; } catch (e) { return {}; }
}

function v3SaveCategory_(data, userName) {
  return withWebLock_(() => {
    const name = (data.name || '').toString().trim();
    const colorId = String(data.colorId || '').trim();
    const oldName = (data.oldName || '').toString().trim();
    if (!name) throw new Error('Bitte einen Namen eingeben.');
    if (name.length > MAX_CATEGORY_NAME) throw new Error(`Der Name ist zu lang (höchstens ${MAX_CATEGORY_NAME} Zeichen).`);
    if (RESERVED_COLORS.includes(colorId)) throw new Error('Mandarine und Graphit sind für „Verschoben“ und „Abgesagt“ reserviert.');
    if (!CONFIG.CATEGORY_COLORS[colorId]) throw new Error('Bitte eine Farbe wählen.');

    const list = v3LoadCategoryList_();
    const existing = oldName ? list.find(c => c.name.toLowerCase() === oldName.toLowerCase()) : null;
    if (oldName && !existing) throw new Error('Diese Kategorie gibt es nicht mehr. Bitte neu laden.');
    if (list.some(c => c !== existing && c.name.toLowerCase() === name.toLowerCase())) throw new Error('Diese Kategorie gibt es schon.');

    let message;
    if (existing) {
      const used = v3CategoryUsage_()[existing.name.toLowerCase()] || 0;
      const renamed = existing.name !== name;
      const recolored = String(existing.colorId) !== colorId;
      if (renamed) {
        const renames = v3Renames_();
        Object.keys(renames).forEach(k => { if (renames[k].toLowerCase() === existing.name.toLowerCase()) renames[k] = name; });
        renames[existing.name.toLowerCase()] = name;
        PropertiesService.getScriptProperties().setProperty(V3.PROP_RENAMES, JSON.stringify(renames));
      }
      existing.name = name;
      existing.colorId = Number(colorId);
      v3SaveCategoryList_(list);
      if ((renamed || recolored) && used > 0) {
        scheduleCalendarRefresh_();
        message = 'Gespeichert. Der Kalender wird in den nächsten Minuten aktualisiert.';
      } else {
        message = 'Gespeichert.';
      }
    } else {
      list.push({ name, colorId: Number(colorId) });
      v3SaveCategoryList_(list);
      message = 'Kategorie angelegt.';
    }
    v3CacheClear_();
    return Object.assign({ message }, v3GetAppData_(userName));
  });
}

function v3DeleteCategory_(data, userName) {
  return withWebLock_(() => {
    const name = (data.name || '').toString().trim();
    const list = v3LoadCategoryList_();
    const idx = list.findIndex(c => c.name.toLowerCase() === name.toLowerCase());
    if (idx === -1) throw new Error('Diese Kategorie gibt es nicht mehr. Bitte neu laden.');
    const count = v3CategoryUsage_()[name.toLowerCase()] || 0;
    if (count > 0) throw new Error(`Wird von ${count} ${count === 1 ? 'Termin' : 'Terminen'} genutzt – erst die Termine umstellen.`);
    const removed = list.splice(idx, 1)[0];
    v3SaveCategoryList_(list);
    v3CacheClear_();
    return Object.assign({ message: `Kategorie „${removed.name}“ gelöscht.` }, v3GetAppData_(userName));
  });
}

function v3CategoryUsage_() {
  const usage = {};
  v3GetAppData_('').events.forEach(e => {
    const k = (e.category || '').toLowerCase();
    if (k) usage[k] = (usage[k] || 0) + 1;
  });
  return usage;
}

/**
 * Vom einmaligen Trigger aufgerufen (runScheduledRefresh): schreibt Termine neu,
 * deren Kategorie umbenannt wurde oder deren Kategoriefarbe sich geändert hat.
 * Nach 5 Minuten plant er sich für den Rest selbst neu ein.
 */
function v3RefreshCalendar_() {
  const t0 = Date.now();
  const cats = v3Categories_();
  let updated = 0;
  let done = true;
  for (const ev of v3ListAllEvents_()) {
    if (Date.now() - t0 > V3.MAX_RUNTIME_MS) { done = false; break; }
    const f = v3Fields_(ev, cats); // Umbenennungen sind hier schon angewendet
    if (!f.cat) continue;
    const res = v3Resource_(f, cats);
    const priv = (ev.extendedProperties && ev.extendedProperties.private) || {};
    const catNeeds = priv.cat !== f.cat || String(ev.colorId || '') !== String(res.colorId || '');
    // auch neu schreiben, wenn die sichtbare Beschreibung anders aufgebaut ist (z. B. Kategorie-Zeile jetzt unten) –
    // aber nicht, wenn der Text direkt im Google Kalender bearbeitet wurde (sonst ginge die Änderung verloren)
    const descNeeds = String(ev.description || '').trim() !== String(res.description || '').trim();
    if (!catNeeds && !(descNeeds && !v3EditedInGoogle_(ev, f))) continue;
    try {
      v3Update_(ev, f, cats);
      updated++;
    } catch (e) {
      Logger.log(`Nachziehen fehlgeschlagen (${ev.id}): ${errMsg_(e)}`);
    }
  }
  if (done) PropertiesService.getScriptProperties().deleteProperty(V3.PROP_RENAMES);
  else scheduleCalendarRefresh_();
  v3CacheClear_();
  Logger.log(`Kalender nachgezogen: ${updated} Termine${done ? '' : ' – Rest folgt im nächsten Lauf'}.`);
}

/* =========================
   TERMIN ↔ ZUSATZFELDER (V3 Kapitel 2)
   ========================= */

/**
 * Felder eines Kalendertermins: aus den privaten Zusatzfeldern,
 * sonst aus Titel/Beschreibung/Farbe abgeleitet (V3 2.4).
 */
function v3Fields_(ev, cats) {
  const S = CONFIG.STATUS;
  const priv = (ev.extendedProperties && ev.extendedProperties.private) || {};
  const times = v3Times_(ev);
  const rrule = (ev.recurrence || []).find(l => /^RRULE:/i.test(l)) || '';
  const base = Object.assign({ location: ev.location || '', recurrence: rrule }, times);
  const renames = cats.renames || {};
  const mapCat = name => {
    if (!name) return '';
    const renamed = renames[name.toLowerCase()];
    const n = renamed || name;
    return (cats.canonical && cats.canonical[n.toLowerCase()]) || n;
  };

  if (priv.dp) {
    return Object.assign(base, {
      managed: true,
      subject: priv.subject || v3SplitTitle_(ev.summary || '').subject,
      desc: priv.desc != null ? priv.desc : v3DeriveDesc_(ev.description || '').rest,
      cat: mapCat(priv.cat || ''),
      status: normalizeStatus_(priv.status) || S.AKTIV,
      movedTo: priv.movedTo || '',
      movedToText: priv.movedToText || '',
      movedFrom: priv.movedFrom || '',
      units: cleanUnits_(priv.units) || '',
      changed: priv.changed || '',
    });
  }

  // Ableitung für Termine ohne Zusatzfelder
  const title = v3SplitTitle_(ev.summary || '');
  const parts = v3DeriveDesc_(ev.description || '');
  let cat = parts.category ? mapCat(parts.category) : '';
  if (!cat && ev.colorId && cats.byColor && cats.byColor[String(ev.colorId)]) cat = cats.byColor[String(ev.colorId)];
  return Object.assign(base, {
    managed: false,
    subject: title.subject,
    desc: parts.rest,
    cat,
    status: title.status,
    movedTo: '',
    movedToText: '',
    movedFrom: '',
    units: '',
    changed: '',
  });
}

/** Titel ohne Status-Präfix + Status aus dem Präfix. */
function v3SplitTitle_(summary) {
  const S = CONFIG.STATUS;
  const s = String(summary || '');
  if (s.startsWith(CONFIG.PREFIX_ABGESAGT)) return { status: S.ABGESAGT, subject: s.slice(CONFIG.PREFIX_ABGESAGT.length).trim() };
  if (s.startsWith(CONFIG.PREFIX_VERSCHOBEN)) {
    const i = s.indexOf(': ', CONFIG.PREFIX_VERSCHOBEN.length);
    return { status: S.VERSCHOBEN, subject: (i === -1 ? s.slice(CONFIG.PREFIX_VERSCHOBEN.length) : s.slice(i + 2)).trim() };
  }
  return { status: S.AKTIV, subject: s.trim() };
}

/** Beschreibung ohne Marker, Kategorie-Zeile und Status-Hinweis. → { category, rest } */
function v3DeriveDesc_(description) {
  const parts = stripCategoryLine_(stripMarker_(description || ''));
  let rest = parts.rest;
  const first = rest.split(/\n\s*\n/)[0] || '';
  if (/^❌ Dieser Termin wurde abgesagt\./.test(first) || /^↪️ Dieser Termin wurde verschoben/.test(first)) {
    rest = rest.slice(first.length).replace(/^\s+/, '');
  }
  return { category: parts.category, rest: rest.trim() };
}

/** Datum/Uhrzeit eines Termins in Europe/Berlin. */
function v3Times_(ev) {
  const fmt = (d, f) => Utilities.formatDate(d, CONFIG.TIMEZONE, f);
  if (ev.start && ev.start.date) {
    const date = ev.start.date;
    const endExcl = ev.end && ev.end.date ? ev.end.date : date;
    let endDate = dateToIso_(new Date(isoToDate_(endExcl).getTime() - 86400000));
    if (endDate < date) endDate = date;
    return { allDay: true, date, endDate, start: '', end: '' };
  }
  const s = new Date(ev.start.dateTime);
  const e = new Date((ev.end && ev.end.dateTime) || ev.start.dateTime);
  return { allDay: false, date: fmt(s, 'yyyy-MM-dd'), endDate: fmt(e, 'yyyy-MM-dd'), start: fmt(s, 'HH:mm'), end: fmt(e, 'HH:mm') };
}

/** Termin im Format der App (V3 Kapitel 4: ohne row, synced immer true). */
function v3ToApp_(ev, f) {
  const v = f.movedToText ? parseVerschobenAuf_(f.movedToText) : null;
  return {
    eventId: ev.id,
    subject: f.subject || '(ohne Titel)',
    date: f.date,
    endDate: f.endDate,
    allDay: f.allDay,
    start: f.start,
    end: f.end,
    location: f.location,
    description: f.desc,
    category: f.cat,
    status: f.status,
    recurring: !!(ev.recurrence && ev.recurrence.length),
    verschobenAuf: v ? formatVerschoben_(v, false) : '',
    folgetermin: !!f.movedTo,
    movedTo: f.movedTo || '',     // verschoben: ID des neuen Termins (der alte hängt daran)
    movedFrom: f.movedFrom || '', // neuer Termin: ID des ursprünglichen Termins
    units: f.units || '',         // ausdrücklich gewählte Einheiten ('g1,z1' / 'alle'); leer = aus dem Titel
    draft: !!ev.__cal, // liegt im Entwurfs-Kalender
    synced: true,
    recurrence: f.recurrence || '',
    lastChange: v3LastChange_(ev, f),
    updatedAt: Date.parse(ev.updated || '') || 0, // für „Neu/Geändert“ in der App
  };
}

/**
 * „Letzte Änderung“: Stempel aus der App („09.11.2026 10:40 · Lars“). Fehlt er oder wurde
 * der Termin danach direkt im Google Kalender geändert, die Zeit von Google mit Hinweis.
 */
function v3LastChange_(ev, f) {
  const stamp = f.changed || '';
  const upd = ev.updated ? Date.parse(ev.updated) : NaN;
  if (isNaN(upd)) return stamp;
  const when = Utilities.formatDate(new Date(upd), CONFIG.TIMEZONE, 'dd.MM.yyyy HH:mm');
  const priv = (ev.extendedProperties && ev.extendedProperties.private) || {};
  const sync = priv.sync ? Date.parse(priv.sync) : NaN;
  if (!isNaN(sync) && upd - sync < 3 * 60 * 1000) return stamp || when; // letzte Änderung kam vom Script
  if (isNaN(sync) && f.managed) return stamp || when;                     // umgestellt, seitdem unbekannt
  return `${when} · direkt im Kalender`;
}

/**
 * Sichtbare Beschreibung direkt im Google Kalender bearbeitet? Ja, wenn der Text ohne Kategorie-Zeile
 * und Status-Hinweis vom gespeicherten abweicht oder HTML aus dem Google-Editor enthält.
 */
function v3EditedInGoogle_(ev, f) {
  const visible = v3DeriveDesc_(ev.description || '').rest;
  if (visible !== String(f.desc || '').trim()) return true;
  if (/<[a-z][^>]*>/i.test(String(ev.description || ''))) return true; // HTML aus dem Google-Editor nicht anfassen
  return false;
}

/** Sichtbarer Termin (wie bisher über buildEventResource_, ohne Marker) + private Zusatzfelder. */
function v3Resource_(f, cats) {
  const rec = {
    subject: f.subject,
    description: f.desc,
    location: f.location,
    category: f.cat,
    recurrence: f.recurrence,
    startDate: isoToDate_(f.date),
    endDate: isoToDate_(f.endDate || f.date),
    startTime: f.allDay ? '' : f.start,
    endTime: f.allDay ? '' : f.end,
    allDay: !!f.allDay,
  };
  const t = buildEventTimes_(rec);
  const moved = f.status === CONFIG.STATUS.VERSCHOBEN && f.movedToText ? parseVerschobenAuf_(f.movedToText) : null;
  const res = buildEventResource_(rec, t.start, t.end, t.isAllDay, cats, f.status, moved);
  const cat = categoryInfo_(rec, cats);

  const priv = {
    dp: V3.SCHEMA,
    subject: f.subject || '',
    desc: f.desc || '',
    cat: cat.name || '',
    status: f.status || CONFIG.STATUS.AKTIV,
    movedTo: f.movedTo || '',
    movedToText: f.movedToText || '',
    movedFrom: f.movedFrom || '',
    changed: f.changed || '',
    // Zeitpunkt, zu dem das Script zuletzt geschrieben hat – spätere Änderungen kamen direkt aus Google
    sync: new Date().toISOString(),
  };
  if (f.units) priv.units = f.units;
  // Google erlaubt höchstens 1024 Zeichen pro Wert; lange Beschreibungen werden aus dem sichtbaren Text rekonstruiert
  Object.keys(priv).forEach(k => {
    if (String(priv[k]).length > V3.MAX_PRIVATE_VALUE) {
      if (k === 'desc') delete priv[k];
      else priv[k] = String(priv[k]).slice(0, V3.MAX_PRIVATE_VALUE);
    }
  });
  res.extendedProperties = { private: priv };
  return res;
}

/* Erinnerungen: Bei ABGESAGT und VERSCHOBEN (der alte Termin bleibt markiert stehen) werden die
 * Erinnerungen entfernt; die bisherigen merkt sich das Zusatzfeld `rem`, „Wieder aktivieren“ stellt
 * sie wieder her. Google speichert Erinnerungen je Person – das wirkt für das Konto, unter dem das
 * Script läuft; Abonnenten behalten ihre eigenen Standard-Erinnerungen des Kalenders. */
const V3_REMINDERS_OFF = { useDefault: false, overrides: [] };

function v3IsInactive_(status) {
  return status === CONFIG.STATUS.ABGESAGT || status === CONFIG.STATUS.VERSCHOBEN;
}

function v3RemindersOff_(r) {
  return !!r && r.useDefault === false && !(r.overrides && r.overrides.length);
}

/** Erinnerungen als Text fürs Zusatzfeld (höchstens 1024 Zeichen, sonst Standard-Erinnerungen). */
function v3RemText_(reminders) {
  const s = JSON.stringify(reminders || { useDefault: true });
  return s.length > 1000 ? JSON.stringify({ useDefault: true }) : s;
}

/** Termin-Daten fürs Anlegen (ohne Erinnerungen, falls abgesagt/verschoben). */
function v3InsertBody_(f, cats) {
  const res = v3Resource_(f, cats);
  if (v3IsInactive_(f.status)) {
    // z. B. Wiederherstellen eines abgesagten Termins: gleich ohne Erinnerungen anlegen
    res.reminders = V3_REMINDERS_OFF;
    res.extendedProperties.private.rem = v3RemText_({ useDefault: true });
  }
  return res;
}

function v3Insert_(f, cats, calId) {
  calId = calId || CONFIG.CALENDAR_ID;
  const res = v3InsertBody_(f, cats);
  try {
    return v3Tag_(Calendar.Events.insert(res, calId, { sendUpdates: 'none' }), calId);
  } catch (e) {
    // Entwurfs-Kalender von Hand gelöscht → neu anlegen und noch einmal versuchen
    if (calId !== CONFIG.CALENDAR_ID && calId === v3DraftCal_(false) && isGoneError_(e)) {
      PropertiesService.getScriptProperties().deleteProperty(V3.PROP_DRAFT_CAL);
      const fresh = v3DraftCal_(true);
      return v3Tag_(v3Cal_(() => Calendar.Events.insert(res, fresh, { sendUpdates: 'none' })), fresh);
    }
    return v3Cal_(() => { throw e; });
  }
}

/** Vollständig aktualisieren; Erinnerungen, Teilnehmer, EXDATE usw. bleiben erhalten. */
/** Vollständige Termin-Daten fürs Aktualisieren → { calId, body } */
function v3UpdateBody_(existing, f, cats) {
  const payload = v3Resource_(f, cats);
  const merged = mergeForUpdate_(existing, payload);
  const shared = existing.extendedProperties && existing.extendedProperties.shared;
  const priv = payload.extendedProperties.private;
  const oldPriv = (existing.extendedProperties && existing.extendedProperties.private) || {};
  if (v3IsInactive_(f.status)) {
    // bisherige Erinnerungen nur beim ersten Abschalten merken
    priv.rem = oldPriv.rem ? oldPriv.rem : v3RemText_(existing.reminders);
    merged.reminders = V3_REMINDERS_OFF;
  } else if (oldPriv.rem) {
    // wieder aktiv: gemerkte Erinnerungen zurück
    try {
      merged.reminders = JSON.parse(oldPriv.rem);
    } catch (e) {
      merged.reminders = { useDefault: true };
    }
  }
  merged.extendedProperties = shared ? { shared, private: priv } : { private: priv };
  delete merged.__cal;
  return { calId: v3CalOf_(existing), body: merged };
}

function v3Update_(existing, f, cats) {
  const u = v3UpdateBody_(existing, f, cats);
  return v3Tag_(v3Cal_(() => Calendar.Events.update(u.body, u.calId, existing.id, { sendUpdates: 'none' })), u.calId);
}

/* =========================
   PARALLEL: viele Termine auf einmal (UrlFetchApp.fetchAll gegen die Calendar API)
   Statt jeden Termin einzeln nacheinander zu schreiben, gehen bis zu 20 Anfragen
   gleichzeitig raus. Bei „zu viele Anfragen“ wird der Rest einzeln wiederholt.
   ========================= */

const V3_API = 'https://www.googleapis.com/calendar/v3/calendars/';
const V3_PARALLEL = 20;

/** req: { method, cal, id?, suffix?, query?, body? } → URL der Calendar API */
function v3ApiUrl_(r) {
  let url = V3_API + encodeURIComponent(r.cal) + '/events';
  if (r.id) url += '/' + encodeURIComponent(r.id);
  if (r.suffix) url += r.suffix;
  const q = Object.assign({ sendUpdates: 'none' }, r.query || {});
  return url + '?' + Object.keys(q).map(k => `${k}=${encodeURIComponent(q[k])}`).join('&');
}

/** → [{ ok, data, code, error, gone }] in derselben Reihenfolge */
function v3FetchAll_(reqs) {
  const out = new Array(reqs.length);
  if (!reqs.length) return out;
  const token = ScriptApp.getOAuthToken();
  const toFetch = r => {
    const o = { url: v3ApiUrl_(r), method: r.method, headers: { Authorization: 'Bearer ' + token }, muteHttpExceptions: true };
    if (r.body) { o.contentType = 'application/json'; o.payload = JSON.stringify(r.body); }
    return o;
  };
  const parse = resp => {
    const code = resp.getResponseCode();
    const text = resp.getContentText() || '';
    if (code >= 200 && code < 300) return { ok: true, code, data: text ? JSON.parse(text) : null };
    let msg = '';
    try { msg = (JSON.parse(text).error || {}).message || ''; } catch (e) { msg = text.slice(0, 200); }
    const gone = code === 404 || code === 410;
    const limited = code === 429 || (code === 403 && /rate|quota|limit/i.test(msg));
    return { ok: false, code, gone, limited, error: gone ? 'Termin nicht gefunden.' : (msg || `Fehler ${code}`) };
  };
  if (v3FetchAll_.noPermission) return v3SequentialAll_(reqs);
  for (let i = 0; i < reqs.length; i += V3_PARALLEL) {
    const part = reqs.slice(i, i + V3_PARALLEL);
    let resps;
    try {
      resps = UrlFetchApp.fetchAll(part.map(toFetch));
    } catch (e) {
      // Berechtigung „externe Anfragen“ fehlt → für den Rest einzeln über den Kalender-Dienst
      if (/script\.external_request|Berechtigung|permission/i.test(errMsg_(e))) {
        Logger.log('Parallele Anfragen nicht erlaubt (Berechtigung script.external_request fehlt) – arbeite einzeln.');
        v3FetchAll_.noPermission = true;
        const rest = v3SequentialAll_(reqs.slice(i));
        rest.forEach((r, j) => { out[i + j] = r; });
        return out;
      }
      throw e;
    }
    resps.forEach((resp, j) => { out[i + j] = parse(resp); });
  }
  // zu viele Anfragen auf einmal → einzeln mit kurzer Pause wiederholen
  out.forEach((res, i) => {
    if (res && res.limited) {
      Utilities.sleep(1200);
      out[i] = parse(UrlFetchApp.fetch(toFetch(reqs[i]).url, toFetch(reqs[i])));
    }
  });
  out.forEach(res => { if (res && !res.ok && !res.gone && res.error) res.error = V3.MSG_CALENDAR_DOWN + ` (${res.error})`; });
  return out;
}

/** Rückfall ohne UrlFetch: dieselben Anfragen einzeln über den Kalender-Dienst (langsamer, aber ohne Zusatz-Berechtigung). */
function v3SequentialAll_(reqs) {
  return reqs.map(r => {
    try {
      const opt = { sendUpdates: 'none' };
      let data = null;
      if (r.suffix === '/move') data = Calendar.Events.move(r.cal, r.id, r.query.destination, opt);
      else if (r.method === 'post') data = Calendar.Events.insert(r.body, r.cal, opt);
      else if (r.method === 'get') data = Calendar.Events.get(r.cal, r.id);
      else if (r.method === 'put') data = Calendar.Events.update(r.body, r.cal, r.id, opt);
      else if (r.method === 'patch') data = Calendar.Events.patch(r.body, r.cal, r.id, opt);
      else if (r.method === 'delete') Calendar.Events.remove(r.cal, r.id, opt);
      return { ok: true, code: 200, data };
    } catch (e) {
      const gone = isGoneError_(e);
      return { ok: false, gone, error: gone ? 'Termin nicht gefunden.' : V3.MSG_CALENDAR_DOWN + ` (${errMsg_(e)})` };
    }
  });
}

/** Mehrere Termine auf einmal holen; ids → [ev|null]. Sucht zuerst im vermuteten Kalender, dann im anderen. */
function v3GetEvents_(ids) {
  const draft = v3DraftCal_(false);
  const first = ids.map(id => (draft && v3IsKnownDraft_(id) ? draft : CONFIG.CALENDAR_ID));
  const res = v3FetchAll_(ids.map((id, i) => ({ method: 'get', cal: first[i], id })));
  const evs = res.map((r, i) => (r.ok && r.data && r.data.status !== 'cancelled' ? v3Tag_(r.data, first[i]) : null));
  if (draft) {
    const retry = ids.map((id, i) => (!evs[i] && res[i].gone ? i : -1)).filter(i => i !== -1);
    const other = i => (first[i] === draft ? CONFIG.CALENDAR_ID : draft);
    const res2 = v3FetchAll_(retry.map(i => ({ method: 'get', cal: other(i), id: ids[i] })));
    retry.forEach((i, k) => { if (res2[k].ok && res2[k].data && res2[k].data.status !== 'cancelled') evs[i] = v3Tag_(res2[k].data, other(i)); });
  }
  ids.forEach((id, i) => { if (!evs[i] && !res[i].ok && !res[i].gone) throw new Error(res[i].error); });
  return evs;
}

/** Aus dem Zwischenspeicher: liegt dieser Termin im Entwurfs-Kalender? (spart vergebliche Abfragen) */
function v3IsKnownDraft_(id) {
  if (!v3IsKnownDraft_.ids) {
    const data = v3CacheGet_();
    v3IsKnownDraft_.ids = new Set(((data && data.events) || []).filter(e => e.draft).map(e => e.eventId));
  }
  return v3IsKnownDraft_.ids.has(id);
}

/**
 * Einmalig im Editor: Erinnerungen aus allen schon abgesagten bzw. verschobenen Terminen entfernen.
 * Bricht nach 5 Minuten sauber ab – dann einfach erneut starten.
 */
function erinnerungenBeiAbsagenEntfernen() {
  const t0 = Date.now();
  const cats = v3Categories_();
  let changed = 0;
  let done = true;
  for (const ev of v3ListEvents_()) {
    if (Date.now() - t0 > V3.MAX_RUNTIME_MS) { done = false; break; }
    const f = v3Fields_(ev, cats);
    if (!v3IsInactive_(f.status) || v3RemindersOff_(ev.reminders)) continue;
    try {
      v3Update_(ev, f, cats);
      changed++;
    } catch (e) {
      Logger.log(`Nicht geändert (${ev.id}, ${f.subject}): ${errMsg_(e)}`);
    }
  }
  v3CacheClear_();
  const msg = `Erinnerungen entfernt bei ${changed} abgesagten/verschobenen Terminen.` +
    (done ? '' : ' Zeitlimit erreicht – bitte erinnerungenBeiAbsagenEntfernen() erneut starten.');
  Logger.log(msg);
  return msg;
}

/** Termin holen; null, wenn es ihn nicht (mehr) gibt. */
/** Termin holen (erst im Dienstplan-, dann im Entwurfs-Kalender); null, wenn es ihn nicht (mehr) gibt. */
function v3GetEvent_(id) {
  if (!id) return null;
  const draft = v3DraftCal_(false);
  let cals = draft ? [CONFIG.CALENDAR_ID, draft] : [CONFIG.CALENDAR_ID];
  if (draft && v3IsKnownDraft_(id)) cals = [draft, CONFIG.CALENDAR_ID];
  for (const calId of cals) {
    try {
      const ev = Calendar.Events.get(calId, id);
      if (ev && ev.status !== 'cancelled') return v3Tag_(ev, calId);
    } catch (e) {
      if (!isGoneError_(e)) return v3Cal_(() => { throw e; });
    }
  }
  return null;
}

/** Kalender-Aufruf; Fehler/Zeitüberschreitung von Google → verständliche Meldung (V3 Kapitel 4). */
function v3Cal_(fn) {
  try {
    return fn();
  } catch (e) {
    const msg = errMsg_(e);
    if (/API call to calendar|calendar\.events|Service invoked|timed out|Zeitüberschreitung|Backend Error|Internal error|Rate Limit|unavailable|Exceeded/i.test(msg)) {
      Logger.log('Kalender-Fehler: ' + msg);
      throw new Error(V3.MSG_CALENDAR_DOWN);
    }
    throw e;
  }
}

/** Folgetermin beim Verschieben: gleiche Dauer, gleiche Daten, Verknüpfung movedFrom. */
function v3FollowUpFields_(f, newDate, newTime, originId, stamp) {
  const vom = `(verschoben vom ${Utilities.formatDate(isoToDate_(f.date), CONFIG.TIMEZONE, 'dd.MM.yyyy')})`;
  const baseDesc = (f.desc || '').replace(/^\(verschoben vom \d{2}\.\d{2}\.\d{4}\)\s*/, '');
  const out = {
    subject: f.subject, cat: f.cat, location: f.location, recurrence: '', units: f.units || '',
    desc: baseDesc ? `${vom}\n\n${baseDesc}` : vom,
    status: CONFIG.STATUS.AKTIV, movedTo: '', movedToText: '', movedFrom: originId, changed: stamp,
  };
  const days = Math.round((isoToDate_(f.endDate || f.date) - isoToDate_(f.date)) / 86400000);
  if (f.allDay) {
    return Object.assign(out, { allDay: true, date: newDate, endDate: dateToIso_(new Date(isoToDate_(newDate).getTime() + days * 86400000)), start: '', end: '' });
  }
  const mins = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const startMin = mins(newTime) != null ? mins(newTime) : mins(f.start);
  const oldStart = mins(f.start);
  const oldEnd = mins(f.end);
  const duration = oldStart != null && oldEnd != null ? oldEnd - oldStart + days * 1440 : CONFIG.DEFAULT_DURATION_MIN;
  const [y, m, d] = newDate.split('-').map(Number);
  const s = new Date(y, m - 1, d, Math.floor(startMin / 60), startMin % 60, 0, 0);
  const e = new Date(s.getTime() + Math.max(duration, 1) * 60000);
  const fmt = (dt, p) => Utilities.formatDate(dt, CONFIG.TIMEZONE, p);
  return Object.assign(out, { allDay: false, date: fmt(s, 'yyyy-MM-dd'), endDate: fmt(e, 'yyyy-MM-dd'), start: fmt(s, 'HH:mm'), end: fmt(e, 'HH:mm') });
}

function v3Stamp_(userName) {
  return `${Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd.MM.yyyy HH:mm')} · ${userName || 'App'}`;
}

/* =========================
   BLATT „Gelöscht“ (V3 Kapitel 5.3)
   ========================= */

function v3BackupRow_(ev, f) {
  const v = f.movedToText ? parseVerschobenAuf_(f.movedToText) : null;
  return [
    f.subject, isoToDate_(f.date), f.allDay ? '' : f.start, isoToDate_(f.endDate || f.date), f.allDay ? '' : f.end, !!f.allDay,
    f.desc, f.location, f.cat, ev.__cal ? `${f.status} (${V3.DRAFT_MARK})` : f.status,
    v ? formatVerschoben_(v, false) : '', f.recurrence, ev.id, f.changed, f.movedTo,
  ];
}

function v3WriteDeleted_(ev, f, userName) {
  v3WriteDeletedMany_([{ ev, f }], userName);
}

/** Mehrere Zeilen auf einmal ins Blatt „Gelöscht“ (ein Schreibzugriff statt vieler). */
function v3WriteDeletedMany_(list, userName) {
  if (!list.length) return;
  const ss = getSs_();
  const headers = V3.BACKUP_HEADERS.concat(['Gelöscht am', 'Gelöscht von']);
  let sheet = ss.getSheetByName(V3.DELETED_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(V3.DELETED_SHEET);
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sheet.setFrozenRows(1);
    v3Protect_(sheet);
  }
  const when = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, 'dd.MM.yyyy HH:mm');
  const rows = list.map(x => v3BackupRow_(x.ev, x.f).concat([when, userName || '']));
  const start = sheet.getLastRow() + 1;
  if (sheet.getMaxRows() < start + rows.length - 1) sheet.insertRowsAfter(sheet.getMaxRows(), start + rows.length - 1 - sheet.getMaxRows());
  sheet.getRange(start, 1, rows.length, headers.length).setValues(rows);
}

/* =========================
   CACHE (V3 Kapitel 4: Script-Cache, 5 Minuten, Teile < 90 KB)
   ========================= */

function v3CachePut_(data) {
  try {
    const json = JSON.stringify(data);
    const n = Math.ceil(json.length / V3.CACHE_CHUNK_CHARS) || 1;
    const obj = {};
    for (let i = 0; i < n; i++) obj[`${V3.CACHE_KEY}_${i}`] = json.slice(i * V3.CACHE_CHUNK_CHARS, (i + 1) * V3.CACHE_CHUNK_CHARS);
    obj[`${V3.CACHE_KEY}_n`] = String(n);
    CacheService.getScriptCache().putAll(obj, V3.CACHE_KEEP_SECONDS);
  } catch (e) {
    Logger.log('Cache nicht gespeichert: ' + errMsg_(e));
  }
}

function v3CacheGet_() {
  try {
    const cache = CacheService.getScriptCache();
    const n = Number(cache.get(`${V3.CACHE_KEY}_n`));
    if (!n) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(`${V3.CACHE_KEY}_${i}`);
    const parts = cache.getAll(keys);
    if (keys.some(k => parts[k] == null)) return null;
    return JSON.parse(keys.map(k => parts[k]).join(''));
  } catch (e) {
    return null;
  }
}

function v3CacheClear_() {
  try { CacheService.getScriptCache().remove(`${V3.CACHE_KEY}_n`); } catch (e) { /* egal */ }
}

/* =========================
   ZEILE AUS DEM BACKUP → ZUSATZFELDER
   ========================= */

/** Felder aus einer Backup-Zeile (Wiederherstellen). */
function v3FieldsFromRow_(r, movedFromMap, isEventId) {
  const rec = r.rec;
  const sd = parseDate_(rec.startDate);
  if (!sd) throw new Error('Start Date fehlt/ungültig');
  const ed = parseDate_(rec.endDate) || sd;
  const v = parseVerschobenAuf_(rec.verschobenAuf);
  const pad = n => String(n).padStart(2, '0');
  const movedToText = v ? `${dateToIso_(v.date)}${v.hasTime ? `T${pad(v.hours)}:${pad(v.minutes)}` : ''}` : '';
  return {
    subject: rec.subject,
    desc: stripCategoryLine_(rec.description || '').rest,
    cat: rec.category,
    location: (rec.location || '').trim(),
    recurrence: rec.recurrence,
    allDay: !!rec.allDay,
    date: dateToIso_(sd),
    endDate: dateToIso_(ed < sd ? sd : ed),
    start: rec.allDay ? '' : timeToStr_(rec.startTime),
    end: rec.allDay ? '' : timeToStr_(rec.endTime),
    status: r.status,
    movedTo: isEventId(rec.folgeterminId) ? rec.folgeterminId : '',
    movedToText: r.status === CONFIG.STATUS.VERSCHOBEN ? movedToText : '',
    movedFrom: movedFromMap[rec.eventId] || '',
    changed: r.changed,
  };
}

/* =========================
   BACKUP INS SHEET (V3 Kapitel 5.1)
   ========================= */

/**
 * Schreibt alle Termine aus dem Kalender nach DataSheet (Zeile 1 Hinweis, Zeile 2 Kopfzeile)
 * die Kategorien nach Categories und die Einheiten nach Einheiten. Läuft nachts per Trigger (enableNightlyBackup).
 */
function backupToSheet() {
  const now = new Date();
  const cats = v3Categories_();
  const rows = v3SortedFields_(v3ListAllEvents_({ forApp: true }), cats).map(x => v3BackupRow_(x.ev, x.f));
  const hint = `${V3.BACKUP_PREFIX}${Utilities.formatDate(now, CONFIG.TIMEZONE, 'dd.MM.yyyy, HH:mm')} – ` +
    'Änderungen hier haben keine Wirkung. Termine bitte in der App bearbeiten.';

  const ss = getSs_();
  const sheet = getSheet_();
  v3WriteTable_(sheet, [[hint], V3.BACKUP_HEADERS].concat(rows), 2);
  sheet.getRange(1, 1).setFontStyle('italic');

  let catSheet = ss.getSheetByName(CONFIG.CATEGORY_SHEET_NAME);
  if (!catSheet) catSheet = ss.insertSheet(CONFIG.CATEGORY_SHEET_NAME);
  v3WriteCategorySheet_(catSheet, cats.list);

  const unitSheet = unitsBackup_(ss);

  [sheet, catSheet, unitSheet, ss.getSheetByName(V3.DELETED_SHEET)].forEach(v3Protect_);

  const msg = `Backup fertig: ${rows.length} Termine, ${cats.list.length} Kategorien, Einheiten.`;
  Logger.log(msg);
  toast_(msg, 8);
  return msg;
}

/** Täglicher Trigger gegen 03:00 Uhr (Google startet ihn irgendwann zwischen 3 und 4 Uhr). */
function enableNightlyBackup() {
  removeBackupTriggers_();
  ScriptApp.newTrigger(V3.BACKUP_HANDLER).timeBased().atHour(3).everyDays(1).inTimezone(CONFIG.TIMEZONE).create();
  const msg = 'Nächtliches Backup eingerichtet (täglich gegen 03:00 Uhr).';
  Logger.log(msg);
  return msg;
}

function disableNightlyBackup() {
  removeBackupTriggers_();
  const msg = 'Nächtliches Backup ausgeschaltet.';
  Logger.log(msg);
  return msg;
}

function removeBackupTriggers_() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === V3.BACKUP_HANDLER)
    .forEach(t => ScriptApp.deleteTrigger(t));
}

/** Termine mit ihren Feldern, nach Datum und Beginn sortiert. */
function v3SortedFields_(events, cats) {
  return events
    .map(ev => ({ ev, f: v3Fields_(ev, cats) }))
    .sort((a, b) => (a.f.date + (a.f.start || '00:00')).localeCompare(b.f.date + (b.f.start || '00:00')));
}

/** Blatt komplett ersetzen: Inhalt, Formate, Dropdowns und bedingte Formatierung weg, dann schreiben. */
function v3WriteTable_(sheet, rows, frozenRows) {
  const width = Math.max.apply(null, rows.map(r => r.length));
  const data = rows.map(r => r.concat(new Array(width - r.length).fill('')));
  sheet.clear();
  sheet.clearConditionalFormatRules();
  sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).clearDataValidations();
  if (sheet.getMaxRows() < data.length) sheet.insertRowsAfter(sheet.getMaxRows(), data.length - sheet.getMaxRows());
  if (sheet.getMaxColumns() < width) sheet.insertColumnsAfter(sheet.getMaxColumns(), width - sheet.getMaxColumns());
  sheet.getRange(1, 1, data.length, width).setValues(data);
  sheet.setFrozenRows(frozenRows);
  sheet.getRange(frozenRows, 1, 1, width).setFontWeight('bold');
}

/** Blatt Categories: gleicher Aufbau wie bisher (Category · ColorId · Farbe), damit der Rückweg passt. */
function v3WriteCategorySheet_(catSheet, list) {
  const rows = list.map(c => [c.name, Number(c.colorId) || c.colorId, CONFIG.CATEGORY_COLORS[c.colorId] || '']);
  v3WriteTable_(catSheet, [['Category', 'ColorId', 'Farbe']].concat(rows), 1);
  if (rows.length) {
    catSheet.getRange(2, 3, rows.length, 1).setBackgrounds(list.map(c => [CONFIG.CATEGORY_COLOR_HEX[c.colorId] || null]));
  }
}

/** true, wenn DataSheet ein Backup enthält (Hinweiszeile in A1). */
function v3IsBackupLayout_(sheet) {
  return String(sheet.getRange(1, 1).getValue() || '').indexOf(V3.BACKUP_PREFIX) === 0;
}

/* =========================
   SCHUTZ (V3 Kapitel 5.2)
   ========================= */

/** Nur der Eigentümer (und damit das Script) darf schreiben. */
function v3Protect_(sheet) {
  if (!sheet) return;
  try {
    const type = SpreadsheetApp.ProtectionType.SHEET;
    const p = sheet.getProtections(type).find(x => x.getDescription() === V3.PROTECT_DESC) ||
      sheet.protect().setDescription(V3.PROTECT_DESC);
    // Eigentümer und ausführender Nutzer lassen sich nicht entfernen (Google) – so bleiben nur sie.
    // Ohne Session.getEffectiveUser(), das bräuchte eine zusätzliche Berechtigung (userinfo.email).
    const editors = p.getEditors();
    if (editors.length) p.removeEditors(editors);
    if (p.canDomainEdit()) p.setDomainEdit(false);
  } catch (e) {
    Logger.log(`Schutz für „${sheet.getName()}“ nicht gesetzt: ${errMsg_(e)}`);
  }
}

/* =========================
   WIEDERHERSTELLEN (V3 Kapitel 5.4)
   ========================= */

/** Menü: markierte Zeile in „Gelöscht“ oder „DataSheet“ wieder in den Kalender bringen. */
function restoreFromBackup() {
  const ui = SpreadsheetApp.getUi();
  const sheet = getSs_().getActiveSheet();
  try {
    const row = sheet.getActiveRange() ? sheet.getActiveRange().getRow() : 0;
    ui.alert('Termin wiederherstellen', v3RestoreRow_(sheet, row).message, ui.ButtonSet.OK);
  } catch (e) {
    ui.alert('Termin wiederherstellen', errMsg_(e), ui.ButtonSet.OK);
  }
}

/** → { restored: bool, message, eventId } */
function v3RestoreRow_(sheet, rowIndex) {
  const name = sheet.getName();
  if (name !== V3.DELETED_SHEET && name !== CONFIG.SHEET_NAME) {
    throw new Error(`Bitte zuerst im Blatt „${V3.DELETED_SHEET}“ oder „${CONFIG.SHEET_NAME}“ eine Terminzeile markieren.`);
  }
  const headerRow = name === CONFIG.SHEET_NAME && v3IsBackupLayout_(sheet) ? 2 : 1;
  if (!rowIndex || rowIndex <= headerRow || rowIndex > sheet.getLastRow()) {
    throw new Error('Bitte eine Terminzeile markieren (nicht die Kopfzeile).');
  }
  const width = sheet.getLastColumn();
  const map = {};
  sheet.getRange(headerRow, 1, 1, width).getValues()[0].forEach((h, i) => {
    const k = String(h || '').trim().toLowerCase();
    if (k && map[k] == null) map[k] = i;
  });
  if (map.eventid == null || map.subject == null) throw new Error('In diesem Blatt fehlen die Spalten „Subject“ oder „EventId“.');
  const rec = rowToRecord_(sheet.getRange(rowIndex, 1, 1, width).getValues()[0], map);
  if (!rec.subject) throw new Error('Die markierte Zeile ist leer.');

  if (rec.eventId && v3GetEvent_(rec.eventId)) {
    return { restored: false, message: 'Dieser Termin ist noch im Kalender.', eventId: rec.eventId };
  }

  return withWebLock_(() => {
    const S = CONFIG.STATUS;
    const isDraft = new RegExp(V3.DRAFT_MARK, 'i').test(rec.status || '');
    let status = normalizeStatus_(String(rec.status || '').replace(/\(?\s*ENTWURF\s*\)?/i, '').trim()) || S.AKTIV;
    if (status === S.LOESCHEN || status === S.GELOESCHT) status = S.AKTIV;
    const oldId = rec.eventId;
    // Verknüpfungen: Ursprung (movedTo = alte ID) und Folgetermin (movedFrom = alte ID)
    const origins = oldId ? v3FindByPrivate_('movedTo', oldId) : [];
    const follows = oldId ? v3FindByPrivate_('movedFrom', oldId) : [];
    const exists = id => !!id && !/^Zeile\s/i.test(id) && !!v3GetEvent_(id);
    const movedFromMap = {};
    if (oldId && origins.length) movedFromMap[oldId] = origins[0].id;

    const f = v3FieldsFromRow_({ rec, status, changed: v3Stamp_('wiederhergestellt') }, movedFromMap, exists);
    const cats = v3Categories_();
    const created = v3Insert_(f, cats, isDraft ? v3DraftCal_(true) : CONFIG.CALENDAR_ID);

    origins.concat(follows).forEach(ev => {
      try {
        const g = v3Fields_(ev, cats);
        if (g.movedTo === oldId) g.movedTo = created.id;
        if (g.movedFrom === oldId) g.movedFrom = created.id;
        v3Update_(ev, g, cats);
      } catch (e) {
        Logger.log(`Verknüpfung nicht aktualisiert (${ev.id}): ${errMsg_(e)}`);
      }
    });

    sheet.getRange(rowIndex, map.eventid + 1).setValue(created.id);
    v3CacheClear_();
    const when = Utilities.formatDate(isoToDate_(f.date), CONFIG.TIMEZONE, 'dd.MM.yyyy') + (f.allDay ? '' : `, ${f.start} Uhr`);
    return {
      restored: true,
      eventId: created.id,
      message: `Wiederhergestellt: „${f.subject}“ am ${when}. Die neue EventId steht jetzt in der Zeile.`,
    };
  });
}

/** Termine mit einem bestimmten privaten Zusatzfeld (z. B. movedTo = ID). */
function v3FindByPrivate_(key, value) {
  const draft = v3DraftCal_(false);
  const out = [];
  (draft ? [CONFIG.CALENDAR_ID, draft] : [CONFIG.CALENDAR_ID]).forEach(calId => {
    const resp = v3Cal_(() => Calendar.Events.list(calId, {
      privateExtendedProperty: `${key}=${value}`,
      singleEvents: false,
      showDeleted: false,
      maxResults: 50,
    }));
    (resp.items || []).forEach(ev => { if (ev.status !== 'cancelled' && !ev.recurringEventId) out.push(v3Tag_(ev, calId)); });
  });
  return out;
}
