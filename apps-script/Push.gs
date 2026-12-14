/******************************************************
 * Dienstplan – eigene Push-Mitteilungen (Web Push)
 *
 * Gehört ins SELBE Apps-Script-Projekt wie WebApp.gs, Kalender.gs, Fahrzeuge.gs.
 *
 * Ablauf:
 *   1. Das Handy meldet sich in der App an (Mehr → Mitteilungen). Der Browser
 *      liefert eine „Push-Adresse“ beim Push-Dienst von Apple, Google oder Mozilla.
 *   2. Bei Änderungen legt dieses Script den Text in den Posteingang des Geräts
 *      (Blatt „Push-Abos“) und stupst die Push-Adresse an – OHNE Inhalt.
 *   3. Das Handy holt sich den Text beim Eintreffen hier ab (Aktion pushInbox)
 *      und zeigt ihn an. Über den Push-Dienst laufen also keine Termindaten.
 *
 * Schlüssel: Das VAPID-Schlüsselpaar wird beim ersten Gebrauch erzeugt und liegt
 * nur in den Script-Eigenschaften (PUSH_VAPID) – nie im Code oder im Repo.
 *
 * Zeitsteuerung (legt das Script selbst an, sobald sich ein Gerät anmeldet):
 *   pushTick   alle 5 Minuten – Änderungen direkt in Google, Erinnerungen
 *   pushFlush  nur noch Ersatz, falls das sofortige Senden am Ende einer Anfrage nicht klappt
 ******************************************************/

const PUSH = {
  PROP_VAPID: 'PUSH_VAPID',
  PROP_QUEUE: 'PUSH_QUEUE',
  PROP_SENT: 'PUSH_SENT',
  PROP_EVENING: 'PUSH_EVENING',
  PROP_SOON: 'PUSH_SOON',
  SHEET_SUBS: 'Push-Abos',
  SHEET_STATE: 'Push-Stand',
  NOTIFY_DAYS: 180,          // Änderungen nur für Termine in diesem Zeitraum melden
  EVENING_HOUR: 18,          // Erinnerung „am Vorabend“ ab dieser Stunde
  REMIND_MINUTES: 120,       // Erinnerung „2 Stunden vorher“
  INBOX_MAX: 10,
  INBOX_KEEP_MS: 3 * 24 * 60 * 60 * 1000,
  MAX_SUBS: 300,
  JWT_HOURS: 12,
  TICK_MINUTES: 5,           // Änderungen direkt in Google spätestens nach so vielen Minuten
  // Nur echte Push-Dienste anstupsen – keine beliebigen Adressen
  HOSTS: [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/,
    /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/],
  DEFAULT_PREFS: { changes: true, remind: 'evening', vehicles: true },
};

const PUSH_ACTIONS = ['pushKey', 'pushSubscribe', 'pushUnsubscribe', 'pushPrefs', 'pushTest'];

function handlePush_(action, data, user) {
  switch (action) {
    case 'pushKey': return pushKey_(data, user);
    case 'pushSubscribe': return pushSubscribe_(data, user);
    case 'pushUnsubscribe': return pushUnsubscribe_(data);
    case 'pushPrefs': return pushPrefs_(data, user);
    case 'pushTest': return pushTest_(data, user);
    default: throw new Error(`Unbekannte Aktion: ${action}`);
  }
}

/* =========================
   AKTIONEN DER APP
   ========================= */

/** Öffentlicher Schlüssel für die Anmeldung + Einstellungen dieses Geräts (falls angemeldet). */
function pushKey_(data, user) {
  const key = pushVapid_().pub;
  try { pushEnsureTick_(); } catch (e) { /* egal */ }
  let prefs = null;
  if (data && data.endpoint) {
    const sub = pushLoadSubs_().find(s => s.endpoint === String(data.endpoint));
    if (sub && sub.userName === user.name) prefs = sub.prefs;
  }
  return { push: { key, prefs } };
}

function pushSubscribe_(data, user) {
  const sub = data && data.subscription;
  const endpoint = pushCheckEndpoint_(sub && sub.endpoint);
  const prefs = pushCleanPrefs_(data.prefs);
  return pushWithLock_(() => {
    const subs = pushLoadSubs_();
    const wasEmpty = !subs.length;
    let entry = subs.find(s => s.endpoint === endpoint);
    if (!entry) {
      if (subs.length >= PUSH.MAX_SUBS) throw new Error('Zu viele angemeldete Geräte.');
      entry = { endpoint, created: new Date().toISOString(), inbox: [] };
      subs.push(entry);
    }
    Object.assign(entry, { userId: user.id || '', userName: user.name, role: user.role, prefs });
    pushSaveSubs_(subs);
    pushEnsureTick_();
    if (wasEmpty) {
      try { pushDiff_(); } catch (e) { Logger.log('Push-Stand anlegen fehlgeschlagen: ' + errMsg_(e)); }
    }
    return { push: { prefs }, message: 'Mitteilungen sind eingeschaltet.' };
  });
}

