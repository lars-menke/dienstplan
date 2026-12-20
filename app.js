/* Dienstplan – Handy-App der Feuerwehr (Spezifikation: docs/PWA-Spezifikation.md)
 * Spricht mit der Apps-Script-Schnittstelle (config.js → API_URL).
 * Zugangscode, Terminliste, Darstellung und Ansicht liegen nur auf diesem Gerät.
 */

const S = { AKTIV: 'AKTIV', ABGESAGT: 'ABGESAGT', VERSCHOBEN: 'VERSCHOBEN', LOESCHEN: 'LÖSCHEN' };
const API_URL = (window.DIENSTPLAN_CONFIG || {}).API_URL || '';
const KEY_CODE = 'dienstplan.code';
const KEY_INSTALL_SEEN = 'dienstplan.installSeen'; // Installations-Assistent schon gezeigt (push.js)
const KEY_PW_LATER = 'dienstplan.pwLater'; // „Später“ bei der Kennwort-Erinnerung (Zeitpunkt)
const KEY_DATA = 'dienstplan.data';
const KEY_THEME = 'dienstplan.theme';
const KEY_VIEW = 'dienstplan.view';
const KEY_DPVIEW = 'dienstplan.dpView'; // zuletzt genutzte Ansicht im Bereich Dienstplan
const KEY_FZ = 'dienstplan.fz';
const KEY_FZ_MODE = 'dienstplan.fzMode';
const KEY_SEEN = 'dienstplan.seen';
const KEY_SWIPE_HINT = 'dienstplan.swipeHintSeen';
const KEY_UNITS = 'dienstplan.units';      // Meine Einheiten (nur dieses Gerät); fehlt/leer = alle Termine

// Vorlagen für „Neuer Termin“ (V2 8.5) – aus config.js, sonst diese Vorgabe
const TEMPLATES = (window.DIENSTPLAN_CONFIG && window.DIENSTPLAN_CONFIG.TEMPLATES) || [
  { label: 'Übungsdienst', title: 'Übungsdienst: ', start: '19:30', end: '21:30', location: 'Feuerwehrhaus', category: 'Übung' },
  { label: 'Gruppendienst', title: 'Gruppendienst: ', start: '09:00', end: '12:00', location: 'Feuerwehrhaus', category: 'Ausbildung' },
  { label: 'Besprechung', title: 'Besprechung: ', start: '19:00', end: '', location: 'Schulungsraum', category: 'Besprechung' },
  { label: 'Leer', title: '', start: '19:00', end: '21:00', location: '', category: '' },
];

// Google-Kalender-Farben (V2, Kapitel 4.2). Im Dunkelmodus werden einige aufgehellt.
const COLOR_HEX = {
  light: { 1: '#7986cb', 2: '#33b679', 3: '#8e24aa', 4: '#e67c73', 5: '#f6bf26', 6: '#f4511e', 7: '#039be5', 8: '#616161', 9: '#3f51b5', 10: '#0b8043', 11: '#d50000' },
  dark: { 9: '#7986cb', 10: '#33b679', 11: '#ff5a4f' },
};

const ROLE_RANK = { read: 1, write: 2, admin: 3 };

const state = {
  events: [], categoryList: [], unitGroups: [], unitIgnored: [], today: '', user: '', role: '',
  loadedAt: null, q: '', showPast: false, busy: false, loadError: null,
  codes: null, codeCount: null, page: null, // Verwaltung (Etappe 3)
  view: 'list', weekStart: null, selDay: null, // Wochenansicht (Etappe 4)
  saving: {}, // Karten, die gerade per Wischen geändert werden: key → Text
  seen: null, seenBase: {}, curSec: null, newOnly: {}, // Neu/Geändert-Markierung
  canBook: false, fz: null, fzFilter: '', fzBusy: false, fzMode: 'list', fzWeek: null, fzError: null, fzShowUnassigned: false, // Fahrzeuge (V4)
};

const $ = sel => document.querySelector(sel);
const listEl = $('#list');
const sheetEl = $('#sheet');
const backdropEl = $('#backdrop');
const appEl = $('#app');
const pageEl = $('#page');

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
  c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- Speicher (fehlertolerant) ---------- */

const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* egal */ } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* egal */ } },
};

/* ---------- Einheiten: Obergruppen mit Einträgen (Spezifikation 9.14) ----------
 * Der Admin pflegt Obergruppen („Einheiten“, „Führung“, „Lehrgänge“ …) mit Einträgen und
 * Suchbegriffen (Verwaltung → Einheiten); die App bekommt sie mit getData (unitGroups).
 * Für wen ein Termin ist: im Formular ausdrücklich gewählt (Feld `units`: 'g1,z1' oder 'alle'),
 * sonst am Titel erkannt. Ohne Einheit gilt ein Termin für alle.
 * Gleiche Erkennung wie im Backend (apps-script/Einheiten.gs) – bei Änderungen beide anpassen. */

/** Text für den Vergleich: klein, Ziffern von Buchstaben getrennt, Satzzeichen → Leerzeichen.
 *  „1. & 2. Gruppe“ wird zu „1. gruppe 2. gruppe“, „TM2-Gruppe“ zu „tm 2 gruppe“. */
function unitsNorm(s) {
  return String(s || '')
    .replace(/((?:\d+\.\s*(?:&|\+|,|\/|und)\s*)+\d+\.)\s*([A-Za-zÄÖÜäöüß]+)/g,
      (m, nums, word) => nums.match(/\d+/g).map(n => `${n}. ${word}`).join(' '))
    .toLowerCase()
    .replace(/([a-zäöüß])(\d)/g, '$1 $2').replace(/(\d)([a-zäöüß])/g, '$1 $2')
    .replace(/[^a-zäöüß0-9.]+/g, ' ')
    .replace(/\.(?=\S)/g, '. ')
    .replace(/\s+/g, ' ').trim();
}

/** Suchbegriff → { k, pre }: „*“ am Ende = Wortanfang genügt („Gruppenführer*“). */
function unitsKey(raw) {
  const s = String(raw || '').trim();
  return { k: unitsNorm(s.replace(/\*/g, ' ')), pre: /\*\s*$/.test(s) };
}

const UNITS_WORD = /[a-zäöüß0-9]/;

/** Suchbegriff als ganzes Wort (bzw. Wortanfang) im normalisierten Text? atStart: nur ganz vorn. */
function unitsHit(text, key, atStart) {
  if (!key.k) return false;
  let i = text.indexOf(key.k);
  while (i !== -1) {
    if (atStart && i > 0) return false;
    const before = i === 0 ? '' : text.charAt(i - 1);
    const after = text.charAt(i + key.k.length);
    if (!UNITS_WORD.test(before) && (key.pre || !UNITS_WORD.test(after))) return true;
    i = text.indexOf(key.k, i + 1);
  }
  return false;
}

/** Vorbereitete Einträge zur aktuellen Konfiguration (wird neu gebaut, wenn sie sich ändert). */
function unitsIndex() {
  const groups = state.unitGroups || [];
  if (unitsIndex.src === groups) return unitsIndex.val;
  const items = [];
  groups.forEach(g => (g.items || []).forEach(it =>
    items.push({ id: it.id, name: it.name, group: g.id, start: !!it.start, keys: (it.keys || []).map(unitsKey) })));
  unitsIndex.src = groups;
  unitsIndex.val = { items, ids: items.map(it => it.id), name: Object.fromEntries(items.map(it => [it.id, it.name])) };
  return unitsIndex.val;
}
const unitIds = () => unitsIndex().ids;
const unitName = id => unitsIndex().name[id] || id;

/** Einträge aus dem Titel. items: andere Liste (Vorschau in der Verwaltung). */
function unitsFromTitle(title, items) {
  // „alle: …“ steht ausdrücklich für alle – auch wenn danach z. B. „Atemschutz“ kommt
  if (/^\s*alle\s*:/i.test(String(title || ''))) return [];
  const t = unitsNorm(title);
  return (items || unitsIndex().items).filter(it => it.keys.some(k => unitsHit(t, k, it.start))).map(it => it.id);
}

/** Einheiten eines Termins ([] = für alle). Gelöschte Einträge zählen nicht mehr. */
function evUnits(ev) {
  if (ev.units === 'alle') return [];
  if (ev.units) { const ids = unitIds(); return String(ev.units).split(',').filter(id => ids.includes(id)); }
  return unitsFromTitle(ev.subject);
}

/** Gespeicherte Auswahl; ohne geladene Konfiguration unverändert, sonst nur bekannte Einträge. */
function myUnits() {
  try {
    const a = JSON.parse(store.get(KEY_UNITS) || '[]');
    if (!Array.isArray(a)) return [];
    const ids = unitIds();
    return ids.length ? ids.filter(id => a.includes(id)) : a.filter(x => typeof x === 'string');
  } catch (e) { return []; }
}

function unitsVisible(units, mine) {
  if (!mine.length || !units.length) return true;
  return units.some(id => mine.includes(id));
}

/** Gehört der Termin zu meinen Einheiten (bzw. ist er für alle)? */
const inMyUnits = ev => unitsVisible(evUnits(ev), state.myUnits || []);

/** „1. Gruppe“, „1. Gruppe, Zug 1“, „4 Einheiten“ */
function unitsLabel(ids) {
  if (!ids.length) return 'Alle Termine';
  return ids.length > 2 ? `${ids.length} Einheiten` : ids.map(unitName).join(', ');
}
state.myUnits = myUnits();

/** Auswahl speichern, Liste neu zeichnen, Push-Filter am Server nachziehen. */
function setMyUnits(ids) {
  state.myUnits = unitIds().filter(id => ids.includes(id));
  if (state.myUnits.length) store.set(KEY_UNITS, JSON.stringify(state.myUnits));
  else store.del(KEY_UNITS);
  if (typeof pushSyncUnits === 'function') pushSyncUnits();
}

/** Chips je Obergruppe. sel: gewählte IDs, attr: data-Attribut der Chips, whole: „Alle wählen“ je Obergruppe. */
function unitChipGroups(sel, attr, whole) {
  return (state.unitGroups || []).filter(g => (g.items || []).length).map(g => {
    const all = g.items.every(it => sel.includes(it.id));
    return `<div class="stack unit-grp"><div class="unit-grp-head"><span class="label" id="ul-${attr}-${esc(g.id)}">${esc(g.name)}</span>${whole && g.items.length > 1
      ? `<button class="link-btn" type="button" data-ugroup="${esc(g.id)}" aria-pressed="${all}">${all ? 'Keine' : 'Alle'}<span class="sr-only"> aus ${esc(g.name)}</span></button>` : ''}</div>
      <div class="chips" role="group" aria-labelledby="ul-${attr}-${esc(g.id)}">${g.items.map(it =>
        `<button class="chip" type="button" data-${attr}="${esc(it.id)}" aria-pressed="${sel.includes(it.id)}">${esc(it.name)}</button>`).join('')}</div></div>`;
  }).join('');
}

/** Sheet „Meine Einheiten“ (aus Mehr und aus dem Hinweis über der Liste). */
function openUnitsSheet() {
  const hint = () => state.myUnits.length
    ? `Du siehst Termine für <b>${esc(state.myUnits.map(unitName).join(', '))}</b> und alle Termine für die ganze Wehr.`
    : 'Du siehst alle Termine. Wähle aus, was dich betrifft – z. B. deine Gruppe und deinen Zug –, dann siehst du nur noch diese Termine und die für alle.';
  const empty = !unitIds().length;
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Meine Einheiten</h2></div>${closeBtn()}</div>
      <p class="small-note" id="uHint" aria-live="polite">${empty ? 'Noch keine Einheiten eingerichtet – das macht ein Admin unter Verwaltung → Einheiten.' : hint()}</p>
      <div id="uChips">${unitChipGroups(state.myUnits, 'unit', true)}</div>
      ${empty ? '' : '<button class="btn" type="button" id="uAll">Alle Termine zeigen</button>'}
      <p class="small-note">Gilt nur auf diesem Gerät – für Liste, Woche und Mitteilungen. Nur was du auswählst, zählt: Wähle deine Gruppe und deinen Zug, wenn dich auch Termine für den ganzen Zug betreffen.</p>
    </div>
    <div class="sheet-foot column"><button class="btn primary" type="button" data-close>Fertig</button></div>`);
  bindClose();
  if (empty) return;
  const refresh = () => {
    $('#uChips').innerHTML = unitChipGroups(state.myUnits, 'unit', true);
    $('#uHint').innerHTML = hint();
    $('#uAll').disabled = !state.myUnits.length;
    render();
  };
  $('#uChips').addEventListener('click', e => {
    const g = e.target.closest('[data-ugroup]');
    if (g) {
      const grp = state.unitGroups.find(x => x.id === g.dataset.ugroup);
      const ids = grp ? grp.items.map(it => it.id) : [];
      const all = ids.every(id => state.myUnits.includes(id));
      setMyUnits(all ? state.myUnits.filter(x => !ids.includes(x)) : state.myUnits.concat(ids));
      refresh();
      const again = $(`#uChips [data-ugroup="${CSS.escape(g.dataset.ugroup)}"]`);
      if (again) again.focus();
      return;
    }
    const b = e.target.closest('[data-unit]');
    if (!b) return;
    const id = b.dataset.unit;
    setMyUnits(state.myUnits.includes(id) ? state.myUnits.filter(x => x !== id) : state.myUnits.concat(id));
    refresh();
    const again = $(`#uChips [data-unit="${CSS.escape(id)}"]`);
    if (again) again.focus();
  });
  $('#uAll').onclick = () => { setMyUnits([]); refresh(); };
  $('#uAll').disabled = !state.myUnits.length;
}

/* ---------- Darstellung: Automatisch / Hell / Dunkel / Blau ----------
 * Automatisch folgt dem Gerät (Hell bzw. Dunkel). Dunkel = Hell invertiert (Graphit, Rot).
 * Blau = Nachtblau mit Neongelb. Beide dunklen Varianten setzen data-theme="dark";
 * Dunkel zusätzlich data-palette="ink". Gleiche Logik im Inline-Script in index.html.
 */

const darkQuery = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
const THEME_COLORS = { light: '#f4f3f0', dark: '#121212', blue: '#0b1530' };

function themePref() {
  const p = store.get(KEY_THEME);
  return p === 'light' || p === 'dark' || p === 'blue' ? p : 'system';
}

function applyTheme() {
  const pref = themePref();
  const t = pref === 'system' ? (darkQuery && darkQuery.matches ? 'dark' : 'light') : pref;
  const root = document.documentElement;
  root.setAttribute('data-theme', t === 'light' ? 'light' : 'dark');
  if (t === 'dark') root.setAttribute('data-palette', 'ink'); else root.removeAttribute('data-palette');
  document.querySelector('meta[name="theme-color"]').setAttribute('content', THEME_COLORS[t]);
}

function setThemePref(pref) {
  if (pref === 'system') store.del(KEY_THEME); else store.set(KEY_THEME, pref);
  applyTheme();
  render(); // Kategoriefarben hängen vom Theme ab
}

if (darkQuery) {
  const onChange = () => { if (themePref() === 'system') { applyTheme(); render(); } };
  if (darkQuery.addEventListener) darkQuery.addEventListener('change', onChange);
  else if (darkQuery.addListener) darkQuery.addListener(onChange);
}

function isDark() {
  return document.documentElement.getAttribute('data-theme') === 'dark';
}

/* ---------- Rollen (V2, Kapitel 2) ---------- */

/** Darf die aktuelle Rolle das? Unbekannte Rolle (ältere Schnittstelle) → ja; der Server prüft ohnehin. */
function can(role) {
  const have = ROLE_RANK[state.role];
  return have === undefined ? true : have >= ROLE_RANK[role];
}

/* ---------- Kategorien ---------- */

function categoryColor(name) {
  if (!name) return null;
  const entry = state.categoryList.find(c => c.name.toLowerCase() === name.toLowerCase());
  if (!entry) return null;
  const id = String(entry.colorId);
  return (isDark() && COLOR_HEX.dark[id]) || COLOR_HEX.light[id] || null;
}

function categoryOptions() {
  return state.categoryList.map(c => c.name);
}

/* ---------- Server ---------- */

async function api(action, data) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      // text/plain vermeidet die CORS-Vorabfrage, die Apps Script nicht beantwortet
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, data: data || {}, code: store.get(KEY_CODE) }),
    });
  } catch (e) {
    const err = new Error('Keine Verbindung zum Server. Bist du online?');
    err.offline = true;
    throw err;
  }
  if (!res.ok) throw new Error(`Der Server antwortet nicht richtig (HTTP ${res.status}).`);

  let json;
  try {
    json = await res.json();
  } catch (e) {
    throw new Error('Unerwartete Antwort vom Server.');
  }
  if (json.role) state.role = json.role;
  if (json.canBook !== undefined) state.canBook = !!json.canBook;
  if (json.team !== undefined) state.team = !!json.team;
  if (json.account !== undefined) { state.account = !!json.account; state.login = json.login || ''; }
  if (json.codesOff !== undefined) state.codesOff = !!json.codesOff;
  if (json.codeDeadline !== undefined) state.codeDeadline = json.codeDeadline || '';
  if (json.pwDue !== undefined) state.pwDue = json.pwDue || '';
  if (!json.ok) {
    const err = new Error(json.error || 'Unbekannter Fehler.');
    err.auth = !!json.auth;
    err.forbidden = !!json.forbidden;
    err.conflict = !!json.conflict;
    throw err;
  }
  // neue oder erneuerte Anmeldung (Anmeldename + Kennwort) ersetzt die gespeicherte
  if (json.session) store.set(KEY_CODE, json.session);
  return json;
}

function applyData(d) {
  state.events = d.events || [];
  state.categoryList = d.categoryList || [];
  if (d.unitGroups) state.unitGroups = d.unitGroups;
  if (d.unitIgnored) state.unitIgnored = d.unitIgnored;
  state.myUnits = myUnits();
  state.today = d.today || state.today;
  state.user = d.userName || d.user || state.user;
  state.role = d.role || state.role;
  if (d.codeCount !== undefined) state.codeCount = d.codeCount;
  state.loadedAt = Date.now();
  state.loadError = null;
  store.set(KEY_DATA, JSON.stringify({
    events: state.events, categoryList: state.categoryList, unitGroups: state.unitGroups,
    today: state.today, user: state.user, role: state.role, canBook: state.canBook, team: state.team, account: state.account, login: state.login, codeCount: state.codeCount, loadedAt: state.loadedAt,
  }));
}

/** fresh: von Hand aktualisiert – das Backend liest dann direkt aus dem Kalender. */
async function load(fresh) {
  if (state.busy) return;
  const reload = $('#btnReload');
  reload.classList.add('spinning');
  reload.setAttribute('aria-busy', 'true');
  if (!state.events.length) {
    listEl.innerHTML = `<div class="loading" role="status"><span class="spin"></span>Lade Termine…</div>`;
  }
  try {
    const d = await api('getData', fresh === true ? { fresh: true } : {});
    if (window.splashDone && state.events.length) await window.splashDone; // Liste nicht während der Start-Animation neu zeichnen
    applyData(d);
  } catch (e) {
    if (e.auth) return logout(e.message);
    state.loadError = e;
  } finally {
    reload.classList.remove('spinning');
    reload.removeAttribute('aria-busy');
  }
  render();
  if (!state.loadError) setTimeout(maybeNagPassword, 600);
  // Fahrzeuge im Hintergrund, damit der Zähler am Reiter stimmt
  if (state.view !== 'fz' && !state.loadError && (fresh === true || !state.fz || Date.now() - state.fz.loadedAt > 60000)) loadFz(fresh === true);
}

/**
 * Führt eine Änderung aus. onSuccess(d) ersetzt das Standardverhalten
 * (Sheet schließen, neu zeichnen, Meldung).
 */
async function mutate(btn, action, data, onSuccess) {
  if (state.busy) return;
  state.busy = true;
  renderHeader();
  const buttons = sheetEl.querySelectorAll('button, input, textarea');
  buttons.forEach(b => (b.disabled = true));
  const label = btn.innerHTML;
  btn.innerHTML = btn.classList.contains('bar-btn') ? '<span class="spin" aria-label="Wird gespeichert"></span>' : '<span class="spin"></span>Wird gespeichert…';
  try {
    const d = await api(action, data);
    if (d.events) applyData(d);
    if (d.codes) state.codes = d.codes;
    if (d.codeCount !== undefined) state.codeCount = d.codeCount;
    state.busy = false;
    renderHeader();
    seenRebase();
    if (onSuccess) return onSuccess(d);
    closeSheet();
    render();
    toast(d.message || 'Gespeichert.', d.warning);
  } catch (e) {
    state.busy = false;
    if (e.auth) { closeSheet(true); return logout(e.message); }
    buttons.forEach(b => (b.disabled = false));
    btn.innerHTML = label;
    renderHeader();
    if (e.forbidden) render(); // Rolle hat sich geändert → Anzeige anpassen
    toast(e.message, true);
  }
}

// Termine werden nur noch über ihre eventId angesprochen (V3 7.1)
const ref = ev => ({ eventId: ev.eventId });
const setStatus = (ev, status, btn, extra) => mutate(btn, 'setStatus', Object.assign({ ref: ref(ev), status }, extra || {}));

/* ---------- Datum ---------- */

