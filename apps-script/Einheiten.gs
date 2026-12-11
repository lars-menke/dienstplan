/**
 * Einheiten (Gruppen, Züge, weitere) – für wen ein Termin ist.
 *
 * Ausdrücklich gesetzt im Formular: Zusatzfeld `units` ('g1,g2' oder 'alle').
 * Sonst aus dem Titel erkannt („1. Gruppe“, „1. & 2. Gruppe“, „Kleine Schleife - Zug 1“,
 * „ELW Gruppe“, „Sonderdienst Hygienegruppe“, „Ü50-Gruppe“, „Alters- und Ehrenabteilung …“).
 * Ohne Einheit gilt ein Termin für alle.
 *
 * Gleiche Regeln wie in app.js (UNITS, unitsFromTitle, unitsVisible) – bei Änderungen beide anpassen.
 */
const UNITS = [
  { id: 'g1', name: '1. Gruppe' }, { id: 'g2', name: '2. Gruppe' },
  { id: 'g3', name: '3. Gruppe' }, { id: 'g4', name: '4. Gruppe' },
  { id: 'z1', name: 'Zug 1' }, { id: 'z2', name: 'Zug 2' },
  { id: 'elw', name: 'ELW-Gruppe' }, { id: 'hyg', name: 'Hygienegruppe' },
  { id: 'ue50', name: 'Ü50-Gruppe' }, { id: 'aea', name: 'Alters- und Ehrenabteilung' },
];
const UNIT_IDS = UNITS.map(u => u.id);
/** Zug 1 = 1. + 2. Gruppe, Zug 2 = 3. + 4. Gruppe (gilt in beide Richtungen). */
const UNIT_LINKS = { g1: ['z1'], g2: ['z1'], g3: ['z2'], g4: ['z2'], z1: ['g1', 'g2'], z2: ['g3', 'g4'] };

/** Einheiten aus dem Titel. → ['g1', 'z1', …] */
function unitsFromTitle_(title) {
  const t = String(title || '');
  const out = [];
  const add = id => { if (!out.includes(id)) out.push(id); };
  const grp = /((?:[1-4]\.\s*(?:&|\+|,|\/|und)\s*)*[1-4]\.)\s*Gruppe/gi;
  let m;
  while ((m = grp.exec(t))) (m[1].match(/[1-4]/g) || []).forEach(d => add('g' + d));
  const grp2 = /\bGruppe\s+([1-4])\b/gi;
  while ((m = grp2.exec(t))) add('g' + m[1]);
  const zug = /\bZug\s*([12])\b|\b([12])\.\s*Zug\b/gi;
  while ((m = zug.exec(t))) add('z' + (m[1] || m[2]));
  if (/\bELW[\s-]*Gruppe/i.test(t)) add('elw');
  if (/Hygiene[\s-]*gruppe/i.test(t)) add('hyg');
  if (/Ü\s*-?\s*50/i.test(t)) add('ue50');
  if (/^\s*Alters-?\s*(?:und\s*Ehren)?abteilung/i.test(t)) add('aea');
  return out;
}

/** Wert fürs Zusatzfeld prüfen: '' (automatisch), 'alle' oder bekannte Kürzel. */
function cleanUnits_(v) {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().toLowerCase();
  if (!s) return '';
  if (s === 'alle') return 'alle';
  const ids = s.split(/[\s,]+/).filter(id => UNIT_IDS.includes(id));
  return ids.length ? UNIT_IDS.filter(id => ids.includes(id)).join(',') : '';
}

/** Einheiten eines Termins: ausdrücklich gesetzt, sonst aus dem Titel. [] = für alle. */
function unitsOf_(subject, explicit) {
  if (explicit === 'alle') return [];
  if (explicit) return String(explicit).split(',').filter(Boolean);
  return unitsFromTitle_(subject);
}

/** Sieht jemand mit den gewählten Einheiten (mine; leer = alle) diesen Termin? */
function unitsVisible_(evUnits, mine) {
  if (!mine || !mine.length || !evUnits || !evUnits.length) return true;
  const set = new Set(mine);
  mine.forEach(id => (UNIT_LINKS[id] || []).forEach(x => set.add(x)));
  return evUnits.some(id => set.has(id));
}