function pushUnsubscribe_(data) {
  const endpoint = String((data && data.endpoint) || '');
  return pushWithLock_(() => {
    const subs = pushLoadSubs_();
    const left = subs.filter(s => s.endpoint !== endpoint);
    if (left.length !== subs.length) pushSaveSubs_(left);
    return { push: { prefs: null }, message: 'Mitteilungen sind ausgeschaltet.' };
  });
}

function pushPrefs_(data, user) {
  const endpoint = String((data && data.endpoint) || '');
  const prefs = pushCleanPrefs_(data.prefs);
  return pushWithLock_(() => {
    const subs = pushLoadSubs_();
    const entry = subs.find(s => s.endpoint === endpoint);
    if (!entry) throw new Error('Dieses Gerät ist nicht für Mitteilungen angemeldet.');
    Object.assign(entry, { userId: user.id || '', userName: user.name, role: user.role, prefs });
    pushSaveSubs_(subs);
    return { push: { prefs } };
  });
}

function pushTest_(data, user) {
  const endpoint = String((data && data.endpoint) || '');
  return pushWithLock_(() => {
    const subs = pushLoadSubs_();
    const entry = subs.find(s => s.endpoint === endpoint);
    if (!entry) throw new Error('Dieses Gerät ist nicht für Mitteilungen angemeldet.');
    const out = new Map([[entry, [{ title: 'Test-Mitteilung', body: `Hallo ${user.name}, die Mitteilungen funktionieren.`, tag: 'test' }]]]);
    const codes = pushDeliver_(out, subs);
    pushSaveSubs_(subs.filter(s => !s.gone));
    const code = codes[0];
    if (code >= 200 && code < 300) return { message: 'Test-Mitteilung ist unterwegs.' };
    if (code === 404 || code === 410) throw new Error('Der Push-Dienst kennt dieses Gerät nicht mehr. Bitte Mitteilungen neu einschalten.');
    if (!code) throw new Error(`Senden fehlgeschlagen: ${pushDeliver_.lastError || 'unbekannter Fehler'}`);
    throw new Error(`Der Push-Dienst hat die Mitteilung abgelehnt (HTTP ${code}).`);
  });
}

/**
 * Ohne Zugangscode: Der Service-Worker holt beim Eintreffen eines Pushs den Text ab.
 * Kennt nur, wer die (geheime, zufällige) Push-Adresse des Geräts hat.
 */
function pushInbox_(data) {
  const endpoint = String((data && data.endpoint) || '');
  if (!endpoint) return { ok: false, messages: [] };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: true, messages: [] };
  try {
    const subs = pushLoadSubs_();
    const entry = subs.find(s => s.endpoint === endpoint);
    if (!entry) return { ok: false, messages: [] };
    const inbox = entry.inbox || [];
    let msgs = inbox.filter(m => !m.d);
    // nichts Neues (z.B. doppelt angestupst): letzte Mitteilung erneut liefern,
    // weil Safari bei jedem Push eine Anzeige verlangt (gleiches tag → ersetzt sie nur)
    if (!msgs.length && inbox.length) msgs = [inbox[inbox.length - 1]];
    if (inbox.some(m => !m.d)) {
      inbox.forEach(m => { m.d = 1; });
      pushSaveSubs_(subs);
    }
    return { ok: true, messages: msgs.map(m => ({ title: m.title, body: m.body, tag: m.tag })) };
  } finally {
    lock.releaseLock();
  }
}

/* =========================
   ANSTOSS AUS DEN ANDEREN TEILEN
   ========================= */

/** Nach Schreib-Aktionen der App: Änderungen bald melden (ohne den, der geändert hat). */
function pushMarkChanged_(user) {
  try {
    pushEnqueue_({ diff: 1, actor: user && user.name });
  } catch (e) {
    Logger.log('Push vormerken fehlgeschlagen: ' + errMsg_(e));
  }
}

/** Neue oder geänderte Fahrzeug-Anfrage → Admins. */
function pushVehicleRequest_(user, f, edited) {
  try {
    pushEnqueue_({
      to: { admins: 1, pref: 'vehicles', not: user.name },
      title: edited ? 'Fahrzeug-Anfrage geändert' : 'Neue Fahrzeug-Anfrage',
      body: `${user.name}: ${f.vehicles.join(', ')} · ${pushWhen_({ d: f.date, a: f.allDay, st: f.start })}\n${f.purpose}`,
      tag: 'fz-req',
    });
  } catch (e) {
    Logger.log('Push Fahrzeug-Anfrage fehlgeschlagen: ' + errMsg_(e));
  }
}