const pad = n => String(n).padStart(2, '0');
const toDate = iso => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const toIso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (iso, n) => { const d = toDate(iso); d.setDate(d.getDate() + n); return toIso(d); };
const todayIso = () => toIso(new Date());
const fmt = (iso, opts) => toDate(iso).toLocaleDateString('de-DE', opts);
const wdShort = iso => fmt(iso, { weekday: 'short' }).replace('.', '');          // "Fr"
const dayMonth = iso => { const d = toDate(iso); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.`; }; // "13.11."
const wdDayMonth = iso => `${wdShort(iso)} ${dayMonth(iso)}`;                     // "Fr 13.11."
const longDate = iso => fmt(iso, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const monthName = iso => fmt(iso, { month: 'long' });
const timeNow = ts => new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Montag der Woche (ISO) */
function weekStart(iso) {
  const d = toDate(iso);
  const dow = (d.getDay() + 6) % 7; // Mo = 0
  d.setDate(d.getDate() - dow);
  return toIso(d);
}

function timeText(ev) {
  if (ev.allDay) {
    return ev.endDate && ev.endDate !== ev.date ? `Ganztägig bis ${dayMonth(ev.endDate)}` : 'Ganztägig';
  }
  let t = ev.end ? `${ev.start}–${ev.end} Uhr` : `${ev.start} Uhr`;
  if (ev.endDate && ev.endDate !== ev.date) t += ` (bis ${dayMonth(ev.endDate)})`;
  return t;
}

function relDayPrefix(iso) {
  const t = todayIso();
  if (iso === t) return 'Heute · ';
  if (iso === addDays(t, 1)) return 'Morgen · ';
  if (iso === addDays(t, -1)) return 'Gestern · ';
  return '';
}

/** "19.11.2026, 19:00 Uhr" → "2026-11-19" */
function parseGermanDate(s) {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(s || '');
  return m ? `${m[3]}-${pad(m[2])}-${pad(m[1])}` : '';
}

/** Folgetermin: Beschreibung beginnt mit "(verschoben vom 12.11.2026)" → "12.11." */
function movedFrom(ev) {
  const m = /^\(verschoben vom (\d{1,2})\.(\d{1,2})\.\d{4}\)/.exec(ev.description || '');
  return m ? `${pad(m[1])}.${pad(m[2])}.` : '';
}

/* ---------- Wiederholung (RRULE) ---------- */

const RR_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const WD_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const WD_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const WD_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mo … So
const ORDS = [1, 2, 3, 4, -1];
const ordLabel = n => (n === -1 ? 'letzten' : `${n}.`);
const sortDays = days => [...new Set(days)].sort((a, b) => WD_ORDER.indexOf(a) - WD_ORDER.indexOf(b));
const sortOrds = ords => [...new Set(ords)].sort((a, b) => ORDS.indexOf(a) - ORDS.indexOf(b));

/** n-ter Wochentag im Monat; der 5. zählt als „letzter“ (-1) */
function nthWeekday(iso) {
  const d = toDate(iso);
  const n = Math.ceil(d.getDate() / 7);
  return { n: n >= 5 ? -1 : n, wd: d.getDay() };
}

function isLastOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7).getMonth() !== d.getMonth();
}

/**
 * Wiederholung als Formular-Zustand:
 * { freq: NONE|DAILY|WEEKLY|MONTHLY|YEARLY|CUSTOM, interval, days[], monthMode: day|weekday,
 *   monthDay, ords[], wd, end: never|until|count, until, count, raw }
 */
function defaultRep(iso) {
  const d = toDate(iso);
  return {
    freq: 'NONE', interval: 1, days: [d.getDay()], monthMode: 'day', monthDay: d.getDate(),
    ords: [nthWeekday(iso).n], wd: d.getDay(), end: 'never', until: '', count: 10, raw: '',
  };
}

/** RRULE → Formular-Zustand. Was das Formular nicht abbilden kann, bleibt als „CUSTOM“ unverändert. */
function parseRule(rule, iso) {
  const rep = defaultRep(iso || todayIso());
  const raw = String(rule || '').replace(/^RRULE:/i, '').trim().toUpperCase();
  if (!raw) return rep;
  rep.raw = raw;
  rep.freq = 'CUSTOM';
  const p = {};
  raw.split(';').forEach(kv => { const [k, v] = kv.split('='); if (k) p[k] = v || ''; });
  const u = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z)?$/.exec(p.UNTIL || '');
  if (u) {
    rep.until = u[4] ? toIso(new Date(Date.UTC(+u[1], +u[2] - 1, +u[3], +u[4], +u[5], +u[6]))) : `${u[1]}-${u[2]}-${u[3]}`;
    rep.end = 'until';
  }
  if (+p.COUNT > 0) { rep.count = +p.COUNT; rep.end = 'count'; }

  const allowed = ['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'UNTIL', 'COUNT', 'WKST'];
  if (Object.keys(p).some(k => !allowed.includes(k)) || (p.UNTIL && p.COUNT) || (p.UNTIL && !u)) return rep;
  const interval = p.INTERVAL ? +p.INTERVAL : 1;
  if (!(interval >= 1 && interval <= 99)) return rep;
  const items = (p.BYDAY ? p.BYDAY.split(',') : []).map(x => /^([+-]?\d)?([A-Z]{2})$/.exec(x));
  if (items.some(m => !m || !RR_DAYS.includes(m[2]))) return rep;
  const byday = items.map(m => ({ n: m[1] ? +m[1] : 0, wd: RR_DAYS.indexOf(m[2]) }));

  switch (p.FREQ) {
    case 'DAILY':
    case 'YEARLY':
      if (byday.length || p.BYMONTHDAY) return rep;
      break;
    case 'WEEKLY':
      if (p.BYMONTHDAY || byday.some(i => i.n)) return rep;
      if (byday.length) rep.days = sortDays(byday.map(i => i.wd));
      break;
    case 'MONTHLY':
      if (p.BYMONTHDAY) {
        if (byday.length || !/^\d{1,2}$/.test(p.BYMONTHDAY) || +p.BYMONTHDAY > 31) return rep;
        rep.monthMode = 'day';
        rep.monthDay = +p.BYMONTHDAY;
      } else if (byday.length) {
        if (new Set(byday.map(i => i.wd)).size !== 1 || byday.some(i => !ORDS.includes(i.n))) return rep;
        rep.monthMode = 'weekday';
        rep.wd = byday[0].wd;
        rep.ords = sortOrds(byday.map(i => i.n));
      }
      break;
    default:
      return rep;
  }
  rep.freq = p.FREQ;
  rep.interval = interval;
  return rep;
}

/** Formular-Zustand → RRULE (leer = keine Wiederholung) */
function buildRule(rep, allDay) {
  if (rep.freq === 'NONE') return '';
  if (rep.freq === 'CUSTOM') return rep.raw ? `RRULE:${rep.raw}` : '';
  const parts = [`FREQ=${rep.freq}`];
  if (rep.interval > 1) parts.push(`INTERVAL=${rep.interval}`);
  if (rep.freq === 'WEEKLY' && rep.days.length) parts.push(`BYDAY=${sortDays(rep.days).map(d => RR_DAYS[d]).join(',')}`);
  if (rep.freq === 'MONTHLY') {
    if (rep.monthMode === 'weekday') parts.push(`BYDAY=${sortOrds(rep.ords).map(n => `${n}${RR_DAYS[rep.wd]}`).join(',')}`);
    else parts.push(`BYMONTHDAY=${rep.monthDay}`);
  }
  // UNTIL: ganztägig als Datum, sonst Ende des Tages (UTC, schließt den letzten Tag sicher ein)
  if (rep.end === 'until' && rep.until) parts.push(`UNTIL=${rep.until.replace(/-/g, '')}${allDay ? '' : 'T235959Z'}`);
  if (rep.end === 'count' && rep.count > 0) parts.push(`COUNT=${rep.count}`);
  return `RRULE:${parts.join(';')}`;
}

/** Passt der Tag zur Regel? (für den ersten Termin) */
function repMatches(rep, iso) {
  const d = toDate(iso);
  if (rep.freq === 'WEEKLY') return rep.days.includes(d.getDay());
  if (rep.freq === 'MONTHLY') {
    if (rep.monthMode === 'day') return d.getDate() === rep.monthDay;
    return d.getDay() === rep.wd && rep.ords.some(n => (n === -1 ? isLastOfMonth(d) : Math.ceil(d.getDate() / 7) === n));
  }
  return true;
}

/** Erster Tag ab iso, der zur Regel passt (Google zählt das Startdatum sonst immer mit). */
function firstOccurrence(rep, iso) {
  if (!['WEEKLY', 'MONTHLY'].includes(rep.freq)) return iso;
  for (let i = 0; i < 800; i++) {
    const day = addDays(iso, i);
    if (repMatches(rep, day)) return day;
  }
  return iso;
}

/** Text zur Regel: „jeden Monat am 1. Samstag bis 30.06.2027“ (short: Wochentage abgekürzt) */
function repText(rep, short) {
  const wdName = d => (short ? WD_SHORT[d] : WD_LONG[d]);
  const every = (one, many) => (rep.interval > 1 ? `alle ${rep.interval} ${many}` : one);
  let t;
  switch (rep.freq) {
    case 'NONE': return '';
    case 'DAILY': t = every('täglich', 'Tage'); break;
    case 'WEEKLY': t = `${every('jede Woche', 'Wochen')} (${sortDays(rep.days).map(d => WD_SHORT[d]).join(', ')})`; break;
    case 'MONTHLY':
      t = every('jeden Monat', 'Monate') + (rep.monthMode === 'weekday'
        ? ` am ${sortOrds(rep.ords).map(ordLabel).join(' + ')} ${wdName(rep.wd)}`
        : ` am ${rep.monthDay}.`);
      break;
    case 'YEARLY': t = every('jedes Jahr', 'Jahre'); break;
    default: {
      const f = (/FREQ=(\w+)/.exec(rep.raw) || [])[1];
      t = `${{ DAILY: 'täglich', WEEKLY: 'wöchentlich', MONTHLY: 'monatlich', YEARLY: 'jährlich' }[f] || 'Serie'} (eigene Regel)`;
    }
  }
  if (rep.end === 'until' && rep.until) t += ` bis ${fmt(rep.until, { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  if (rep.end === 'count' && rep.count) t += ` · ${rep.count}-mal`;
  return t;
}

/** Kurzer Text für Liste/Tabelle/Details */
function repeatText(ev) {
  if (!ev.recurrence) return ev.recurring ? 'Serie' : '';
  return repText(parseRule(ev.recurrence, ev.date), true);
}

const minutes = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
const hhmm = mins => `${pad(Math.floor(((mins % 1440) + 1440) % 1440 / 60))}:${pad(((mins % 60) + 60) % 60)}`;

/* ---------- Kopfzeile ---------- */

function renderHeader() {
  const el = $('#syncState');
  const offlineEl = $('#offline');
  if (state.busy) {
    el.innerHTML = `<span class="spin sm"></span>Wird gespeichert…`;
  } else if (state.loadError && state.loadedAt) {
    el.innerHTML = `${icon('wifiOff', 14)}${state.loadError.offline ? 'Offline' : 'Nicht aktuell'} · Stand ${timeNow(state.loadedAt)}`;
  } else if (state.loadedAt) {
    el.innerHTML = `<span class="ok">${icon('check', 14, 1.5)}</span>Im Kalender · Stand ${timeNow(state.loadedAt)}`;
  } else {
    el.textContent = '';
  }

  if (state.loadError && state.loadedAt) {
    $('#offlineText').textContent = state.loadError.offline
      ? `Offline – du siehst den Stand von ${timeNow(state.loadedAt)}. Änderungen gehen erst wieder mit Verbindung.`
      : `Laden fehlgeschlagen – du siehst den Stand von ${timeNow(state.loadedAt)}. ${state.loadError.message}`;
    offlineEl.hidden = false;
  } else {
    offlineEl.hidden = true;
  }
  const add = $('#btnNew');
  if (state.view === 'fz') {
    add.hidden = !state.canBook;
    add.setAttribute('aria-label', can('admin') && ROLE_RANK[state.role] ? 'Fahrzeug buchen' : 'Fahrzeug anfragen');
  } else if (state.view === 'more') {
    add.hidden = true;
  } else {
    add.hidden = !can('write') || (state.view === 'table' && tbl.selected.size > 0);
    add.setAttribute('aria-label', 'Termin anlegen');
  }
  add.title = add.getAttribute('aria-label');
}

/* ---------- Bereiche (Tab-Leiste) ---------- */

const SECTION_TITLES = { dp: 'Dienstplan', fz: 'Fahrzeuge', more: 'Mehr' };

/** Kopf und Tab-Leiste an den Bereich anpassen. */
function renderChrome() {
  const sec = secOf(state.view);
  $('#pageTitle').textContent = SECTION_TITLES[sec];
  requestAnimationFrame(measureTop);
  document.title = sec === 'dp' ? 'Dienstplan AchtzehnZwo' : `${SECTION_TITLES[sec]} · Dienstplan AchtzehnZwo`;
  $('#viewSeg').hidden = sec !== 'dp';
  // Hinweis „Nur 1. Gruppe + Termine für alle“ – nicht in der Tabelle (Werkzeug zum Pflegen, zeigt alles)
  const un = $('#unitNote');
  un.hidden = !(sec === 'dp' && state.view !== 'table' && state.myUnits.length);
  if (!un.hidden) {
    un.innerHTML = `${icon('user', 16)}<span>Nur <b>${esc(unitsLabel(state.myUnits))}</b> + Termine für alle</span><span class="un-edit">Ändern</span>`;
    un.setAttribute('aria-label', `Gefiltert: ${unitsLabel(state.myUnits)} und Termine für alle. Ändern`);
  }
  $('#btnToday').hidden = sec === 'more';
  document.querySelectorAll('#tabbar [data-tab]').forEach(b => {
    if (b.dataset.tab === sec) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  document.body.dataset.section = sec;
}

/* ---------- Neu / Geändert seit dem letzten Besuch ----------
 * Je Bereich (dp = Dienstplan: Liste/Woche/Tabelle, fz = Fahrzeuge) merkt sich das Gerät,
 * welche Einträge es schon kannte (ids) und bis zu welchem Änderungsstand (t = Google-Zeit).
 * Beim Betreten eines Bereichs wird dieser Stand eingefroren (seenBase); die Markierungen
 * bleiben während des Besuchs sichtbar und verschwinden beim nächsten Besuch.
 */

const secOf = view => (view === 'fz' ? 'fz' : view === 'more' ? 'more' : 'dp');

function seenStore() {
  if (!state.seen) {
    try { state.seen = JSON.parse(store.get(KEY_SEEN) || 'null') || {}; } catch (e) { state.seen = {}; }
  }
  return state.seen;
}

/** Kommende Einträge eines Bereichs: [{ key, upd }] (Serien bei Fahrzeugen einmal) */
function secItems(sec) {
  const today = todayIso();
  if (sec === 'fz') {
    if (!state.fz) return null;
    const m = new Map();
    state.fz.bookings.forEach(b => {
      if ((b.endDate || b.date) < today) return;
      const key = b.seriesId || b.id;
      m.set(key, Math.max(m.get(key) || 0, b.updatedAt || 0));
    });
    return [...m].map(([key, upd]) => ({ key, upd }));
  }
  if (!state.loadedAt) return null;
  return state.events.filter(e => (e.endDate || e.date) >= today && e.eventId && inMyUnits(e)).map(e => ({ key: e.eventId, upd: e.updatedAt || 0 }));
}

/** Aktuellen Stand eines Bereichs als „gesehen“ speichern. */
function seenCommit(sec) {
  const items = secItems(sec);
  if (!items) return;
  const all = sec === 'fz' ? state.fz.bookings.map(b => b.seriesId || b.id) : state.events.map(e => e.eventId);
  const t = Math.max(0, ...items.map(i => i.upd), (seenStore()[sec] || {}).t || 0);
  seenStore()[sec] = { ids: [...new Set(all.filter(Boolean))], t };
  store.set(KEY_SEEN, JSON.stringify(state.seen));
}

/** Vergleichsstand für die Anzeige; beim ersten Mal gilt alles als bekannt. */
function seenBase(sec) {
  if (state.seenBase[sec]) return state.seenBase[sec];
  if (!secItems(sec)) return null;
  if (!seenStore()[sec]) seenCommit(sec);
  const s = seenStore()[sec];
  state.seenBase[sec] = { ids: new Set(s.ids), t: s.t };
  return state.seenBase[sec];
}

function markOf(base, key, upd, end) {
  if (!base || !key || end < todayIso()) return null;
  if (!base.ids.has(key)) return 'new';
  return upd > base.t ? 'changed' : null;
}
const dpMark = ev => markOf(state.curSec === 'dp' ? state.seenBase.dp : null, ev.eventId, ev.updatedAt || 0, ev.endDate || ev.date);
const fzMark = b => markOf(state.curSec === 'fz' ? state.seenBase.fz : null, b.seriesId || b.id, b.updatedAt || 0, b.endDate || b.date);
// Neu = kleiner blauer Punkt oben rechts an der Karte (wie ungelesene Mails), Geändert = blaue Plakette
/** Wörter der Plaketten (Neu, Geändert, Entwurf, Serie, Kategorie …) für das aria-label der Karte –
 *  der Kartentext selbst ist aria-hidden, sonst würde alles doppelt vorgelesen. */
function badgeWords(html) {
  const unesc = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  return (html || '').split(/<span class="(?:badge|new-dot)/).slice(1)
    .map(p => unesc(p.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim())).filter(Boolean);
}
const markBadge = m => (m === 'new' ? '<span class="new-dot"><span class="sr-only">Neu</span></span>' : m === 'changed' ? '<span class="badge chg">Geändert</span>' : '');

/** Zähler für einen Bereich gegen den gespeicherten Stand (für die anderen Reiter). */
function unseenCount(sec) {
  const items = secItems(sec);
  const s = seenStore()[sec];
  if (!items || !s) return 0;
  const ids = new Set(s.ids);
  return items.filter(i => !ids.has(i.key) || i.upd > s.t).length;
}

/** Markierte Einträge im gerade offenen Bereich (Serien bei Fahrzeugen einmal). */
function visitCount(sec) {
  const base = state.seenBase[sec];
  const items = secItems(sec);
  if (!base || !items) return 0;
  return items.filter(i => !base.ids.has(i.key) || i.upd > base.t).length;
}

/** Beim Zeichnen: Bereich betreten/verlassen, Zähler an den Reitern und am App-Symbol. */
function seenSync() {
  const sec = secOf(state.view);
  if (state.curSec && state.curSec !== sec) { seenCommit(state.curSec); delete state.seenBase[state.curSec]; }
  state.curSec = sec;
  ['dp', 'fz'].forEach(k => { if (!seenStore()[k] && secItems(k)) seenCommit(k); }); // erstes Mal: alles gilt als bekannt
  seenBase(sec);
  // aktueller Bereich: was gerade markiert ist (gegen den eingefrorenen Stand), andere Bereiche: gegen den gespeicherten
  const counts = { dp: sec === 'dp' ? visitCount('dp') : unseenCount('dp'), fz: sec === 'fz' ? visitCount('fz') : unseenCount('fz') };
  [['dp', '#tabDp'], ['fz', '#btnFz']].forEach(([k, sel]) => {
    const btn = $(sel);
    if (!btn) return;
    let el = btn.querySelector('.tab-badge');
    if (counts[k]) {
      if (!el) { el = document.createElement('span'); el.className = 'tab-badge'; btn.appendChild(el); }
      el.textContent = counts[k] > 99 ? '99+' : String(counts[k]);
      el.setAttribute('aria-label', `${counts[k]} neu oder geändert`);
    } else if (el) el.remove();
  });
  const total = counts.dp + counts.fz;
  try {
    if (navigator.setAppBadge) { if (total) navigator.setAppBadge(total); else navigator.clearAppBadge(); }
  } catch (e) { /* nicht unterstützt */ }
}

/** Hinweisleiste oben im Bereich: „3 neu · 1 geändert“ mit Filter. */
function newBarHtml(sec, marks) {
  const n = marks.filter(m => m === 'new').length;
  const c = marks.filter(m => m === 'changed').length;
  if (!n && !c) { state.newOnly[sec] = false; return ''; }
  const parts = [n ? `<b>${n} neu</b>` : '', c ? `<b>${c} geändert</b>` : ''].filter(Boolean).join(' · ');
  return `<div class="new-bar" role="status">${icon('info', 18)}<span class="grow">${parts} seit deinem letzten Besuch</span>
    <button class="btn small" type="button" data-newonly="${sec}" aria-pressed="${!!state.newOnly[sec]}">${state.newOnly[sec] ? 'Alle zeigen' : 'Nur Neues'}</button></div>`;
}

function bindNewBar() {
  listEl.querySelectorAll('[data-newonly]').forEach(b => (b.onclick = () => {
    state.newOnly[b.dataset.newonly] = !state.newOnly[b.dataset.newonly];
    render();
    window.scrollTo(0, 0);
  }));
}

/** Nach eigenen Änderungen: aktuellen Bereich als gesehen markieren (eigene Änderungen sind nicht „neu“). */
function seenRebase() {
  const sec = state.curSec;
  if (!sec) return;
  seenCommit(sec);
  delete state.seenBase[sec];
  seenBase(sec);
}

/* ---------- Liste (V2, Kapitel 8.1) ---------- */

function matches(ev, q) {
  return !q || `${ev.subject} ${ev.location} ${ev.description} ${ev.category}`.toLowerCase().includes(q);
}

function render() {
  renderHeader();
  if (state.page) renderPage();
  // Tabelle (V3 7.2): nur Schreiben/Admin und ab 768 px – sonst zurück zur Liste
  if (state.view === 'table' && state.role && !tableAllowed()) state.view = 'list';
  $('#btnTable').hidden = !tableAllowed();
  const week = state.view === 'week';
  const month = state.view === 'month';
  const table = state.view === 'table';
  const fz = state.view === 'fz';
  const more = state.view === 'more';
  renderChrome();
  $('#weekHead').hidden = !week;
  $('#searchBox').hidden = week || month || more;
  $('#q').placeholder = fz ? 'Buchungen durchsuchen' : 'Termine durchsuchen';
  $('#q').setAttribute('aria-label', $('#q').placeholder);
  listEl.setAttribute('aria-label', fz ? 'Fahrzeugbuchungen' : 'Termine');
  document.querySelectorAll('.seg [data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  listEl.classList.toggle('week-list', week);
  listEl.classList.toggle('month-list', month);
  listEl.classList.toggle('table-list', table);
  document.body.classList.toggle('is-table', table);
  seenSync();
  if (more) return renderMore();
  if (fz) return renderFz();
  if (week && state.loadedAt) return renderWeek();
  if (month && state.loadedAt) return renderMonth();
  if (table && state.loadedAt) return renderTable();
  if (!state.loadedAt) {
    if (state.loadError) {
      listEl.innerHTML = `<div class="empty">${icon('wifiOff', 32)}<p>${esc(state.loadError.message)}</p>
        <button class="btn small" type="button" id="retry">${icon('refresh', 18)}Nochmal versuchen</button></div>`;
      $('#retry').onclick = load;
    }
    return;
  }

  const today = todayIso();
  const q = state.q.trim().toLowerCase();
  const showPast = state.showPast || !!q;
  const wStart = weekStart(today);
  const wEnd = addDays(wStart, 6);
  const curMonth = today.slice(0, 7);

  const past = [];
  const groups = []; // { key, label, today?, items }
  const groupFor = (key, label, isToday) => {
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, label, today: isToday, items: [] }; groups.push(g); }
    return g;
  };

  const marksDp = state.events.filter(inMyUnits).map(dpMark);
  for (const ev of state.events) {
    if (!matches(ev, q)) continue;
    if (!inMyUnits(ev)) continue;
    if (state.newOnly.dp && !dpMark(ev)) continue;
    const end = ev.endDate || ev.date;
    if (end < today) { past.push(ev); continue; }
    if (ev.date <= today) groupFor('today', '', true).items.push(ev);
    else if (ev.date <= wEnd) groupFor('week', 'Diese Woche').items.push(ev);
    else if (ev.date.slice(0, 7) === curMonth) groupFor('month', `Später im ${monthName(today)}`).items.push(ev);
    else groupFor(ev.date.slice(0, 7), fmt(ev.date, { month: 'long', year: 'numeric' })).items.push(ev);
  }
  const order = ['today', 'week', 'month'];
  groups.sort((a, b) => {
    const ia = order.indexOf(a.key), ib = order.indexOf(b.key);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 9 : ia) - (ib === -1 ? 9 : ib);
    return a.key.localeCompare(b.key);
  });

  let html = '';
  if (!q) {
    html += `<button class="past-btn" type="button" id="pastBtn" aria-expanded="${state.showPast}">
      ${icon(state.showPast ? 'chevronDown' : 'chevronUp', 14, 2.5)}${state.showPast ? 'Vergangene ausblenden' : 'Vergangene Termine'}</button>`;
  }
  const drafts = state.events.filter(e => e.draft);
  if (drafts.length && ROLE_RANK[state.role] >= ROLE_RANK.write) {
    html += `<div class="draft-bar" role="status">${icon('pencil', 18)}<span class="grow"><b>${drafts.length} ${drafts.length === 1 ? 'Entwurf' : 'Entwürfe'}</b> – für die Mannschaft noch nicht sichtbar</span>${
      can('admin') && ROLE_RANK[state.role] ? '<button class="btn small" type="button" id="draftPublish">Freigeben…</button>' : ''}</div>`;
  }
  if (!q && typeof installBarHtml === 'function') html += installBarHtml(); // push.js lädt nach app.js
  html += newBarHtml('dp', marksDp);
  if (ROLE_RANK[state.role] >= ROLE_RANK.write && !store.get(KEY_SWIPE_HINT)) {
    html += `<p class="swipe-hint">Tipp: Karte nach links wischen = Absagen · nach rechts = Verschieben</p>`;
  }

  if (showPast && past.length) {
    let month = '';
    for (const ev of past) {
      const key = ev.date.slice(0, 7);
      if (key !== month) {
        month = key;
        html += `<h2 class="group">${esc(fmt(ev.date, { month: 'long', year: 'numeric' }))} · vergangen</h2>`;
      }
      html += cardHtml(ev, false);
    }
  } else if (state.showPast && !past.length) {
    html += `<p class="empty" style="padding:16px">Keine vergangenen Termine.</p>`;
  }

  for (const g of groups) {
    html += g.today
      ? `<h2 class="group-today" id="todayAnchor"><span class="today-tag">HEUTE</span>${esc(fmt(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>`
      : `<h2 class="group" data-upcoming>${esc(g.label)}</h2>`;
    html += g.items.map(ev => cardHtml(ev, g.today && ev.date === today)).join('');
  }

  if (!groups.length && !(showPast && past.length)) {
    html += `<div class="empty">${icon('calendar', 32)}<p>${q ? 'Keine Treffer.' : 'Keine kommenden Termine.'}</p></div>`;
  }

  listEl.innerHTML = html;
  bindNewBar();
  if (typeof bindInstallBar === 'function') bindInstallBar();
  const dp = $('#draftPublish');
  if (dp) dp.onclick = () => openPublishSheet(state.events.filter(e => e.draft));
  const pb = $('#pastBtn');
  if (pb) pb.onclick = () => { state.showPast = !state.showPast; render(); if (state.showPast) listEl.scrollIntoView(); };
}

function cardKey(ev) {
  // eventId; nur für noch nicht übertragene Sheet-Zeilen (Datenquelle „sheet“) ein Anzeige-Schlüssel
  return ev.eventId || `tmp-${ev.date}-${ev.subject}`;
}

/** Karten wischen: nur Schreiben/Admin, nur aktive Termine, nur in der Liste. */
function canSwipeCard(ev) {
  return state.view === 'list' && ROLE_RANK[state.role] >= ROLE_RANK.write && ev.status === S.AKTIV && !state.saving[cardKey(ev)];
}

function cardHtml(ev, isToday) {
  const saving = state.saving[cardKey(ev)];
  const cls = ['card'];
  if (saving) cls.push('is-saving');
  if (ev.draft) cls.push('is-draft');
  if (dpMark(ev)) cls.push('is-new');
  if (ev.status === S.ABGESAGT) cls.push('is-cancelled');
  else if (ev.status === S.VERSCHOBEN) cls.push('is-moved');
  else if (isToday) cls.push('is-today');
  const meta = [timeText(ev), ev.location].filter(Boolean).map(esc).join(' · ');
  const badges = saving ? `<span class="badges"><span class="badge off saving"><span class="spin"></span>${esc(saving)}</span></span>` : badgesHtml(ev, false);
  const label = [ev.subject, longDate(ev.date), timeText(ev), ev.location, ...badgeWords(badges)].filter(Boolean).join(', ');
  const card = `<button class="${cls.join(' ')}" type="button" data-i="${state.events.indexOf(ev)}" data-key="${esc(cardKey(ev))}"
      aria-label="${esc(label)}">
    <span class="tile" aria-hidden="true"><span class="wd">${esc(wdShort(ev.date))}</span><span class="d">${toDate(ev.date).getDate()}</span><span class="m">${esc(fmt(ev.date, { month: 'short' }).replace('.', ''))}</span></span>
    <span class="card-body" aria-hidden="true">
      <span class="card-title">${esc(ev.subject)}</span>
      <span class="card-meta">${meta}</span>
      ${badges}
    </span>
  </button>`;
  if (!canSwipeCard(ev)) return card;
  return `<div class="swipe-wrap" data-swipe="${esc(cardKey(ev))}">
    <div class="swipe-bg" aria-hidden="true">
      <span class="sw-move">${icon('arrowRight', 18)}<b>Verschieben</b></span>
      <span class="sw-cancel"><b>Absagen</b>${icon('ban', 18)}</span>
    </div>${card}</div>`;
}

function categoryPill(ev) {
  if (!ev.category) return '';
  const color = categoryColor(ev.category);
  return `<span class="badge">${color ? `<span class="dot" style="background:${color}"></span>` : ''}${esc(ev.category)}</span>`;
}

function badgesHtml(ev, withStatus) {
  const b = [];
  if (!withStatus) b.push(markBadge(dpMark(ev)));
  if (ev.draft) b.push(`<span class="badge draft">${icon('pencil', 12, 1.5)}Entwurf</span>`);
  if (withStatus) b.push(statusBadge(ev));
  if (ev.status === S.VERSCHOBEN) {
    const target = parseGermanDate(ev.verschobenAuf);
    b.push(`<span class="badge warn">${icon('arrowRight', 12, 1.5)}${target ? `Verschoben auf ${esc(wdDayMonth(target))}` : 'Verschoben'}</span>`);
  }
  if (ev.status === S.ABGESAGT && !withStatus) b.push(`<span class="badge off">${icon('x', 12, 1.5)}Abgesagt</span>`);
  if (ev.status === S.LOESCHEN && !withStatus) b.push(`<span class="badge off">Wird gelöscht</span>`);
  b.push(categoryPill(ev));
  if (ev.recurring) b.push(`<span class="badge">${icon('series', 12, 1.5)}Serie</span>`);
  const from = movedFrom(ev);
  if (from) b.push(`<span class="badge plain">vom ${esc(from)} verschoben</span>`);
  if (!ev.synced && ev.status !== S.LOESCHEN) b.push(`<span class="badge plain">Noch nicht im Kalender</span>`);
  const inner = b.filter(Boolean).join('');
  return inner ? `<span class="badges">${inner}</span>` : '';
}

function statusBadge(ev) {
  switch (ev.status) {
    case S.ABGESAGT: return `<span class="badge off">${icon('x', 12, 1.5)}Abgesagt</span>`;
    case S.VERSCHOBEN: return '';
    case S.LOESCHEN: return `<span class="badge off">Wird gelöscht</span>`;
    default: return `<span class="badge ok"><span class="dot"></span>Aktiv</span>`;
  }
}

/* ---------- Wochenansicht (V2, Kapitel 8.2) ---------- */

/** ISO-Kalenderwoche */
function isoWeek(iso) {
  const d = toDate(iso);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7)); // Donnerstag dieser Woche
  const jan4 = new Date(d.getFullYear(), 0, 4);
  return 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}

function weekRangeLabel(start) {
  const end = addDays(start, 6);
  const a = toDate(start), b = toDate(end);
  const month = d => d.toLocaleDateString('de-DE', { month: 'long' });
  if (a.getFullYear() !== b.getFullYear()) {
    return `${a.getDate()}. ${month(a)} ${a.getFullYear()} – ${b.getDate()}. ${month(b)} ${b.getFullYear()}`;
  }
  if (a.getMonth() !== b.getMonth()) return `${a.getDate()}. ${month(a)} – ${b.getDate()}. ${month(b)}`;
  return `${a.getDate()}.–${b.getDate()}. ${month(b)}`;
}

function weekRelative(start) {
  const diff = Math.round((toDate(start) - toDate(weekStart(todayIso()))) / (7 * 86400000));
  if (diff === 0) return 'diese Woche';
  if (diff === 1) return 'nächste Woche';
  if (diff === -1) return 'letzte Woche';
  return diff > 0 ? `in ${diff} Wochen` : `vor ${-diff} Wochen`;
}

function eventsOn(iso) {
  return state.events.filter(ev => ev.date <= iso && (ev.endDate || ev.date) >= iso && inMyUnits(ev));
}

function ensureWeek() {
  if (!state.weekStart) state.weekStart = weekStart(todayIso());
  const end = addDays(state.weekStart, 6);
  if (!state.selDay || state.selDay < state.weekStart || state.selDay > end) {
    const t = todayIso();
    state.selDay = t >= state.weekStart && t <= end ? t : state.weekStart;
  }
}

function dotColor(ev) {
  if (ev.status === S.VERSCHOBEN) return 'var(--warn-solid)';
  if (ev.status === S.ABGESAGT) return 'var(--off)';
  return categoryColor(ev.category) || 'var(--muted)';
}

function shortTime(ev) {
  if (ev.allDay) return 'Ganztägig';
  return ev.end ? `${ev.start}–${ev.end}` : ev.start;
}

/** Kompakte Terminkarte für Woche und Monat. */
function wcardHtml(ev, d, today) {
  const cls = ['wcard'];
  if (ev.draft) cls.push('is-draft');
  let meta;
  if (ev.status === S.VERSCHOBEN) {
    cls.push('is-moved');
    const target = parseGermanDate(ev.verschobenAuf);
    meta = `${esc(shortTime(ev))} · ${target ? `Verschoben auf ${esc(wdDayMonth(target))}` : 'Verschoben'}`;
  } else if (ev.status === S.ABGESAGT) {
    cls.push('is-cancelled');
    meta = `${esc(shortTime(ev))} · Abgesagt`;
  } else {
    if (d === today) cls.push('is-today');
    const color = categoryColor(ev.category);
    meta = `${color ? `<span class="dot" style="background:${color}"></span>` : ''}${[shortTime(ev), ev.location].filter(Boolean).map(esc).join(' · ')}`;
  }
  const statusWord = ev.status === S.ABGESAGT ? ', abgesagt' : ev.status === S.VERSCHOBEN ? ', verschoben' : '';
  return `<button class="${cls.join(' ')}" type="button" data-i="${state.events.indexOf(ev)}" data-key="${esc(cardKey(ev))}"
      aria-label="${esc(`${ev.subject}, ${timeText(ev)}${ev.location ? ', ' + ev.location : ''}${statusWord}`)}">
    <span class="wmeta" aria-hidden="true">${dpMark(ev) ? `<b class="wnew">${dpMark(ev) === 'new' ? 'Neu' : 'Geändert'}</b> · ` : ''}${ev.draft ? '<b class="wdraft">Entwurf</b> · ' : ''}${meta}</span><span class="wtitle" aria-hidden="true">${esc(ev.subject)}</span></button>`;
}

function renderWeek() {
  ensureWeek();
  const today = todayIso();
  const days = [...Array(7)].map((_, i) => addDays(state.weekStart, i));

  $('#weekRange').textContent = weekRangeLabel(state.weekStart);
  $('#weekSub').textContent = `KW ${isoWeek(state.weekStart)} · ${weekRelative(state.weekStart)}`;

  $('#dayStrip').innerHTML = days.map(d => {
    const evs = eventsOn(d);
    const dots = evs.slice(0, 3).map(ev => `<i style="background:${dotColor(ev)}"></i>`).join('');
    const label = `${longDate(d)}${d === today ? ', heute' : ''}, ${evs.length ? `${evs.length} ${evs.length === 1 ? 'Termin' : 'Termine'}` : 'kein Termin'}`;
    return `<button class="day-btn${d === today ? ' is-today' : ''}" type="button" data-day="${d}" aria-pressed="${d === state.selDay}" aria-label="${esc(label)}">
      <span class="wd" aria-hidden="true">${esc(wdShort(d))}</span><span class="d" aria-hidden="true">${toDate(d).getDate()}</span>
      <span class="day-dots" aria-hidden="true">${dots}</span></button>`;
  }).join('');

  listEl.innerHTML = days.map(d => {
    const evs = eventsOn(d);
    const cards = evs.map(ev => wcardHtml(ev, d, today)).join('');
    return `<section class="day-row${d === today ? ' is-today' : ''}" id="day-${d}" aria-label="${esc(longDate(d))}">
      <div class="day-label" aria-hidden="true"><span class="wd">${esc(wdShort(d))}</span><span class="d">${toDate(d).getDate()}</span></div>
      ${cards ? `<div class="day-events">${cards}</div>` : '<span class="day-empty">Kein Termin</span>'}
    </section>`;
  }).join('');
}

/* ---------- Monatsansicht ----------
 * Raster Mo–So mit Punkten (Handy) bzw. Kurztiteln (ab 768 px), darunter die Termine des gewählten Tags.
 * Wischen oder ‹ › wechselt den Monat, „Heute“ springt zurück. Gleiche Auswahl (Meine Einheiten) wie Woche. */

const monthOf = iso => iso.slice(0, 7) + '-01';
const addMonths = (first, n) => { const d = toDate(first); d.setMonth(d.getMonth() + n, 1); return toIso(d); };

function ensureMonth() {
  if (!state.monthStart) state.monthStart = monthOf(state.selDay || todayIso());
  if (!state.selDay || monthOf(state.selDay) !== state.monthStart) {
    const t = todayIso();
    state.selDay = monthOf(t) === state.monthStart ? t : state.monthStart;
  }
}

function monthRelative(first) {
  const a = toDate(first), b = toDate(monthOf(todayIso()));
  const diff = (a.getFullYear() - b.getFullYear()) * 12 + a.getMonth() - b.getMonth();
  if (diff === 0) return 'dieser Monat';
  if (diff === 1) return 'nächster Monat';
  if (diff === -1) return 'letzter Monat';
  return diff > 0 ? `in ${diff} Monaten` : `vor ${-diff} Monaten`;
}

function renderMonth() {
  ensureMonth();
  const today = todayIso();
  const first = state.monthStart;
  const gridStart = weekStart(first);
  const next = addMonths(first, 1);
  const weeks = Math.ceil((Math.round((toDate(next) - toDate(gridStart)) / 86400000)) / 7);
  const days = [...Array(weeks * 7)].map((_, i) => addDays(gridStart, i));
  const head = days.slice(0, 7).map(d => `<span aria-hidden="true">${esc(wdShort(d))}</span>`).join('');

  const cells = days.map(d => {
    const out = monthOf(d) !== first;
    const evs = eventsOn(d);
    const dots = evs.slice(0, 3).map(ev => `<i style="background:${dotColor(ev)}"></i>`).join('');
    const titles = evs.slice(0, 3).map(ev => {
      const off = ev.status === S.ABGESAGT || ev.status === S.VERSCHOBEN;
      return `<span class="m-ev${off ? ' is-off' : ''}${ev.draft ? ' is-draft' : ''}" style="--c:${dotColor(ev)}">${esc(ev.subject)}</span>`;
    }).join('') + (evs.length > 3 ? `<span class="m-more">+${evs.length - 3} weitere</span>` : '');
    const label = `${longDate(d)}${d === today ? ', heute' : ''}, ${evs.length ? `${evs.length} ${evs.length === 1 ? 'Termin' : 'Termine'}` : 'kein Termin'}`;
    const cls = ['m-day'];
    if (out) cls.push('is-out');
    if (d === today) cls.push('is-today');
    return `<button class="${cls.join(' ')}" type="button" data-mday="${d}" aria-pressed="${d === state.selDay}" aria-label="${esc(label)}">
      <span class="m-num" aria-hidden="true">${toDate(d).getDate()}</span>
      <span class="day-dots m-dots" aria-hidden="true">${dots}</span>
      <span class="m-titles" aria-hidden="true">${titles}</span></button>`;
  }).join('');

  const sel = state.selDay;
  const evs = eventsOn(sel);
  const list = evs.length
    ? `<div class="day-events">${evs.map(ev => wcardHtml(ev, sel, today)).join('')}</div>`
    : `<p class="m-empty">Kein Termin${can('write') ? ' – mit ＋ oben einen anlegen.' : '.'}</p>`;

  listEl.innerHTML = `
    <div class="week-nav m-nav">
      <button class="icon-btn" type="button" data-mshift="-1" aria-label="Voriger Monat">${icon('chevronLeft', 20)}</button>
      <div class="week-title" aria-live="polite"><b>${esc(fmt(first, { month: 'long', year: 'numeric' }))}</b><span>${esc(monthRelative(first))}</span></div>
      <button class="icon-btn" type="button" data-mshift="1" aria-label="Nächster Monat">${icon('chevronRight', 20)}</button>
    </div>
    <div class="m-grid" role="group" aria-label="Tage im Monat – nach links oder rechts wischen wechselt den Monat">
      <div class="m-head">${head}</div>
      <div class="m-cells">${cells}</div>
    </div>
    <section class="m-sel" id="mSel" aria-label="${esc(longDate(sel))}">
      <h2 class="m-sel-title">${esc(relDayPrefix(sel) + longDate(sel))}</h2>
      ${list}
    </section>`;
}

function shiftMonth(n) {
  ensureMonth();
  state.monthStart = addMonths(state.monthStart, n);
  const t = todayIso();
  state.selDay = monthOf(t) === state.monthStart ? t : state.monthStart;
  renderMonth();
}

function selectMonthDay(d) {
  state.selDay = d;
  if (monthOf(d) !== state.monthStart) state.monthStart = monthOf(d);
  renderMonth();
  const sec = $('#mSel');
  if (sec && sec.getBoundingClientRect().top > window.innerHeight - 120) {
    sec.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
  }
}

function setView(view) {
  state.view = view === 'week' || view === 'month' || view === 'fz' || view === 'more' || (view === 'table' && tableAllowed()) ? view : 'list';
  if (state.view !== 'more') store.set(KEY_VIEW, state.view);
  if (secOf(state.view) === 'dp') store.set(KEY_DPVIEW, state.view);
  render();
  window.scrollTo(0, 0);
  listEl.classList.remove('view-in'); void listEl.offsetWidth; listEl.classList.add('view-in');
  if (state.view === 'fz' && (!state.fz || Date.now() - state.fz.loadedAt > 60000)) loadFz();
}

function shiftWeek(n) {
  ensureWeek();
  state.weekStart = addDays(state.weekStart, 7 * n);
  const t = todayIso();
  const end = addDays(state.weekStart, 6);
  state.selDay = t >= state.weekStart && t <= end ? t : state.weekStart;
  renderWeek();
  window.scrollTo(0, 0);
}

function scrollToDay(d) {
  const row = document.getElementById('day-' + d);
  if (!row) return;
  const smooth = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  row.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
}

/* ---------- Fahrzeuge (docs/Fahrzeugbuchung-Spezifikation.md) ---------- */

async function loadFz(fresh) {
  if (state.fzBusy) return;
  state.fzBusy = true;
  const reload = $('#btnReload');
  reload.classList.add('spinning');
  reload.setAttribute('aria-busy', 'true');
  if (!state.fz && state.view === 'fz') {
    listEl.innerHTML = `<div class="loading" role="status"><span class="spin"></span>Lade Fahrzeugbelegung…</div>`;
  }
  try {
    const d = await api('getVehicles', fresh === true ? { fresh: true } : {});
    applyFz(d);
  } catch (e) {
    if (e.auth) { state.fzBusy = false; return logout(e.message); }
    state.fzError = e;
  } finally {
    state.fzBusy = false;
    reload.classList.remove('spinning');
    reload.removeAttribute('aria-busy');
  }
  if (state.view === 'fz') render(); else seenSync();
}

function applyFz(d) {
  state.fz = {
    vehicles: d.vehicles || [], fleet: d.fleet || null, bookings: d.bookings || [], unassigned: d.unassigned || null,
    range: d.range || null, loadedAt: Date.now(),
  };
  state.fzError = null;
  store.set(KEY_FZ, JSON.stringify(state.fz));
}

const fzEnd = b => b.endDate || b.date;
const isAdmin = () => can('admin') && !!ROLE_RANK[state.role];
const fzMine = b => b.source === 'app' && b.requestedBy === state.user;
const fzVehicles = b => b.vehicles.join(' + ');
/** Fahrzeug-Stammdaten (Funkrufname, Piktogramm) – von Admins gepflegt. */
const fzInfo = id => ((state.fz && state.fz.fleet) || []).find(v => v.id === id) || { id, call: '', pic: id, alias: [] };
/** Fahrzeug als Piktogramm (fzpics.js), Typ aus der Fahrzeugverwaltung. withLabel → role="img" mit Klartext. */
function vSign(id, w, withLabel, pic) {
  pic = pic || fzInfo(id).pic || (PIC_NAMES[id] ? id : 'GW-L');
  return vehiclePic(pic, w, withLabel ? esc(`${id} – ${PIC_NAMES[pic] || id}`) : undefined);
}
/** Piktogramm mit Bezeichnung darunter (wo sonst kein Name steht). */
const vTag = (id, w) => `<span class="vtag">${vSign(id, w)}<span class="vtag-name">${esc(id)}</span></span>`;

function fzTimeText(b) {
  if (b.allDay) return b.endDate && b.endDate !== b.date ? `Ganztägig bis ${wdDayMonth(b.endDate)}` : 'Ganztägig';
  let t = `${b.start}–${b.end} Uhr`;
  if (b.endDate && b.endDate !== b.date) t += ` (bis ${wdDayMonth(b.endDate)})`;
  return t;
}

function fzMatches(b, q) {
  return !q || `${b.vehicles.join(' ')} ${b.purpose} ${b.contact} ${b.title} ${b.location}`.toLowerCase().includes(q);
}

/** Andere Buchungen, die dasselbe Fahrzeug zur selben Zeit belegen (z. B. direkt in Google eingetragen). */
function fzOverlaps(b) {
  if (b.state === 'rejected') return [];
  const r = fzRange(b.date, b.endDate, b.allDay, b.start, b.end);
  return fzClashes(r, b.id).filter(c => c.vehicles.some(v => b.vehicles.includes(v)));
}

/** Fahrzeug-Filter als eigenes Menü (die Auswahlliste des Handys kann keine Piktogramme zeigen). */
function openFzVehiclePicker() {
  const fz = state.fz;
  const today = todayIso();
  const upcoming = fz.bookings.filter(b => fzEnd(b) >= today);
  const count = v => upcoming.filter(b => b.vehicles.includes(v)).length;
  const cur = state.fzFilter && !state.fzFilter.startsWith('@') ? state.fzFilter : '';
  const row = (v, label, sub, pic) => `<button class="opt v-opt${cur === v ? ' selected' : ''}" type="button" data-pick="${esc(v)}" aria-pressed="${cur === v}">
      <span class="v-pic">${pic}</span><span class="grow">${esc(label)}<small>${esc(sub)}</small></span>${cur === v ? icon('check', 20, 1.5) : ''}</button>`;
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div class="sheet-head"><div><h2 id="sheetTitle">Fahrzeug wählen</h2></div>${closeBtn()}</div>
    <div class="group-box v-list">
      ${row('', 'Alle Fahrzeuge', `${upcoming.length} ${upcoming.length === 1 ? 'Buchung' : 'Buchungen'}`, '')}
      ${fz.vehicles.map(v => { const n = count(v); const call = fzInfo(v).call; return row(v, v, `${call ? call + ' · ' : ''}${n ? `${n} ${n === 1 ? 'Buchung' : 'Buchungen'}` : 'frei'}`, vSign(v, 48)); }).join('')}
    </div>
  </div>`);
  bindClose();
  sheetEl.querySelectorAll('[data-pick]').forEach(b => (b.onclick = () => {
    state.fzFilter = b.dataset.pick;
    closeSheet();
    renderFz();
  }));
}

function vchips(b) {
  return b.vehicles.map(v => vTag(v, 44)).join('');
}

function fzCardHtml(b, isToday) {
  const cls = ['card', 'fzcard'];
  if (isToday) cls.push('is-today');
  if (b.state === 'requested') cls.push('is-draft');
  if (b.state === 'rejected') cls.push('is-cancelled');
  const day = b.date < todayIso() && fzEnd(b) >= todayIso() ? todayIso() : b.date;
  const meta = [fzTimeText(b), b.contact ? `Reserviert durch ${b.contact}` : ''].filter(Boolean).map(esc).join(' · ');
  const badges = [];
  const mk = fzMark(b);
  if (mk) { badges.push(markBadge(mk)); cls.push('is-new'); }
  if (b.state === 'requested') badges.push(`<span class="badge draft">Angefragt</span>`);
  if (b.state === 'rejected') badges.push(`<span class="badge off">${icon('x', 12, 1.5)}Abgelehnt</span>`);
  if (b.recurring) badges.push(`<span class="badge">${icon('series', 12, 1.5)}Serie</span>`);
  if (fzOverlaps(b).length) badges.push(`<span class="badge warn">${icon('info', 12, 1.5)}Doppelt belegt</span>`);
  return `<button class="${cls.join(' ')}" type="button" data-fz="${esc(b.id)}"
      aria-label="${esc([`${fzVehicles(b)}: ${b.purpose || 'ohne Zweck'}`, longDate(b.date), fzTimeText(b), b.contact ? 'reserviert durch ' + b.contact : '', ...badgeWords(badges.join(''))].filter(Boolean).join(', '))}">
    <span class="tile" aria-hidden="true"><span class="wd">${esc(wdShort(day))}</span><span class="d">${toDate(day).getDate()}</span><span class="m">${esc(fmt(day, { month: 'short' }).replace('.', ''))}</span></span>
    <span class="card-body" aria-hidden="true">
      <span class="vchips">${vchips(b)}</span>
      <span class="card-title">${esc(b.purpose || 'Ohne Zweck')}</span>
      <span class="card-meta">${meta}</span>
      ${badges.length ? `<span class="badges">${badges.join('')}</span>` : ''}
    </span>
  </button>`;
}

function renderFz() {
  const fz = state.fz;
  if (!fz) {
    if (state.fzError) {
      listEl.innerHTML = `<div class="empty">${icon('wifiOff', 32)}<p>${esc(state.fzError.message)}</p>
        <button class="btn small" type="button" id="fzRetry">${icon('refresh', 18)}Nochmal versuchen</button></div>`;
      $('#fzRetry').onclick = () => loadFz(true);
    } else {
      listEl.innerHTML = `<div class="loading" role="status"><span class="spin"></span>Lade Fahrzeugbelegung…</div>`;
    }
    return;
  }
  const today = todayIso();
  const q = state.q.trim().toLowerCase();
  if (state.fzFilter && !state.fzFilter.startsWith('@') && !fz.vehicles.includes(state.fzFilter)) state.fzFilter = '';
  const upcoming = fz.bookings.filter(b => fzEnd(b) >= today);
  const count = v => upcoming.filter(b => b.vehicles.includes(v)).length;
  const pending = upcoming.filter(b => b.state === 'requested');
  const mine = upcoming.filter(fzMine);
  if (state.fzFilter === '@open' && !pending.length) state.fzFilter = '';

  const f0 = state.fzFilter;
  const showOpen = isAdmin() && pending.length > 0;
  const showMine = state.canBook && !isAdmin() && mine.length > 0;
  let html = `<div class="seg fz-mode" role="group" aria-label="Darstellung">
    <button type="button" data-fzm="list" aria-pressed="${state.fzMode !== 'plan'}">Liste</button>
    <button type="button" data-fzm="plan" aria-pressed="${state.fzMode === 'plan'}">Belegungsplan</button>
  </div>
  <div class="fz-filter" role="group" aria-label="Filter">
    ${showOpen || showMine ? `<button type="button" data-fzf="" aria-pressed="${!state.fzFilter}">Alle</button>` : ''}
    ${showOpen ? `<button type="button" data-fzf="@open" class="open" aria-pressed="${state.fzFilter === '@open'}">Offen · ${pending.length}</button>` : ''}
    ${showMine ? `<button type="button" data-fzf="@mine" aria-pressed="${state.fzFilter === '@mine'}">Meine · ${mine.length}</button>` : ''}
    <button type="button" id="fzVehicle" class="fz-select${f0 && !f0.startsWith('@') ? ' on' : ''}" aria-haspopup="dialog"
      aria-label="Fahrzeug wählen: ${esc(f0 && !f0.startsWith('@') ? f0 : 'alle')}">${f0 && !f0.startsWith('@') ? vSign(f0, 36) : icon('navFahrzeuge', 18)}<span>${esc(f0 && !f0.startsWith('@') ? f0 : 'Alle Fahrzeuge')}</span>${icon('chevronDown', 14, 1.5)}</button>
  </div>`;

  if (isAdmin() && pending.length && state.fzFilter !== '@open') {
    html += `<div class="draft-bar" role="status">${icon('pencil', 18)}<span class="grow"><b>${pending.length} ${pending.length === 1 ? 'Anfrage wartet' : 'Anfragen warten'}</b> auf Bestätigung</span>
      <button class="btn small" type="button" data-fzf="@open">Ansehen</button></div>`;
  }

  const legacy = new Set(upcoming.filter(b => b.source === 'google').map(b => b.seriesId || b.id)).size;
  if (isAdmin() && legacy && state.fzFilter !== '@open') {
    html += `<div class="draft-bar" role="status">${icon('pencil', 18)}<span class="grow"><b>${legacy} ${legacy === 1 ? 'Eintrag' : 'Einträge'}</b> im alten Format (direkt in Google eingetragen)</span>
      <button class="btn small" type="button" id="fzNormBtn">Vereinheitlichen…</button></div>`;
  }

  if (state.fzError) {
    html += `<div class="note warn" role="status">${icon('wifiOff', 18)}<span>Nicht aktuell – Stand ${timeNow(fz.loadedAt)}. ${esc(state.fzError.message)}</span></div>`;
  }

  if (fz.unassigned && fz.unassigned.length) {
    const open = state.fzShowUnassigned;
    html += `<div class="draft-bar" role="status">${icon('info', 18)}<span class="grow"><b>${fz.unassigned.length} ${fz.unassigned.length === 1 ? 'Eintrag' : 'Einträge'}</b> ohne erkanntes Fahrzeug</span>
      <button class="btn small" type="button" id="fzUnBtn" aria-expanded="${open}">${open ? 'Ausblenden' : 'Anzeigen'}</button></div>`;
    if (open) {
      html += `<div class="fz-unassigned">${fz.unassigned.map(b =>
        `<button type="button" class="fz-un" data-fz="${esc(b.id)}"><b>${esc(wdDayMonth(b.date))}</b> ${esc(b.allDay ? 'ganztägig' : b.start)} · ${esc(b.title || '(ohne Titel)')}</button>`).join('')}</div>`;
    }
  }

  const f = state.fzFilter;
  const pick = b => (!f || (f === '@open' ? b.state === 'requested' : f === '@mine' ? fzMine(b) : b.vehicles.includes(f))) && fzMatches(b, q) && (!state.newOnly.fz || !!fzMark(b));
  const seenKeys = new Set();
  html += newBarHtml('fz', upcoming.filter(b => { const k = b.seriesId || b.id; if (seenKeys.has(k)) return false; seenKeys.add(k); return true; }).map(fzMark));
  if (state.fzMode === 'plan') return fzFinish(html + fzPlanHtml(fz, pick));
  const list = upcoming.filter(pick);
  const wEnd = addDays(weekStart(today), 6);
  const nwEnd = addDays(wEnd, 7);
  const groups = [];
  const groupFor = (key, label) => {
    let g = groups.find(x => x.key === key);
    if (!g) { g = { key, label, items: [] }; groups.push(g); }
    return g;
  };
  for (const b of list) {
    const day = b.date < today ? today : b.date;
    if (day === today) groupFor('today', '').items.push(b);
    else if (day <= wEnd) groupFor('week', 'Diese Woche').items.push(b);
    else if (day <= nwEnd) groupFor('next', 'Nächste Woche').items.push(b);
    else groupFor(day.slice(0, 7), fmt(day, { month: 'long', year: 'numeric' })).items.push(b);
  }
  for (const g of groups) {
    html += g.key === 'today'
      ? `<h2 class="group-today" id="fzToday"><span class="today-tag">HEUTE</span>${esc(fmt(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>`
      : `<h2 class="group">${esc(g.label)}</h2>`;
    html += g.items.map(b => fzCardHtml(b, g.key === 'today')).join('');
  }
  if (!groups.length) {
    const what = f && !f.startsWith('@') ? `für ${f} ` : '';
    html += `<div class="empty">${icon('navFahrzeuge', 32)}<p>${q ? 'Keine Treffer.' : f === '@mine' ? 'Du hast keine kommenden Anfragen.' : `Keine kommenden Buchungen ${what}eingetragen.`}</p></div>`;
  } else if (fz.range && !q) {
    html += `<p class="small-note center fz-range">Gezeigt bis ${esc(fmt(fz.range.to, { day: '2-digit', month: '2-digit', year: 'numeric' }))} · Quelle: Google Kalender</p>`;
  }

  fzFinish(html);
}

function fzFinish(html) {
  listEl.innerHTML = html;
  bindNewBar();
  listEl.querySelectorAll('[data-fzf]').forEach(btn => (btn.onclick = () => {
    state.fzFilter = btn.dataset.fzf;
    renderFz();
  }));
  const vs = $('#fzVehicle');
  if (vs) vs.onclick = () => openFzVehiclePicker();
  listEl.querySelectorAll('[data-fzm]').forEach(btn => (btn.onclick = () => {
    state.fzMode = btn.dataset.fzm;
    store.set(KEY_FZ_MODE, state.fzMode);
    renderFz();
  }));
  listEl.querySelectorAll('[data-fzw]').forEach(btn => (btn.onclick = () => {
    const n = +btn.dataset.fzw;
    state.fzWeek = n === 0 ? weekStart(todayIso()) : addDays(state.fzWeek || weekStart(todayIso()), 7 * n);
    renderFz();
  }));
  const un = $('#fzUnBtn');
  if (un) un.onclick = () => { state.fzShowUnassigned = !state.fzShowUnassigned; renderFz(); };
  const norm = $('#fzNormBtn');
  if (norm) norm.onclick = openNormalize;
  const plan = listEl.querySelector('.fz-plan');
  if (plan && fzFinish.scrollToToday) {
    fzFinish.scrollToToday = false;
    const td = plan.querySelector('th.is-today');
    if (td) plan.scrollLeft = Math.max(0, td.offsetLeft - plan.querySelector('th').offsetWidth);
  }
}

/* --- Belegungsplan: Zeilen = Fahrzeuge, Spalten = Tage einer Woche --- */

function fzPlanHtml(fz, pick) {
  const today = todayIso();
  const start = state.fzWeek || weekStart(today);
  const days = [...Array(7)].map((_, i) => addDays(start, i));
  const f = state.fzFilter;
  const rows = f && !f.startsWith('@') ? [f] : fz.vehicles;
  const inWeek = fz.bookings.filter(b => b.date <= days[6] && fzEnd(b) >= days[0] && pick(b));
  const cell = (v, d) => inWeek.filter(b => b.vehicles.includes(v) && b.date <= d && fzEnd(b) >= d)
    .sort((a, b) => (a.allDay ? '' : a.start).localeCompare(b.allDay ? '' : b.start))
    .map(b => {
      const t = b.allDay ? 'ganzt.' : (b.date < d ? `bis ${b.end}` : fzEnd(b) > d ? `ab ${b.start}` : `${b.start}–${b.end}`);
      const cls = ['fz-bar', b.state === 'requested' ? 'req' : b.state === 'rejected' ? 'rej' : '', fzMark(b) ? 'is-new' : ''].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-fz="${esc(b.id)}" title="${esc(`${b.purpose} · ${fzTimeText(b)}${b.contact ? ' · ' + b.contact : ''}`)}">
        <b>${esc(t)}</b><span>${esc(b.purpose || b.title)}</span></button>`;
    }).join('');
  if (start === weekStart(today)) fzFinish.scrollToToday = true;
  const busy = inWeek.length;
  return `<div class="fz-week">
      <button class="icon-btn" type="button" data-fzw="-1" aria-label="Vorige Woche">${icon('chevronLeft', 20)}</button>
      <div class="week-title"><b>${esc(weekRangeLabel(start))}</b><span>KW ${isoWeek(start)} · ${esc(weekRelative(start))}${busy ? ` · ${busy} ${busy === 1 ? 'Buchung' : 'Buchungen'}` : ''}</span></div>
      ${start !== weekStart(today) ? '<button class="btn small" type="button" data-fzw="0">Heute</button>' : ''}
      <button class="icon-btn" type="button" data-fzw="1" aria-label="Nächste Woche">${icon('chevronRight', 20)}</button>
    </div>
    <div class="fz-plan" role="region" aria-label="Belegungsplan" tabindex="0">
      <table>
        <thead><tr><th scope="col" class="corner"><span class="sr-only">Fahrzeug</span></th>${days.map(d => `<th scope="col"${d === today ? ' class="is-today"' : ''}>${esc(wdShort(d))}<small>${esc(dayMonth(d))}</small></th>`).join('')}</tr></thead>
        <tbody>${rows.map(v => `<tr><th scope="row"><span class="v-head">${vTag(v, 40)}</span></th>${days.map(d => `<td${d === today ? ' class="is-today"' : ''}>${cell(v, d)}</td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="small-note center fz-range">Gelb = angefragt · Antippen für Details${f && f.startsWith('@') ? ' · nur gefilterte Buchungen' : ''}</p>`;
}

/* --- Altbestand vereinheitlichen (Admin) --- */

async function openNormalize() {
  openSheet(`<div class="sheet-scroll">${grip}<h2 id="sheetTitle">Alte Einträge vereinheitlichen</h2>
    <div class="loading" role="status"><span class="spin"></span>Suche Einträge im alten Format…</div></div>`);
  let d;
  try {
    d = await api('normalizeTitles', { dryRun: true });
  } catch (e) {
    if (e.auth) { closeSheet(true); return logout(e.message); }
    closeSheet(true);
    return toast(e.message, true);
  }
  const list = d.candidates || [];
  const sel = new Set(list.map(c => c.id));
  const row = c => `<label class="norm-row">
      <input type="checkbox" data-nid="${esc(c.id)}" checked>
      <span class="grow"><small>${esc(wdDayMonth(c.date))}${c.recurring ? ' · Serie' : ''}</small>
        <s>${esc(c.old)}</s>
        <b>${esc(c.title)}</b>${c.contact ? `<em>Reserviert durch: ${esc(c.contact)}</em>` : ''}</span>
    </label>`;
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Alte Einträge vereinheitlichen</h2>
        <p class="sub">${list.length ? `${list.length} ${list.length === 1 ? 'Eintrag' : 'Einträge'} ab ${esc(dayMonth(addDays(todayIso(), -30)))} – alt (durchgestrichen) → neu` : 'Alles ist schon im neuen Format.'}</p></div>${closeBtn()}</div>
      ${list.length ? `<div class="note">${icon('info', 18)}<span>Fahrzeuge und Zweck kommen in den Titel, der Name aus „ASP“ als „Reserviert durch“ in die Beschreibung. Serien werden als Ganzes geändert. Die alten Titel werden vorher im Blatt „Fahrzeuge-Backup“ gesichert.</span></div>
        <label class="norm-all"><input type="checkbox" id="normAll" checked> Alle auswählen</label>
        <div class="norm-list">${list.map(row).join('')}</div>` : ''}
      ${(d.unrecognized || []).length ? `<div class="note warn">${icon('info', 18)}<span>Ohne erkanntes Fahrzeug, bleiben unverändert: ${d.unrecognized.map(u => esc(`${dayMonth(u.date)} ${u.title}`)).join(' · ')}</span></div>` : ''}
    </div>
    ${list.length ? `<div class="sheet-foot">
      <button class="btn small" type="button" data-close style="flex:1">Abbrechen</button>
      <button class="btn primary" type="button" id="normGo" style="flex:2">${list.length} übernehmen</button>
    </div>` : ''}`);
  bindClose();
  if (!list.length) return;
  const go = $('#normGo');
  const sync = () => { go.textContent = `${sel.size} übernehmen`; go.disabled = !sel.size; $('#normAll').checked = sel.size === list.length; };
  sheetEl.querySelectorAll('[data-nid]').forEach(cb => (cb.onchange = () => { if (cb.checked) sel.add(cb.dataset.nid); else sel.delete(cb.dataset.nid); sync(); }));
  $('#normAll').onchange = e => {
    sheetEl.querySelectorAll('[data-nid]').forEach(cb => { cb.checked = e.target.checked; if (cb.checked) sel.add(cb.dataset.nid); else sel.delete(cb.dataset.nid); });
    sync();
  };
  go.onclick = async () => {
    const ids = [...sel];
    state.busy = true;
    sheetEl.querySelectorAll('button, input').forEach(c => (c.disabled = true));
    let done = 0;
    let last = null;
    try {
      for (let i = 0; i < ids.length; i += 100) {
        go.innerHTML = `<span class="spin"></span>${Math.min(i + 100, ids.length)} von ${ids.length}…`;
        last = await api('normalizeTitles', { ids: ids.slice(i, i + 100) });
        done += +(/^(\d+)/.exec(last.message || '') || [0, 0])[1];
      }
      applyFz(last);
      state.busy = false;
      closeSheet();
      render();
      toast(ids.length > 100 ? `${done} Einträge vereinheitlicht.` : last.message);
    } catch (e) {
      state.busy = false;
      if (e.auth) { closeSheet(true); return logout(e.message); }
      closeSheet(true);
      if (last) { applyFz(last); render(); }
      toast(e.message, true);
    }
  };
}

function openFzDetail(id) {
  const fz = state.fz;
  if (!fz) return;
  const b = fz.bookings.find(x => x.id === id) || (fz.unassigned || []).find(x => x.id === id);
  if (!b) return;
  const notes = [];
  if (!b.vehicles.length) notes.push(`<div class="note warn">${icon('info', 18)}<span>Im Titel wurde kein Fahrzeug erkannt. Zuordnen geht ab der nächsten Ausbaustufe; bis dahin bitte den Titel im Google Kalender anpassen (Fahrzeug vorne, z. B. „MTW – …“).</span></div>`);
  if (b.recurring) notes.push(`<div class="note">${icon('series', 18)}<span>Teil einer Serie.</span></div>`);
  const dup = fzOverlaps(b);
  if (dup.length) notes.push(`<div class="note warn">${icon('info', 18)}<span><b>Doppelt belegt</b> mit: ${dup.map(c => esc(`${c.purpose || c.title} (${c.allDay ? 'ganztägig' : `${c.start}–${c.end}`})`)).join(', ')}. Bitte eine der Buchungen ändern oder löschen.</span></div>`);
  if (b.state === 'requested') notes.push(`<div class="note draft">${icon('pencil', 18)}<span><b>Angefragt</b> – ein Admin muss die Buchung noch bestätigen.</span></div>`);
  if (b.state === 'rejected') notes.push(`<div class="note">${icon('ban', 18)}<span><b>Abgelehnt</b>${b.reason ? `: ${esc(b.reason)}` : ''}</span></div>`);
  const meta = [];
  if (b.source === 'app' && b.requestedBy) meta.push(`Angefragt von ${b.requestedBy}`);
  if (b.state === 'confirmed' && b.decidedBy && b.decidedBy !== b.requestedBy) meta.push(`bestätigt von ${b.decidedBy}`);
  if (b.state === 'rejected' && b.decidedBy) meta.push(`abgelehnt von ${b.decidedBy}`);
  const admin = isAdmin();
  const own = fzMine(b);
  const ref = b.seriesId || b.id;
  const editable = !b.recurring && b.vehicles.length && (admin || (own && b.state === 'requested'));
  const acts = [];
  if (admin && b.state === 'requested') {
    acts.push(`<div class="tiles">
      <button class="tile-btn ok" type="button" data-fza="confirm">${icon('check', 22, 1.5)}Bestätigen</button>
      <button class="tile-btn" type="button" data-fza="reject">${icon('ban', 22)}Ablehnen</button></div>`);
  }
  if (editable) acts.push(`<button class="btn${admin && b.state === 'requested' ? '' : ' primary'}" type="button" data-fza="edit">${icon('pencil', 20)}Bearbeiten</button>`);
  if (!b.vehicles.length && admin && !b.recurring) acts.push(`<button class="btn primary" type="button" data-fza="edit">${icon('navFahrzeuge', 20)}Fahrzeuge zuordnen</button>`);
  let del = '';
  if (admin) del = `<button class="btn danger" type="button" data-fza="delete">${b.recurring ? 'Ganze Serie löschen' : 'Löschen'}</button>`;
  else if (own && b.state !== 'confirmed') del = `<button class="btn danger" type="button" data-fza="delete">${b.state === 'rejected' ? 'Entfernen' : 'Anfrage zurückziehen'}</button>`;
  if (b.recurring && (admin || own)) notes.push(`<div class="note">${icon('series', 18)}<span>Bestätigen, Ablehnen und Löschen gelten für die ganze Serie. Ändern geht nur im Google Kalender.</span></div>`);
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div class="sheet-head">
      <div>
        ${b.vehicles.length ? `<span class="vchips">${vchips(b)}</span>` : ''}
        <h2 id="sheetTitle">${esc(b.purpose || b.title || 'Ohne Zweck')}</h2>
      </div>
      ${closeBtn()}
    </div>
    <div class="facts">
      <div class="fact">${icon('calendar', 20)}<div><strong>${esc(relDayPrefix(b.date) + longDate(b.date))}</strong><span class="muted">${esc(fzTimeText(b))}</span></div></div>
      ${b.vehicles.some(v => fzInfo(v).call) ? `<div class="fact">${icon('navFahrzeuge', 20)}<div class="fz-calls">${b.vehicles.map(v => `<span><strong>${esc(v)}</strong>${fzInfo(v).call ? ` <span class="muted">${esc(fzInfo(v).call)}</span>` : ''}</span>`).join('')}</div></div>` : ''}
      ${b.contact ? `<div class="fact">${icon('user', 20)}<div><strong>${esc(b.contact)}</strong><span class="muted">Reserviert durch</span></div></div>` : ''}
      ${b.location ? `<div class="fact">${icon('pin', 20)}<span>${esc(b.location)}</span></div>` : ''}
      ${b.source === 'google' ? `<div class="fact">${icon('note', 20)}<div><strong>${esc(b.title)}</strong><span class="muted">Eintrag im Google Kalender</span></div></div>` : ''}
    </div>
    ${notes.join('')}
  </div>
  <div class="sheet-foot column actions">
    ${acts.join('')}
    ${meta.length || del ? `<div class="foot-row"><span class="small-note">${esc(meta.join(', '))}</span>${del}</div>` : ''}
    ${acts.length ? '' : '<button class="btn" type="button" data-close>Schließen</button>'}
  </div>`, { detent: true });
  bindClose();
  const on = (a, fn) => { const el = sheetEl.querySelector(`[data-fza="${a}"]`); if (el) el.onclick = e => fn(e.currentTarget); };
  on('edit', () => openFzForm(b));
  on('confirm', btn => fzMutate(btn, 'decideBooking', { id: ref, decision: 'confirm' }, { onConflict: e => toast(`${e.message} Bitte erst klären (ablehnen oder die andere Buchung ändern).`, true) }));
  on('reject', () => openFzReject(b));
  on('delete', () => confirmAct({
    title: admin ? (b.recurring ? 'Ganze Serie löschen?' : 'Buchung löschen?') : (b.state === 'rejected' ? 'Anfrage entfernen?' : 'Anfrage zurückziehen?'),
    text: `${fzVehicles(b) || b.title} · ${b.purpose || b.title} · ${wdDayMonth(b.date)}${b.recurring ? ' – alle Termine der Serie' : ''}. Der Eintrag verschwindet auch aus dem Google Kalender.`,
    label: admin ? 'Löschen' : (b.state === 'rejected' ? 'Entfernen' : 'Zurückziehen'), cls: 'primary',
    onYes: btn => fzMutate(btn, 'cancelBooking', { id: ref }),
    back: () => openFzDetail(id),
  }));
}

/** Änderung an Buchungen; opts.onConflict(err, retry) bei Überschneidung. */
async function fzMutate(btn, action, data, opts = {}) {
  if (state.busy) return;
  state.busy = true;
  renderHeader();
  const controls = sheetEl.querySelectorAll('button, input, textarea, select');
  controls.forEach(c => (c.disabled = true));
  const label = btn.innerHTML;
  btn.innerHTML = '<span class="spin"></span>Wird gespeichert…';
  try {
    const d = await api(action, data);
    applyFz(d);
    seenRebase();
    state.busy = false;
    closeSheet();
    render();
    if (state.page) renderPage();
    toast(d.message || 'Gespeichert.');
  } catch (e) {
    state.busy = false;
    renderHeader();
    if (e.auth) { closeSheet(true); return logout(e.message); }
    controls.forEach(c => (c.disabled = false));
    btn.innerHTML = label;
    if (e.conflict && opts.onConflict) return opts.onConflict(e, extra => fzMutate(btn, action, Object.assign({}, data, extra), opts));
    toast(e.message, true);
  }
}

function openFzReject(b) {
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div><h2 id="sheetTitle">Anfrage ablehnen</h2><p class="sub">${esc(fzVehicles(b))} · ${esc(b.purpose)} · ${esc(wdDayMonth(b.date))}${b.requestedBy ? ` · von ${esc(b.requestedBy)}` : ''}</p></div>
    <label class="field">Grund (optional, sieht die anfragende Person)<textarea id="fzReason" rows="2" maxlength="200" placeholder="z. B. Fahrzeug in der Werkstatt" data-autofocus></textarea></label>
    <div class="actions">
      <button class="btn primary" type="button" id="fzRejOk">Ablehnen</button>
      <button class="btn" type="button" id="fzRejBack">Zurück</button>
    </div>
  </div>`);
  $('#fzRejOk').onclick = e => fzMutate(e.currentTarget, 'decideBooking', { id: b.seriesId || b.id, decision: 'reject', reason: $('#fzReason').value.trim() });
  $('#fzRejBack').onclick = () => openFzDetail(b.id);
}

/* --- Formular: Anfragen / Buchen / Bearbeiten --- */

/** Zeitraum in ms (lokal): [von, bis) */
function fzRange(date, endDate, allDay, start, end) {
  const at = (iso, hm) => { const [y, m, d] = iso.split('-').map(Number); const [h, mi] = (hm || '00:00').split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };
  if (allDay) return [at(date), at(addDays(endDate || date, 1))];
  return [at(date, start), end === '24:00' ? at(addDays(endDate || date, 1)) : at(endDate || date, end)];
}

/** Belegungen aus den geladenen Daten, die sich mit dem Zeitraum überschneiden (ohne self, ohne abgelehnte). */
function fzClashes(range, selfRef) {
  if (!state.fz || !range) return [];
  return state.fz.bookings.filter(b => b.state !== 'rejected' && b.id !== selfRef && (!selfRef || b.seriesId !== selfRef) &&
    (() => { const r = fzRange(b.date, b.endDate, b.allDay, b.start, b.end); return r[0] < range[1] && range[0] < r[1]; })());
}

/** b: bestehende Buchung (Bearbeiten), draft: zuletzt eingegebene Werte (nach einer Rückfrage) */
function openFzForm(b, draft) {
  const isNew = !b;
  const admin = isAdmin();
  const today = todayIso();
  const e = b ? Object.assign({}, b, { end: b.end === '24:00' ? '23:59' : b.end }) : {
    date: today, endDate: today, allDay: false, start: '18:00', end: '22:00', vehicles: state.fzFilter && !state.fzFilter.startsWith('@') ? [state.fzFilter] : [],
    purpose: '', contact: state.user || '',
  };
  if (b && b.source === 'google' && !b.purpose) e.purpose = b.title;
  if (draft) Object.assign(e, draft, { end: draft.end || e.end, start: draft.start || e.start });
  const sel = new Set(e.vehicles);
  const title = isNew ? (admin ? 'Fahrzeug buchen' : 'Fahrzeug anfragen') : (b.vehicles.length ? 'Buchung bearbeiten' : 'Fahrzeuge zuordnen');
  openSheet(`${sheetBar(title, 'fzBack', 'fzOk', isNew ? (admin ? 'Buchen' : 'Anfragen') : 'Sichern')}
    <div class="sheet-scroll">
      <div class="stack"><span class="label" id="fzVLabel">Fahrzeuge</span>
        <div class="chips fz-pick" role="group" aria-labelledby="fzVLabel">${state.fz.vehicles.map(v =>
          `<button class="chip" type="button" data-v="${esc(v)}" aria-pressed="${sel.has(v)}"${fzInfo(v).call ? ` title="${esc(fzInfo(v).call)}"` : ''}>${vTag(v, 52)}<span class="busy-dot" aria-hidden="true"></span></button>`).join('')}</div>
        <p class="small-note" id="fzFree" aria-live="polite"></p>
      </div>
      <label class="switch-row">Ganztägig
        <span class="switch"><input type="checkbox" id="fzAll" role="switch" ${e.allDay ? 'checked' : ''}><span class="track"></span><span class="knob"></span></span>
      </label>
      <div class="grid2">
        <label class="field">Datum<input type="date" id="fzDate" value="${esc(e.date)}" min="${isNew ? today : ''}"></label>
        <label class="field">Bis<input type="date" id="fzEnd" value="${esc(e.endDate || e.date)}"></label>
        <label class="field" data-time>Beginn<input type="time" id="fzStart" value="${esc(e.start)}"></label>
        <label class="field" data-time>Ende<input type="time" id="fzStop" value="${esc(e.end)}"></label>
      </div>
      <label class="field">Zweck<input id="fzPurpose" value="${esc(e.purpose)}" maxlength="120" placeholder="z. B. Lehrgang FTZ" autocomplete="off"></label>
      <label class="field">Reserviert durch<input id="fzContact" value="${esc(e.contact)}" maxlength="60" autocomplete="name"></label>
      ${isNew ? `<fieldset class="rep-box">
        <legend class="label">Wiederholung</legend>
        <div class="rep-row">
          <select id="fzRep" aria-label="Wiederholung"><option value="">Keine</option><option value="W1">Jede Woche</option><option value="W2">Alle 2 Wochen</option><option value="D1">Jeden Tag</option></select>
          <label class="rep-every" id="fzUntilWrap" hidden>bis <input type="date" id="fzUntil" aria-label="Letzter Termin"></label>
        </div>
      </fieldset>` : ''}
      <div class="note${admin ? '' : ' draft'}">${icon(admin ? 'info' : 'pencil', 18)}<span>${admin
        ? 'Als Admin buchst du direkt – die Buchung gilt sofort. Doppelbuchungen sind nicht möglich.'
        : 'Deine Anfrage steht sofort im Fahrzeugkalender (als „Angefragt“). Ein Admin bestätigt sie. Doppelbuchungen sind nicht möglich.'}</span></div>
    </div>`);

  const val = id => $(id).value;
  const range = () => {
    const all = $('#fzAll').checked;
    const d = val('#fzDate'), ed = val('#fzEnd') || d;
    if (!d || (!all && (!val('#fzStart') || !val('#fzStop')))) return null;
    const r = fzRange(d, ed < d ? d : ed, all, val('#fzStart'), val('#fzStop'));
    return r[1] > r[0] ? r : null;
  };
  const selfRef = b ? b.id : null;
  const update = () => {
    sheetEl.querySelectorAll('[data-time]').forEach(el => (el.hidden = $('#fzAll').checked));
    const clashes = fzClashes(range(), selfRef);
    sheetEl.querySelectorAll('[data-v]').forEach(btn => {
      const busy = clashes.filter(c => c.vehicles.includes(btn.dataset.v));
      btn.classList.toggle('busy', busy.length > 0);
      btn.setAttribute('aria-label', `${btn.dataset.v}${busy.length ? ', belegt' : ''}`);
    });
    const hit = clashes.filter(c => c.vehicles.some(v => sel.has(v)));
    const free = $('#fzFree');
    if (!range()) free.textContent = '';
    else if (hit.length) {
      const c = hit[0];
      free.innerHTML = `<span class="fz-clash">${icon('info', 14)}${esc(c.vehicles.filter(v => sel.has(v)).join(' + '))} ist belegt: ${esc(c.purpose || c.title)} (${esc(c.allDay ? 'ganztägig' : `${c.start}–${c.end}`)}${c.state === 'requested' ? ', angefragt' : ''})${hit.length > 1 ? ` und ${hit.length - 1} weitere` : ''}</span>`;
    } else free.textContent = sel.size ? 'Im gewählten Zeitraum frei.' : 'Punkt = im gewählten Zeitraum schon belegt.';
  };
  sheetEl.querySelectorAll('[data-v]').forEach(btn => (btn.onclick = () => {
    const v = btn.dataset.v;
    if (sel.has(v)) sel.delete(v); else sel.add(v);
    btn.setAttribute('aria-pressed', String(sel.has(v)));
    update();
  }));
  ['#fzAll', '#fzDate', '#fzEnd', '#fzStart', '#fzStop'].forEach(id => $(id).addEventListener('input', update));
  $('#fzAll').onchange = update;
  $('#fzDate').addEventListener('change', () => { if (val('#fzEnd') < val('#fzDate')) $('#fzEnd').value = val('#fzDate'); update(); });
  const repSel = $('#fzRep');
  if (repSel) repSel.onchange = () => {
    $('#fzUntilWrap').hidden = !repSel.value;
    if (repSel.value && !val('#fzUntil')) $('#fzUntil').value = addDays(val('#fzDate') || today, repSel.value === 'D1' ? 6 : 56);
  };
  update();
  $('#fzBack').onclick = () => (b ? openFzDetail(b.id) : closeSheet());
  $('#fzOk').onclick = ev => {
    const all = $('#fzAll').checked;
    const data = {
      date: val('#fzDate'), endDate: val('#fzEnd') || val('#fzDate'), allDay: all,
      start: all ? '' : val('#fzStart'), end: all ? '' : val('#fzStop'),
      vehicles: state.fz.vehicles.filter(v => sel.has(v)),
      purpose: val('#fzPurpose').trim(), contact: val('#fzContact').trim(),
    };
    if (b) data.id = b.id;
    if (!data.vehicles.length) return toast('Bitte mindestens ein Fahrzeug wählen.', true);
    if (!data.date) return toast('Bitte ein Datum wählen.', true);
    if (!all && (!data.start || !data.end)) return toast('Bitte Beginn und Ende eingeben.', true);
    if (!data.purpose) { $('#fzPurpose').focus(); return toast('Bitte den Zweck angeben.', true); }
    if (!data.contact) { $('#fzContact').focus(); return toast('Bitte angeben, wer reserviert.', true); }
    if (repSel && repSel.value) {
      const until = val('#fzUntil');
      if (!until || until < data.date) return toast('Bitte das Ende der Serie wählen.', true);
      const [f, n] = [repSel.value[0] === 'D' ? 'DAILY' : 'WEEKLY', +repSel.value[1]];
      data.recurrence = `RRULE:FREQ=${f}${n > 1 ? `;INTERVAL=${n}` : ''};UNTIL=${until.replace(/-/g, '')}${all ? '' : 'T235959Z'}`;
    }
    const hit = fzClashes(range(), selfRef).filter(c => c.vehicles.some(v => sel.has(v)));
    if (hit.length) { $('#fzFree').scrollIntoView({ block: 'center' }); return toast('Das Fahrzeug ist in diesem Zeitraum schon belegt – bitte einen anderen Zeitraum oder ein anderes Fahrzeug wählen.', true); }
    fzMutate(ev.currentTarget, 'saveBooking', data, { onConflict: err => toast(err.message, true) });
  };
}

/* ---------- Gesten (V2, Kapitel 8.6) ---------- */

const CARD_SWIPE_RATIO = 0.35;
const SHEET_FLICK = 0.11;        // px/ms: schneller Wisch schließt das Sheet auch mit kurzem Weg   // Schwelle: 35 % der Kartenbreite
const AXIS_LOCK = 10;            // ab hier wird entschieden: waagerecht oder senkrecht

/* --- Karte wischen: links = Absagen (sofort, mit Rückgängig), rechts = Verschieben --- */

const cardSwipe = { wrap: null, card: null, x: 0, y: 0, dx: 0, axis: null, moved: false, width: 0 };

function cardSwipeStart(target, x, y) {
  const wrap = target.closest && target.closest('.swipe-wrap');
  if (!wrap || state.view !== 'list' || state.busy || !sheetEl.hidden) return;
  Object.assign(cardSwipe, { wrap, card: wrap.querySelector('.card'), x, y, dx: 0, axis: null, moved: false, width: wrap.offsetWidth });
}

/** true = waagerechte Geste erkannt (dann nicht scrollen). */
function cardSwipeMove(x, y) {
  const c = cardSwipe;
  if (!c.wrap) return false;
  const dx = x - c.x, dy = y - c.y;
  if (c.axis === null && (Math.abs(dx) > AXIS_LOCK || Math.abs(dy) > AXIS_LOCK)) {
    c.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    if (c.axis === 'y') { c.wrap = null; return false; } // senkrecht: normal scrollen
    c.wrap.classList.add('dragging');
  }
  if (c.axis !== 'x') return false;
  c.dx = dx;
  c.card.style.transition = 'none';
  c.card.style.transform = `translateX(${dx}px)`;
  c.wrap.classList.toggle('dir-left', dx < 0);
  c.wrap.classList.toggle('dir-right', dx > 0);
  c.wrap.classList.toggle('armed', Math.abs(dx) >= c.width * CARD_SWIPE_RATIO);
  return true;
}

function cardSwipeEnd() {
  const c = cardSwipe;
  if (!c.wrap) return;
  const { wrap, card, dx, width } = c;
  c.wrap = null;
  if (c.axis !== 'x') return;
  c.moved = true;
  setTimeout(() => { c.moved = false; }, 350);

  const ev = state.events.find(e => cardKey(e) === wrap.dataset.swipe);
  const passed = Math.abs(dx) >= width * CARD_SWIPE_RATIO;
  const anim = !reducedMotion();
  const reset = () => {
    card.style.transition = anim ? 'transform .2s ease-out' : 'none';
    card.style.transform = '';
    setTimeout(() => wrap.classList.remove('dragging', 'dir-left', 'dir-right', 'armed'), anim ? 200 : 0);
  };
  if (!passed || !ev) return reset();

  store.set(KEY_SWIPE_HINT, '1');
  if (dx < 0) {
    // Absagen: Karte rausschieben, dann sofort speichern
    card.style.transition = anim ? 'transform .2s cubic-bezier(.23, 1, .32, 1)' : 'none';
    card.style.transform = `translateX(${-width}px)`;
    setTimeout(() => quickStatus(ev, S.ABGESAGT), anim ? 200 : 0);
  } else {
    reset();
    openMove(ev);
  }
}

/**
 * Status ohne Sheet ändern (Wischen, Rückgängig). Die Karte zeigt solange
 * „Wird abgesagt…“, die Kopfzeile „Wird gespeichert…“.
 */
async function quickStatus(ev, status) {
  if (state.busy) return;
  const key = cardKey(ev);
  state.busy = true;
  state.saving[key] = status === S.ABGESAGT ? 'Wird abgesagt…' : 'Wird zurückgesetzt…';
  render();
  try {
    const d = await api('setStatus', { ref: ref(ev), status });
    applyData(d);
    delete state.saving[key];
    state.busy = false;
    render();
    if (status === S.ABGESAGT && !d.warning) {
      toast('Termin abgesagt.', false, {
        label: 'Rückgängig',
        onClick: () => {
          const fresh = state.events.find(e => cardKey(e) === key) || ev;
          quickStatus(fresh, S.AKTIV);
        },
      });
    } else {
      toast(d.message || 'Gespeichert.', d.warning);
    }
  } catch (e) {
    delete state.saving[key];
    state.busy = false;
    if (e.auth) return logout(e.message);
    render();
    toast(e.message, true);
  }
}

listEl.addEventListener('touchstart', e => {
  if (e.touches.length === 1) cardSwipeStart(e.target, e.touches[0].clientX, e.touches[0].clientY);
}, { passive: true });
listEl.addEventListener('touchmove', e => {
  if (cardSwipeMove(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
}, { passive: false });
listEl.addEventListener('touchend', cardSwipeEnd);
listEl.addEventListener('touchcancel', () => { if (cardSwipe.wrap) { cardSwipe.dx = 0; cardSwipeEnd(); } });
listEl.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') cardSwipeStart(e.target, e.clientX, e.clientY); });
window.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') cardSwipeMove(e.clientX, e.clientY); });
window.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') cardSwipeEnd(); });

/* --- Pull-to-Refresh in Liste und Woche --- */

// Bewusst ziehen: Der Inhalt wandert sichtbar mit (mit Widerstand). Ausgelöst wird nur,
// wenn der Zugweg erreicht ist UND dort kurz gehalten wird – schnelles Wischen
// (normales Scrollen) löst nie aus, egal wie weit.
const PTR_RESIST = 0.45;   // Inhalt bewegt sich mit 45 % des Fingerwegs
const PTR_TRIGGER = 90;    // sichtbarer Zugweg (≈ 210 px Fingerweg)
const PTR_DWELL = 250;     // so lange (ms) muss der Zugweg gehalten werden
const PTR_MAX = 130;
const ptr = { y: 0, x: 0, pull: 0, active: false, axis: null, moved: false, loading: false, reachedAt: 0, armed: false, timer: null };

function setArmed(on) {
  ptr.armed = on;
  reloadBtn.classList.toggle('ready', on);
  if (on && navigator.vibrate) { try { navigator.vibrate(10); } catch (e) { /* egal */ } }
}
const reloadBtn = $('#btnReload');

/** Steht die Seite ganz oben? Prüft Fenster und mögliche Scroll-Container. */
function atPageTop() {
  const se = document.scrollingElement || document.documentElement;
  return Math.max(window.scrollY || 0, se.scrollTop || 0, document.body.scrollTop || 0) <= 0;
}

/** Zieh-Anzeige: Inhalt rutscht mit, der ↻-Knopf färbt sich ein und dreht sich. */
function setPtr(px, animate) {
  const icn = reloadBtn.querySelector('.ic');
  reloadBtn.classList.toggle('pulling', px > 0);
  if (icn) icn.style.transform = px > 0 ? `rotate(${Math.round(px * 3)}deg)` : '';
  listEl.style.transition = animate && !reducedMotion() ? 'transform .25s ease-out' : 'none';
  listEl.style.transform = px > 0 ? `translateY(${px}px)` : '';
}

function ptrStart(x, y) {
  if (!atPageTop() || ptr.loading || state.busy || !sheetEl.hidden || state.page) return;
  clearTimeout(ptr.timer);
  Object.assign(ptr, { x, y, pull: 0, active: true, axis: null, moved: false, reachedAt: 0, armed: false, timer: null });
}

function ptrMove(x, y) {
  if (!ptr.active) return false;
  const dx = x - ptr.x, dy = y - ptr.y;
  if (ptr.axis === null && (Math.abs(dx) > AXIS_LOCK || Math.abs(dy) > AXIS_LOCK)) {
    ptr.axis = dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.5 && atPageTop() ? 'down' : 'other';
    if (ptr.axis !== 'down') { ptr.active = false; return false; }
  }
  if (ptr.axis !== 'down') return false;
  if (!atPageTop()) { ptr.active = false; setPtr(0, true); return false; }
  ptr.pull = Math.max(0, Math.min(PTR_MAX, (dy - AXIS_LOCK) * PTR_RESIST));
  setPtr(ptr.pull, false);
  if (ptr.pull >= PTR_TRIGGER) {
    if (!ptr.reachedAt) {
      ptr.reachedAt = Date.now();
      // erst nach kurzem Halten „scharf“ – dann färbt sich der Knopf voll ein
      ptr.timer = setTimeout(() => { if (ptr.active && ptr.pull >= PTR_TRIGGER) setArmed(true); }, PTR_DWELL);
    }
  } else if (ptr.reachedAt) {
    ptr.reachedAt = 0;
    clearTimeout(ptr.timer);
    setArmed(false);
  }
  return true;
}

async function ptrEnd() {
  if (!ptr.active) return;
  ptr.active = false;
  if (ptr.axis !== 'down') return;
  ptr.moved = true;
  setTimeout(() => { ptr.moved = false; }, 350);
  clearTimeout(ptr.timer);
  const go = ptr.armed && ptr.pull >= PTR_TRIGGER && Date.now() - ptr.reachedAt >= PTR_DWELL;
  setArmed(false);
  setPtr(0, true);                        // Inhalt federt zurück
  if (!go) return;
  ptr.loading = true;
  reloadBtn.classList.add('ready');      // bleibt eingefärbt, solange geladen wird
  await load(true);                       // dreht den Knopf (.spinning)
  reloadBtn.classList.remove('ready');
  ptr.loading = false;
  toast(state.loadError ? state.loadError.message : 'Aktualisiert.', !!state.loadError);
}

// am ganzen App-Bereich, damit auch leere Listen gezogen werden können
appEl.addEventListener('touchstart', e => {
  const tblScroll = e.target.closest('.tbl-scroll');
  if (e.touches.length === 1 && !e.target.closest('#dayStrip, .swipe-wrap.dragging') && !(tblScroll && tblScroll.scrollTop > 0)) {
    ptrStart(e.touches[0].clientX, e.touches[0].clientY);
  }
  else ptr.active = false;
}, { passive: true });
appEl.addEventListener('touchmove', e => {
  if (cardSwipe.axis === 'x' && cardSwipe.wrap) return;
  if (e.touches.length !== 1) { ptr.active = false; return; }
  if (ptrMove(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
}, { passive: false });
appEl.addEventListener('touchend', ptrEnd);
appEl.addEventListener('touchcancel', () => {
  ptr.active = false;
  clearTimeout(ptr.timer);
  if (!ptr.loading) { setArmed(false); setPtr(0, true); }
});

/* --- Sheet nach unten ziehen zum Schließen (iPhone-App ohne Zurück-Geste) --- */

const sheetDrag = { y: 0, x: 0, dy: 0, active: false, axis: null };

sheetEl.addEventListener('touchstart', e => {
  if (e.touches.length !== 1 || state.busy) return;
  const scroller = sheetEl.querySelector('.sheet-scroll');
  const onHandle = e.target.closest('.grip, .sheet-head, .sheet-bar, h2');
  if (!onHandle && scroller && scroller.scrollTop > 0) return;
  if (e.target.closest('input, textarea, select, .swatches, .day-strip')) return;
  Object.assign(sheetDrag, { y: e.touches[0].clientY, x: e.touches[0].clientX, dy: 0, active: true, axis: null, v: 0, t: e.timeStamp });
}, { passive: true });

sheetEl.addEventListener('touchmove', e => {
  if (!sheetDrag.active) return;
  const dy = e.touches[0].clientY - sheetDrag.y;
  const dx = e.touches[0].clientX - sheetDrag.x;
  if (sheetDrag.axis === null && (Math.abs(dy) > AXIS_LOCK || Math.abs(dx) > AXIS_LOCK)) {
    sheetDrag.axis = dy > 0 && Math.abs(dy) > Math.abs(dx) ? 'down' : 'other';
    if (sheetDrag.axis !== 'down') {
      if (dy < 0 && Math.abs(dy) > Math.abs(dx) && sheetEl.classList.contains('medium')) sheetEl.classList.remove('medium');
      sheetDrag.active = false; return;
    }
    sheetEl.classList.add('dragging');
  }
  if (sheetDrag.axis !== 'down') return;
  // Tempo (px/ms) für „schnell nach unten gewischt“ – geglättet über die letzten Bewegungen
  const dt = Math.max(1, e.timeStamp - sheetDrag.t);
  sheetDrag.v = 0.6 * ((dy - sheetDrag.dy) / dt) + 0.4 * sheetDrag.v;
  sheetDrag.t = e.timeStamp;
  sheetDrag.dy = dy;
  // nach oben über den Anfang hinaus: gedämpft statt harter Stopp (höchstens ~12 px)
  const shown = dy >= 0 ? dy : -Math.min(12, Math.sqrt(-dy) * 1.5);
  sheetEl.style.transform = `translateY(${shown}px)`;
  if (e.cancelable) e.preventDefault();
}, { passive: false });

sheetEl.addEventListener('touchend', () => {
  if (!sheetDrag.active) return;
  sheetDrag.active = false;
  sheetEl.classList.remove('dragging');
  if (sheetDrag.axis !== 'down') return;
  // schließt bei genug Weg – oder bei einem schnellen Wisch nach unten (wie iOS), auch wenn der Weg kurz ist
  const far = sheetDrag.dy > Math.min(140, sheetEl.offsetHeight * 0.25);
  const flick = sheetDrag.v > SHEET_FLICK && sheetDrag.dy > 24;
  if (far || flick) closeSheet();
  else sheetEl.style.transform = '';
});

/* ---------- Bottom Sheet mit Fokusführung ---------- */

let lastFocus = null;
let lastFocusKey = null;

function focusables(root) {
  return [...root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter(el => !el.disabled && el.offsetParent !== null);
}

function openSheet(html, opts = {}) {
  const wasOpen = sheetEl.classList.contains('open');
  if (!wasOpen) {
    lastFocus = document.activeElement;
    const card = lastFocus && lastFocus.closest && lastFocus.closest('.card, .wcard');
    lastFocusKey = card ? card.dataset.key : null;
  }
  if (!wasOpen) pushNav('sheet');
  sheetEl.innerHTML = html;
  hydrateIcons(sheetEl);
  sheetEl.hidden = false;
  sheetEl.style.transform = '';
  // Details starten halbhoch (iOS „medium detent“): hochziehen oder im Inhalt scrollen öffnet ganz
  // – aber nur, wenn der Inhalt nicht ohnehin in die halbe Höhe passt (sonst wäre Wichtiges verdeckt).
  sheetEl.classList.remove('medium');
  const sc = sheetEl.querySelector('.sheet-scroll');
  if (opts.detent && sc) {
    const others = [...sheetEl.children].filter(c => c !== sc).reduce((h, c) => h + c.offsetHeight, 0);
    if (sc.scrollHeight + others > window.innerHeight * 0.8) {
      sheetEl.classList.add('medium');
      sc.addEventListener('scroll', () => { if (sc.scrollTop > 4) sheetEl.classList.remove('medium'); }, { passive: true });
    }
  }
  setBackgroundInert(true);
  backdropEl.classList.add('open');
  requestAnimationFrame(() => sheetEl.classList.add('open'));

  const target = sheetEl.querySelector(opts.focus || '[data-autofocus]') || sheetEl.querySelector('#sheetTitle');
  if (target) {
    if (target.id === 'sheetTitle') target.setAttribute('tabindex', '-1');
    setTimeout(() => target.focus({ preventScroll: true }), wasOpen ? 0 : 60);
  }
  const scroller = sheetEl.querySelector('.sheet-scroll');
  if (scroller) scroller.scrollTop = 0;
}

/** Hintergrund (Liste bzw. Verwaltungsseite) für Tastatur und Screenreader sperren, solange ein Sheet offen ist. */
function setBackgroundInert(on) {
  [appEl, pageEl].forEach(el => {
    el.inert = on;
    if (on) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden');
  });
}

let sheetLocked = false; // Pflicht-Fenster (Kennwort kurz vor dem Stichtag): nicht wegklicken
function closeSheet(force, fromHistory) {
  if (state.busy && !force) return;
  if (sheetLocked && !force) return;
  sheetLocked = false;
  if (!sheetEl.classList.contains('open') && sheetEl.hidden) return;
  if (!fromHistory) popNav('sheet');
  sheetEl.style.transform = '';
  sheetEl.classList.remove('open');
  backdropEl.classList.remove('open');
  setBackgroundInert(false);
  setTimeout(() => { if (!sheetEl.classList.contains('open')) { sheetEl.hidden = true; sheetEl.innerHTML = ''; } }, 260);
  restoreFocus();
}

/** Fokus zurück auf das auslösende Element – oder dieselbe Karte, falls die Liste neu gezeichnet wurde. */
/* Zurück-Taste (Android) bzw. Zurück-Geste (Browser): Für jedes offene Sheet und
 * jede Verwaltungsseite liegt ein Eintrag im Verlauf. popstate schließt es wieder. */
let navSkip = 0;
let navPending = null; // Eintrag, der nach einem laufenden history.back() angelegt wird

function pushNav(kind) {
  if (navSkip > 0) { navPending = kind; return; }
  try { history.pushState({ dp: kind }, ''); } catch (e) { /* egal */ }
}

/** Beim Schließen über die Oberfläche den eigenen Verlaufseintrag wieder entfernen. */
function popNav(kind) {
  if (history.state && history.state.dp === kind) {
    navSkip++;
    history.back();
  }
}

window.addEventListener('popstate', () => {
  if (navSkip > 0) {
    navSkip--;
    if (navSkip === 0 && navPending) { const k = navPending; navPending = null; pushNav(k); }
    return;
  }
  if (!sheetEl.hidden && sheetEl.classList.contains('open')) {
    if (state.busy || sheetLocked) { pushNav('sheet'); return; } // während des Speicherns / Pflicht-Fenster offen lassen
    closeSheet(false, true);
  } else if (state.page) {
    closePage(true);
  }
});

function restoreFocus() {
  const el = lastFocus;
  const key = lastFocusKey;
  lastFocus = null;
  lastFocusKey = null;
  setTimeout(() => {
    let target = el && document.contains(el) ? el : null;
    if (!target && key) target = listEl.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (!target && state.view === 'table' && tbl.focus && !state.page) target = tableCell(tbl.focus.id, tbl.focus.col);
    if (!target) target = state.page ? pageEl.querySelector('h1') : $('#btnMore');
    if (state.page && target && !pageEl.contains(target)) target = pageEl.querySelector('h1');
    if (target && (!appEl.hidden || state.page)) target.focus({ preventScroll: true });
  }, 30);
}

// Fokus im Sheet halten, Escape schließt
sheetEl.addEventListener('keydown', e => {
  if (e.key === 'Escape') { e.preventDefault(); closeSheet(); return; }
  if (e.key !== 'Tab') return;
  const f = focusables(sheetEl);
  if (!f.length) return;
  const first = f[0], last = f[f.length - 1];
  if (e.shiftKey && (document.activeElement === first || !sheetEl.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
});
backdropEl.addEventListener('click', () => closeSheet());

const closeBtn = () => `<button class="close-btn" type="button" data-close aria-label="Schließen" data-icon="x"></button>`;
const grip = '<div class="grip" aria-hidden="true"></div>';
/** Kopfzeile für Formular-Sheets (iOS): „Abbrechen“ links, Titel mittig, Hauptaktion rechts (fett). */
const sheetBar = (title, backId, okId, okLabel) => `<div class="sheet-bar">${grip}
    <button class="bar-btn" type="button" id="${backId}">Abbrechen</button>
    <h2 id="sheetTitle">${title}</h2>
    <button class="bar-btn strong" type="button" id="${okId}">${okLabel}</button>
  </div>`;

function bindClose() {
  sheetEl.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => closeSheet()));
}

/* ---------- Details (V2, Kapitel 8.3) ---------- */

function openDetail(ev) {
  const notes = [];
  // Verschoben: der alte Termin hängt am neuen (nur dort ändern/löschen; Löschen nimmt beide mit)
  const follow = ev.status === S.VERSCHOBEN && ev.movedTo ? state.events.find(e => e.eventId === ev.movedTo) : null;
  const origin = ev.movedFrom ? state.events.find(e => e.eventId === ev.movedFrom && e.movedTo === ev.eventId && e.status === S.VERSCHOBEN) : null;
  if (ev.status === S.VERSCHOBEN) {
    notes.push(`<div class="note warn">${icon('arrowRight', 18)}<span>Verschoben${ev.verschobenAuf ? ` auf <b>${esc(ev.verschobenAuf)}</b>` : ''}.${
      follow ? ' Dieser Termin hängt am neuen Termin – Änderungen und Löschen dort.' : ev.folgetermin ? ' Der neue Termin ist angelegt.' : ''}</span></div>`);
  }
  if (origin) {
    notes.push(`<div class="note">${icon('series', 18)}<span>Ersatz für den verschobenen Termin (<b>${esc(wdShort(origin.date))} ${esc(fmt(origin.date, { day: '2-digit', month: '2-digit' }))}</b>). Wird dieser Termin gelöscht, entfällt der ursprüngliche mit.</span></div>`);
  }
  if (ev.status === S.ABGESAGT) notes.push(`<div class="note">${icon('ban', 18)}<span>Abgesagt. Der Termin bleibt im Kalender sichtbar.</span></div>`);
  if (ev.draft) notes.push(`<div class="note draft">${icon('pencil', 18)}<span><b>Entwurf.</b> Die Mannschaft sieht den Termin erst nach „Freigeben“ – weder in der App noch im Google Kalender.</span></div>`);
  if (ev.recurring) notes.push(`<div class="note">${icon('series', 18)}<span>Serientermin${repeatText(ev) && repeatText(ev) !== 'Serie' ? ` (${esc(repeatText(ev))})` : ''} – Änderungen gelten für die ganze Serie.</span></div>`);

  const last = ev.lastChange ? `Letzte Änderung: ${esc(ev.lastChange)}` : '';
  let actions;
  if (!can('write')) {
    actions = `
      <div class="note outline">${icon('eye', 18)}<span>Du kannst Termine ansehen. Änderungen macht, wer den Dienstplan pflegt.</span></div>
      <button class="btn" type="button" data-close>Schließen</button>
      ${last ? `<span class="small-note center">${last}</span>` : ''}`;
  } else if (follow) {
    actions = `
      <button class="btn primary" type="button" data-act="follow">${icon('arrowRight', 20)}Zum neuen Termin</button>
      ${can('admin') ? `<button class="btn" type="button" data-act="undo">${icon('refresh', 20)}Verschieben rückgängig</button>` : ''}
      ${last ? `<span class="small-note center">${last}</span>` : ''}`;
  } else {
    const main = ev.status === S.AKTIV
      ? `<div class="tiles">
           <button class="tile-btn" type="button" data-act="cancel">${icon('ban', 22)}Absagen</button>
           <button class="tile-btn" type="button" data-act="move">${icon('arrowRight', 22)}Verschieben</button>
           <button class="tile-btn" type="button" data-act="copy">${icon('copy', 22)}Kopieren</button>
         </div>
         <button class="btn primary" type="button" data-act="edit">${icon('pencil', 20)}Bearbeiten</button>`
      : `<button class="btn primary" type="button" data-act="reactivate">${icon('refresh', 20)}Wieder aktivieren</button>
         <div class="grid2"><button class="btn" type="button" data-act="edit">${icon('pencil', 20)}Bearbeiten</button>
         <button class="btn" type="button" data-act="copy">${icon('copy', 20)}Kopieren</button></div>`;
    const del = can('admin') ? `<button class="btn danger" type="button" data-act="delete">Löschen</button>` : '';
    const pub = ev.draft && can('admin') ? `<button class="btn publish" type="button" data-act="publish">${icon('check', 20, 1.5)}Freigeben – für alle sichtbar</button>` : '';
    actions = `${pub}${main}${last || del ? `<div class="foot-row"><span class="small-note">${last}</span>${del}</div>` : ''}`;
  }

  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div class="sheet-head">
      <div>
        ${badgesHtml(ev, true)}
        <h2 id="sheetTitle">${esc(ev.subject)}</h2>
      </div>
      ${closeBtn()}
    </div>
    <div class="facts">
      <div class="fact">${icon('calendar', 20)}<div><strong>${esc(relDayPrefix(ev.date) + longDate(ev.date))}</strong><span class="muted">${esc(timeText(ev))}</span></div></div>
      ${ev.location ? `<div class="fact">${icon('pin', 20)}<span>${esc(ev.location)}</span></div>` : ''}
      ${evUnits(ev).length ? `<div class="fact">${icon('user', 20)}<span>Für ${esc(evUnits(ev).map(unitName).join(', '))}</span></div>`
        : unitIds().length ? `<div class="fact">${icon('user', 20)}<span>Für alle</span></div>` : ''}
      ${ev.description ? `<div class="fact">${icon('note', 20)}<span class="desc">${esc(ev.description)}</span></div>` : ''}
    </div>
    ${notes.join('')}
  </div>
  <div class="sheet-foot column actions">${actions}</div>`, { detent: true });
  bindClose();

  const handlers = {
    follow: () => openDetail(follow),
    undo: () => confirmAct({
      title: 'Verschieben rückgängig?',
      text: `Der neue Termin am ${follow ? `${wdShort(follow.date)} ${fmt(follow.date, { day: '2-digit', month: '2-digit' })}` : ''} wird gelöscht, „${ev.subject}“ findet wieder wie geplant statt.`,
      label: 'Rückgängig machen', cls: 'primary',
      onYes: btn => setStatus(ev, S.AKTIV, btn, { undoMove: true }),
      back: () => openDetail(ev),
    }),
    edit: () => openForm(ev),
    copy: () => openForm(null, { copyFrom: ev }),
    move: () => openMove(ev),
    cancel: () => confirmAct({
      title: 'Termin absagen?',
      text: `„${ev.subject}“ bleibt im Kalender sichtbar und wird als abgesagt markiert.`,
      label: 'Absagen', cls: 'primary',
      onYes: btn => setStatus(ev, S.ABGESAGT, btn),
      back: () => openDetail(ev),
    }),
    reactivate: btn => ev.folgetermin
      ? confirmAct({
          title: 'Wieder aktivieren?',
          text: 'Der bereits angelegte neue Termin bleibt bestehen. Falls er nicht mehr gebraucht wird, bitte separat absagen oder löschen.',
          label: 'Wieder aktivieren', cls: 'primary',
          onYes: b => setStatus(ev, S.AKTIV, b),
          back: () => openDetail(ev),
        })
      : setStatus(ev, S.AKTIV, btn),
    publish: () => confirmAct({
      title: 'Termin freigeben?',
      text: `„${ev.subject}“ erscheint danach im Dienstplan-Kalender und in der App – für alle sichtbar.`,
      label: 'Freigeben', cls: 'primary',
      onYes: btn => mutate(btn, 'publishEvents', { eventIds: [ev.eventId] }),
      back: () => openDetail(ev),
    }),
    delete: () => confirmAct({
      title: origin ? 'Beide Termine löschen?' : 'Termin löschen?',
      text: origin
        ? `„${ev.subject}“ und der ursprüngliche, verschobene Termin vom ${wdShort(origin.date)} ${fmt(origin.date, { day: '2-digit', month: '2-digit' })} werden entfernt. Wenn er nur ausfällt, ist „Absagen“ meist besser.`
        : `„${ev.subject}“ wird aus dem Kalender entfernt. Wenn er nur ausfällt, ist „Absagen“ meist besser – dann sehen es alle.`,
      label: 'Endgültig löschen', cls: 'primary',
      onYes: btn => setStatus(ev, S.LOESCHEN, btn),
      back: () => openDetail(ev),
    }),
  };
  sheetEl.querySelectorAll('[data-act]').forEach(b => (b.onclick = () => handlers[b.dataset.act](b)));
}

/** Entwürfe auswählen und freigeben (in Paketen zu 100). */
function openPublishSheet(drafts) {
  const list = drafts.slice().sort((a, b) => (a.date + (a.start || '')).localeCompare(b.date + (b.start || '')));
  const chosen = new Set(list.map(e => e.eventId));
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Entwürfe freigeben</h2></div>${closeBtn()}</div>
      <p class="sub">Freigegebene Termine erscheinen im Dienstplan-Kalender und in der App – für alle sichtbar.</p>
      <div class="group-box pub-list">${list.map(e => `
        <label class="opt">
          <input type="checkbox" data-pub="${esc(e.eventId)}" checked>
          <span class="grow"><b>${esc(e.subject)}</b><small>${esc(`${wdShort(e.date)} ${fmt(e.date, { day: '2-digit', month: '2-digit', year: 'numeric' })}${e.allDay ? ' · ganztägig' : ` · ${e.start} Uhr`}`)}</small></span>
        </label>`).join('')}</div>
    </div>
    <div class="sheet-foot">
      <button class="btn small" type="button" data-close style="flex:1">Abbrechen</button>
      <button class="btn primary" type="button" id="pubOk" style="flex:2"></button>
    </div>`);
  bindClose();
  const upd = () => {
    const n = chosen.size;
    $('#pubOk').textContent = `${n} ${n === 1 ? 'Termin' : 'Termine'} freigeben`;
    $('#pubOk').disabled = !n;
  };
  sheetEl.querySelectorAll('[data-pub]').forEach(c => (c.onchange = () => { if (c.checked) chosen.add(c.dataset.pub); else chosen.delete(c.dataset.pub); upd(); }));
  upd();
  $('#pubOk').onclick = e => publishDrafts([...chosen], e.currentTarget);
}

async function publishDrafts(ids, btn) {
  if (state.busy || !ids.length) return;
  state.busy = true;
  renderHeader();
  const buttons = sheetEl.querySelectorAll('button, input');
  buttons.forEach(b => (b.disabled = true));
  const label = btn ? btn.innerHTML : '';
  if (btn) btn.innerHTML = '<span class="spin"></span>Wird freigegeben…';
  let d = null, published = 0, failed = 0;
  try {
    for (let i = 0; i < ids.length; i += 100) {
      d = await api('publishEvents', { eventIds: ids.slice(i, i + 100) });
      published += d.published || 0;
      failed += (d.failed || []).length;
    }
    applyData(d);
    state.busy = false;
    closeSheet();
    render();
    toast(`${published} ${published === 1 ? 'Termin' : 'Termine'} freigegeben – jetzt für alle sichtbar${failed ? `, ${failed} Fehler` : ''}.`, failed > 0);
  } catch (e) {
    state.busy = false;
    if (e.auth) { closeSheet(true); return logout(e.message); }
    if (d) applyData(d);
    buttons.forEach(b => (b.disabled = false));
    if (btn) btn.innerHTML = label;
    renderHeader();
    toast(e.message, true);
  }
}

function confirmAct(o) {
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div><h2 id="sheetTitle">${esc(o.title)}</h2><p class="sub">${esc(o.text)}</p></div>
    <div class="actions">
      <button class="btn ${o.cls}" type="button" id="cYes" data-autofocus>${esc(o.label)}</button>
      <button class="btn" type="button" id="cNo">Zurück</button>
    </div>
  </div>`);
  $('#cYes').onclick = e => o.onYes(e.currentTarget);
  $('#cNo').onclick = o.back;
}

/* ---------- Verschieben (V2, Kapitel 8.4) ---------- */

function openMove(ev) {
  const w1 = addDays(ev.date, 7);
  const w2 = addDays(ev.date, 14);
  const dur = (() => {
    const s = minutes(ev.start), e = minutes(ev.end);
    if (s == null || e == null) return null;
    const days = Math.round((toDate(ev.endDate || ev.date) - toDate(ev.date)) / 86400000);
    return e - s + days * 1440;
  })();

  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div>
      <h2 id="sheetTitle">Verschieben</h2>
      <p class="sub">${esc(ev.subject)} · bisher ${esc(wdDayMonth(ev.date))}${ev.allDay ? '' : `, ${esc(ev.start)} Uhr`}</p>
    </div>
    <div class="stack">
      <span class="label" id="quickLabel">Schnell wählen</span>
      <div class="quick" role="group" aria-labelledby="quickLabel">
        <button type="button" data-q="w1" aria-pressed="true"><b>+1 Woche</b><span>${esc(wdDayMonth(w1))}</span></button>
        <button type="button" data-q="w2" aria-pressed="false"><b>+2 Wochen</b><span>${esc(wdDayMonth(w2))}</span></button>
        <button type="button" data-q="other" aria-pressed="false"><b>Anderer Tag</b><span>wählen</span></button>
      </div>
    </div>
    <div class="grid2">
      <label class="field">Neues Datum<input type="date" id="mDate" value="${w1}" required></label>
      ${ev.allDay ? '' : `<label class="field">Uhrzeit<input type="time" id="mTime" value="${esc(ev.start)}"></label>`}
    </div>
    <div class="preview" aria-live="polite" id="mPreview"></div>
    ${ev.folgetermin ? `<div class="note warn">${icon('info', 18)}<span>Für diesen Termin gibt es schon einen neuen Termin. Es wird nur die Markierung geändert.</span></div>` : ''}
    <div class="actions">
      <button class="btn warn" type="button" id="mOk"></button>
      <button class="btn small" type="button" id="mBack">Abbrechen</button>
    </div>
  </div>`);

  const dateEl = $('#mDate');
  const timeEl = $('#mTime');

  const update = () => {
    const d = dateEl.value;
    const quick = d === w1 ? 'w1' : d === w2 ? 'w2' : 'other';
    sheetEl.querySelectorAll('[data-q]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.q === quick)));
    if (!d) {
      $('#mPreview').innerHTML = '';
      $('#mOk').textContent = 'Datum wählen';
      return;
    }
    const t = timeEl ? timeEl.value : '';
    let newTime = ev.allDay ? 'Ganztägig' : '';
    if (!ev.allDay && t) {
      newTime = dur != null ? `${t}–${hhmm(minutes(t) + dur)} Uhr` : `${t} Uhr`;
    }
    $('#mPreview').innerHTML = `
      <div class="preview-row old">
        <span class="mini-tile" aria-hidden="true"><span class="wd">${esc(wdShort(ev.date).toUpperCase())}</span><span class="d">${toDate(ev.date).getDate()}</span></span>
        <div><b>Alter Termin bleibt sichtbar</b><span>als „Verschoben auf ${esc(dayMonth(d))}“</span></div>
      </div>
      <div class="preview-row">
        <span class="mini-tile" aria-hidden="true"><span class="wd">${esc(wdShort(d).toUpperCase())}</span><span class="d">${toDate(d).getDate()}</span></span>
        <div><b>Neuer Termin wird angelegt</b><span>${esc([newTime, ev.location].filter(Boolean).join(' · '))}</span></div>
      </div>`;
    $('#mOk').textContent = `Auf ${wdDayMonth(d)} verschieben`;
  };

  sheetEl.querySelectorAll('[data-q]').forEach(b => (b.onclick = () => {
    if (b.dataset.q === 'w1') dateEl.value = w1;
    if (b.dataset.q === 'w2') dateEl.value = w2;
    update();
    if (b.dataset.q === 'other') {
      sheetEl.querySelector('[data-q="other"]').setAttribute('aria-pressed', 'true');
      dateEl.focus();
      if (dateEl.showPicker) { try { dateEl.showPicker(); } catch (e) { /* nicht überall erlaubt */ } }
    }
  }));
  dateEl.addEventListener('input', update);
  if (timeEl) timeEl.addEventListener('input', update);
  update();

  $('#mOk').onclick = e => {
    const newDate = dateEl.value;
    const newTime = timeEl ? timeEl.value : '';
    if (!newDate) return toast('Bitte ein neues Datum wählen.', true);
    if (newDate === ev.date && (!timeEl || newTime === ev.start)) return toast('Das ist noch der alte Termin.', true);
    setStatus(ev, S.VERSCHOBEN, e.currentTarget, { newDate, newTime });
  };
  $('#mBack').onclick = () => openDetail(ev);
}

/* ---------- Neuer Termin / Bearbeiten (V2, Kapitel 8.5, ohne Vorlagen) ---------- */

function openForm(ev, opts) {
  const isNew = !ev;
  // Kopie: alle Angaben übernehmen, aber als neuer Einzeltermin (Serie, Status, Entwurf nicht)
  const src = isNew && opts && opts.copyFrom ? opts.copyFrom : null;
  // in Woche und Monat startet ein neuer Termin am gewählten Tag
  const today = (state.view === 'week' || state.view === 'month') && state.selDay ? state.selDay : todayIso();
  const e = ev || (src ? {
    subject: src.subject, date: src.date, endDate: src.endDate || src.date, start: src.start || '19:00', end: src.end || '',
    allDay: !!src.allDay, location: src.location || '', description: src.description || '', category: src.category || '',
    units: src.units || '',
  } : {
    subject: '', date: today, endDate: today, start: '19:00', end: '21:00',
    allDay: false, location: '', description: '', category: '',
  });
  let category = e.category || '';
  // Einheiten: automatisch aus dem Titel, bis man selbst wählt
  let unitsAuto = !e.units;
  let unitsSel = e.units === 'alle' ? [] : e.units ? String(e.units).split(',').filter(id => unitIds().includes(id)) : unitsFromTitle(e.subject);
  const unitChips = () => unitIds().length ? `<div class="stack"><span class="label" id="unitLabel">Für</span>
      <div class="chips" role="group" aria-labelledby="unitLabel">
        <button class="chip" type="button" data-funit="" aria-pressed="${!unitsSel.length}">Alle</button>
      </div>
      <div class="unit-form-groups">${unitChipGroups(unitsSel, 'funit', false)}</div>
      <p class="small-note" id="fUnitNote">${unitsAuto
        ? (unitsSel.length ? 'Aus dem Titel erkannt.' : 'Der Titel passt zu keiner Einheit – der Termin gilt für alle.')
        : 'Selbst gewählt. <button class="link-btn" type="button" id="fUnitAuto">Wieder automatisch erkennen</button>'}</p></div>` : '';
  const rep = parseRule(e.recurrence || '', e.date);
  const wasCustom = rep.freq === 'CUSTOM';

  const chips = () => {
    const opts = categoryOptions();
    if (!opts.length) return '';
    const chip = (name, label) => {
      const color = name ? categoryColor(name) : null;
      const on = (category || '').toLowerCase() === (name || '').toLowerCase();
      return `<button class="chip" type="button" data-cat="${esc(name)}" aria-pressed="${on}">${color ? `<span class="dot" style="background:${color}"></span>` : ''}${esc(label)}</button>`;
    };
    return `<div class="stack"><span class="label" id="catLabel">Kategorie</span>
      <div class="chips" role="group" aria-labelledby="catLabel">${opts.map(n => chip(n, n)).join('')}${chip('', 'Keine')}</div></div>`;
  };

  openSheet(`${sheetBar(src ? 'Termin kopieren' : isNew ? 'Neuer Termin' : 'Termin bearbeiten', 'fBack', 'fOk', isNew ? 'Anlegen' : 'Sichern')}
    <div class="sheet-scroll">
      ${src ? `<div class="note">${icon('copy', 18)}<span>Kopie von „${esc(src.subject)}“ (${esc(wdShort(src.date))} ${esc(fmt(src.date, { day: '2-digit', month: '2-digit', year: 'numeric' }))}). Bitte das neue Datum wählen${src.recurring ? ' – die Wiederholung wird nicht mitkopiert' : ''}.</span></div>` : ''}
      ${isNew && !src && TEMPLATES.length ? `<div class="stack"><span class="label" id="tplLabel">Vorlage</span>
        <div class="chips" role="group" aria-labelledby="tplLabel">${TEMPLATES.map((t, i) =>
          `<button class="tpl-chip" type="button" data-tpl="${i}" aria-pressed="false">${esc(t.label)}</button>`).join('')}</div></div>` : ''}
      <label class="field">Titel<input id="fSub" value="${esc(e.subject)}" placeholder="z. B. Übungsdienst" autocomplete="off" ${isNew && !src ? 'data-autofocus' : ''}></label>
      <label class="switch-row">Ganztägig
        <span class="switch"><input type="checkbox" id="fAll" role="switch" ${e.allDay ? 'checked' : ''}><span class="track"></span><span class="knob"></span></span>
      </label>
      <div class="grid2">
        <label class="field">Datum<input type="date" id="fDate" value="${esc(e.date)}"></label>
        <label class="field">Bis<input type="date" id="fEnd" value="${esc(e.endDate || e.date)}"></label>
        <label class="field" data-time>Beginn<input type="time" id="fStart" value="${esc(e.start)}"></label>
        <label class="field" data-time>Ende<input type="time" id="fStop" value="${esc(e.end)}"></label>
      </div>
      <fieldset class="rep-box">
        <legend class="label">Wiederholung</legend>
        <div class="rep-row">
          <select id="fRep" aria-label="Wiederholung">
            <option value="NONE">Keine</option><option value="DAILY">Täglich</option><option value="WEEKLY">Wöchentlich</option>
            <option value="MONTHLY">Monatlich</option><option value="YEARLY">Jährlich</option>
            ${wasCustom ? '<option value="CUSTOM">Eigene Regel (aus Google Kalender)</option>' : ''}
          </select>
          <label class="rep-every" data-rep="int">alle <input type="number" id="fInt" min="1" max="99" inputmode="numeric" value="${rep.interval}" aria-label="Abstand"> <span id="fIntUnit"></span></label>
        </div>
        <div class="chips rep-days" data-rep="weekly" role="group" aria-label="An diesen Wochentagen">
          ${WD_ORDER.map(d => `<button class="chip day" type="button" data-wd="${d}" aria-pressed="false" aria-label="${WD_LONG[d]}">${WD_SHORT[d]}</button>`).join('')}
        </div>
        <div class="stack" data-rep="monthly">
          <div class="seg" role="group" aria-label="Monatlich am">
            <button type="button" data-mm="weekday" aria-pressed="false">Am Wochentag</button>
            <button type="button" data-mm="day" aria-pressed="false">Am Tag im Monat</button>
          </div>
          <div class="rep-row" data-rep="mweek">
            <span class="rep-word">am</span>
            <div class="chips" role="group" aria-label="Welcher im Monat">
              ${ORDS.map(n => `<button class="chip day" type="button" data-ord="${n}" aria-pressed="false">${n === -1 ? 'Letzten' : `${n}.`}</button>`).join('')}
            </div>
            <select id="fWd" aria-label="Wochentag">${WD_ORDER.map(d => `<option value="${d}">${WD_LONG[d]}</option>`).join('')}</select>
          </div>
          <label class="rep-row" data-rep="mday"><span class="rep-word">am</span><input type="number" id="fMday" min="1" max="31" inputmode="numeric" value="${rep.monthDay}" aria-label="Tag im Monat"><span class="rep-word">. Tag</span></label>
        </div>
        <div class="rep-row" data-rep="end">
          <select id="fEndMode" aria-label="Ende der Serie">
            <option value="never">Ohne Ende</option><option value="until">Endet am</option><option value="count">Endet nach</option>
          </select>
          <input type="date" id="fUntil" value="${esc(rep.until)}" aria-label="Letzter Termin" data-endf="until">
          <label class="rep-every" data-endf="count"><input type="number" id="fCount" min="1" max="999" inputmode="numeric" value="${rep.count}" aria-label="Anzahl Termine"> Terminen</label>
        </div>
        <p class="small-note rep-preview" id="fRepPreview" aria-live="polite"></p>
        <p class="small-note" id="fRepNote" hidden>Diese Wiederholung wurde im Google Kalender eingestellt. Sie bleibt so, solange du hier nichts anderes wählst.</p>
      </fieldset>
      <label class="field">Ort<input id="fLoc" value="${esc(e.location)}" placeholder="z. B. Feuerwehrhaus"></label>
      <div id="fCats">${chips()}</div>
      <div id="fUnits">${unitChips()}</div>
      <label class="field">Beschreibung<textarea id="fDesc" rows="2" placeholder="z. B. PA mitbringen">${esc(e.description)}</textarea></label>
      ${ev && ev.recurring ? `<div class="note">${icon('series', 18)}<span>Serientermin – Änderungen gelten für die ganze Serie.</span></div>` : ''}
      ${isNew && can('admin') && ROLE_RANK[state.role] ? `<label class="switch-row">
        <span>Als Entwurf anlegen<small class="switch-sub">erst nach „Freigeben“ für alle sichtbar</small></span>
        <span class="switch"><input type="checkbox" id="fDraft" role="switch"><span class="track"></span><span class="knob"></span></span>
      </label>` : ''}
      ${ev && ev.draft ? `<div class="note draft">${icon('pencil', 18)}<span>Entwurf – die Mannschaft sieht ihn erst nach „Freigeben“.</span></div>` : ''}
    </div>`, opts && opts.focus ? { focus: opts.focus } : {});

  const toggleTimes = () => sheetEl.querySelectorAll('[data-time]').forEach(el => (el.hidden = $('#fAll').checked));

  // Vorlage anwenden: Titel-Anfang, Uhrzeit, Ort, Kategorie (fehlt sie, bleibt sie leer)
  sheetEl.querySelectorAll('[data-tpl]').forEach(b => (b.onclick = () => {
    const t = TEMPLATES[+b.dataset.tpl];
    const known = categoryOptions().find(n => n.toLowerCase() === (t.category || '').toLowerCase());
    category = known || '';
    $('#fSub').value = t.title || '';
    $('#fAll').checked = false;
    toggleTimes();
    $('#fStart').value = t.start || '';
    $('#fStop').value = t.end || '';
    $('#fLoc').value = t.location || '';
    $('#fCats').innerHTML = chips();
    if (unitsAuto) { unitsSel = unitsFromTitle($('#fSub').value); drawUnits(); }
    sheetEl.querySelectorAll('[data-tpl]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    const sub = $('#fSub');
    sub.focus();
    sub.setSelectionRange(sub.value.length, sub.value.length);
  }));
  $('#fAll').onchange = toggleTimes;
  toggleTimes();

  // Wiederholung: Bedienelemente ↔ rep
  const repEl = $('#fRep');
  repEl.value = rep.freq;
  $('#fWd').value = String(rep.wd);
  $('#fEndMode').value = rep.end;
  const units = { DAILY: ['Tag', 'Tage'], WEEKLY: ['Woche', 'Wochen'], MONTHLY: ['Monat', 'Monate'], YEARLY: ['Jahr', 'Jahre'] };
  const showRep = () => {
    const f = rep.freq;
    const active = f !== 'NONE' && f !== 'CUSTOM';
    sheetEl.querySelectorAll('[data-rep]').forEach(el => {
      const k = el.dataset.rep;
      el.hidden = !active || (k === 'weekly' && f !== 'WEEKLY') || (k === 'monthly' && f !== 'MONTHLY') ||
        (k === 'mweek' && rep.monthMode !== 'weekday') || (k === 'mday' && rep.monthMode !== 'day');
    });
    sheetEl.querySelectorAll('[data-endf]').forEach(el => (el.hidden = el.dataset.endf !== rep.end));
    if (units[f]) $('#fIntUnit').textContent = units[f][rep.interval === 1 ? 0 : 1];
    sheetEl.querySelectorAll('[data-wd]').forEach(b => b.setAttribute('aria-pressed', String(rep.days.includes(+b.dataset.wd))));
    sheetEl.querySelectorAll('[data-ord]').forEach(b => b.setAttribute('aria-pressed', String(rep.ords.includes(+b.dataset.ord))));
    sheetEl.querySelectorAll('[data-mm]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mm === rep.monthMode)));
    $('#fRepNote').hidden = f !== 'CUSTOM';
    // Vorschau inkl. erstem Termin, falls das Datum nicht zur Regel passt
    const date = $('#fDate').value;
    let text = active || f === 'CUSTOM' ? repText(rep, false) : '';
    if (active && date) {
      const first = firstOccurrence(rep, date);
      if (first !== date) text += ` · Erster Termin: ${wdShort(first)} ${fmt(first, { day: '2-digit', month: '2-digit', year: 'numeric' })} (Datum wird angepasst)`;
    }
    $('#fRepPreview').textContent = text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
    $('#fRepPreview').hidden = !text;
  };
  repEl.onchange = () => {
    const prev = rep.freq;
    rep.freq = repEl.value;
    // beim Einschalten passend zum gewählten Datum vorbelegen
    if (prev === 'NONE' || prev === 'CUSTOM') {
      const d = $('#fDate').value || e.date;
      const def = defaultRep(d);
      Object.assign(rep, { days: def.days, monthDay: def.monthDay, ords: def.ords, wd: def.wd, monthMode: 'weekday' });
      $('#fWd').value = String(rep.wd);
      $('#fMday').value = rep.monthDay;
    }
    showRep();
  };
  $('#fInt').oninput = () => { rep.interval = Math.max(1, Math.min(99, parseInt($('#fInt').value, 10) || 1)); showRep(); };
  $('#fWd').onchange = () => { rep.wd = +$('#fWd').value; showRep(); };
  $('#fMday').oninput = () => { rep.monthDay = Math.max(1, Math.min(31, parseInt($('#fMday').value, 10) || 1)); showRep(); };
  $('#fEndMode').onchange = () => { rep.end = $('#fEndMode').value; showRep(); };
  $('#fUntil').oninput = $('#fUntil').onchange = () => { rep.until = $('#fUntil').value; showRep(); };
  $('#fCount').oninput = () => { rep.count = Math.max(1, Math.min(999, parseInt($('#fCount').value, 10) || 1)); showRep(); };
  sheetEl.querySelector('.rep-box').addEventListener('click', ev2 => {
    const wd = ev2.target.closest('[data-wd]');
    const ord = ev2.target.closest('[data-ord]');
    const mm = ev2.target.closest('[data-mm]');
    const toggle = (list, v) => (list.includes(v) ? list.filter(x => x !== v) : list.concat(v));
    if (wd) rep.days = toggle(rep.days, +wd.dataset.wd);
    else if (ord) rep.ords = toggle(rep.ords, +ord.dataset.ord);
    else if (mm) rep.monthMode = mm.dataset.mm;
    else return;
    showRep();
  });
  showRep();

  let prevDate = $('#fDate').value;
  $('#fDate').onchange = () => {
    const d = $('#fDate').value;
    const end = $('#fEnd').value;
    if (!end || end === prevDate || end < d) $('#fEnd').value = d;
    prevDate = d;
    showRep(); // Vorschau „Erster Termin“ hängt vom Datum ab
  };

  const drawUnits = () => { $('#fUnits').innerHTML = unitChips(); };
  $('#fSub').addEventListener('input', () => {
    if (!unitsAuto) return;
    const found = unitsFromTitle($('#fSub').value);
    if (found.join() !== unitsSel.join()) { unitsSel = found; drawUnits(); }
  });
  $('#fUnits').addEventListener('click', ev2 => {
    if (ev2.target.closest('#fUnitAuto')) {
      unitsAuto = true;
      unitsSel = unitsFromTitle($('#fSub').value);
      return drawUnits();
    }
    const b = ev2.target.closest('[data-funit]');
    if (!b) return;
    const id = b.dataset.funit;
    unitsAuto = false;
    unitsSel = !id ? [] : unitsSel.includes(id) ? unitsSel.filter(x => x !== id) : unitIds().filter(x => x === id || unitsSel.includes(x));
    drawUnits();
  });

  $('#fCats').addEventListener('click', ev2 => {
    const b = ev2.target.closest('[data-cat]');
    if (!b) return;
    category = b.dataset.cat;
    $('#fCats').querySelectorAll('[data-cat]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  });

  $('#fBack').onclick = () => (src ? openDetail(src) : isNew ? closeSheet() : openDetail(ev));
  $('#fOk').onclick = btnEv => {
    const data = {
      ref: isNew ? null : ref(ev),
      eventId: isNew ? '' : ev.eventId,
      subject: $('#fSub').value.trim(),
      allDay: $('#fAll').checked,
      date: $('#fDate').value,
      endDate: $('#fEnd').value,
      start: $('#fStart').value,
      end: $('#fStop').value,
      location: $('#fLoc').value.trim(),
      description: $('#fDesc').value.trim(),
      category,
      recurrence: buildRule(rep, $('#fAll').checked),
      // '' = aus dem Titel erkennen, 'alle' = ausdrücklich für alle, sonst die gewählten Einheiten
      units: unitsAuto ? '' : (unitsSel.length ? unitsSel.join(',') : 'alle'),
    };
    if ($('#fDraft') && $('#fDraft').checked) data.draft = true;
    if (rep.freq === 'WEEKLY' && !rep.days.length) return toast('Bitte mindestens einen Wochentag wählen.', true);
    if (rep.freq === 'MONTHLY' && rep.monthMode === 'weekday' && !rep.ords.length) return toast('Bitte wählen, der wievielte Wochentag im Monat.', true);
    if (rep.freq !== 'NONE' && rep.freq !== 'CUSTOM' && data.date) {
      // Startdatum auf den ersten passenden Tag legen (mehrtägige Termine behalten ihre Länge)
      const first = firstOccurrence(rep, data.date);
      if (first !== data.date) {
        const days = Math.round((toDate(data.endDate || data.date) - toDate(data.date)) / 86400000);
        data.date = first;
        data.endDate = addDays(first, Math.max(0, days));
      }
      if (rep.end === 'until' && !rep.until) { $('#fUntil').focus(); return toast('Bitte das Datum des letzten Termins wählen.', true); }
      if (rep.end === 'until' && rep.until < data.date) { $('#fUntil').focus(); return toast('Der letzte Termin der Serie liegt vor dem ersten.', true); }
    }
    if (!data.subject) { $('#fSub').focus(); return toast('Bitte einen Titel eingeben.', true); }
    if (!data.date) { $('#fDate').focus(); return toast('Bitte ein Datum wählen.', true); }
    if (!data.allDay && !data.start) { $('#fStart').focus(); return toast('Bitte eine Beginn-Uhrzeit eingeben.', true); }
    mutate(btnEv.currentTarget, 'saveEvent', data);
  };
}

/* ---------- Weitere Aktionen (V2, Kapitel 8.7) ---------- */

/** Bereich „Mehr“ (Tab): Anmeldung, Ausgabe, Verwaltung, Abmelden. */
function renderMore() {
  const admin = can('admin') && ROLE_RANK[state.role];
  const roleLabel = { admin: 'Admin', write: 'Schreiben', read: 'Lesen' }[state.role] || '';
  listEl.innerHTML = `
    <div class="more-brand" aria-hidden="true">
      <div class="app-logo">${icon('calendar', 22)}</div>
      <div><span class="title-kicker">Dienstplan</span><span class="title-script">AchtzehnZwo</span></div>
    </div>
    <div class="group-box me-box">
      <div class="opt me-row">
        <span class="avatar" aria-hidden="true">${esc((state.user || '?').trim().charAt(0).toUpperCase())}</span>
        <span class="grow"><b>${esc(state.user || 'Unbekannt')}</b><small>${state.account && state.login ? `Anmeldename ${esc(state.login)}` : state.team ? 'Mannschafts-Link' : 'Angemeldet mit Code'}${roleLabel ? ` · ${esc(roleLabel)}` : ''}${state.canBook && !admin ? ' · Fahrzeuge buchen' : ''}</small></span>
      </div>
      ${state.account ? `
      <button class="opt" type="button" id="xPw">${icon('key', 20)}<span class="grow">Kennwort ändern</span>${icon('chevronRight', 18)}</button>
      <button class="opt" type="button" id="xOutAll">${icon('logout', 20)}<span class="grow">Auf allen anderen Geräten abmelden<small>z. B. wenn ein Handy weg ist</small></span>${icon('chevronRight', 18)}</button>`
      : state.team ? '' : `
      <button class="opt" type="button" id="xPw">${icon('key', 20)}<span class="grow">Kennwort festlegen<small>Dann meldest du dich mit Anmeldename und Kennwort an – auf jedem Gerät, ohne Code</small></span>${icon('chevronRight', 18)}</button>`}
      ${state.account ? '' : `<button class="opt" type="button" id="xDevice">${icon('phone', 20)}<span class="grow">Auf anderem Gerät anmelden<small>QR-Code scannen oder Link schicken – z. B. neues Handy oder Home-Bildschirm-App</small></span>${icon('chevronRight', 18)}</button>`}
    </div>

    <div class="stack">
      <span class="label">Anzeige</span>
      <div class="group-box">
        <button class="opt" type="button" id="xUnits">${icon('user', 20)}<span class="grow">Meine Einheiten<small>${esc(state.myUnits.length ? `${unitsLabel(state.myUnits)} + Termine für alle` : 'Alle Termine – Gruppe wählen, um zu filtern')}</small></span>${icon('chevronRight', 18)}</button>
      </div>
    </div>

    <div class="stack">
      <span class="label">Ausgeben</span>
      <div class="group-box">
        <button class="opt" type="button" id="xPdf">${icon('note', 20)}<span class="grow">Dienstplan als PDF<small>zum Ausdrucken oder Weiterschicken</small></span>${icon('chevronRight', 18)}</button>
      </div>
    </div>

    ${admin ? `
    <div class="stack">
      <span class="label">Verwaltung</span>
      <div class="group-box">
        <button class="opt" type="button" data-admin="Kategorien">${icon('tags', 20)}<span class="grow">Kategorien</span><span class="count">${state.categoryList.length || ''}</span>${icon('chevronRight', 18)}</button>
        <button class="opt" type="button" data-admin="Einheiten">${icon('user', 20)}<span class="grow">Einheiten<small>Wer welche Termine sieht</small></span><span class="count">${unitIds().length || ''}</span>${icon('chevronRight', 18)}</button>
        <button class="opt" type="button" data-admin="Fahrzeuge">${icon('navFahrzeuge', 20)}<span class="grow">Fahrzeuge</span><span class="count">${state.fz && state.fz.vehicles ? state.fz.vehicles.length : ''}</span>${icon('chevronRight', 18)}</button>
        <button class="opt" type="button" data-admin="Zugangscodes">${icon('key', 20)}<span class="grow">Zugänge<small>Personen, Kennwörter, Mannschafts-Link</small></span><span class="count">${state.codeCount || ''}</span>${icon('chevronRight', 18)}</button>
        ${tableAllowed() ? '' : `<button class="opt" type="button" data-admin="Import">${icon('plus', 20)}<span class="grow">Termine importieren</span>${icon('chevronRight', 18)}</button>`}
      </div>
    </div>` : ''}

    <div class="stack">
      <span class="label">Darstellung</span>
      <div class="seg theme-seg" role="group" aria-label="Darstellung">
        ${[['system', 'Auto'], ['light', 'Hell'], ['dark', 'Dunkel'], ['blue', 'Blau']].map(([k, l]) =>
          `<button type="button" data-theme-pref="${k}" aria-pressed="${themePref() === k}">${l}</button>`).join('')}
      </div>
      <p class="small-note">Auto folgt dem Gerät: Hell oder Dunkel.</p>
    </div>

    ${pushSectionHtml()}

    ${installRowHtml()}

    <div class="stack">
      <span class="label">Hilfe</span>
      <div class="group-box">
        <button class="opt" type="button" id="xHelp">${icon('info', 20)}<span class="grow">Anleitung<small>Was die App kann – Schritt für Schritt</small></span>${icon('chevronRight', 18)}</button>
      </div>
    </div>

    <div class="group-box">
      <button class="opt danger-row" type="button" id="xLogout">${icon('logout', 20)}<span class="grow">Abmelden</span></button>
    </div>

`;

  $('#xPdf').onclick = () => openPdfSheet();
  $('#xHelp').onclick = () => openHelp();
  const xDevice = $('#xDevice');
  if (xDevice) xDevice.onclick = () => openDeviceSheet();
  const xPw = $('#xPw');
  if (xPw) xPw.onclick = () => openPasswordSheet();
  const xOutAll = $('#xOutAll');
  if (xOutAll) xOutAll.onclick = () => confirmAct({
    title: 'Auf allen anderen Geräten abmelden?',
    text: 'Alle anderen Handys, Tablets und Rechner müssen sich danach neu anmelden. Dieses Gerät bleibt angemeldet.',
    label: 'Abmelden', cls: 'primary',
    onYes: btn => mutate(btn, 'logoutEverywhereSelf', {}, d => { closeSheet(); toast(d.message); }),
    back: () => closeSheet(),
  });
  $('#xUnits').onclick = () => openUnitsSheet();
  bindPushSection();
  bindInstallRow();
  pushCheck();
  listEl.querySelectorAll('[data-theme-pref]').forEach(b => (b.onclick = () => setThemePref(b.dataset.themePref)));
  listEl.querySelectorAll('[data-admin]').forEach(b => (b.onclick = () =>
    openPage({ Kategorien: 'categories', Einheiten: 'units', Fahrzeuge: 'fleet', Zugangscodes: 'codes', Import: 'import' }[b.dataset.admin])));
  $('#xLogout').onclick = () => confirmAct({
    title: 'Abmelden?',
    text: state.account
      ? 'Zum Wiederanmelden brauchst du deinen Anmeldenamen und dein Kennwort.'
      : 'Auf diesem Gerät musst du danach den Zugangscode neu eingeben – auch in der normalen App.',
    label: 'Abmelden', cls: 'primary',
    onYes: () => { closeSheet(); logout(''); },
    back: () => closeSheet(),
  });
}

/** Früher ein Sheet – jetzt ein eigener Bereich in der Tab-Leiste. */
function openMore() { setView('more'); }

/* ---------- Verwaltung: Seiten (V2, Kapitel 8.8 + 8.9) ---------- */

const COLOR_NAMES = { 1: 'Lavendel', 2: 'Salbei', 3: 'Weintraube', 4: 'Flamingo', 5: 'Banane', 6: 'Mandarine', 7: 'Pfau', 8: 'Graphit', 9: 'Heidelbeere', 10: 'Basilikum', 11: 'Tomate' };
// Reihenfolge im Farbraster wie im Entwurf; 6 und 8 reserviert
const COLOR_ORDER = [11, 4, 5, 10, 2, 7, 9, 1, 3];
const ROLE_INFO = {
  read: { label: 'Lesen', help: 'Termine ansehen, nichts ändern' },
  write: { label: 'Schreiben', help: 'Anlegen, bearbeiten, absagen, verschieben' },
  admin: { label: 'Admin', help: 'Alles – auch löschen, Kategorien, Codes' },
};

/** Echte Google-Farbe (Farbauswahl zeigt immer die Originalfarben, V2 4.2). */
const realColor = id => COLOR_HEX.light[String(id)] || '#9e9e9e';

function openPage(name) {
  if (name === 'import' && !state.busy) impReset();
  pushNav('page');
  state.page = name;
  appEl.hidden = true;
  pageEl.hidden = false;
  window.scrollTo(0, 0);
  renderPage();
  setTimeout(() => { const h = pageEl.querySelector('h1'); if (h) h.focus(); }, 80);
  if (name === 'codes') { state.codesError = null; loadCodes(); }
  if (name === 'fleet' && !state.fz) loadFz().then(() => { if (state.page === 'fleet') renderPage(); });
}

function closePage(fromHistory) {
  if (!fromHistory) popNav('page');
  state.page = null;
  pageEl.hidden = true;
  pageEl.innerHTML = '';
  pageEl.classList.remove('wide', 'xwide');
  appEl.hidden = false;
  render();
  setTimeout(() => $('#btnMore').focus(), 30);
}

// Escape schließt die Verwaltungsseite (wenn kein Sheet offen ist)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.page && sheetEl.hidden && !state.busy) { e.preventDefault(); closePage(); }
});

function pageShell(title, body, fab, sub) {
  return `<header class="page-head">
      <div class="wrap page-head-row">
        <button class="icon-btn" type="button" id="pageBack" aria-label="Zurück">${icon('chevronLeft', 20)}</button>
        <div class="brand"><h1 tabindex="-1">${esc(title)}</h1><p class="sync">${esc(sub || 'Nur für Admins')}</p></div>
      </div>
    </header>
    <main class="page-body wrap">${body}</main>
    ${fab || ''}`;
}

function renderPage() {
  if (state.page === 'categories') renderCategoriesPage();
  if (state.page === 'units') renderUnitsPage();
  if (state.page === 'codes') renderCodesPage();
  if (state.page === 'fleet') renderFleetPage();
  if (state.page === 'import') renderImportPage();
  if (state.page === 'help') renderHelpPage();
  const back = $('#pageBack');
  if (back) back.onclick = closePage;
}

/* --- Kategorien --- */

function renderCategoriesPage() {
  const list = state.categoryList;
  const rows = list.length
    ? `<div class="group-box">${list.map((c, i) => `
        <button class="opt cat-row" type="button" data-cat-i="${i}">
          <span class="swatch" style="background:${realColor(c.colorId)}" aria-hidden="true"></span>
          <span class="grow"><b>${esc(c.name)}</b><small>${esc(COLOR_NAMES[c.colorId] || 'ohne Farbe')} · ${c.count ? `${c.count} ${c.count === 1 ? 'Termin' : 'Termine'}` : 'nicht genutzt'}</small></span>
          ${icon('chevronRight', 18)}
        </button>`).join('')}</div>`
    : `<p class="empty" style="padding:24px 0">Noch keine Kategorien.</p>`;

  pageEl.innerHTML = pageShell('Kategorien', `
    ${rows}
    <button class="btn dashed" type="button" id="catAdd">${icon('plus', 20)}Kategorie hinzufügen</button>
    <div class="note">${icon('info', 18)}<span>Im Google Kalender bekommt der Termin die Farbe. Zusätzlich steht „Kategorie: …“ in der letzten Zeile der Beschreibung – so sieht man sie auch in Apple Kalender und Abos.</span></div>`);

  pageEl.querySelectorAll('[data-cat-i]').forEach(b => (b.onclick = () => openCategorySheet(list[+b.dataset.catI])));
  $('#catAdd').onclick = () => openCategorySheet(null);
}

function openCategorySheet(cat) {
  const isNew = !cat;
  let colorId = cat ? Number(cat.colorId) : null;
  const count = cat ? cat.count : 0;

  const swatches = () => COLOR_ORDER.map(id => `
      <button class="swatch-btn" type="button" data-color="${id}" aria-pressed="${id === colorId}" aria-label="${COLOR_NAMES[id]}" style="background:${realColor(id)}">${id === colorId ? icon('check', 22, 1.75) : ''}</button>`).join('') +
    [6, 8].map(id => `
      <button class="swatch-btn reserved" type="button" disabled aria-label="${COLOR_NAMES[id]} – reserviert für ${id === 6 ? 'Verschoben' : 'Abgesagt'}" style="--c:${realColor(id)}">${icon('ban', 18)}</button>`).join('');

  openSheet(`<div class="sheet-scroll">
      ${grip}
      <h2 id="sheetTitle">${isNew ? 'Neue Kategorie' : 'Kategorie bearbeiten'}</h2>
      <label class="field">Name<input id="cName" value="${esc(cat ? cat.name : '')}" maxlength="40" autocomplete="off" ${isNew ? 'data-autofocus' : ''}></label>
      <fieldset class="group-set">
        <legend>Farbe im Kalender · <span class="color-name" id="cColorName">${esc(COLOR_NAMES[colorId] || 'bitte wählen')}</span></legend>
        <div class="swatches" id="cSwatches">${swatches()}</div>
        <span class="small-note">Mandarine und Graphit sind für „Verschoben“ und „Abgesagt“ reserviert.</span>
      </fieldset>
      ${!isNew && count ? `<div class="note">${icon('info', 18)}<span>${count} ${count === 1 ? 'Termin nutzt' : 'Termine nutzen'} diese Kategorie. Neue Farbe und Name werden danach im Kalender nachgezogen – das kann etwas dauern.</span></div>` : ''}
    </div>
    <div class="sheet-foot column">
      <div class="row-btns">
        <button class="btn small" type="button" id="cCancel" style="flex:1">Abbrechen</button>
        <button class="btn primary" type="button" id="cSave" style="flex:2">${isNew ? 'Anlegen' : 'Speichern'}</button>
      </div>
      ${isNew ? '' : `<div class="center-col">
        <button class="btn danger" type="button" id="cDelete" ${count ? 'disabled aria-describedby="cDelHint"' : ''}>Löschen</button>
        ${count ? '<span class="small-note" id="cDelHint">Geht erst, wenn kein Termin mehr diese Kategorie nutzt.</span>' : ''}
      </div>`}
    </div>`);

  $('#cSwatches').addEventListener('click', e => {
    const b = e.target.closest('[data-color]');
    if (!b) return;
    colorId = +b.dataset.color;
    $('#cSwatches').innerHTML = swatches();
    $('#cColorName').textContent = COLOR_NAMES[colorId];
    const sel = $('#cSwatches').querySelector(`[data-color="${colorId}"]`);
    if (sel) sel.focus();
  });
  $('#cCancel').onclick = () => closeSheet();
  $('#cSave').onclick = e => {
    const name = $('#cName').value.trim();
    if (!name) { $('#cName').focus(); return toast('Bitte einen Namen eingeben.', true); }
    if (!colorId) return toast('Bitte eine Farbe wählen.', true);
    mutate(e.currentTarget, 'saveCategory', { oldName: cat ? cat.name : undefined, name, colorId });
  };
  const del = $('#cDelete');
  if (del && !count) {
    del.onclick = () => confirmAct({
      title: 'Kategorie löschen?',
      text: `„${cat.name}“ wird aus der Liste entfernt.`,
      label: 'Löschen', cls: 'primary',
      onYes: btn => mutate(btn, 'deleteCategory', { name: cat.name }),
      back: () => openCategorySheet(cat),
    });
  }
}

/* --- Einheiten (Obergruppen, Einträge, Suchbegriffe; Spezifikation 9.14) --- */

/** Tiefe Kopie der Konfiguration zum Bearbeiten. */
const unitsDraft = () => JSON.parse(JSON.stringify(state.unitGroups || []));

/** Termine, die zu einem Eintrag gehören (mit Suchbegriffen keys/start statt der gespeicherten). */
function unitMatches(id, keys, start) {
  const probe = keys ? [{ id: '__probe', start: !!start, keys: keys.map(unitsKey) }] : null;
  return state.events.filter(ev => {
    if (ev.units === 'alle') return false;
    if (ev.units) return String(ev.units).split(',').includes(id);
    return probe ? unitsFromTitle(ev.subject, probe).length > 0 : evUnits(ev).includes(id);
  });
}

/* Vorschläge aus dem Kalender: Was wiederholt sich in den Titeln, das wie eine Einheit aussieht?
 * Nichts davon ist auf eine bestimmte Wehr zugeschnitten – gesucht wird nach Mustern:
 *  - nummerierte Einheiten („1. Gruppe“, „Gruppe II“, „Zug 1“; ein Wort mit mindestens zwei Nummern)
 *  - gleicher Titelanfang vor „:“ („Ortskommando: …“, mindestens zweimal)
 *  - Wörter auf -gruppe, -abteilung, -kommando („Hygienegruppe“, „ELW Gruppe“, „Stadtkommando“)
 *  - weitere Titel, die mehrmals vorkommen (zweite Liste)
 * Kategorien werden nicht vorgeschlagen: Sie sagen, WAS ein Termin ist (Farbe), Einheiten, für WEN.
 * Titel mit „alle:“, „nach Einteilung:“, „Info:“ usw. zählen nicht. Was ein Eintrag schon abdeckt,
 * wird nicht noch einmal vorgeschlagen. Ignorierte Vorschläge merkt sich der Server (unitIgnored). */
const UNITS_SKIP = /^\s*(alle|nach\s+einteilung|nach\s+anmeldung|info|hinweis|blocker|abgesagt|geändert|verschoben)\b[^:]{0,30}:/i;
const UNITS_ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const UNITS_ROMAN_N = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10 };
const UNITS_SUFFIX = /(gruppe|abteilung|kommando)$/i;
const unitsCap = w => w.charAt(0).toUpperCase() + w.slice(1);
/** Vorgeschlagene Obergruppe nach dem Wortende. */
const unitsGroupFor = w => /kommando$/i.test(w) ? 'Führung' : /abteilung$/i.test(w) ? 'Abteilungen' : /gruppe$/i.test(w) ? 'Einheiten' : 'Weitere';

/** extra: Termine aus einer Import-Datei ({ subject, category }) – dann zählen sie mit, und es bleiben
 *  nur Vorschläge, die mindestens einen davon betreffen. */
function unitSuggestions(extra) {
  const ignored = new Set(state.unitIgnored || []);
  const hidden = unitsHiddenTitles();
  const evs = state.events.concat((extra || []).map(x => Object.assign({}, x, { imp: true })))
    .filter(ev => ev.subject && !UNITS_SKIP.test(ev.subject) && !unitsTitleHidden(ev.subject, hidden))
    .map(ev => ({ ev, raw: ev.subject.trim(), t: unitsNorm(ev.subject), has: evUnits(ev).length > 0, imp: !!ev.imp }));
  const hits = c => {
    const keys = c.keys.map(unitsKey);
    return evs.filter(e => keys.some(k => unitsHit(e.t, k, c.start)));
  };
  const out = [];
  const push = c => { c.key = c.key.toLowerCase(); out.push(c); };

  // 1) nummerierte Einheiten
  const nums = {}; // Wort → Nummer → { a: „1. Gruppe“, b: „Gruppe 1“ }
  evs.forEach(e => {
    let m;
    const re1 = /(?:^| )(\d{1,2})\. ([a-zäöüß]{3,})/g;
    while ((m = re1.exec(e.t))) ((nums[m[2]] = nums[m[2]] || {})[+m[1]] = nums[m[2]][+m[1]] || { a: 0, b: 0 }).a++;
    const re2 = /(?:^| )([a-zäöüß]{3,}) (\d{1,2}|i{1,3}|iv|v|vi{1,3}|ix|x)(?= |$)/g;
    while ((m = re2.exec(e.t))) {
      const n = /\d/.test(m[2]) ? +m[2] : UNITS_ROMAN_N[m[2]];
      ((nums[m[1]] = nums[m[1]] || {})[n] = nums[m[1]][n] || { a: 0, b: 0 }).b++;
    }
  });
  Object.keys(nums).filter(w => Object.keys(nums[w]).length >= 2)
    .sort((x, y) => Object.keys(nums[x]).length - Object.keys(nums[y]).length || x.localeCompare(y))
    .forEach(w => Object.keys(nums[w]).map(Number).sort((x, y) => x - y).forEach(n => {
      const W = unitsCap(w);
      const keys = [`${n}. ${W}`, `${W} ${n}`].concat(n <= 10 ? [`${W} ${UNITS_ROMAN[n]}`] : []);
      push({ key: `num:${w}:${n}`, name: nums[w][n].a ? `${n}. ${W}` : `${W} ${n}`, keys, group: 'Einheiten', kind: 'main', min: 2 });
    }));

  // 2) gleicher Titelanfang vor „:“
  const pre = {};
  evs.forEach(e => {
    const i = e.raw.indexOf(':');
    if (i < 2) return;
    const p = e.raw.slice(0, i).trim();
    if (p.length > 30 || /[\/&,+]/.test(p) || !/[a-zäöüß]{2}/i.test(p)) return;
    const k = unitsNorm(p);
    (pre[k] = pre[k] || { name: p, n: 0 }).n++;
  });
  Object.keys(pre).forEach(k => {
    const p = pre[k];
    push({ key: `pre:${k}`, name: p.name.replace(/\s+/g, ' '), keys: [p.name], start: true, group: unitsGroupFor(p.name), kind: 'main', min: 2 });
  });

  // 3) Wörter auf -gruppe, -abteilung, -kommando
  const words = {};
  evs.forEach(e => {
    const parts = e.raw.split(/[\s()+,:\/]+/).filter(Boolean);
    parts.forEach((w, i) => {
      let name = null;
      if (/^(gruppe|abteilung|kommando)$/i.test(w)) {
        const prev = parts[i - 1];
        if (prev && /^[A-ZÄÖÜ][\wÄÖÜäöüß-]*$/.test(prev) && !/\d\.$/.test(prev) && !UNITS_SUFFIX.test(prev)) name = `${prev}-${unitsCap(w.toLowerCase())}`;
      } else if (UNITS_SUFFIX.test(w) && w.length > 8 && /^[A-ZÄÖÜ]/.test(w) && !/-$/.test(w)) {
        // „Alters- und Ehrenabteilung“: Ergänzungsstrich davor gehört zum Namen
        name = /^(und|&)$/i.test(parts[i - 1] || '') && /-$/.test(parts[i - 2] || '') ? `${parts[i - 2]} ${parts[i - 1]} ${w}` : w;
      }
      if (!name) return;
      const k = unitsNorm(name);
      // steht das Wort auch in Klammern („Himmelfahrt (Aktive + Altersabteilung)“)? → nur am Titelanfang
      const inParens = /\([^)]*\)/.test(e.raw) && unitsNorm((e.raw.match(/\(([^)]*)\)/) || [])[1]).includes(k);
      (words[k] = words[k] || { name, start: false }).start = words[k].start || inParens;
    });
  });
  Object.keys(words).forEach(k => {
    const w = words[k];
    push({ key: `word:${k}`, name: w.name, keys: [w.name], start: w.start, group: unitsGroupFor(w.name), kind: 'main' });
  });

  // 4) weitere Titel, die mehrmals vorkommen (ohne Klammerzusatz und ohne Teil nach „:“)
  const titles = {};
  evs.forEach(e => {
    const base = e.raw.replace(/\([^)]*\)/g, ' ').split(':')[0].replace(/\s+/g, ' ').trim();
    if (base.length < 2 || base.length > 40) return;
    const k = unitsNorm(base);
    (titles[k] = titles[k] || { name: base, ids: new Set() }).ids.add(e.ev.eventId || `${e.raw}|${e.ev.date}|${e.imp}`);
  });
  Object.keys(titles).filter(k => titles[k].ids.size >= 2).forEach(k =>
    push({ key: `title:${k}`, name: titles[k].name, keys: [titles[k].name], group: 'Weitere', kind: 'more' }));

  // Prüfen: genug Treffer, nicht schon abgedeckt (von Einträgen oder früheren Vorschlägen), nicht ignoriert
  const known = new Set(unitsIndex().items.flatMap(it => [unitsNorm(it.name)].concat(it.keys.map(k => k.k))));
  // gleicher Suchbegriff aus zwei Mustern (Titelanfang und Wort): zusammenlegen; „nur am Titelanfang“
  // bleibt nur, wenn beide es so sehen („Sonderdienst Hygienegruppe“ zählt dann mit)
  const byKey = {};
  const merged = [];
  out.forEach(c => {
    const k = unitsKey(c.keys[0]).k;
    if (byKey[k]) { byKey[k].start = byKey[k].start && c.start; byKey[k].min = Math.min(byKey[k].min || 1, c.min || 1); return; }
    byKey[k] = c;
    merged.push(c);
  });
  // je Art die mit den meisten Treffern zuerst – so schlägt „TM2“ „TM2-Gruppe“
  const kindOrder = c => (c.key.startsWith('num:') ? 0 : c.kind === 'main' ? 1 : 2);
  merged.forEach(c => { c.n0 = hits(c).length; });
  merged.sort((x, y) => kindOrder(x) - kindOrder(y) || (kindOrder(x) === 0 ? 0 : y.n0 - x.n0));
  const taken = new Set();
  const result = [];
  merged.forEach(c => {
    if (ignored.has(c.key)) return;
    if (known.has(unitsNorm(c.name)) || c.keys.some(k => known.has(unitsKey(k).k))) return;
    const list = hits(c);
    if (list.length < (c.min || 1)) return;
    if (extra && !list.some(e => e.imp)) return;
    if (list.every(e => e.has || taken.has(e))) return;
    list.forEach(e => taken.add(e));
    c.count = list.length;
    c.examples = [...new Set(list.map(e => e.raw))].slice(0, 3);
    result.push(c);
  });
  return result;
}

/** Termine, die zu keinem Eintrag gehören (gelten für alle) – Titel mit Anzahl. */
/** Ausgeblendete Titel aus „Termine ohne Einheit“: liegen mit „titel:“ in unitIgnored (Server-Grenze 80 Zeichen). */
const unitsTitleKey = t => ('titel:' + String(t || '').trim().toLowerCase()).slice(0, 80);
const unitsHiddenTitles = () => new Set((state.unitIgnored || []).filter(k => k.startsWith('titel:')));
const unitsTitleHidden = (t, hidden) => (hidden || unitsHiddenTitles()).has(unitsTitleKey(t));

function unitsUnassigned() {
  const map = {};
  const hidden = unitsHiddenTitles();
  state.events.filter(ev => ev.subject && !evUnits(ev).length && !unitsTitleHidden(ev.subject, hidden)).forEach(ev => {
    const k = ev.subject.trim();
    map[k] = (map[k] || 0) + 1;
  });
  return Object.entries(map).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
}

function unitSuggestionCard(c, i) {
  const what = `${c.keys.map(k => `„${k}“`).join(', ')}${c.start ? ', nur am Titelanfang' : ''}`;
  return `<div class="sug-card">
      <div class="sug-main"><b>${esc(c.name)}</b>
        <small>${c.count} ${c.count === 1 ? 'Termin' : 'Termine'} · ${esc(what)}</small>
        <small class="sug-ex">z. B. ${c.examples.map(t => `„${esc(t)}“`).join(', ')}</small></div>
      <div class="sug-btns">
        <button class="btn small" type="button" data-sug-ign="${i}">Ignorieren<span class="sr-only">: ${esc(c.name)}</span></button>
        <button class="btn small primary" type="button" data-sug-add="${i}">Übernehmen<span class="sr-only">: ${esc(c.name)}</span></button>
      </div>
    </div>`;
}

/** Block „Im Kalender gefunden“ (Verwaltung) bzw. „Einheiten in dieser Datei“ (Import). */
function unitSuggestionsHtml(sugs, intro, label) {
  const main = sugs.filter(c => c.kind === 'main');
  const more = sugs.filter(c => c.kind === 'more');
  return `<div class="stack unit-sugs">
      <span class="label" id="usLabel">${esc(label || 'Im Kalender gefunden')}</span>
      <p class="small-note">${esc(intro)}</p>
      ${main.length ? `<div class="sug-list" role="group" aria-labelledby="usLabel">${main.map(c => unitSuggestionCard(c, sugs.indexOf(c))).join('')}</div>
      ${main.length > 1 ? `<button class="btn" type="button" id="usAll">${icon('plus', 20)}Alle ${main.length} übernehmen</button>` : ''}` : ''}
      ${more.length ? `<details class="sug-more"${main.length ? '' : ' open'}><summary>Weitere wiederkehrende Titel (${more.length})</summary>
        <div class="sug-list">${more.map(c => unitSuggestionCard(c, sugs.indexOf(c))).join('')}</div></details>` : ''}
    </div>`;
}

/** Knöpfe der Vorschlagskarten: Übernehmen (Sheet), Ignorieren, Alle übernehmen. */
function bindUnitSuggestions(root, sugs) {
  const main = sugs.filter(c => c.kind === 'main');
  root.querySelectorAll('[data-sug-add]').forEach(b => (b.onclick = () => {
    const c = sugs[+b.dataset.sugAdd];
    openUnitItemSheet(-1, -1, { name: c.name, keys: c.keys, start: !!c.start, group: c.group });
  }));
  root.querySelectorAll('[data-sug-ign]').forEach(b => (b.onclick = e => {
    const c = sugs[+b.dataset.sugIgn];
    mutate(e.currentTarget, 'saveUnits', { groups: unitsDraft(), ignored: (state.unitIgnored || []).concat(c.key) },
      () => { render(); toast(`„${c.name}“ wird nicht mehr vorgeschlagen.`); });
  }));
  const all = root.querySelector('#usAll');
  if (all) all.onclick = () => confirmAct({
    title: `${main.length} Einträge übernehmen?`,
    text: `${main.map(c => c.name).join(', ')}. Sie landen in den vorgeschlagenen Obergruppen (${[...new Set(main.map(c => c.group))].join(', ')}); fehlende werden angelegt. Umbenennen und verschieben geht danach jederzeit unter Verwaltung → Einheiten.`,
    label: 'Übernehmen', cls: 'primary',
    onYes: btn => {
      const draft = unitsDraft();
      main.forEach(c => {
        let g = draft.find(x => x.name.toLowerCase() === c.group.toLowerCase());
        if (!g) { g = { id: '', name: c.group, items: [] }; draft.push(g); }
        let name = c.name;
        for (let n = 2; g.items.some(it => it.name.toLowerCase() === name.toLowerCase()); n++) name = `${c.name} (${n})`;
        const item = { id: '', name, keys: c.keys };
        if (c.start) item.start = true;
        g.items.push(item);
      });
      mutate(btn, 'saveUnits', { groups: draft });
    },
    back: () => closeSheet(),
  });
}

function renderUnitsPage() {
  const groups = state.unitGroups || [];
  const sugs = unitSuggestions();
  const open = unitsUnassigned();
  const openCount = open.reduce((n, x) => n + x[1], 0);
  const ignoredN = (state.unitIgnored || []).filter(k => !k.startsWith('titel:')).length;

  const sugHtml = sugs.length ? unitSuggestionsHtml(sugs, groups.length
    ? 'Diese Muster kommen in den Terminen vor, gehören aber noch zu keinem Eintrag.'
    : 'Noch ist nichts eingerichtet. Diese Muster kommen in den Terminen vor – übernimm, was die Mannschaft auswählen können soll.') : '';

  const sections = groups.map((g, gi) => `
    <div class="stack">
      <div class="unit-admin-head">
        <span class="label" id="ua-${gi}">${esc(g.name)}</span>
        <button class="link-btn" type="button" data-ugi="${gi}">Obergruppe bearbeiten<span class="sr-only">: ${esc(g.name)}</span></button>
      </div>
      ${(g.items || []).length ? `<div class="group-box" role="group" aria-labelledby="ua-${gi}">${g.items.map((it, ii) => {
        const n = unitMatches(it.id).length;
        return `<button class="opt" type="button" data-uitem="${gi}:${ii}">
          <span class="grow"><b>${esc(it.name)}</b><small>${esc((it.keys || []).join(' · ') || 'keine Suchbegriffe')}${it.start ? ' · nur am Titelanfang' : ''}</small></span>
          <span class="count">${n || ''}</span>${icon('chevronRight', 18)}
        </button>`;
      }).join('')}</div>` : '<p class="small-note">Noch keine Einträge.</p>'}
      <button class="btn dashed" type="button" data-uadd="${gi}">${icon('plus', 20)}Eintrag in „${esc(g.name)}“</button>
    </div>`).join('');

  pageEl.innerHTML = pageShell('Einheiten', `
    ${sugHtml}
    ${sections || (sugs.length ? '' : '<p class="empty" style="padding:24px 0">Noch keine Einheiten – und im Kalender ist nichts zu finden, was danach aussieht.</p>')}
    <button class="btn dashed" type="button" id="ugAdd">${icon('plus', 20)}Obergruppe hinzufügen</button>
    <div class="group-box">
      <button class="opt" type="button" id="uOpen">${icon('calendar', 20)}<span class="grow">Termine ohne Einheit<small>gelten für alle – zum Durchsehen</small></span><span class="count">${openCount || ''}</span>${icon('chevronRight', 18)}</button>
    </div>
    ${ignoredN ? `<button class="link-btn" type="button" id="uIgnReset">Ignorierte Vorschläge wieder zeigen (${ignoredN})</button>` : ''}
    <div class="note">${icon('info', 18)}<span>Die Mannschaft wählt unter „Meine Einheiten“, was sie betrifft, und sieht dann nur diese Termine und die für alle. Erkannt wird am Titel über die Suchbegriffe – ganze Wörter, Groß- und Kleinschreibung egal. Steht „alle:“ vorn im Titel, gilt der Termin immer für alle. Im Termin-Formular lässt sich die Auswahl auch von Hand setzen.</span></div>`);

  pageEl.querySelectorAll('[data-uitem]').forEach(b => (b.onclick = () => {
    const [gi, ii] = b.dataset.uitem.split(':').map(Number);
    openUnitItemSheet(gi, ii);
  }));
  pageEl.querySelectorAll('[data-uadd]').forEach(b => (b.onclick = () => openUnitItemSheet(+b.dataset.uadd, -1)));
  pageEl.querySelectorAll('[data-ugi]').forEach(b => (b.onclick = () => openUnitGroupSheet(+b.dataset.ugi)));
  $('#ugAdd').onclick = () => openUnitGroupSheet(-1);
  bindUnitSuggestions(pageEl, sugs);
  const reset = $('#uIgnReset');
  if (reset) reset.onclick = e => mutate(e.currentTarget, 'saveUnits', { groups: unitsDraft(), ignored: (state.unitIgnored || []).filter(k => k.startsWith('titel:')) },
    () => { render(); toast('Ignorierte Vorschläge werden wieder gezeigt.'); });
  $('#uOpen').onclick = () => openUnassignedSheet();
}

/** Sheet „Termine ohne Einheit“: Titel mit Anzahl; ein Titel lässt sich direkt als Eintrag anlegen
 *  oder ausblenden (passt zu keiner Einheit – taucht dann weder hier noch in den Vorschlägen auf). */
function openUnassignedSheet(focusIdx, scrollTop) {
  const list = unitsUnassigned();
  const hiddenN = unitsHiddenTitles().size;
  const saveIgnored = (btn, ignored, msg) => {
    const sc = sheetEl.querySelector('.sheet-scroll');
    const top = sc ? sc.scrollTop : 0;
    mutate(btn, 'saveUnits', { groups: unitsDraft(), ignored }, () => {
      render(); openUnassignedSheet(focusIdx, top); if (msg) toast(msg);
    });
  };
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Termine ohne Einheit</h2></div>${closeBtn()}</div>
      <p class="small-note">Diese Termine gehören zu keinem Eintrag und gelten damit für alle. Fehlt hier eine Einheit, tippe den Titel an und lege daraus einen Eintrag an. Passt ein Titel zu keiner Einheit, blende ihn mit dem Kreuz aus – er taucht dann auch nicht mehr in den Vorschlägen auf.</p>
      ${list.length ? `<div class="group-box">${list.slice(0, 80).map(([t, n], i) => `
        <div class="uo-row">
          <button class="opt" type="button" data-uo="${i}"><span class="grow">${esc(t)}</span><span class="count">${n}</span>${icon('plus', 18)}<span class="sr-only">Als Eintrag anlegen</span></button>
          <button class="icon-btn uo-hide" type="button" data-uo-hide="${i}" aria-label="„${esc(t)}“ ausblenden">${icon('x', 18)}</button>
        </div>`).join('')}</div>
        ${list.length > 80 ? `<p class="small-note">… und ${list.length - 80} weitere.</p>` : ''}` : '<p class="empty">Alle Termine gehören zu einer Einheit oder sind ausgeblendet.</p>'}
      ${hiddenN ? `<button class="link-btn" type="button" id="uoShow">Ausgeblendete Titel wieder zeigen (${hiddenN})</button>` : ''}
    </div>`);
  bindClose();
  sheetEl.querySelectorAll('[data-uo]').forEach(b => (b.onclick = () => {
    const t = list[+b.dataset.uo][0];
    const base = t.replace(/\([^)]*\)/g, ' ').split(':')[0].replace(/\s+/g, ' ').trim() || t;
    openUnitItemSheet(-1, -1, { name: base, keys: [base], start: t.includes(':'), group: '' });
  }));
  sheetEl.querySelectorAll('[data-uo-hide]').forEach(b => (b.onclick = () => {
    const i = +b.dataset.uoHide;
    focusIdx = Math.min(i, list.length - 2);
    const key = unitsTitleKey(list[i][0]);
    saveIgnored(b, (state.unitIgnored || []).filter(k => k !== key).concat(key), `„${list[i][0]}“ ausgeblendet.`);
  }));
  const show = $('#uoShow');
  if (show) show.onclick = e => { focusIdx = -1; saveIgnored(e.currentTarget, (state.unitIgnored || []).filter(k => !k.startsWith('titel:')), 'Ausgeblendete Titel werden wieder gezeigt.'); };
  // nach dem Ausblenden auf der nächsten Zeile weitermachen
  const sc = sheetEl.querySelector('.sheet-scroll');
  if (scrollTop && sc) sc.scrollTop = scrollTop;
  if (focusIdx >= 0) setTimeout(() => {
    const nx = sheetEl.querySelector(`[data-uo-hide="${focusIdx}"]`);
    if (nx) nx.focus({ preventScroll: true });
    if (scrollTop && sc) sc.scrollTop = scrollTop;
  }, 60);
}

