/**
 * Einheiten – für wen ein Termin ist (Kapitel 9.14 der Spezifikation).
 *
 * Der Admin pflegt Obergruppen (z. B. „Einheiten“, „Führung“, „Lehrgänge“) mit Einträgen
 * („1. Gruppe“, „Zug 1“, „Ortskommando“ …). Jeder Eintrag hat Suchbegriffe, an denen er im
 * Titel erkannt wird, auf Wunsch auch an der Kategorie des Termins. Gespeichert in der Script-Eigenschaft EINHEITEN_V1, nachts ins Sheet
 * „Einheiten“ gesichert. Im Code steht keine Vorgabe: Die App schlägt dem Admin vor, was sie
 * im Kalender findet (Gruppen, Züge, wiederkehrende Titelanfänge, Kategorien), er übernimmt es.
 *
 * Ausdrücklich gesetzt im Formular: Zusatzfeld `units` (Eintrags-IDs 'g1,z1' oder 'alle').
 * Sonst aus dem Titel erkannt. Ohne Einheit gilt ein Termin für alle.
 *
 * Gleiche Erkennung wie in app.js (unitsNorm, unitsKey, unitsHit) – bei Änderungen beide anpassen.
 */
const PROP_UNITS = 'EINHEITEN_V1';
const UNITS_SHEET = 'Einheiten';
const UNITS_LIMITS = { groups: 12, items: 60, keys: 20, name: 40, key: 40 };

/** Ignorierte Vorschläge aus dem Kalender (Schlüssel aus app.js, unitSuggestions). */
const PROP_UNITS_IGNORED = 'EINHEITEN_V1_IGNORIERT';

/* --- Erkennung (gleich in app.js) --- */

/** Text für den Vergleich: klein, Ziffern von Buchstaben getrennt, Satzzeichen → Leerzeichen.
 *  „1. & 2. Gruppe“ wird zu „1. gruppe 2. gruppe“, „TM2-Gruppe“ zu „tm 2 gruppe“. */