/** Entscheidung eines Admins → wer angefragt hat. */
function pushVehicleDecision_(meta, f, decision) {
  if (!meta || !meta.requestedBy) return;
  try {
    const ok = decision === 'confirm';
    pushEnqueue_({
      to: { names: [meta.requestedBy], pref: 'vehicles', not: meta.decidedBy },
      title: ok ? 'Fahrzeug bestätigt' : 'Fahrzeug-Anfrage abgelehnt',
      body: `${f.vehicles.join(', ')} · ${pushWhen_({ d: f.date, a: f.allDay, st: f.start })}`
        + (!ok && meta.reason ? `\nGrund: ${meta.reason}` : ''),
      tag: 'fz-dec',
    });
  } catch (e) {
    Logger.log('Push Fahrzeug-Entscheidung fehlgeschlagen: ' + errMsg_(e));
  }
}

function pushEnqueue_(item) {
  const props = PropertiesService.getScriptProperties();
  // Ohne angemeldete Geräte gibt es nichts zu tun (spart den Zeitauslöser)
  if (!props.getProperty(PUSH.PROP_VAPID)) return;
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) return;
  try {
    let q = [];
    try { q = JSON.parse(props.getProperty(PUSH.PROP_QUEUE) || '[]'); } catch (e) { q = []; }
    q.push(Object.assign({ at: Date.now() }, item));
    props.setProperty(PUSH.PROP_QUEUE, JSON.stringify(q.slice(-50)));
  } finally {
    lock.releaseLock();
  }
  pushEnqueue_.pending = true; // am Ende der Anfrage sofort senden (pushAfterRequest_)
}

/**
 * Läuft in doPost NACH der Aktion (außerhalb der Schreibsperre): sendet sofort.
 * Zeitauslöser mit „in 5 Sekunden“ starten bei Google oft erst nach Minuten –
 * daher nur noch als Ersatz, wenn das sofortige Senden nicht klappt.
 */
function pushAfterRequest_() {
  if (!pushEnqueue_.pending) return;
  pushEnqueue_.pending = false;
  let ok = false;
  try {
    ok = pushRun_({ reminders: false, cached: true, wait: 5000 });
  } catch (e) {
    Logger.log('Push sofort senden fehlgeschlagen: ' + errMsg_(e));
  }
  if (!ok) pushSoon_();
}

function pushTakeQueue_() {
  const props = PropertiesService.getScriptProperties();
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(10000)) return [];
  try {
    let q = [];
    try { q = JSON.parse(props.getProperty(PUSH.PROP_QUEUE) || '[]'); } catch (e) { q = []; }
    props.deleteProperty(PUSH.PROP_QUEUE);
    return q;
  } finally {
    lock.releaseLock();
  }
}

/** Einmaligen Zeitauslöser in ein paar Sekunden anlegen (falls nicht schon einer wartet). */
function pushSoon_() {
  const props = PropertiesService.getScriptProperties();
  const last = Number(props.getProperty(PUSH.PROP_SOON) || 0);
  if (Date.now() - last < 5 * 60 * 1000) return; // wartet schon einer
  try {
    ScriptApp.newTrigger('pushFlush').timeBased().after(5 * 1000).create();
    props.setProperty(PUSH.PROP_SOON, String(Date.now()));
  } catch (e) {
    Logger.log('Push-Auslöser anlegen fehlgeschlagen (pushTick übernimmt): ' + errMsg_(e));
  }
}

/* =========================
   ZEITAUSLÖSER
   ========================= */

function pushFlush() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'pushFlush')
    .forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteProperty(PUSH.PROP_SOON);
  pushRun_({ reminders: false });
}

function pushTick() {
  pushRun_({ reminders: true, diff: true });
}

function pushEnsureTick_() {
  const has = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'pushTick');
  const props = PropertiesService.getScriptProperties();
  if (has && props.getProperty('PUSH_TICK_MIN') === String(PUSH.TICK_MINUTES)) return;
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'pushTick').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('pushTick').timeBased().everyMinutes(PUSH.TICK_MINUTES).create();
  props.setProperty('PUSH_TICK_MIN', String(PUSH.TICK_MINUTES));
}

/**
 * Einmalig im Editor ausführen, falls beim Test „UrlFetchApp … script.external_request“ erscheint:
 * fragt die Berechtigung „externe Anfragen“ ab (Push-Dienste von Apple/Google anschreiben).
 */
function pushBerechtigen() {
  ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, ['https://www.googleapis.com/auth/script.external_request']);
  const code = UrlFetchApp.fetch('https://fcm.googleapis.com/', { muteHttpExceptions: true }).getResponseCode();
  Logger.log(`Berechtigung vorhanden – Push-Dienst erreichbar (HTTP ${code}).`);
}

/** Zum Abschalten im Editor: entfernt die Zeitauslöser (Abos bleiben gespeichert). */
function disablePush() {
  ScriptApp.getProjectTriggers()
    .filter(t => ['pushTick', 'pushFlush'].includes(t.getHandlerFunction()))
    .forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Push-Zeitauslöser entfernt.');
}