/** Eintrag bearbeiten bzw. anlegen. preset: Vorschlag { name, keys, start, group } (Obergruppe per Name). */
function openUnitItemSheet(gi, ii, preset) {
  const groups = state.unitGroups || [];
  const isNew = ii < 0;
  const it = preset ? { id: '', name: preset.name, keys: preset.keys, start: preset.start }
    : isNew ? { id: '', name: '', keys: [], start: false } : groups[gi].items[ii];
  if (preset) {
    const found = groups.findIndex(g => preset.group && g.name.toLowerCase() === preset.group.toLowerCase());
    gi = found >= 0 ? found : (preset.group || !groups.length ? -1 : 0);
  }
  const newGroupName = preset && preset.group ? preset.group : '';
  const preview = () => {
    const keys = $('#uiKeys').value.split('\n').map(x => x.trim()).filter(Boolean);
    const list = unitMatches(isNew ? '__new' : it.id, keys, $('#uiStart').checked);
    const titles = [...new Set(list.map(ev => ev.subject))].slice(0, 6);
    $('#uiPreview').innerHTML = list.length
      ? `<b>${list.length} ${list.length === 1 ? 'Termin' : 'Termine'}</b> ${list.length === 1 ? 'gehört' : 'gehören'} dazu, z. B.:<ul>${titles.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`
      : 'Zurzeit gehört kein Termin dazu.';
  };
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <h2 id="sheetTitle">${preset ? 'Vorschlag übernehmen' : isNew ? 'Neuer Eintrag' : 'Eintrag bearbeiten'}</h2>
      <label class="field">Name<input id="uiName" value="${esc(it.name)}" maxlength="40" autocomplete="off" placeholder="z. B. 1. Gruppe" ${isNew ? 'data-autofocus' : ''}></label>
      <label class="field">Obergruppe<select id="uiGroup">${groups.map((g, i) => `<option value="${i}" ${i === gi ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
        <option value="new" ${gi < 0 ? 'selected' : ''}>Neue Obergruppe …</option></select></label>
      <label class="field" id="uiNewWrap" ${gi < 0 ? '' : 'hidden'}>Name der neuen Obergruppe<input id="uiNewGroup" value="${esc(newGroupName)}" maxlength="40" autocomplete="off" placeholder="z. B. Einheiten"></label>
      <label class="field">Suchbegriffe im Titel – einer pro Zeile<textarea id="uiKeys" rows="4" placeholder="1. Gruppe&#10;Gruppe 1" aria-describedby="uiKeysHint">${esc((it.keys || []).join('\n'))}</textarea></label>
      <p class="small-note" id="uiKeysHint">Ganze Wörter, Groß- und Kleinschreibung egal. „1. & 2. Gruppe“ zählt für „1. Gruppe“ und „2. Gruppe“. Mit * am Ende genügt der Wortanfang: „Gruppenführer*“ findet auch „Gruppenführerdienstbesprechung“.</p>
      <label class="switch-row">Nur am Titelanfang erkennen
        <span class="switch"><input type="checkbox" id="uiStart" role="switch" ${it.start ? 'checked' : ''}><span class="track"></span><span class="knob"></span></span>
      </label>
      <p class="small-note">Sinnvoll, wenn der Begriff auch in Terminen für alle vorkommt – z. B. „Himmelfahrt (Aktive + Altersabteilung)“.</p>
      <div class="note unit-preview" aria-live="polite">${icon('info', 18)}<span id="uiPreview"></span></div>
    </div>
    <div class="sheet-foot column">
      <div class="row-btns">
        <button class="btn small" type="button" id="uiCancel" style="flex:1">Abbrechen</button>
        <button class="btn primary" type="button" id="uiSave" style="flex:2">${preset ? 'Übernehmen' : isNew ? 'Anlegen' : 'Speichern'}</button>
      </div>
      ${isNew ? '' : '<div class="center-col"><button class="btn danger" type="button" id="uiDelete">Löschen</button></div>'}
    </div>`);
  preview();
  $('#uiKeys').addEventListener('input', preview);
  $('#uiStart').addEventListener('change', preview);
  $('#uiGroup').addEventListener('change', () => {
    $('#uiNewWrap').hidden = $('#uiGroup').value !== 'new';
    if (!$('#uiNewWrap').hidden) $('#uiNewGroup').focus();
  });
  $('#uiCancel').onclick = () => closeSheet();
  $('#uiSave').onclick = e => {
    const name = $('#uiName').value.trim();
    if (!name) { $('#uiName').focus(); return toast('Bitte einen Namen eingeben.', true); }
    const keys = $('#uiKeys').value.split('\n').map(x => x.trim()).filter(Boolean);
    const draft = unitsDraft();
    const item = { id: it.id, name, keys };
    if ($('#uiStart').checked) item.start = true;
    let target;
    if ($('#uiGroup').value === 'new') {
      const gname = $('#uiNewGroup').value.trim();
      if (!gname) { $('#uiNewGroup').focus(); return toast('Bitte einen Namen für die Obergruppe eingeben.', true); }
      target = draft.find(g => g.name.toLowerCase() === gname.toLowerCase());
      if (!target) { target = { id: '', name: gname, items: [] }; draft.push(target); }
    } else target = draft[+$('#uiGroup').value];
    if (!isNew) draft[gi].items.splice(ii, 1);
    if (!isNew && target === draft[gi]) target.items.splice(ii, 0, item);
    else target.items.push(item);
    mutate(e.currentTarget, 'saveUnits', { groups: draft });
  };
  const del = $('#uiDelete');
  if (del) {
    del.onclick = () => {
      const fixed = state.events.filter(ev => ev.units && ev.units !== 'alle' && String(ev.units).split(',').includes(it.id)).length;
      confirmAct({
        title: 'Eintrag löschen?',
        text: `„${it.name}“ verschwindet aus der Auswahl. Wer ihn gewählt hat, sieht seine Termine dann nicht mehr gesondert.${fixed ? ` ${fixed} ${fixed === 1 ? 'Termin ist' : 'Termine sind'} von Hand darauf gesetzt und ${fixed === 1 ? 'gilt' : 'gelten'} danach für alle.` : ''}`,
        label: 'Löschen', cls: 'primary',
        onYes: btn => { const draft = unitsDraft(); draft[gi].items.splice(ii, 1); mutate(btn, 'saveUnits', { groups: draft }); },
        back: () => openUnitItemSheet(gi, ii),
      });
    };
  }
}

function openUnitGroupSheet(gi) {
  const groups = state.unitGroups || [];
  const isNew = gi < 0;
  const g = isNew ? { id: '', name: '', items: [] } : groups[gi];
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <h2 id="sheetTitle">${isNew ? 'Neue Obergruppe' : 'Obergruppe bearbeiten'}</h2>
      <label class="field">Name<input id="ugName" value="${esc(g.name)}" maxlength="40" autocomplete="off" placeholder="z. B. Lehrgänge" ${isNew ? 'data-autofocus' : ''}></label>
      ${!isNew && groups.length > 1 ? `<div class="row-btns">
        <button class="btn small" type="button" id="ugUp" style="flex:1" ${gi === 0 ? 'disabled' : ''}>${icon('chevronUp', 18)}Nach oben</button>
        <button class="btn small" type="button" id="ugDown" style="flex:1" ${gi === groups.length - 1 ? 'disabled' : ''}>${icon('chevronDown', 18)}Nach unten</button>
      </div>` : ''}
      <p class="small-note">Obergruppen ordnen die Auswahl unter „Meine Einheiten“ und im Termin-Formular. Wer mag, wählt dort eine ganze Obergruppe auf einmal.</p>
    </div>
    <div class="sheet-foot column">
      <div class="row-btns">
        <button class="btn small" type="button" id="ugCancel" style="flex:1">Abbrechen</button>
        <button class="btn primary" type="button" id="ugSave" style="flex:2">${isNew ? 'Anlegen' : 'Speichern'}</button>
      </div>
      ${isNew ? '' : '<div class="center-col"><button class="btn danger" type="button" id="ugDelete">Löschen</button></div>'}
    </div>`);
  $('#ugCancel').onclick = () => closeSheet();
  $('#ugSave').onclick = e => {
    const name = $('#ugName').value.trim();
    if (!name) { $('#ugName').focus(); return toast('Bitte einen Namen eingeben.', true); }
    const draft = unitsDraft();
    if (isNew) draft.push({ id: '', name, items: [] });
    else draft[gi].name = name;
    mutate(e.currentTarget, 'saveUnits', { groups: draft });
  };
  const move = (btn, dir) => {
    const draft = unitsDraft();
    const [x] = draft.splice(gi, 1);
    draft.splice(gi + dir, 0, x);
    mutate(btn, 'saveUnits', { groups: draft });
  };
  if ($('#ugUp')) { $('#ugUp').onclick = e => move(e.currentTarget, -1); $('#ugDown').onclick = e => move(e.currentTarget, 1); }
  const del = $('#ugDelete');
  if (del) {
    del.onclick = () => confirmAct({
      title: 'Obergruppe löschen?',
      text: g.items.length
        ? `„${g.name}“ und ${g.items.length === 1 ? 'ihr Eintrag' : `ihre ${g.items.length} Einträge`} (${g.items.map(x => x.name).join(', ')}) verschwinden aus der Auswahl.`
        : `„${g.name}“ wird entfernt.`,
      label: 'Löschen', cls: 'primary',
      onYes: btn => { const draft = unitsDraft(); draft.splice(gi, 1); mutate(btn, 'saveUnits', { groups: draft }); },
      back: () => openUnitGroupSheet(gi),
    });
  }
}

/* --- Fahrzeuge (Stammdaten) --- */

const PIC_NAMES = {
  LF: 'Löschfahrzeug', HLF: 'Hilfeleistungs-LF', TLF: 'Tanklöschfahrzeug', DLK: 'Drehleiter', RW: 'Rüstwagen',
  'GW-P': 'Pritsche', 'GW-L': 'Koffer / Logistik', MTW: 'Mannschaftstransport', ELW: 'Einsatzleitwagen', KdoW: 'Kommandowagen', 'JF-Bus': 'Bus',
};

const fleetList = () => ((state.fz && state.fz.fleet) || (state.fz ? state.fz.vehicles.map(id => fzInfo(id)) : []))
  .map(v => ({ id: v.id, call: v.call || '', pic: v.pic || 'GW-L', alias: v.alias || [] }));

function renderFleetPage() {
  if (!state.fz) {
    pageEl.innerHTML = pageShell('Fahrzeuge', `<div class="loading" role="status"><span class="spin"></span>Lade Fahrzeuge…</div>`);
    return;
  }
  const list = fleetList();
  const today = todayIso();
  const count = id => state.fz.bookings.filter(b => fzEnd(b) >= today && b.vehicles.includes(id)).length;
  pageEl.innerHTML = pageShell('Fahrzeuge', `
    <div class="group-box fleet-list">${list.map((v, i) => `
      <div class="opt fleet-row">
        <button class="fleet-main" type="button" data-fl-i="${i}">
          <span class="v-pic">${vSign(v.id, 48, false, v.pic)}</span>
          <span class="grow"><b>${esc(v.id)}</b><small>${esc([v.call, count(v.id) ? `${count(v.id)} ${count(v.id) === 1 ? 'kommende Buchung' : 'kommende Buchungen'}` : 'frei'].filter(Boolean).join(' · '))}</small></span>
        </button>
        <span class="fleet-move">
          <button class="icon-btn" type="button" data-fl-up="${i}" aria-label="${esc(v.id)} nach oben" ${i === 0 ? 'disabled' : ''}>${icon('chevronUp', 18)}</button>
          <button class="icon-btn" type="button" data-fl-down="${i}" aria-label="${esc(v.id)} nach unten" ${i === list.length - 1 ? 'disabled' : ''}>${icon('chevronDown', 18)}</button>
        </span>
      </div>`).join('')}</div>
    <button class="btn dashed" type="button" id="flAdd">${icon('plus', 20)}Fahrzeug hinzufügen</button>
    <div class="note">${icon('info', 18)}<span>Die Reihenfolge gilt für Auswahl, Filter und Belegungsplan. Einträge direkt im Google Kalender werden an der Bezeichnung und den weiteren Schreibweisen im Titel erkannt.</span></div>`);
  pageEl.querySelectorAll('[data-fl-i]').forEach(b => (b.onclick = () => openFleetSheet(list[+b.dataset.flI])));
  const move = (i, d) => {
    const next = list.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    saveFleet(next, null);
  };
  pageEl.querySelectorAll('[data-fl-up]').forEach(b => (b.onclick = () => move(+b.dataset.flUp, -1)));
  pageEl.querySelectorAll('[data-fl-down]').forEach(b => (b.onclick = () => move(+b.dataset.flDown, 1)));
  $('#flAdd').onclick = () => openFleetSheet(null);
}

/** Liste speichern – aus einem Sheet (btn) oder direkt von der Seite (Reihenfolge). */
async function saveFleet(list, btn) {
  if (btn) return fzMutate(btn, 'saveFleet', { vehicles: list });
  if (state.busy) return;
  state.busy = true;
  pageEl.querySelectorAll('button').forEach(b => (b.disabled = true));
  try {
    const d = await api('saveFleet', { vehicles: list });
    applyFz(d);
    toast('Reihenfolge gespeichert.');
  } catch (e) {
    if (e.auth) { state.busy = false; return logout(e.message); }
    toast(e.message, true);
  } finally {
    state.busy = false;
    if (state.page === 'fleet') renderPage();
  }
}

function openFleetSheet(v) {
  const isNew = !v;
  let pic = v ? v.pic : 'LF';
  const list = fleetList();
  const today = todayIso();
  const busy = v ? state.fz.bookings.filter(b => fzEnd(b) >= today && b.vehicles.includes(v.id)).length : 0;
  const pics = () => Object.keys(PIC_NAMES).map(k => `
      <button class="pic-btn" type="button" data-pic="${k}" aria-pressed="${k === pic}" aria-label="${esc(PIC_NAMES[k])}" title="${esc(PIC_NAMES[k])}">${vehiclePic(k, 64)}</button>`).join('');
  openSheet(`${sheetBar(isNew ? 'Neues Fahrzeug' : v.id, 'flBack', 'flOk', isNew ? 'Anlegen' : 'Sichern')}
    <div class="sheet-scroll">
      <label class="field">Bezeichnung
        <input id="flId" value="${esc(v ? v.id : '')}" maxlength="12" autocomplete="off" autocapitalize="characters" placeholder="z. B. HLF 2" ${isNew ? 'data-autofocus' : 'readonly aria-describedby="flIdHint"'}>
        ${isNew ? '<span class="small-note">Kurz, so wie es auf dem Fahrzeug bzw. im Plan steht. Lässt sich später nicht mehr ändern.</span>' : '<span class="small-note" id="flIdHint">Die Bezeichnung lässt sich nicht ändern, weil Buchungen darauf verweisen.</span>'}
      </label>
      <label class="field">Funkrufname
        <input id="flCall" value="${esc(v ? v.call : '')}" maxlength="60" autocomplete="off" placeholder="z. B. Florian Musterstadt 1-46-1">
      </label>
      <fieldset class="group-set">
        <legend>Piktogramm · <span id="flPicName">${esc(PIC_NAMES[pic])}</span></legend>
        <div class="pic-grid" id="flPics">${pics()}</div>
      </fieldset>
      <label class="field">Weitere Schreibweisen (optional)
        <input id="flAlias" value="${esc(v ? v.alias.join(', ') : '')}" maxlength="120" autocomplete="off" placeholder="z. B. DL, Drehleiter">
        <span class="small-note">Mit Komma getrennt. Daran werden Einträge erkannt, die direkt im Google Kalender angelegt wurden.</span>
      </label>
      ${isNew ? '' : `<div class="center-col">
        <button class="btn danger" type="button" id="flDel" ${busy || list.length < 2 ? 'disabled aria-describedby="flDelHint"' : ''}>Fahrzeug entfernen</button>
        ${busy ? `<span class="small-note" id="flDelHint">Geht erst, wenn es keine kommenden Buchungen mehr hat (${busy}).</span>` : ''}
      </div>`}
    </div>`);
  $('#flPics').addEventListener('click', e => {
    const b = e.target.closest('[data-pic]');
    if (!b) return;
    pic = b.dataset.pic;
    $('#flPics').innerHTML = pics();
    $('#flPicName').textContent = PIC_NAMES[pic];
    const sel = $('#flPics').querySelector(`[data-pic="${pic}"]`);
    if (sel) sel.focus();
  });
  $('#flBack').onclick = () => closeSheet();
  $('#flOk').onclick = e => {
    const id = $('#flId').value.trim().replace(/\s+/g, ' ');
    if (!id) { $('#flId').focus(); return toast('Bitte eine Bezeichnung eingeben.', true); }
    if (isNew && list.some(x => x.id.toLowerCase() === id.toLowerCase())) { $('#flId').focus(); return toast(`„${id}“ gibt es schon.`, true); }
    const item = { id, call: $('#flCall').value.trim(), pic, alias: $('#flAlias').value.split(',').map(a => a.trim()).filter(Boolean) };
    const next = isNew ? list.concat([item]) : list.map(x => (x.id === v.id ? item : x));
    saveFleet(next, e.currentTarget);
  };
  const del = $('#flDel');
  if (del && !del.disabled) {
    del.onclick = () => confirmAct({
      title: `${v.id} entfernen?`,
      text: 'Das Fahrzeug verschwindet aus Auswahl, Filter und Belegungsplan. Vergangene Buchungen bleiben im Kalender.',
      label: 'Entfernen', cls: 'primary',
      onYes: btn => saveFleet(list.filter(x => x.id !== v.id), btn),
      back: () => openFleetSheet(v),
    });
  }
}

/* --- Zugangscodes --- */

async function loadCodes() {
  state.codes = state.codes || null;
  renderPage();
  try {
    const d = await api('listCodes');
    state.codes = d.codes;
    state.codeCount = d.codeCount;
  } catch (e) {
    if (e.auth) return logout(e.message);
    if (e.forbidden) { closePage(); return toast(e.message, true); }
    state.codesError = e.message;
  }
  if (state.page === 'codes') renderPage();
}

function relativeDay(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const days = Math.round((toDate(todayIso()) - toDate(toIso(d))) / 86400000);
  if (days <= 0) return 'heute';
  if (days === 1) return 'gestern';
  if (days < 7) return `vor ${days} Tagen`;
  return `am ${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
}

function codeSub(c) {
  if (c.blocked) return `gesperrt am ${new Date(c.blocked).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}`;
  const used = c.self ? 'du' : c.lastUsed ? `zuletzt ${relativeDay(c.lastUsed)}` : 'noch nie angemeldet';
  if (c.team) return used;
  return `${accountState(c).text} · ${used}`;
}

/** Stand der Umstellung je Person: Kennwort / Einrichtung offen / nur Code / nichts */
function accountState(c) {
  if (c.hasPw) return { key: 'pw', text: c.login };
  if (c.setupOpen) return { key: 'setup', text: 'Einrichtung offen' };
  if (c.codeActive && !state.codesOff) return { key: 'code', text: 'nur Code' };
  return { key: 'none', text: 'noch kein Kennwort' };
}

/** Zusatzrecht „Fahrzeuge buchen“ (Admins dürfen immer) */
function bookSwitch(on) {
  return `<label class="switch-row">
    <span>Fahrzeuge buchen<small class="switch-sub">darf Fahrzeuge anfragen (Admins bestätigen)</small></span>
    <span class="switch"><input type="checkbox" id="ncBook" role="switch" ${on ? 'checked' : ''}><span class="track"></span><span class="knob"></span></span>
  </label>`;
}

function roleBadge(c) {
  if (c.blocked) return '<span class="rbadge off">Gesperrt</span>';
  if (c.role === 'admin') return '<span class="rbadge admin">Admin</span>';
  if (c.role === 'write') return '<span class="rbadge write">Schreiben</span>';
  return '<span class="rbadge off">Lesen</span>';
}

function renderCodesPage() {
  let body;
  if (!state.codes) {
    body = state.codesError
      ? `<div class="empty">${icon('info', 32)}<p>${esc(state.codesError)}</p><button class="btn small" type="button" id="codesRetry">${icon('refresh', 18)}Nochmal versuchen</button></div>`
      : `<div class="loading" role="status"><span class="spin"></span>Lade Zugänge…</div>`;
  } else {
    const team = state.codes.find(c => c.team);
    const personal = state.codes.filter(c => !c.team);
    const teamCard = team
      ? `<section class="team-card" aria-labelledby="teamTitle">
          <div class="team-top"><h2 id="teamTitle">Mannschaft</h2><span class="rbadge off">Lesen</span></div>
          <span class="mono">${esc(team.hint)}</span>
          <span class="small-note">Gemeinsamer Code · ${team.lastUsed ? `zuletzt genutzt ${relativeDay(team.lastUsed)}` : 'noch nie genutzt'}</span>
          <span class="small-note">Den Anmelde-Link gibt es nur direkt nach dem Erzeugen. Ist er weg, einfach neu erzeugen.</span>
          <div class="row-btns">
            <button class="btn small" type="button" id="teamRotate" style="flex:2">${icon('refresh', 18)}Neu erzeugen</button>
            <button class="btn small" type="button" id="teamEdit" style="flex:1">Bearbeiten</button>
          </div>
        </section>`
      : `<section class="team-card" aria-labelledby="teamTitle">
          <div class="team-top"><h2 id="teamTitle">Mannschaft</h2><span class="rbadge off">Lesen</span></div>
          <span class="small-note">Noch kein gemeinsamer Lese-Code für die Mannschaft.</span>
          <button class="btn small" type="button" id="teamRotate">${icon('plus', 18)}Mannschafts-Code erzeugen</button>
        </section>`;

    const withPw = personal.filter(c => c.hasPw && !c.blocked).length;
    const active = personal.filter(c => !c.blocked).length;
    const missing = personal.filter(c => !c.hasPw && !c.blocked);
    const dl = state.codeDeadline;
    const switchBox = state.codesOff
      ? `<div class="group-box"><div class="opt"><span class="grow">Persönliche Codes gelten nicht mehr<small>${dl ? `Seit dem Stichtag ${esc(fmtIsoDay(dl))}. ` : ''}Anmeldung nur mit Anmeldename und Kennwort. Der Mannschafts-Link gilt weiter.</small></span></div>
          <button class="opt" type="button" id="codesOnBtn"><span class="grow">Persönliche Codes wieder erlauben</span>${icon('chevronRight', 18)}</button></div>`
      : `<div class="group-box"><div class="opt"><span class="grow">${withPw} von ${active} haben ein Kennwort<small>${dl
          ? `Stichtag <b>${esc(fmtIsoDay(dl))}</b> (in ${dayDiff(dl)} ${dayDiff(dl) === 1 ? 'Tag' : 'Tagen'}): Bis dahin erinnert die App alle, die noch mit Code angemeldet sind; ab 7 Tagen vorher ohne „Später“. Danach gelten persönliche Codes nicht mehr.`
          : 'Wer mit Code angemeldet ist, kann sein Kennwort selbst festlegen. Mit einem Stichtag erinnert die App alle daran.'}</small></span></div>
          <button class="opt" type="button" id="codesDlBtn">${icon('calendar', 20)}<span class="grow">${dl ? 'Stichtag ändern' : 'Stichtag festlegen'}</span>${icon('chevronRight', 18)}</button>
          <button class="opt" type="button" id="codesOffBtn"><span class="grow">Sofort abschalten</span>${icon('chevronRight', 18)}</button></div>`;

    body = `${teamCard}
      <h2 class="group">Personen</h2>
      ${personal.length ? `<div class="group-box">${personal.map(c => `
        <button class="opt code-row${c.blocked ? ' is-blocked' : ''}" type="button" data-code-id="${esc(c.id)}">
          <span class="acc-dot ${c.blocked ? 'none' : accountState(c).key}" aria-hidden="true"></span>
          <span class="grow"><b>${esc(c.name)}</b><small>${esc(codeSub(c))}${c.book && c.role !== 'admin' && !c.blocked ? ' · Fahrzeuge buchen' : ''}</small></span>
          ${roleBadge(c)}
        </button>`).join('')}</div>` : '<p class="empty" style="padding:16px 0">Noch keine Personen.</p>'}
      <button class="btn dashed" type="button" id="codeNew">${icon('plus', 20)}Person hinzufügen</button>
      <h2 class="group">Umstellung auf Kennwort</h2>
      ${switchBox}`;
    state.codesMissing = missing.length;
  }

  pageEl.innerHTML = pageShell('Zugänge', body);

  const retry = $('#codesRetry');
  if (retry) retry.onclick = () => { state.codesError = null; loadCodes(); };
  if (!state.codes) return;
  pageEl.querySelectorAll('[data-code-id]').forEach(b => (b.onclick = () => openCodeSheet(state.codes.find(c => c.id === b.dataset.codeId))));
  $('#codeNew').onclick = openNewCodeSheet;
  const offBtn = $('#codesOffBtn');
  if (offBtn) offBtn.onclick = () => confirmAct({
    title: 'Persönliche Codes sofort abschalten?',
    text: (state.codesMissing
      ? `${state.codesMissing === 1 ? 'Eine Person hat' : `${state.codesMissing} Personen haben`} noch kein Kennwort und ${state.codesMissing === 1 ? 'kommt' : 'kommen'} danach erst wieder rein, wenn ${state.codesMissing === 1 ? 'sie ihren' : 'sie ihre'} Einrichtungs-Link${state.codesMissing === 1 ? '' : 's'} nutzt. `
      : 'Alle haben ein Kennwort. ') + 'Der Mannschafts-Link gilt weiter. Du kannst das jederzeit wieder einschalten.',
    label: 'Abschalten', cls: 'primary',
    onYes: btn => mutate(btn, 'setCodeLogin', { enabled: false }, afterCodeChange),
    back: () => closeSheet(),
  });
  const dlBtn = $('#codesDlBtn');
  if (dlBtn) dlBtn.onclick = openDeadlineSheet;
  const onBtn = $('#codesOnBtn');
  if (onBtn) onBtn.onclick = () => confirmAct({
    title: 'Persönliche Codes wieder erlauben?',
    text: 'Alte persönliche Codes funktionieren dann wieder – auch solche, die noch irgendwo herumliegen.',
    label: 'Erlauben', cls: 'primary',
    onYes: btn => mutate(btn, 'setCodeLogin', { enabled: true }, afterCodeChange),
    back: () => closeSheet(),
  });
  const teamEdit = $('#teamEdit');
  if (teamEdit) teamEdit.onclick = () => openCodeSheet(state.codes.find(c => c.team));
  $('#teamRotate').onclick = () => {
    const team = state.codes.find(c => c.team);
    if (!team) return mutate($('#teamRotate'), 'rotateTeamCode', {}, d => showCreatedCode(d, 'Mannschaft', 'read', true));
    confirmAct({
      title: 'Mannschafts-Code neu erzeugen?',
      text: 'Der alte Code funktioniert danach nicht mehr. Den neuen Link musst du an alle in der Mannschaft verteilen.',
      label: 'Neu erzeugen', cls: 'primary',
      onYes: btn => mutate(btn, 'rotateTeamCode', {}, d => showCreatedCode(d, 'Mannschaft', 'read', true)),
      back: () => closeSheet(),
    });
  };
}

function roleOptions(selected, disabledRoles = []) {
  return ['read', 'write', 'admin'].map(r => `
    <label class="opt ${r === selected ? 'selected' : ''}">
      <span class="grow">${ROLE_INFO[r].label}<small>${ROLE_INFO[r].help}</small></span>
      <input type="radio" name="role" value="${r}" ${r === selected ? 'checked' : ''} ${disabledRoles.includes(r) ? 'disabled' : ''}>
    </label>`).join('');
}

function bindRoleOptions() {
  sheetEl.querySelectorAll('input[name="role"]').forEach(r => (r.onchange = () =>
    sheetEl.querySelectorAll('.opt').forEach(o => o.classList.toggle('selected', o.contains(r) && r.checked))));
}

function openNewCodeSheet() {
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <h2 id="sheetTitle">Neue Person</h2>
      <label class="field">Für wen?<input id="ncName" maxlength="60" autocomplete="off" data-autofocus aria-describedby="ncHint">
        <span class="small-note" id="ncHint" style="font-weight:400">Erscheint bei „Letzte Änderung“ am Termin.</span></label>
      <fieldset class="group-set"><legend>Rolle</legend><div class="group-box">${roleOptions('write')}</div></fieldset>
      ${bookSwitch(false)}
      <div class="note">${icon('info', 18)}<span>Danach bekommst du einen Einrichtungs-Link zum Teilen. Damit legt die Person ihren Anmeldenamen und ihr Kennwort selbst fest.</span></div>
    </div>
    <div class="sheet-foot">
      <button class="btn small" type="button" id="ncCancel" style="flex:1">Abbrechen</button>
      <button class="btn primary" type="button" id="ncOk" style="flex:2">Anlegen</button>
    </div>`);
  bindRoleOptions();
  $('#ncCancel').onclick = () => closeSheet();
  $('#ncOk').onclick = e => {
    const name = $('#ncName').value.trim();
    const role = (sheetEl.querySelector('input[name="role"]:checked') || {}).value;
    if (!name) { $('#ncName').focus(); return toast('Bitte einen Namen eingeben.', true); }
    mutate(e.currentTarget, 'createCode', { name, role, book: $('#ncBook').checked }, d => showSetupLink(d));
  };
}

/** Code einmalig groß anzeigen, Link teilen (navigator.share, sonst Kopieren). */
function showCreatedCode(d, name, role, team, title) {
  renderPage();
  const link = appLink(d.code);
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div>
      <h2 id="sheetTitle">${esc(title || (team ? 'Neuer Mannschafts-Code' : 'Zugangscode erstellt'))}</h2>
      <p class="sub">${esc(name)} · ${esc(ROLE_INFO[role] ? ROLE_INFO[role].label : role)}</p>
    </div>
    <div class="qr-box" id="qrBox" aria-hidden="true"></div>
    <p class="code-big" aria-label="Code ${esc(d.code.split('').join(' '))}">${esc(d.code)}</p>
    <div class="note warn">${icon('info', 18)}<span>Der Code wird nur jetzt angezeigt. Teile den Link nur mit ${team ? 'der Mannschaft' : 'dieser Person'} – er funktioniert wie ein Passwort. Steht ${team ? 'jemand' : 'die Person'} neben dir, kann ${team ? 'er' : 'sie'} auch einfach den QR-Code mit der Handy-Kamera scannen.</span></div>
    <div class="actions">
      <button class="btn primary" type="button" id="shareLink" data-autofocus>${icon('share', 20)}Link teilen</button>
      <button class="btn small" type="button" id="doneLink">Fertig</button>
    </div>
  </div>`);
  fillQr($('#qrBox'), link);
  $('#shareLink').onclick = () => shareLink(link, team);
  $('#doneLink').onclick = () => closeSheet();
}

/** Stichtag für persönliche Codes festlegen, ändern oder entfernen. */
function openDeadlineSheet() {
  const dl = state.codeDeadline;
  const def = new Date();
  def.setDate(def.getDate() + 30);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const min = new Date();
  min.setDate(min.getDate() + 1);
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Stichtag für Codes</h2>
        <p class="sub">Ab diesem Tag gelten persönliche Codes nicht mehr. Der Mannschafts-Link ist nicht betroffen.</p></div>${closeBtn()}</div>
      <label class="field">Stichtag<input type="date" id="dlDate" value="${esc(dl || iso(def))}" min="${iso(min)}"></label>
      <div class="note">${icon('info', 18)}<span>Bis dahin bekommt jeder, der noch mit Code angemeldet ist, beim Öffnen der App die Bitte, ein Kennwort festzulegen – mit „Später“ (einmal am Tag), in der letzten Woche ohne. Wer es verpasst, braucht danach einen Einrichtungs-Link von dir.</span></div>
    </div>
    <div class="sheet-foot column">
      <button class="btn primary" type="button" id="dlSave">Stichtag speichern</button>
      ${dl ? '<button class="btn small" type="button" id="dlClear">Stichtag entfernen</button>' : ''}
    </div>`);
  bindClose();
  $('#dlSave').onclick = e => {
    const date = $('#dlDate').value;
    if (!date) { $('#dlDate').focus(); return toast('Bitte ein Datum wählen.', true); }
    mutate(e.currentTarget, 'setCodeDeadline', { date }, afterCodeChange);
  };
  const clear = $('#dlClear');
  if (clear) clear.onclick = e => mutate(e.currentTarget, 'setCodeDeadline', { date: '' }, afterCodeChange);
}

/** Einrichtungs-Link (einmalig, 14 Tage) anzeigen und teilen. */
function showSetupLink(d) {
  renderPage();
  const f = d.setupFor || {};
  const link = appLink(d.setup, 'setup');
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div>
      <h2 id="sheetTitle">${f.hasPw ? 'Link zum Zurücksetzen' : 'Einrichtungs-Link'}</h2>
      <p class="sub">${esc(f.name || '')}${ROLE_INFO[f.role] ? ` · ${esc(ROLE_INFO[f.role].label)}` : ''}</p>
    </div>
    <div class="qr-box" id="qrBox" aria-hidden="true"></div>
    <div class="note">${icon('info', 18)}<span>Mit dem Link legt ${esc(f.name || 'die Person')} ${f.hasPw ? 'ein neues Kennwort' : 'Anmeldenamen und Kennwort'} fest. Er gilt ${f.days || 14} Tage und nur einmal. Steht die Person neben dir, kann sie den QR-Code mit der Handy-Kamera scannen.</span></div>
    <div class="actions">
      <button class="btn primary" type="button" id="shareLink" data-autofocus>${icon('share', 20)}Link teilen</button>
      <button class="btn small" type="button" id="doneLink">Fertig</button>
    </div>
  </div>`);
  fillQr($('#qrBox'), link);
  $('#shareLink').onclick = () => shareLink(link, false, false, 'Richte hier deinen Zugang zum Dienstplan der Feuerwehr ein (Link gilt einmal):');
  $('#doneLink').onclick = () => closeSheet();
}