function unitsNorm_(s) {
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
function unitsKey_(raw) {
  const s = String(raw || '').trim();
  return { k: unitsNorm_(s.replace(/\*/g, ' ')), pre: /\*\s*$/.test(s) };
}

const UNITS_WORD_ = /[a-zäöüß0-9]/;

/** Kommt der Suchbegriff als ganzes Wort (bzw. Wortanfang) im normalisierten Text vor?
 *  atStart: nur ganz am Anfang. */
function unitsHit_(text, key, atStart) {
  if (!key.k) return false;
  let i = text.indexOf(key.k);
  while (i !== -1) {
    if (atStart && i > 0) return false;
    const before = i === 0 ? '' : text.charAt(i - 1);
    const after = text.charAt(i + key.k.length);
    if (!UNITS_WORD_.test(before) && (key.pre || !UNITS_WORD_.test(after))) return true;
    i = text.indexOf(key.k, i + 1);
  }
  return false;
}

/** Konfiguration aus der Script-Eigenschaft (fehlt = noch nichts eingerichtet), je Ausführung einmal gelesen. */
function unitsConfig_() {
  if (unitsConfig_.cache) return unitsConfig_.cache;
  let list = null;
  const raw = PropertiesService.getScriptProperties().getProperty(PROP_UNITS);
  if (raw) { try { list = JSON.parse(raw); } catch (e) { list = null; } }
  unitsConfig_.cache = Array.isArray(list) ? list : [];
  return unitsConfig_.cache;
}

/** Alle Einträge in Reihenfolge, mit vorbereiteten Suchbegriffen. */
function unitsItems_() {
  const cfg = unitsConfig_();
  if (unitsItems_.cfg === cfg) return unitsItems_.list;
  const list = [];
  cfg.forEach(g => (g.items || []).forEach(it =>
    list.push({ id: it.id, name: it.name, start: !!it.start, keys: (it.keys || []).map(unitsKey_),
      cats: (it.cats || []).map(c => String(c).trim().toLowerCase()) })));
  unitsItems_.cfg = cfg;
  unitsItems_.list = list;
  return list;
}

function unitIds_() { return unitsItems_().map(it => it.id); }

/** Einheiten aus Titel und Kategorie. → ['g1', 'z1', …] */
function unitsFromTitle_(title, category) {
  // „alle: …“ steht ausdrücklich für alle – auch wenn danach z. B. „Atemschutz“ kommt
  if (/^\s*alle\s*:/i.test(String(title || ''))) return [];
  const t = unitsNorm_(title);
  const cat = String(category || '').trim().toLowerCase();
  return unitsItems_().filter(it => (cat && it.cats.includes(cat)) || it.keys.some(k => unitsHit_(t, k, it.start))).map(it => it.id);
}

/** Wert fürs Zusatzfeld prüfen: '' (automatisch), 'alle' oder bekannte IDs. */
function cleanUnits_(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().toLowerCase();
  if (!s) return '';
  if (s === 'alle') return 'alle';
  const ids = s.split(/[\s,]+/);
  const known = unitIds_().filter(id => ids.includes(id));
  return known.length ? known.join(',') : '';
}

/** Einheiten eines Termins: ausdrücklich gesetzt, sonst aus Titel und Kategorie. [] = für alle.
 *  Gelöschte Einträge zählen nicht mehr (bleibt keiner übrig, gilt der Termin für alle). */
function unitsOf_(subject, explicit, category) {
  if (explicit === 'alle') return [];
  if (explicit) {
    const known = unitIds_();
    return String(explicit).split(',').filter(id => known.includes(id));
  }
  return unitsFromTitle_(subject, category);
}

/** Sieht jemand mit den gewählten Einträgen (mine; leer = alle) diesen Termin? */
function unitsVisible_(evUnits, mine) {
  if (!mine || !mine.length || !evUnits || !evUnits.length) return true;
  return evUnits.some(id => mine.includes(id));
}

/* --- Speichern (nur Admin) --- */

/** Liste aus der App prüfen und aufräumen. Neue Einträge/Obergruppen bekommen eine feste ID. */
function unitsClean_(input) {
  if (!Array.isArray(input)) throw new Error('Ungültige Einheiten.');
  if (input.length > UNITS_LIMITS.groups) throw new Error(`Höchstens ${UNITS_LIMITS.groups} Obergruppen.`);
  const text = (v, what) => {
    const s = String(v || '').replace(/\s+/g, ' ').trim();
    if (!s) throw new Error(`Bitte einen Namen für ${what} eingeben.`);
    if (s.length > UNITS_LIMITS.name) throw new Error(`„${s.slice(0, 20)}…“ ist zu lang (höchstens ${UNITS_LIMITS.name} Zeichen).`);
    return s;
  };
  const groupNames = {};
  let count = 0;
  const list = input.map(g => {
    const name = text(g && g.name, 'die Obergruppe');
    if (groupNames[name.toLowerCase()]) throw new Error(`Die Obergruppe „${name}“ gibt es zweimal.`);
    groupNames[name.toLowerCase()] = true;
    const itemNames = {};
    const items = (Array.isArray(g.items) ? g.items : []).map(it => {
      const iname = text(it && it.name, 'den Eintrag');
      if (itemNames[iname.toLowerCase()]) throw new Error(`„${iname}“ steht zweimal in „${name}“.`);
      itemNames[iname.toLowerCase()] = true;
      const keys = [];
      (Array.isArray(it.keys) ? it.keys : []).forEach(k => {
        const s = String(k || '').replace(/\s+/g, ' ').trim().slice(0, UNITS_LIMITS.key);
        if (s && unitsKey_(s).k && !keys.some(x => x.toLowerCase() === s.toLowerCase())) keys.push(s);
      });
      if (keys.length > UNITS_LIMITS.keys) throw new Error(`Höchstens ${UNITS_LIMITS.keys} Suchbegriffe je Eintrag („${iname}“).`);
      const cats = [];
      (Array.isArray(it.cats) ? it.cats : []).forEach(c => {
        const n = String(c || '').trim().slice(0, MAX_CATEGORY_NAME);
        if (n && !cats.some(x => x.toLowerCase() === n.toLowerCase())) cats.push(n);
      });
      const out = { id: it.id, name: iname, keys };
      if (it.start) out.start = true;
      if (cats.length) out.cats = cats;
      return out;
    });
    count += items.length;
    return { id: g.id, name, items };
  });
  if (count > UNITS_LIMITS.items) throw new Error(`Höchstens ${UNITS_LIMITS.items} Einträge insgesamt.`);
  // IDs: bekannte behalten, neue/doppelte bekommen eine zufällige
  const used = { alle: true };
  const takeId = raw => {
    let id = String(raw || '').trim().toLowerCase();
    if (!/^[a-z0-9]{1,12}$/.test(id) || used[id]) {
      do { id = 'u' + Math.random().toString(36).slice(2, 8); } while (used[id]);
    }
    used[id] = true;
    return id;
  };
  list.forEach(g => { g.id = takeId(g.id); g.items.forEach(it => { it.id = takeId(it.id); }); });
  return list;
}

/** Ignorierte Vorschläge. */
function unitsIgnored_() {
  const raw = PropertiesService.getScriptProperties().getProperty(PROP_UNITS_IGNORED);
  try { const a = raw ? JSON.parse(raw) : []; return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

function v3SaveUnits_(data, userName) {
  return withWebLock_(() => {
    const list = unitsClean_(data && data.groups);
    const props = PropertiesService.getScriptProperties();
    if (Array.isArray(data.ignored)) {
      const ign = [];
      data.ignored.forEach(k => { const s = String(k || '').trim().slice(0, 80); if (s && !ign.includes(s)) ign.push(s); });
      props.setProperty(PROP_UNITS_IGNORED, JSON.stringify(ign.slice(-300)));
    }
    props.setProperty(PROP_UNITS, JSON.stringify(list));
    unitsConfig_.cache = null;
    v3CacheClear_();
    return Object.assign({ message: 'Einheiten gespeichert.' }, v3GetAppData_(userName));
  });
}

/** Backup: eine Zeile je Eintrag ins Sheet „Einheiten“. */
function unitsBackup_(ss) {
  let sh = ss.getSheetByName(UNITS_SHEET);
  if (!sh) sh = ss.insertSheet(UNITS_SHEET);
  const rows = [['Obergruppe', 'Eintrag', 'ID', 'Nur Titelanfang', 'Suchbegriffe', 'Kategorien']];
  unitsConfig_().forEach(g => (g.items || []).forEach(it =>
    rows.push([g.name, it.name, it.id, it.start ? 'ja' : '', (it.keys || []).join(' | '), (it.cats || []).join(' | ')])));
  sh.clear();
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}

/** Kategorie umbenannt (Kalender.gs): Einträge, die an ihr hängen, ziehen mit. */
function unitsRenameCategory_(oldName, newName) {
  const lo = String(oldName || '').toLowerCase();
  const cfg = JSON.parse(JSON.stringify(unitsConfig_()));
  let hit = false;
  cfg.forEach(g => (g.items || []).forEach(it => {
    if (!it.cats) return;
    it.cats = it.cats.map(c => { if (String(c).toLowerCase() === lo) { hit = true; return newName; } return c; });
  }));
  if (!hit) return;
  PropertiesService.getScriptProperties().setProperty(PROP_UNITS, JSON.stringify(cfg));
  unitsConfig_.cache = null;
}