function pushRun_(opts) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(opts.wait || 60000)) return false;
  try {
    const queue = pushTakeQueue_();
    let subs = pushLoadSubs_();
    if (!subs.length) return true;
    subs = pushDropRevoked_(subs);
    const out = new Map();
    const add = (sub, msg) => {
      if (!out.has(sub)) out.set(sub, []);
      out.get(sub).push(msg);
    };

    // 1. direkte Mitteilungen (Fahrzeuge)
    queue.filter(q => q.to).forEach(q => {
      subs.forEach(s => {
        const p = s.prefs || {};
        if (q.to.pref && !p[q.to.pref]) return;
        if (q.to.not && s.userName === q.to.not) return;
        if (q.to.admins && s.role !== 'admin') return;
        if (q.to.names && !q.to.names.includes(s.userName)) return;
        add(s, { title: q.title, body: q.body, tag: q.tag });
      });
    });

    // 2. Änderungen am Dienstplan
    const diffQueued = queue.filter(q => q.diff);
    if (opts.diff || diffQueued.length) {
      const actors = new Set(diffQueued.map(q => q.actor).filter(Boolean));
      const changes = pushDiff_(opts.cached);
      if (changes.length) {
        // je Gerät nur die Änderungen seiner Einheiten; gleiche Auswahl → gleiche Mitteilung
        const msgs = {};
        subs.forEach(s => {
          if (!(s.prefs || {}).changes) return;
          if (actors.has(s.userName)) return;
          const mine = (s.prefs || {}).units || [];
          const key = mine.join(',');
          if (!(key in msgs)) {
            const own = changes.filter(c => unitsVisible_(pushUnitsOf_(c.e), mine));
            msgs[key] = own.length ? pushChangeMessage_(own) : null;
          }
          if (msgs[key]) add(s, msgs[key]);
        });
      }
    }

    // 3. Erinnerungen
    if (opts.reminders) pushReminders_(subs, add);

    if (out.size) pushDeliver_(out, subs);
    pushSaveSubs_(subs.filter(s => !s.gone));
    return true;
  } catch (e) {
    Logger.log('FEHLER Push: ' + errMsg_(e));
    return false;
  } finally {
    lock.releaseLock();
  }
}

/** Geräte gesperrter oder gelöschter Zugangscodes bekommen nichts mehr. */
function pushDropRevoked_(subs) {
  const store = loadCodeStore_();
  if (!store) return subs;
  const ok = {};
  store.forEach(c => { if (!c.blocked) ok[c.id] = c; });
  subs.forEach(s => {
    if (s.userId && !ok[s.userId]) s.gone = true;
    else if (s.userId) s.role = ok[s.userId].team ? 'read' : normalizeRole_(ok[s.userId].role);
  });
  return subs.filter(s => !s.gone);
}

/* =========================
   ÄNDERUNGEN ERKENNEN
   ========================= */

function pushInfo_(e) {
  const o = { s: e.subject || '', d: e.date || '', de: e.endDate || '', a: e.allDay ? 1 : 0, st: e.start || '', en: e.end || '',
    l: e.location || '', x: e.status || '', r: e.recurring ? 1 : 0, u: e.units || '', c: e.category || '' };
  o.g = JSON.stringify([o.s, o.d, o.de, o.a, o.st, o.en, o.l, o.x, e.recurrence || '']);
  return o;
}

/** Einheiten eines gemerkten Termins (ältere Stände ohne `u`: aus dem Titel). */
function pushUnitsOf_(i) {
  return unitsOf_(i.s, i.u, i.c);
}

/** Vergleicht den Dienstplan mit dem zuletzt gemerkten Stand und merkt sich den neuen. */
function pushDiff_(cached) {
  // nach einer Änderung in der App ist der Zwischenspeicher schon aktuell; sonst bei Google nachfragen
  const data = v3GetAppData_('', !cached);
  const cur = {};
  (data.events || []).forEach(e => { if (!e.draft && e.eventId) cur[e.eventId] = pushInfo_(e); });
  const prev = pushLoadState_();
  pushSaveState_(cur, prev);
  if (!prev) return [];

  const today = dateToIso_(new Date());
  const horizon = dateToIso_(new Date(Date.now() + PUSH.NOTIFY_DAYS * 86400000));
  const inWindow = i => i.r || ((i.de || i.d) >= today && i.d <= horizon);
  const S = CONFIG.STATUS;
  const changes = [];
  Object.keys(cur).forEach(id => {
    const c = cur[id];
    const p = prev[id];
    if (!p) {
      if (inWindow(c)) changes.push({ kind: 'new', e: c });
    } else if (p.g !== c.g && (inWindow(c) || inWindow(p))) {
      let kind = 'change';
      if (c.x !== p.x && c.x === S.ABGESAGT) kind = 'cancel';
      else if (c.x !== p.x && c.x === S.VERSCHOBEN) kind = 'moved';
      else if (c.x !== p.x && (c.x === S.GELOESCHT || c.x === S.LOESCHEN)) kind = 'gone';
      else if (c.x !== p.x && c.x === S.AKTIV) kind = 'active';
      const what = [];
      if (c.d !== p.d || c.de !== p.de || c.st !== p.st || c.en !== p.en || c.a !== p.a) what.push('Zeit');
      if (c.l !== p.l) what.push('Ort');
      if (c.s !== p.s) what.push('Titel');
      changes.push({ kind, e: c, what });
    }
  });
  Object.keys(prev).forEach(id => {
    if (!cur[id] && inWindow(prev[id])) changes.push({ kind: 'gone', e: prev[id] });
  });
  changes.sort((a, b) => (a.e.d + a.e.st).localeCompare(b.e.d + b.e.st));
  return changes;
}