/** Anmelde-Link mit der Adresse, unter der die App gerade läuft (eigene Domain, Vorschau …). */
function appLink(code, kind) {
  return `${location.origin}${location.pathname}#${kind || 'code'}=${String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(.{4})(?=.)/g, '$1-')}`;
}

/** QR-Code als SVG in el; die Bibliothek (vendor/qrcode.js, ~55 KB) wird erst beim ersten Mal geladen. */
async function fillQr(el, text) {
  if (!el) return;
  try {
    if (typeof window.qrcode !== 'function') {
      await new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'vendor/qrcode.js';
        s.onload = resolve;
        s.onerror = () => reject(new Error('QR-Baustein nicht geladen'));
        document.head.appendChild(s);
      });
    }
    const qr = window.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) {
    el.hidden = true; // ohne QR bleiben Code und „Link teilen“
  }
}

/** Mehr → „Auf anderem Gerät anmelden“: eigener Zugang als QR-Code, Link und Code. */
function openDeviceSheet() {
  const raw = store.get(KEY_CODE) || '';
  if (!raw) return toast('Kein Zugangscode auf diesem Gerät gespeichert.', true);
  const link = appLink(raw);
  const pretty = raw.replace(/(.{4})(?=.)/g, '$1-');
  const team = !!state.team;
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">Auf anderem Gerät anmelden</h2>
        <p class="sub">Auf dem anderen Gerät die Kamera öffnen und den Code scannen – fertig.</p></div>${closeBtn()}</div>
      <div class="qr-box" id="qrBox" role="img" aria-label="QR-Code mit deinem Anmelde-Link"></div>
      <details class="code-more">
        <summary>Code anzeigen</summary>
        <p class="code-big" aria-label="Code ${esc(pretty.split('').join(' '))}">${esc(pretty)}</p>
      </details>
      <div class="note">${icon('info', 18)}<span>${team
        ? 'Das ist der gemeinsame Lese-Link der Mannschaft.'
        : 'Der Link ist dein persönlicher Zugang und funktioniert wie ein Passwort – schick ihn nur an dich selbst.'}
        Auf dem iPhone braucht die App auf dem Home-Bildschirm eine eigene Anmeldung: dort den Code eingeben oder den Link aus der Zwischenablage einfügen.</span></div>
    </div>
    <div class="sheet-foot">
      <button class="btn small" type="button" id="devCopy" style="flex:1">${icon('copy', 18)}Kopieren</button>
      <button class="btn primary" type="button" id="devShare" style="flex:2">${icon('share', 20)}Link teilen</button>
    </div>`);
  bindClose();
  fillQr($('#qrBox'), link);
  $('#devShare').onclick = () => shareLink(link, team, true);
  $('#devCopy').onclick = () => copyText(link);
}

async function shareLink(link, team, own, custom) {
  const text = custom || (team
    ? 'Zugang zum Dienstplan der Feuerwehr (nur lesen):'
    : own ? 'Mein Zugang zum Dienstplan der Feuerwehr:' : 'Dein persönlicher Zugang zum Dienstplan der Feuerwehr:');
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Dienstplan', text, url: link });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // abgebrochen
    }
  }
  copyText(link);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Link kopiert.');
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    sheetEl.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
    ta.remove();
    toast(ok ? 'Link kopiert.' : 'Kopieren hat nicht geklappt.', !ok);
  }
}

function openCodeSheet(c) {
  if (!c) return;
  const fmtDate = iso => (iso ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) : 'nie');
  const self = c.self;
  const team = c.team;
  openSheet(`<div class="sheet-scroll">
      ${grip}
      <div class="sheet-head">
        <div>${team ? '<span class="rbadge off inline">Mannschaft · Lesen</span>' : roleBadge(c).replace('rbadge', 'rbadge inline')}<h2 id="sheetTitle">${esc(c.name)}</h2></div>
        ${closeBtn()}
      </div>
      <div class="facts">
        ${team ? `<div class="fact">${icon('key', 20)}<div><strong class="mono">${esc(c.hint)}</strong><span class="muted">erstellt am ${esc(fmtDate(c.created))} · ${c.lastUsed ? `zuletzt genutzt ${esc(relativeDay(c.lastUsed))}` : 'noch nie genutzt'}</span></div></div>`
        : `<div class="fact">${icon('user', 20)}<div><strong>${c.hasPw ? esc(c.login) : 'Noch kein Kennwort'}</strong><span class="muted">${c.hasPw ? 'Anmeldename · Kennwort festgelegt' : c.setupOpen ? 'Einrichtungs-Link verschickt, noch nicht genutzt' : 'Schick einen Einrichtungs-Link, damit die Person ein Kennwort festlegt.'}</span></div></div>
        <div class="fact">${icon('calendar', 20)}<div><strong>${c.lastUsed ? `Zuletzt angemeldet ${esc(relativeDay(c.lastUsed))}` : 'Noch nie angemeldet'}</strong><span class="muted">angelegt am ${esc(fmtDate(c.created))}${c.codeActive ? ` · ${state.codesOff ? 'alter Code abgeschaltet' : `alter Code ${esc(c.hint)} gilt noch`}` : ''}</span></div></div>`}
      </div>
      ${self ? `<div class="note">${icon('info', 18)}<span>Das bist du. Dich selbst kannst du weder sperren, herabstufen noch löschen.${c.hasPw ? '' : ' Dein Kennwort legst du unter Mehr → „Kennwort festlegen“ fest.'}</span></div>` : ''}
      <label class="field">Name<input id="csName" value="${esc(c.name)}" maxlength="60" autocomplete="off"></label>
      ${c.blocked || team ? '' : `<fieldset class="group-set"><legend>Rolle</legend><div class="group-box">${roleOptions(c.role, self ? ['read', 'write'].filter(r => ROLE_RANK[r] < ROLE_RANK[c.role]) : [])}</div></fieldset>`}
      ${team ? '' : bookSwitch(!!c.book)}
    </div>
    <div class="sheet-foot column">
      <button class="btn primary" type="button" id="csSave">Speichern</button>
      ${team || c.blocked || self ? '' : `<button class="btn small" type="button" id="csSetup">${icon('share', 18)}${c.hasPw ? 'Kennwort zurücksetzen (Link)' : c.setupOpen ? 'Neuen Einrichtungs-Link erzeugen' : 'Einrichtungs-Link erzeugen'}</button>`}
      ${team || c.blocked || self || !c.hasPw ? '' : `<button class="btn small" type="button" id="csOutAll">${icon('logout', 18)}Auf allen Geräten abmelden</button>`}
      ${team || self ? '' : c.blocked
        ? '<button class="btn small" type="button" id="csUnblock">Entsperren</button>'
        : '<button class="btn small" type="button" id="csBlock">Sperren</button>'}
      ${self ? '' : `<button class="btn danger" type="button" id="csDelete">${team ? 'Mannschafts-Code löschen' : 'Löschen'}</button>`}
    </div>`);
  bindClose();
  bindRoleOptions();

  $('#csSave').onclick = e => {
    const name = $('#csName').value.trim();
    const roleEl = sheetEl.querySelector('input[name="role"]:checked');
    const changes = { id: c.id };
    if (!name) { $('#csName').focus(); return toast('Bitte einen Namen eingeben.', true); }
    if (name !== c.name) changes.name = name;
    if (roleEl && roleEl.value !== c.role) changes.role = roleEl.value;
    const bookEl = $('#ncBook');
    if (bookEl && bookEl.checked !== !!c.book) changes.book = bookEl.checked;
    if (Object.keys(changes).length === 1) return closeSheet();
    mutate(e.currentTarget, 'updateCode', changes, afterCodeChange);
  };
  const setupBtn = $('#csSetup');
  if (setupBtn) setupBtn.onclick = e => mutate(e.currentTarget, 'createSetup', { id: c.id }, showSetupLink);
  const outAll = $('#csOutAll');
  if (outAll) outAll.onclick = () => confirmAct({
    title: `„${c.name}“ überall abmelden?`,
    text: 'Alle Geräte dieser Person müssen sich neu anmelden. Das Kennwort bleibt – z. B. wenn ein Handy verloren ging.',
    label: 'Überall abmelden', cls: 'primary',
    onYes: btn => mutate(btn, 'logoutEverywhere', { id: c.id }, afterCodeChange),
    back: () => openCodeSheet(c),
  });
  const block = $('#csBlock');
  if (block) block.onclick = () => confirmAct({
    title: `„${c.name}“ sperren?`,
    text: 'Die Person kommt danach nicht mehr rein – weder mit Kennwort noch mit Code. Entsperren geht jederzeit.',
    label: 'Sperren', cls: 'primary',
    onYes: btn => mutate(btn, 'updateCode', { id: c.id, blocked: true }, afterCodeChange),
    back: () => openCodeSheet(c),
  });
  const unblock = $('#csUnblock');
  if (unblock) unblock.onclick = e => mutate(e.currentTarget, 'updateCode', { id: c.id, blocked: false }, afterCodeChange);
  const del = $('#csDelete');
  if (del) del.onclick = () => confirmAct({
    title: team ? 'Mannschafts-Code löschen?' : `„${c.name}“ löschen?`,
    text: team
      ? 'Der gemeinsame Lese-Code funktioniert danach nicht mehr. Einen neuen kannst du jederzeit erzeugen.'
      : 'Die Person kommt danach nicht mehr rein und verschwindet aus der Liste. Das lässt sich nicht rückgängig machen.',
    label: 'Endgültig löschen', cls: 'primary',
    onYes: btn => mutate(btn, 'deleteCode', { id: c.id }, afterCodeChange),
    back: () => openCodeSheet(c),
  });
}

/** Vorschlag für den Anmeldenamen: „Lars Muster (Wehrführung)“ → „lars.muster“ (der Server prüft) */
function loginSuggestion(name) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
  const base = String(name || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[äöüß]/g, ch => map[ch])
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 2).join('.');
  return base.length >= 3 ? base.slice(0, 30) : '';
}

function dayDiff(iso) {
  const t = new Date(`${iso}T00:00:00`);
  const n = new Date();
  n.setHours(0, 0, 0, 0);
  return Math.round((t - n) / 864e5);
}
function fmtIsoDay(iso) {
  const [y, m, d] = String(iso).split('-');
  return `${d}.${m}.${y}`;
}

/** Erinnerung für alle, die noch mit persönlichem Code angemeldet sind (Stichtag gesetzt).
 *  „Später“ blendet sie für einen Tag aus; in der letzten Woche gibt es kein „Später“ mehr. */
function maybeNagPassword() {
  if (document.documentElement.classList.contains('splash-on')) { setTimeout(maybeNagPassword, 500); return false; }
  if (!state.pwDue || state.account || state.team || appEl.hidden || state.page || !sheetEl.hidden || state.busy) return false;
  const must = dayDiff(state.pwDue) <= 7;
  const later = Number(store.get(KEY_PW_LATER) || 0);
  if (!must && Date.now() - later < 20 * 3600e3) return false;
  openPasswordSheet({ due: state.pwDue, must });
  return true;
}

/** Mehr → Kennwort festlegen (mit Code angemeldet) bzw. ändern (mit Kennwort angemeldet).
 *  opts.due = Stichtag (Erinnerung), opts.must = ohne „Später“. */
function openPasswordSheet(opts = {}) {
  const first = !state.account;
  const due = opts.due;
  const left = due ? dayDiff(due) : 0;
  const knownLogin = first && state.login; // Anmeldename steht schon fest (Kennwort vergessen o. Ä.)
  openSheet(`<form class="sheet-form" id="pwForm" novalidate>
    <div class="sheet-scroll">
      ${grip}
      <div class="sheet-head"><div><h2 id="sheetTitle">${due ? 'Bitte Kennwort festlegen' : first ? 'Kennwort festlegen' : 'Kennwort ändern'}</h2>
        <p class="sub">${due
          ? `Ab <b>${esc(fmtIsoDay(due))}</b> gilt dein Zugangscode nicht mehr${left <= 1 ? (left === 1 ? ' – also ab morgen' : '') : ` (noch ${left} Tage)`}. Danach meldest du dich mit Anmeldename und Kennwort an – auf jedem Gerät.`
          : first ? 'Danach meldest du dich mit Anmeldename und Kennwort an – auf jedem Gerät, ganz ohne Code.' : `Anmeldename: ${esc(state.login)}`}</p></div>${opts.must ? '' : closeBtn()}</div>
      ${first
        ? `<label class="field">Anmeldename<input id="pwLogin" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="30" value="${esc(knownLogin || loginSuggestion(state.user))}" ${knownLogin ? 'readonly' : ''}>
            <span class="small-note" style="font-weight:400">${knownLogin ? 'Dein Anmeldename steht schon fest.' : 'Kleinbuchstaben, Ziffern, Punkt oder Strich.'}</span></label>`
        : `<input type="text" name="username" autocomplete="username" value="${esc(state.login)}" hidden>
           <label class="field">Bisheriges Kennwort<input id="pwOld" type="password" autocomplete="current-password"></label>`}
      <label class="field">Neues Kennwort<input id="pwNew" type="password" autocomplete="new-password" minlength="8"></label>
      <label class="field">Neues Kennwort wiederholen<input id="pwNew2" type="password" autocomplete="new-password" minlength="8">
        <span class="small-note" style="font-weight:400">Mindestens 8 Zeichen. Am besten lässt du es von deinem Handy speichern.</span></label>
    </div>
    <div class="sheet-foot">
      ${opts.must ? '' : `<button class="btn small" type="button" id="pwCancel" style="flex:1">${due ? 'Später' : 'Abbrechen'}</button>`}
      <button class="btn primary" type="submit" id="pwOk" style="flex:2">Speichern</button>
    </div>
  </form>`);
  sheetLocked = !!opts.must;
  bindClose();
  const cancel = $('#pwCancel');
  if (cancel) cancel.onclick = () => {
    if (due) store.set(KEY_PW_LATER, String(Date.now()));
    closeSheet();
  };
  $('#pwForm').onsubmit = e => {
    e.preventDefault();
    const pw = $('#pwNew').value;
    const data = { password: pw };
    if (first) {
      data.login = $('#pwLogin').value.trim().toLowerCase();
      if (data.login.length < 3) { $('#pwLogin').focus(); return toast('Bitte einen Anmeldenamen eingeben.', true); }
    } else {
      data.old = $('#pwOld').value;
      if (!data.old) { $('#pwOld').focus(); return toast('Bitte das bisherige Kennwort eingeben.', true); }
    }
    if (pw.length < 8) { $('#pwNew').focus(); return toast('Das Kennwort braucht mindestens 8 Zeichen.', true); }
    if (pw !== $('#pwNew2').value) { $('#pwNew2').focus(); return toast('Die beiden Kennwörter sind nicht gleich.', true); }
    mutate($('#pwOk'), 'changePassword', data, d => {
      sheetLocked = false;
      state.account = true;
      state.pwDue = '';
      if (d.loginName) state.login = d.loginName;
      closeSheet();
      render();
      toast(first ? `Gespeichert. Dein Anmeldename: ${state.login}` : 'Kennwort geändert.');
    });
  };
}

function afterCodeChange(d) {
  closeSheet();
  renderPage();
  toast(d.message || 'Gespeichert.');
}

/* ---------- Meldungen ---------- */

let toastTimer, toastLeft = 0, toastStart = 0;
/** Meldung läuft nicht ab, während die App im Hintergrund ist – sonst verpasst man „Rückgängig“. */
function armToast(ms) {
  clearTimeout(toastTimer);
  toastLeft = ms; toastStart = Date.now();
  toastTimer = setTimeout(hideToast, ms);
}
document.addEventListener('visibilitychange', () => {
  if (!$('#toast').classList.contains('show')) return;
  if (document.hidden) { clearTimeout(toastTimer); toastLeft = Math.max(1500, toastLeft - (Date.now() - toastStart)); }
  else armToast(toastLeft);
});
/** Meldung unten. action = { label, onClick } zeigt einen Knopf (z. B. „Rückgängig“). */
function toast(msg, isErr, action) {
  const t = $('#toast');
  clearTimeout(toastTimer);
  // immer mit Symbol: Haken bei Erfolg, Hinweis bei Fehler
  t.innerHTML = `${icon(isErr ? 'info' : 'check', 20, 1.75)}<span class="t-msg"></span>${action ? '<button class="t-btn" type="button"></button>' : ''}`;
  t.querySelector('.t-msg').textContent = msg;
  if (action) {
    const b = t.querySelector('.t-btn');
    b.textContent = action.label;
    b.onclick = () => { hideToast(); action.onClick(); };
  }
  t.className = 'toast show' + (action ? ' has-action' : '') + (isErr ? ' err' : '');
  t.setAttribute('role', isErr ? 'alert' : 'status');
  armToast(action ? 6000 : isErr ? 6000 : 3000);
}

function hideToast() {
  const t = $('#toast');
  t.className = 'toast';
  setTimeout(() => { if (!t.classList.contains('show')) t.innerHTML = ''; }, 250);
}

/* ---------- Anmeldung (V2, Kapitel 8.10) ---------- */

let loginMode = 'pw';
function setLoginMode(mode) {
  loginMode = mode;
  $('#pwFields').hidden = mode !== 'pw';
  $('#codeFields').hidden = mode !== 'code';
  $('#loginSwitch').textContent = mode === 'pw' ? 'Mit Zugangscode anmelden' : 'Mit Anmeldename und Kennwort anmelden';
  $('#loginErr').textContent = '';
}
$('#loginSwitch').addEventListener('click', () => {
  setLoginMode(loginMode === 'pw' ? 'code' : 'pw');
  (loginMode === 'pw' ? $('#loginName') : $('#codeInput')).focus();
});

function showLogin(message) {
  appEl.hidden = true;
  $('#login').hidden = false;
  $('#loginForm').hidden = false;
  $('#setupForm').hidden = true;
  setLoginMode(loginMode);
  $('#loginErr').textContent = message || '';
  $('#codeInput').value = '';
  $('#loginPw').value = '';
  document.documentElement.style.background = '#b71c1c';
  setTimeout(() => (loginMode === 'pw' ? ($('#loginName').value ? $('#loginPw') : $('#loginName')) : $('#codeInput')).focus(), 50);
}

function showApp() {
  $('#login').hidden = true;
  appEl.hidden = false;
  document.documentElement.style.background = '';
  applyTheme(); // Statusleiste wieder in der Theme-Farbe (Anmeldung/Start-Animation waren rot)
}

function logout(message) {
  pushForget(); // vor dem Löschen des Codes: Gerät bei der Schnittstelle abmelden
  store.del(KEY_CODE);
  store.del(KEY_INSTALL_SEEN); // nächste Anmeldung (evtl. andere Person) bekommt die Installations-Anleitung wieder
  store.del(KEY_DATA);
  store.del(KEY_SEEN);
  state.seen = null;
  state.seenBase = {};
  Object.assign(state, { events: [], role: '', user: '', loadedAt: null, loadError: null });
  showLogin(message);
}

/** Nach erfolgreicher Anmeldung: Daten holen und App zeigen. run() meldet an (speichert die Anmeldung). */
async function signIn(btn, run, errEl) {
  const label = btn.textContent;
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span>Prüfe…';
  errEl.textContent = '';
  try {
    await run();
    store.del(KEY_INSTALL_SEEN); // neue Anmeldung → Installations-Anleitung (wenn nicht schon installiert)
    applyData(await api('getData'));
    showApp();
    render();
    $('#btnMore').focus();
    if (!maybeNagPassword()) maybeOnboard(); // Kennwort-Erinnerung, sonst Installations-Assistent bzw. Mitteilungen
    return true;
  } catch (err) {
    store.del(KEY_CODE);
    errEl.textContent = err.message;
    return false;
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
}

$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const typed = loginMode === 'pw' ? $('#loginName').value : $('#codeInput').value;
  // Einrichtungs-Link eingefügt (z. B. in der Home-Bildschirm-App auf dem iPhone)
  const setupLink = /setup=([A-Za-z0-9-]+)/i.exec(typed);
  if (setupLink) return startSetup(setupLink[1]);
  // auch den ganzen Anmelde-Link einfügen können
  const fromLink = /code=([A-Za-z0-9-]+)/i.exec(typed);

  if (loginMode === 'pw' && !fromLink) {
    const login = $('#loginName').value.trim().toLowerCase();
    const password = $('#loginPw').value;
    if (!login || !password) { $('#loginErr').textContent = 'Bitte Anmeldename und Kennwort eingeben.'; return; }
    store.del(KEY_CODE);
    const ok = await signIn($('#loginBtn'), () => api('login', { login, password }), $('#loginErr'));
    if (!ok) { $('#loginPw').value = ''; $('#loginPw').focus(); }
    return;
  }

  const code = (fromLink ? fromLink[1] : typed).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 10) { $('#loginErr').textContent = 'Bitte den vollständigen Code eingeben.'; return; }
  store.set(KEY_CODE, code);
  await signIn($('#loginBtn'), async () => {}, $('#loginErr'));
});

/* ---------- Zugang einrichten (Einrichtungs-Link #setup=…) ---------- */

let setupCode = '';
async function startSetup(code) {
  setupCode = String(code).toUpperCase().replace(/[^A-Z0-9]/g, '');
  appEl.hidden = true;
  $('#login').hidden = false;
  $('#loginForm').hidden = true;
  const form = $('#setupForm');
  form.hidden = false;
  document.documentElement.style.background = '#b71c1c';
  const fields = form.querySelector('.login-fields');
  fields.hidden = true;
  $('#setupBtn').hidden = true;
  $('#setupErr').textContent = '';
  $('#setupCancel').textContent = 'Abbrechen';
  $('#setupIntro').innerHTML = '<span class="spin"></span> Prüfe den Link…';
  try {
    const d = await api('setupInfo', { setup: setupCode });
    $('#setupIntro').innerHTML = `Zugang einrichten für <b>${esc(d.name)}</b>. Wähle einen Anmeldenamen und ein Kennwort – damit kommst du künftig auf jedem Gerät rein.`;
    $('#setupLogin').value = d.login || '';
    $('#setupPw').value = '';
    $('#setupPw2').value = '';
    fields.hidden = false;
    $('#setupBtn').hidden = false;
    setTimeout(() => $('#setupPw').focus(), 50);
  } catch (err) {
    $('#setupIntro').textContent = err.offline ? err.message : err.message || 'Der Link gilt nicht.';
    $('#setupCancel').textContent = 'Zur Anmeldung';
  }
}

$('#setupForm').addEventListener('submit', async e => {
  e.preventDefault();
  const login = $('#setupLogin').value.trim().toLowerCase();
  const password = $('#setupPw').value;
  const err = $('#setupErr');
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(login)) { err.textContent = 'Anmeldename: 3–30 Zeichen, Kleinbuchstaben, Ziffern, Punkt oder Strich.'; $('#setupLogin').focus(); return; }
  if (password.length < 8) { err.textContent = 'Das Kennwort braucht mindestens 8 Zeichen.'; $('#setupPw').focus(); return; }
  if (password !== $('#setupPw2').value) { err.textContent = 'Die beiden Kennwörter sind nicht gleich.'; $('#setupPw2').focus(); return; }
  const before = store.get(KEY_CODE);
  const ok = await signIn($('#setupBtn'), () => api('setupAccount', { setup: setupCode, login, password }), err);
  if (ok) { setupCode = ''; toast(`Eingerichtet. Dein Anmeldename: ${login}`); }
  else if (before && !store.get(KEY_CODE)) store.set(KEY_CODE, before); // bisherige Anmeldung behalten
});
$('#setupCancel').addEventListener('click', () => {
  setupCode = '';
  if (store.get(KEY_CODE)) return location.reload();
  showLogin('');
});

/* ---------- Start ---------- */

listEl.addEventListener('click', e => {
  if (swipe.moved || cardSwipe.moved || ptr.moved) return; // war eine Geste, kein Antippen
  const fzc = e.target.closest('[data-fz]');
  if (fzc) return openFzDetail(fzc.dataset.fz);
  const md = e.target.closest('[data-mday]');
  if (md) return selectMonthDay(md.dataset.mday);
  const ms = e.target.closest('[data-mshift]');
  if (ms) return shiftMonth(+ms.dataset.mshift);
  const card = e.target.closest('.card, .wcard');
  if (card) openDetail(state.events[+card.dataset.i]);
});
$('#q').addEventListener('input', e => { state.q = e.target.value; $('#searchBox').classList.toggle('has-q', !!state.q); render(); });
// Großer Titel schrumpft beim Scrollen (iOS); Suche blendet sich dann aus, solange sie leer ist
// Schmale feste Leiste: ändert sich beim Scrollen nicht (nur eine feine Linie erscheint). Der Inhalt beginnt
// unter der Leiste; ihre Höhe wird gemessen, wenn sie sich selbst ändert (Wochenansicht, Schriftgröße).
// Die Abschnitts-Überschriften kleben per CSS (sticky) unter der Leiste.
const topEl = $('#top');
function measureTop() {
  if (appEl.hidden) return;
  document.documentElement.style.setProperty('--top-h', `${Math.ceil(topEl.getBoundingClientRect().height)}px`);
}
let topScrolled = false;
function updateTop() {
  const s = window.scrollY > 2;
  if (s !== topScrolled) { topScrolled = s; topEl.classList.toggle('scrolled', s); }
}
window.addEventListener('scroll', updateTop, { passive: true });
window.addEventListener('resize', measureTop);
new ResizeObserver(measureTop).observe(topEl);
$('#btnNew').onclick = () => (state.view === 'fz' ? openFzForm(null) : openForm(null));
$('#btnReload').onclick = () => (state.view === 'fz' ? loadFz(true) : load(true));
document.querySelectorAll('#tabbar [data-tab]').forEach(b => (b.onclick = () => {
  const tab = b.dataset.tab;
  if (tab === 'dp') return setView(secOf(state.view) === 'dp' ? state.view : (store.get(KEY_DPVIEW) || 'list'));
  setView(tab);
}));
document.querySelectorAll('#viewSeg [data-view]').forEach(b => (b.onclick = () => setView(b.dataset.view)));
$('#unitNote').onclick = () => openUnitsSheet();
$('#weekPrev').onclick = () => shiftWeek(-1);
$('#weekNext').onclick = () => shiftWeek(1);
$('#dayStrip').addEventListener('click', e => {
  const b = e.target.closest('[data-day]');
  if (!b || swipe.moved) return;
  state.selDay = b.dataset.day;
  $('#dayStrip').querySelectorAll('[data-day]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
  scrollToDay(state.selDay);
});

// Wischen in der Wochenansicht (Tagesstreifen und Tagesliste):
// nach links = nächste Woche, nach rechts = vorige Woche.
// Touch-Ereignisse statt Pointer-Events, weil mobile Browser (v. a. iOS)
// Pointer-Gesten beim Verdacht auf Scrollen abbrechen.
const swipe = { x: 0, y: 0, dx: 0, active: false, horizontal: null, moved: false };
const SWIPE_MIN = 60;      // Mindestweg in px für einen Wochenwechsel
const SWIPE_LOCK = 12;     // ab hier wird entschieden: waagerecht oder senkrecht

function swipeTargets() {
  return [$('#dayStrip'), listEl];
}

function setSwipeOffset(dx, animate) {
  swipeTargets().forEach(el => {
    el.style.transition = animate ? 'transform .2s ease-out, opacity .2s ease-out' : 'none';
    el.style.transform = dx ? `translateX(${dx}px)` : '';
    el.style.opacity = dx ? String(Math.max(0.4, 1 - Math.abs(dx) / 400)) : '';
  });
}

function swipeStart(x, y) {
  if ((state.view !== 'week' && state.view !== 'month') || !sheetEl.hidden) return;
  Object.assign(swipe, { x, y, dx: 0, active: true, horizontal: null, moved: false });
}

/** Gibt true zurück, wenn die Bewegung als waagerechtes Wischen erkannt ist (dann kein Scrollen). */
function swipeMove(x, y) {
  if (!swipe.active) return false;
  const dx = x - swipe.x;
  const dy = y - swipe.y;
  if (swipe.horizontal === null && (Math.abs(dx) > SWIPE_LOCK || Math.abs(dy) > SWIPE_LOCK)) {
    swipe.horizontal = Math.abs(dx) > Math.abs(dy) * 1.2;
    if (!swipe.horizontal) swipe.active = false; // senkrecht → normal scrollen lassen
  }
  if (swipe.horizontal) {
    swipe.dx = dx;
    if (!reducedMotion()) setSwipeOffset(dx * 0.5, false);
    return true;
  }
  return false;
}

function swipeEnd() {
  if (!swipe.active) return;
  swipe.active = false;
  if (!swipe.horizontal) return;
  swipe.moved = true;
  setTimeout(() => { swipe.moved = false; }, 350); // Klick nach dem Wischen ignorieren
  if (Math.abs(swipe.dx) >= SWIPE_MIN) {
    const dir = swipe.dx < 0 ? 1 : -1;
    setSwipeOffset(0, false);
    if (state.view === 'month') shiftMonth(dir); else shiftWeek(dir);
    if (!reducedMotion()) {
      setSwipeOffset(-dir * 40, false);           // neue Woche kommt von der Seite
      requestAnimationFrame(() => requestAnimationFrame(() => setSwipeOffset(0, true)));
    }
  } else {
    setSwipeOffset(0, true);                      // zurückfedern
  }
}

function reducedMotion() {
  return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

swipeTargets().forEach(el => {
  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { swipe.active = false; return; }
    swipeStart(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (swipeMove(e.touches[0].clientX, e.touches[0].clientY) && e.cancelable) e.preventDefault();
  }, { passive: false });
  el.addEventListener('touchend', swipeEnd);
  el.addEventListener('touchcancel', () => { swipe.active = false; setSwipeOffset(0, true); });

  // Maus (PC): gleiche Geste mit gedrückter Maustaste
  el.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') swipeStart(e.clientX, e.clientY); });
});
window.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') swipeMove(e.clientX, e.clientY); });
window.addEventListener('pointerup', e => { if (e.pointerType === 'mouse') swipeEnd(); });
// "Heute": springt zu heute bzw. zum nächsten kommenden Termin
$('#btnToday').onclick = () => {
  if (state.view === 'fz') {
    state.q = '';
    $('#q').value = '';
    renderFz();
    const target = $('#fzToday') || listEl.querySelector('.group');
    if (target) target.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
    else window.scrollTo(0, 0);
    return;
  }
  if (state.view === 'month') {
    state.monthStart = monthOf(todayIso());
    state.selDay = todayIso();
    return renderMonth();
  }
  if (state.view === 'week') {
    state.weekStart = weekStart(todayIso());
    state.selDay = todayIso();
    renderWeek();
    return scrollToDay(state.selDay);
  }
  state.q = '';
  $('#q').value = '';
  if (state.view === 'table') {
    render();
    const t = todayIso();
    const row = tableRows().find(ev => (ev.endDate || ev.date) >= t);
    if (row) {
      tbl.focus = { id: row.eventId, col: 'date' };
      renderTable();
      const td = tableCell(row.eventId, 'date');
      if (td) { td.focus({ preventScroll: true }); td.scrollIntoView({ block: 'center' }); }
    }
    return;
  }
  render();
  const target = $('#todayAnchor') || listEl.querySelector('[data-upcoming]');
  if (target) {
    const smooth = !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  } else {
    window.scrollTo(0, 0);
  }
};

document.addEventListener('visibilitychange', () => {
  // App geht in den Hintergrund: Gesehenes merken; beim Zurückkommen gilt der neue Stand
  if (document.visibilityState === 'hidden' && state.curSec) {
    seenCommit(state.curSec);
    state.seenBase = {};
    state.newOnly = {};
    try {
      const rest = unseenCount('dp') + unseenCount('fz');
      if (navigator.setAppBadge) { if (rest) navigator.setAppBadge(rest); else navigator.clearAppBadge(); }
    } catch (e) { /* nicht unterstützt */ }
    return;
  }
  if (document.visibilityState === 'visible' && store.get(KEY_CODE) && !state.busy &&
      state.loadedAt && Date.now() - state.loadedAt > 60000) {
    if (state.view === 'fz') loadFz(); else load();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
    cleanupBeta();
  });
}

/**
 * Aufräumen nach der Freigabe: Geräte, die die Testversion unter beta/ installiert
 * hatten, behalten sonst deren Service Worker und Cache. Beides wird hier entfernt.
 */
function cleanupBeta() {
  try {
    navigator.serviceWorker.getRegistrations().then(regs => regs
      .filter(r => /\/beta\/$/.test(r.scope))
      .forEach(r => r.unregister())).catch(() => {});
    if (window.caches) {
      caches.keys().then(keys => keys
        .filter(k => k.startsWith('dienstplan-beta-'))
        .forEach(k => caches.delete(k))).catch(() => {});
    }
    store.del('dienstplan.beta.data');
  } catch (e) { /* egal */ }
}

/** Große Systemschrift erkennen (iOS übernimmt sie über font: -apple-system-body), damit das Layout umbrechen kann. */
function detectBigText() {
  const px = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  document.documentElement.classList.toggle('big-text', px > 19);
}

(function start() {
  detectBigText();
  window.addEventListener('resize', detectBigText);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') detectBigText(); });
  applyTheme();
  const savedView = store.get(KEY_VIEW);
  state.view = savedView === 'week' || savedView === 'month' || savedView === 'table' || savedView === 'fz' ? savedView : 'list';
  state.fzMode = store.get(KEY_FZ_MODE) === 'plan' ? 'plan' : 'list';
  hydrateIcons(document);
  tableInit();

  if (!API_URL || API_URL.startsWith('HIER')) {
    showLogin('Die App ist noch nicht eingerichtet: In config.js fehlt der Link zur Schnittstelle.');
    $('#loginForm').querySelectorAll('input, button').forEach(el => (el.hidden = true));
    return;
  }

  // Einrichtungs-Link: …/#setup=XXXX → Anmeldename und Kennwort festlegen
  const ms = /[#&]setup=([A-Za-z0-9-]+)/.exec(location.hash);
  if (ms) {
    history.replaceState(null, '', location.pathname + location.search);
    return startSetup(ms[1]);
  }

  // Anmelde-Link: …/dienstplan/#code=XXXX → Code übernehmen und aus der Adresse entfernen
  const m = /[#&]code=([A-Za-z0-9-]+)/.exec(location.hash);
  if (m) {
    const linkCode = m[1].toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (store.get(KEY_CODE) !== linkCode) store.del(KEY_INSTALL_SEEN); // neue Anmeldung per Link → Anleitung zeigen
    store.set(KEY_CODE, linkCode);
    history.replaceState(null, '', location.pathname + location.search);
  }

  if (!store.get(KEY_CODE)) return showLogin('');

  try {
    const cached = JSON.parse(store.get(KEY_DATA) || 'null');
    if (cached && cached.events) Object.assign(state, cached);
    state.myUnits = myUnits();
    const fzCached = JSON.parse(store.get(KEY_FZ) || 'null');
    if (fzCached && fzCached.bookings) state.fz = fzCached;
  } catch (e) { /* egal */ }

  showApp();
  render();
  load();
  if (state.view === 'fz') loadFz();
})();
