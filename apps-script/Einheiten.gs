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
    list.push({ id: it.id, name: it.name, group: g, start: !!it.start, keys: (it.keys || []).map(unitsKey_) })));
  unitsItems_.cfg = cfg;
  unitsItems_.list = list;
  return list;
}

function unitIds_() { return unitsItems_().map(it => it.id); }

/** Einheiten aus dem Titel. → ['g1', 'z1', …] */
function unitsFromTitle_(title) {
  // „alle: …“ steht ausdrücklich für alle – auch wenn danach z. B. „Atemschutz“ kommt
  if (/^\s*alle\s*:/i.test(String(title || ''))) return [];
  const t = unitsNorm_(title);
  return unitsItems_().filter(it => it.keys.some(k => unitsHit_(t, k, it.start))).map(it => it.id);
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

/** Einheiten eines Termins: ausdrücklich gesetzt, sonst aus dem Titel. [] = für alle.
 *  Gelöschte Einträge zählen nicht mehr (bleibt keiner übrig, gilt der Termin für alle). */
function unitsOf_(subject, explicit) {
  if (explicit === 'alle') return [];
  if (explicit) {
    const known = unitIds_();
    return String(explicit).split(',').filter(id => known.includes(id));
  }
  return unitsFromTitle_(subject);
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
      const out = { id: it.id, name: iname, keys };
      if (it.start) out.start = true;
      return out;
    });
    count += items.length;
    const out = { id: g.id, name, items };
    const color = String(g.colorId || '').trim();
    if (color) {
      if (RESERVED_COLORS.includes(color)) throw new Error('Mandarine und Graphit sind für „Verschoben“ und „Abgesagt“ reserviert.');
      if (!CONFIG.CATEGORY_COLORS[color]) throw new Error(`Unbekannte Farbe bei „${name}“.`);
      out.colorId = Number(color);
    }
    return out;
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
    const before = unitsConfig_();
    if (unitsAsCategories_()) {
      // Obergruppen sind Kategorien: jede braucht eine Farbe, benutzte dürfen nicht verschwinden
      const noColor = list.find(g => !g.colorId);
      if (noColor) throw new Error(`Bitte für „${noColor.name}“ eine Farbe wählen.`);
      const usage = v3CategoryUsage_();
      const gone = before.find(old => !list.some(g => g.id === old.id) && (usage[old.name.toLowerCase()] || 0) > 0);
      if (gone) throw new Error(`„${gone.name}“ ist noch bei Terminen eingetragen und kann nicht gelöscht werden.`);
    }
    const changed = JSON.stringify(before) !== JSON.stringify(list);
    if (changed && unitsAsCategories_()) {
      // umbenannte Obergruppen = umbenannte Kategorien: wie beim Umbenennen einer Kategorie nachziehen
      const renames = v3Renames_();
      before.forEach(old => {
        const now = list.find(g => g.id === old.id);
        if (!now || now.name === old.name) return;
        Object.keys(renames).forEach(k => { if (renames[k].toLowerCase() === old.name.toLowerCase()) renames[k] = now.name; });
        renames[old.name.toLowerCase()] = now.name;
      });
      props.setProperty(V3.PROP_RENAMES, JSON.stringify(renames));
    }
    props.setProperty(PROP_UNITS, JSON.stringify(list));
    unitsConfig_.cache = null;
    v3CacheClear_();
    let message = 'Einheiten gespeichert.';
    if (changed && unitsAsCategories_()) {
      scheduleCalendarRefresh_();
      message = 'Gespeichert. Farben und Kategorien im Kalender werden in den nächsten Minuten nachgezogen.';
    }
    return Object.assign({ message }, v3GetAppData_(userName));
  });
}

/** Backup: eine Zeile je Eintrag ins Sheet „Einheiten“. */
function unitsBackup_(ss) {
  let sh = ss.getSheetByName(UNITS_SHEET);
  if (!sh) sh = ss.insertSheet(UNITS_SHEET);
  const rows = [['Obergruppe', 'Farbe', 'Eintrag', 'ID', 'Nur Titelanfang', 'Suchbegriffe']];
  unitsConfig_().forEach(g => {
    const color = g.colorId ? (CONFIG.CATEGORY_COLORS[String(g.colorId)] || g.colorId) : '';
    if (!(g.items || []).length) rows.push([g.name, color, '(für alle)', '', '', '']);
    (g.items || []).forEach(it => rows.push([g.name, color, it.name, it.id, it.start ? 'ja' : '', (it.keys || []).join(' | ')]));
  });
  sh.clear();
  sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  sh.getRange(1, 1, 1, rows[0].length).setFontWeight('bold');
  sh.setFrozenRows(1);
  return sh;
}


/* --- Obergruppen sind die Kategorien (Spezifikation 9.14) ---
 * Nach der einmaligen Umstellung (Script-Eigenschaft EINHEITEN_SIND_KATEGORIEN) gilt:
 *  - Kategorien = Obergruppen mit Farbe (KATEGORIEN_V3 wird nicht mehr gelesen).
 *  - Ein Termin mit Einheit bekommt die Kategorie (Farbe) der Obergruppe seiner ersten Einheit.
 *  - Termine für alle behalten ihre Kategorie = eine Obergruppe ohne Einträge (z. B. „Tradition“).
 */
const PROP_UNITS_ARE_CATS = 'EINHEITEN_SIND_KATEGORIEN';

function unitsAsCategories_() {
  if (unitsAsCategories_.v === undefined) unitsAsCategories_.v = !!PropertiesService.getScriptProperties().getProperty(PROP_UNITS_ARE_CATS);
  return unitsAsCategories_.v;
}