const PUSH_KIND = {
  new: { one: 'Neuer Termin', short: 'Neu' },
  change: { one: 'Termin geändert', short: 'Geändert' },
  cancel: { one: 'Termin abgesagt', short: 'Abgesagt' },
  moved: { one: 'Termin verschoben', short: 'Verschoben' },
  gone: { one: 'Termin entfällt', short: 'Entfällt' },
  active: { one: 'Termin findet wieder statt', short: 'Wieder aktiv' },
};

function pushChangeMessage_(changes) {
  const tag = 'chg-' + Date.now();
  if (changes.length === 1) {
    const c = changes[0];
    const what = c.what && c.what.length && c.kind === 'change' ? ` (${c.what.join(', ')})` : '';
    return { title: PUSH_KIND[c.kind].one + what, body: `${c.e.s}\n${pushWhen_(c.e, true)}`, tag };
  }
  const lines = changes.slice(0, 4).map(c => `${PUSH_KIND[c.kind].short}: ${c.e.s} (${pushShortDate_(c.e.d)})`);
  if (changes.length > 4) lines.push(`… und ${changes.length - 4} weitere`);
  return { title: `${changes.length} Änderungen im Dienstplan`, body: lines.join('\n'), tag };
}

/* =========================
   ERINNERUNGEN
   ========================= */

function pushReminders_(subs, add) {
  const wantEvening = subs.filter(s => (s.prefs || {}).remind === 'evening');
  const want2h = subs.filter(s => (s.prefs || {}).remind === '2h');
  if (!wantEvening.length && !want2h.length) return;
  const props = PropertiesService.getScriptProperties();
  const tz = CONFIG.TIMEZONE;
  const now = new Date();
  const today = dateToIso_(now);
  const S = CONFIG.STATUS;
  const events = (v3GetAppData_('').events || []).filter(e => !e.draft && !e.recurring
    && e.status !== S.ABGESAGT && e.status !== S.VERSCHOBEN && e.status !== S.GELOESCHT && e.status !== S.LOESCHEN);

  // am Vorabend: einmal pro Tag ab 18 Uhr, alle Termine von morgen in einer Mitteilung
  if (wantEvening.length && Number(Utilities.formatDate(now, tz, 'H')) >= PUSH.EVENING_HOUR
    && props.getProperty(PUSH.PROP_EVENING) !== today) {
    props.setProperty(PUSH.PROP_EVENING, today);
    const tomorrow = dateToIso_(new Date(now.getTime() + 86400000));
    const list = events.filter(e => e.date === tomorrow);
    if (list.length) {
      const msg = pushEveningMessage_(list, tomorrow);
      wantEvening.forEach(s => {
        const own = list.filter(e => unitsVisible_(unitsOf_(e.subject, e.units, e.category), (s.prefs || {}).units));
        if (!own.length) return;
        add(s, own.length === list.length ? msg : pushEveningMessage_(own, tomorrow));
      });
    }
  }

  // 2 Stunden vorher: jeder Termin mit Uhrzeit einmal
  if (want2h.length) {
    let sent = {};
    try { sent = JSON.parse(props.getProperty(PUSH.PROP_SENT) || '{}'); } catch (e) { sent = {}; }
    const from = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm');
    const to = Utilities.formatDate(new Date(now.getTime() + PUSH.REMIND_MINUTES * 60000), tz, 'yyyy-MM-dd HH:mm');
    events.forEach(e => {
      if (e.allDay || !e.start) return;
      const at = `${e.date} ${e.start}`;
      const key = `${e.eventId}|${at}`;
      if (at <= from || at > to || sent[key]) return;
      sent[key] = e.date;
      const msg = { title: `Um ${e.start} Uhr: ${e.subject}`, body: pushWhen_(pushInfo_(e), true), tag: 'remind-' + e.eventId };
      const eu = unitsOf_(e.subject, e.units, e.category);
      want2h.forEach(s => { if (unitsVisible_(eu, (s.prefs || {}).units)) add(s, msg); });
    });
    Object.keys(sent).forEach(k => { if (sent[k] < today) delete sent[k]; });
    props.setProperty(PUSH.PROP_SENT, JSON.stringify(sent));
  }
}

/* =========================
   ZUSTELLEN
   ========================= */

/** out: Map(sub → [msg]). Legt die Texte in den Posteingang und stupst je Gerät einmal an. */
function pushDeliver_(out, subs) {
  const now = Date.now();
  const list = [];
  out.forEach((msgs, sub) => {
    const inbox = (sub.inbox || []).filter(m => now - m.at < PUSH.INBOX_KEEP_MS);
    msgs.forEach(m => inbox.push({ title: String(m.title).slice(0, 120), body: String(m.body || '').slice(0, 600),
      tag: m.tag || 'dienstplan', at: now }));
    sub.inbox = inbox.slice(-PUSH.INBOX_MAX);
    list.push(sub);
  });
  // erst speichern, dann anstupsen – das Handy fragt sofort nach dem Text
  pushSaveSubs_(subs.filter(s => !s.gone));
  const vapid = pushVapid_();
  const requests = list.map(sub => ({
    url: sub.endpoint,
    method: 'post',
    headers: {
      Authorization: `vapid t=${pushJwt_(sub.endpoint, vapid)}, k=${vapid.pub}`,
      TTL: '86400',
      Urgency: 'high', // sonst stellt Apple/Google bei Energiesparen verzögert zu
    },
    // kein payload: ein leerer Text bricht UrlFetchApp ab („Attribute provided with no value“)
    muteHttpExceptions: true,
    followRedirects: false,
  }));
  let responses = [];
  try {
    responses = UrlFetchApp.fetchAll(requests);
  } catch (e) {
    Logger.log('Push senden fehlgeschlagen: ' + errMsg_(e));
    pushDeliver_.lastError = errMsg_(e);
    return list.map(() => 0);
  }
  return responses.map((r, i) => {
    const code = r.getResponseCode();
    const sub = list[i];
    if (code === 404 || code === 410) sub.gone = true; // Abo beim Push-Dienst abgelaufen
    else if (code >= 200 && code < 300) sub.lastOk = new Date().toISOString();
    else Logger.log(`Push abgelehnt (${code}) für ${sub.userName}: ${r.getContentText().slice(0, 200)}`);
    return code;
  });
}

/* =========================
   SPEICHER (versteckte Blätter, eine JSON-Zeile je Eintrag)
   ========================= */

function pushSheet_(name) {
  const ss = getSs_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange('A1').setValue('Wird vom Script verwaltet – bitte nicht bearbeiten.');
    sh.hideSheet();
  }
  return sh;
}

function pushReadRows_(name) {
  const sh = pushSheet_(name);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, 1, n, 1).getValues().map(r => {
    try { return JSON.parse(r[0]); } catch (e) { return null; }
  }).filter(Boolean);
}

function pushWriteRows_(name, rows) {
  const sh = pushSheet_(name);
  const last = sh.getLastRow();
  if (last > 1) sh.getRange(2, 1, last - 1, 1).clearContent();
  if (rows.length) sh.getRange(2, 1, rows.length, 1).setNumberFormat('@').setValues(rows.map(r => [JSON.stringify(r)]));
}

function pushLoadSubs_() {
  return pushReadRows_(PUSH.SHEET_SUBS).filter(s => s.endpoint);
}

function pushSaveSubs_(subs) {
  pushWriteRows_(PUSH.SHEET_SUBS, subs.map(s => {
    const o = Object.assign({}, s);
    delete o.gone;
    return o;
  }));
}

/** null = noch kein Stand gemerkt (erster Lauf meldet nichts). */
function pushLoadState_() {
  const rows = pushReadRows_(PUSH.SHEET_STATE);
  if (!rows.length) return null;
  const out = {};
  rows.forEach(r => { if (r.id) out[r.id] = r; });
  return out;
}

function pushSaveState_(cur, prev) {
  const ids = Object.keys(cur);
  if (prev) {
    const pIds = Object.keys(prev);
    if (pIds.length === ids.length && ids.every(id => prev[id] && prev[id].g === cur[id].g)) return;
  }
  pushWriteRows_(PUSH.SHEET_STATE, ids.map(id => Object.assign({ id }, cur[id])));
}

function pushWithLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error('Gerade ist viel los. Bitte in ein paar Sekunden nochmal versuchen.');
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function pushCheckEndpoint_(endpoint) {
  const m = /^https:\/\/([^/:]+)\//.exec(String(endpoint || ''));
  if (!m || String(endpoint).length > 1000 || !PUSH.HOSTS.some(re => re.test(m[1].toLowerCase()))) {
    throw new Error('Unbekannter Push-Dienst.');
  }
  return String(endpoint);
}