/** Kategorienliste aus den Obergruppen: [{ name, colorId, forAll }] (nur Obergruppen mit Farbe; forAll = ohne Einträge). */
function unitsCategoryList_() {
  return unitsConfig_().filter(g => g.colorId).map(g => ({ name: g.name, colorId: g.colorId, forAll: !(g.items || []).length }));
}

/** Kategorie eines Termins aus seinen Einheiten; ohne Einheit (oder Obergruppe ohne Farbe) bleibt cat. */
function unitsDeriveCat_(subject, units, cat) {
  if (!unitsAsCategories_()) return cat;
  const ids = unitsOf_(subject, units);
  if (!ids.length) return cat;
  const it = unitsItems_().find(x => x.id === ids[0]);
  return it && it.group.colorId ? it.group.name : cat;
}

/**
 * Einmalige Umstellung: Kategorien werden zu Obergruppen.
 *  - Obergruppen mit Einträgen bekommen die Farbe der Kategorie, die ihre Termine bisher am häufigsten hatten.
 *  - Jede bisherige Kategorie wird eine Obergruppe ohne Einträge (für Termine für alle), sofern es
 *    keine Obergruppe mit dem Namen schon gibt.
 * Danach schreibt der Hintergrund-Trigger die betroffenen Termine im Kalender um.
 */
function unitsMigrateToCategories_() {
  if (unitsAsCategories_()) return false;
  const props = PropertiesService.getScriptProperties();
  const oldCats = v3LoadCategoryList_();
  const colorOf = {};
  oldCats.forEach(c => { colorOf[String(c.name).toLowerCase()] = Number(c.colorId); });
  const groups = JSON.parse(JSON.stringify(unitsConfig_()));
  const events = v3GetAppData_('').events;
  const used = new Set();
  groups.forEach(g => { if (g.colorId) used.add(String(g.colorId)); });
  groups.forEach(g => {
    if (g.colorId || !(g.items || []).length) return;
    const ids = g.items.map(i => i.id);
    const count = {};
    events.forEach(e => {
      const u = unitsOf_(e.subject, e.units);
      if (u.length && ids.includes(u[0]) && e.category) count[e.category.toLowerCase()] = (count[e.category.toLowerCase()] || 0) + 1;
    });
    const best = Object.keys(count).filter(k => colorOf[k]).sort((a, b) => count[b] - count[a])[0];
    let color = best ? colorOf[best] : 0;
    if (!color) color = Number(Object.keys(CONFIG.CATEGORY_COLORS).find(c => !RESERVED_COLORS.includes(c) && !used.has(c)) || 9);
    g.colorId = color;
    used.add(String(color));
  });
  oldCats.forEach(c => {
    const g = groups.find(x => x.name.toLowerCase() === String(c.name).toLowerCase());
    if (g) { if (!g.colorId) g.colorId = Number(c.colorId); return; }
    groups.push({ id: '', name: String(c.name), colorId: Number(c.colorId), items: [] });
  });
  props.setProperty(PROP_UNITS, JSON.stringify(unitsClean_(groups)));
  props.setProperty(PROP_UNITS_ARE_CATS, new Date().toISOString());
  unitsConfig_.cache = null;
  unitsAsCategories_.v = true;
  v3CacheClear_();
  scheduleCalendarRefresh_();
  return true;
}

/** saveCategory nach der Umstellung (z. B. vom Import): Obergruppe anlegen bzw. Name/Farbe ändern. */
function unitsSaveCategory_(data, userName) {
  const name = (data.name || '').toString().trim();
  const colorId = String(data.colorId || '').trim();
  const oldName = (data.oldName || '').toString().trim();
  if (!name) throw new Error('Bitte einen Namen eingeben.');
  const groups = JSON.parse(JSON.stringify(unitsConfig_()));
  const existing = oldName ? groups.find(g => g.name.toLowerCase() === oldName.toLowerCase()) : null;
  if (oldName && !existing) throw new Error('Diese Kategorie gibt es nicht mehr. Bitte neu laden.');
  if (groups.some(g => g !== existing && g.name.toLowerCase() === name.toLowerCase())) throw new Error('Diese Kategorie gibt es schon.');
  if (existing) { existing.name = name; existing.colorId = colorId; } else groups.push({ id: '', name, colorId, items: [] });
  const out = v3SaveUnits_({ groups }, userName);
  if (!existing) out.message = 'Kategorie angelegt.';
  return out;
}

/** deleteCategory nach der Umstellung: nur Obergruppen ohne Einträge, die kein Termin nutzt. */
function unitsDeleteCategory_(data, userName) {
  const name = (data.name || '').toString().trim();
  const groups = JSON.parse(JSON.stringify(unitsConfig_()));
  const idx = groups.findIndex(g => g.name.toLowerCase() === name.toLowerCase());
  if (idx === -1) throw new Error('Diese Kategorie gibt es nicht mehr. Bitte neu laden.');
  if ((groups[idx].items || []).length) throw new Error('Die Obergruppe hat noch Einträge – erst die Einträge löschen.');
  const count = v3CategoryUsage_()[name.toLowerCase()] || 0;
  if (count > 0) throw new Error(`Wird von ${count} ${count === 1 ? 'Termin' : 'Terminen'} genutzt – erst die Termine umstellen.`);
  groups.splice(idx, 1);
  const out = v3SaveUnits_({ groups }, userName);
  out.message = `„${name}“ gelöscht.`;
  return out;
}