function pushCleanPrefs_(p) {
  p = p || {};
  const d = PUSH.DEFAULT_PREFS;
  return {
    changes: p.changes === undefined ? d.changes : !!p.changes,
    remind: ['off', 'evening', '2h'].includes(p.remind) ? p.remind : d.remind,
    vehicles: p.vehicles === undefined ? d.vehicles : !!p.vehicles,
    // Einheiten dieses Geräts (Mehr → Meine Einheiten); leer = alle Termine
    units: Array.isArray(p.units) ? unitIds_().filter(id => p.units.includes(id)) : [],
  };
}

/** Vorabend-Mitteilung für eine Liste von Terminen. */
function pushEveningMessage_(list, tomorrow) {
  return list.length === 1
    ? { title: 'Morgen: ' + list[0].subject, body: pushWhen_(pushInfo_(list[0]), true), tag: 'remind-' + tomorrow }
    : { title: `Morgen ${list.length} Termine`,
      body: list.slice(0, 5).map(e => (e.allDay ? 'ganztags' : e.start) + ' ' + e.subject).join('\n'), tag: 'remind-' + tomorrow };
}

/* =========================
   TEXTE
   ========================= */

const PUSH_WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

function pushShortDate_(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y) return '';
  return `${PUSH_WD[new Date(y, m - 1, d, 12).getDay()]} ${d}.${m}.`;
}

/** "Fr 12.12. · 19:00 Uhr · Gerätehaus" */
function pushWhen_(i, withPlace) {
  let s = pushShortDate_(i.d);
  if (i.de && i.de !== i.d) s += ` – ${pushShortDate_(i.de)}`;
  if (!i.a && i.st) s += ` · ${i.st} Uhr`;
  if (withPlace && i.l) s += ` · ${i.l}`;
  return s;
}

/* =========================
   VAPID (RFC 8292): ES256-Signatur auf P-256, rein in JavaScript
   =========================
 * Apps Script kennt kein ECDSA, deshalb hier mit BigInt. Die Zufallszahl k je
 * Signatur wird deterministisch nach RFC 6979 gebildet (HMAC-SHA-256).
 */

// BigInt-Konstanten (der Apps-Script-Parser kennt keine Literale wie 0n)
const BN0 = BigInt(0);
const BN1 = BigInt(1);
const BN2 = BigInt(2);
const BN3 = BigInt(3);
const BN4 = BigInt(4);
const BN8 = BigInt(8);

const P256 = (() => {
  const p = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
  return {
    p,
    n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    b: BigInt('0x5ac635d8aa3a93e7b3ebbd55769886bc651d06b0cc53b0f63bce3c3e27d2604b'),
    G: [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
      BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
  };
})();

function ecMod_(a, m) {
  const r = a % m;
  return r < BN0 ? r + m : r;
}

function ecInv_(a, m) {
  let [r0, r1] = [ecMod_(a, m), m];
  let [s0, s1] = [BN1, BN0];
  while (r1 !== BN0) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return ecMod_(s0, m);
}

// Jacobi-Koordinaten [X, Y, Z]; Z = 0 ist der Punkt im Unendlichen. a = -3.
function ecDouble_(P) {
  const p = P256.p;
  const [X, Y, Z] = P;
  if (Z === BN0 || Y === BN0) return [BN0, BN1, BN0];
  const YY = ecMod_(Y * Y, p);
  const S = ecMod_(BN4 * X * YY, p);
  const ZZ = ecMod_(Z * Z, p);
  const M = ecMod_(BN3 * (X - ZZ) * (X + ZZ), p);
  const X3 = ecMod_(M * M - BN2 * S, p);
  const Y3 = ecMod_(M * (S - X3) - BN8 * YY * YY, p);
  const Z3 = ecMod_(BN2 * Y * Z, p);
  return [X3, Y3, Z3];
}

function ecAdd_(P, Q) {
  const p = P256.p;
  if (P[2] === BN0) return Q;
  if (Q[2] === BN0) return P;
  const Z1Z1 = ecMod_(P[2] * P[2], p);
  const Z2Z2 = ecMod_(Q[2] * Q[2], p);
  const U1 = ecMod_(P[0] * Z2Z2, p);
  const U2 = ecMod_(Q[0] * Z1Z1, p);
  const S1 = ecMod_(P[1] * Q[2] * Z2Z2, p);
  const S2 = ecMod_(Q[1] * P[2] * Z1Z1, p);
  const H = ecMod_(U2 - U1, p);
  const R = ecMod_(S2 - S1, p);
  if (H === BN0) return R === BN0 ? ecDouble_(P) : [BN0, BN1, BN0];
  const HH = ecMod_(H * H, p);
  const HHH = ecMod_(H * HH, p);
  const V = ecMod_(U1 * HH, p);
  const X3 = ecMod_(R * R - HHH - BN2 * V, p);
  const Y3 = ecMod_(R * (V - X3) - S1 * HHH, p);
  const Z3 = ecMod_(H * P[2] * Q[2], p);
  return [X3, Y3, Z3];
}

/** k·P, Ergebnis affin [x, y]. */
function ecMul_(k, P) {
  let R = [BN0, BN1, BN0];
  const A = [P[0], P[1], BN1];
  for (let i = k.toString(2), j = 0; j < i.length; j++) {
    R = ecDouble_(R);
    if (i[j] === '1') R = ecAdd_(R, A);
  }
  if (R[2] === BN0) throw new Error('Punkt im Unendlichen');
  const zi = ecInv_(R[2], P256.p);
  const zi2 = ecMod_(zi * zi, P256.p);
  return [ecMod_(R[0] * zi2, P256.p), ecMod_(R[1] * zi2 * zi, P256.p)];
}

function bytesToBig_(bytes) {
  let h = '0x0';
  bytes.forEach(b => { h += ((b & 255) + 0x100).toString(16).slice(1); });
  return BigInt(h);
}

function bigToBytes_(n, len) {
  let h = n.toString(16);
  h = h.padStart(len * 2, '0');
  const out = [];
  for (let i = 0; i < len * 2; i += 2) out.push(parseInt(h.substr(i, 2), 16));
  return out;
}

function toSignedBytes_(arr) {
  return arr.map(b => { b &= 255; return b > 127 ? b - 256 : b; });
}

function pushHmac_(key, msg) {
  const sig = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, toSignedBytes_(msg), toSignedBytes_(key));
  return sig.map(b => b & 255);
}

function pushSha256_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8).map(b => b & 255);
}

function b64url_(bytesOrText) {
  const s = typeof bytesOrText === 'string'
    ? Utilities.base64EncodeWebSafe(bytesOrText, Utilities.Charset.UTF_8)
    : Utilities.base64EncodeWebSafe(toSignedBytes_(bytesOrText));
  return s.replace(/=+$/, '');
}

/** ECDSA P-256 mit SHA-256; hash: 32 Byte. Liefert r‖s (64 Byte). */
function ecSign_(hash, d) {
  const n = P256.n;
  const z = ecMod_(bytesToBig_(hash), n);
  const x = bigToBytes_(d, 32);
  const h1 = bigToBytes_(z, 32);
  // RFC 6979, Abschnitt 3.2
  let V = new Array(32).fill(1);
  let K = new Array(32).fill(0);
  K = pushHmac_(K, V.concat([0], x, h1));
  V = pushHmac_(K, V);
  K = pushHmac_(K, V.concat([1], x, h1));
  V = pushHmac_(K, V);
  for (;;) {
    V = pushHmac_(K, V);
    const k = bytesToBig_(V);
    if (k >= BN1 && k < n) {
      const r = ecMod_(ecMul_(k, P256.G)[0], n);
      const s = ecMod_(ecInv_(k, n) * (z + r * d), n);
      if (r !== BN0 && s !== BN0) return bigToBytes_(r, 32).concat(bigToBytes_(s, 32));
    }
    K = pushHmac_(K, V.concat([0]));
    V = pushHmac_(K, V);
  }
}

/** Schlüsselpaar aus den Script-Eigenschaften; beim ersten Mal erzeugen. */
function pushVapid_() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(PUSH.PROP_VAPID);
  if (raw) {
    const v = JSON.parse(raw);
    return { d: BigInt('0x' + v.d), pub: v.pub };
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const again = props.getProperty(PUSH.PROP_VAPID);
    if (again) {
      const v = JSON.parse(again);
      return { d: BigInt('0x' + v.d), pub: v.pub };
    }
    // Zufall: mehrere UUIDs (java SecureRandom) durch SHA-256
    let seed = '';
    for (let i = 0; i < 8; i++) seed += Utilities.getUuid();
    const d = ecMod_(bytesToBig_(pushSha256_(seed + Date.now())), P256.n - BN1) + BN1;
    const Q = ecMul_(d, P256.G);
    const pub = b64url_([4].concat(bigToBytes_(Q[0], 32), bigToBytes_(Q[1], 32)));
    props.setProperty(PUSH.PROP_VAPID, JSON.stringify({ d: d.toString(16), pub, created: new Date().toISOString() }));
    return { d, pub };
  } finally {
    lock.releaseLock();
  }
}

/** VAPID-JWT je Push-Dienst (Origin), 12 Stunden zwischengespeichert. */
function pushJwt_(endpoint, vapid) {
  const aud = /^https:\/\/[^/]+/.exec(endpoint)[0];
  const cache = CacheService.getScriptCache();
  const ck = 'pushjwt|' + aud + '|' + vapid.pub.slice(0, 16);
  const hit = cache.get(ck);
  if (hit) return hit;
  const header = b64url_(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url_(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + PUSH.JWT_HOURS * 3600, sub: WEBAPP.APP_URL }));
  const input = `${header}.${claims}`;
  const jwt = `${input}.${b64url_(ecSign_(pushSha256_(input), vapid.d))}`;
  cache.put(ck, jwt, (PUSH.JWT_HOURS - 1) * 3600);
  return jwt;
}
