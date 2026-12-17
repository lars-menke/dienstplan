/******************************************************
 * Dienstplan – Konten: Anmeldename + Kennwort
 *
 * Persönliche Zugänge melden sich mit Anmeldename und selbst gewähltem Kennwort an.
 * Der Mannschafts-Code (gemeinsamer Lese-Link) bleibt wie bisher.
 *
 * Gespeichert wird am bestehenden Eintrag in ZUGANGSCODES_V2 (gleiche ID → Rolle,
 * Buchungsrecht und Push-Mitteilungen bleiben):
 *   login     Anmeldename (klein geschrieben, eindeutig)
 *   pw        { salt, hash, iter }  – Kennwort nur als gesalzener, vielfach gerechneter HMAC
 *   setup     { hash, exp }         – Einrichtungs-Link (einmalig, 14 Tage); nur der Hash
 *   tv        Zähler: erhöhen = alle Geräte abmelden
 *   fails, lockUntil                – Bremse gegen Durchprobieren
 *
 * Angemeldete Geräte bekommen eine signierte Anmeldung „S1.<daten>.<signatur>“ (HMAC-SHA-256,
 * Schlüssel in der Script-Eigenschaft SITZUNG_SCHLUESSEL, wird beim ersten Mal erzeugt).
 * Sie steht in der App dort, wo früher der Code stand, und gilt ein Jahr.
 *
 * Harter Schnitt: Script-Eigenschaft CODES_PERSOENLICH_AUS = '1' (sofort) oder CODES_STICHTAG =
 * 'JJJJ-MM-TT' (ab diesem Tag) → persönliche Codes gelten nicht mehr (nur noch Anmeldename +
 * Kennwort); der Mannschafts-Code gilt weiter. Bis zum Stichtag erinnert die App alle, die
 * noch mit Code angemeldet sind, ein Kennwort festzulegen (Antwortfeld pwDue).
 ******************************************************/

const KONTO = {
  PROP_SECRET: 'SITZUNG_SCHLUESSEL',
  PROP_CODES_OFF: 'CODES_PERSOENLICH_AUS',
  PROP_DEADLINE: 'CODES_STICHTAG',   // JJJJ-MM-TT: ab diesem Tag gelten persönliche Codes nicht mehr
  SESSION_DAYS: 365,
  RENEW_BELOW_DAYS: 180,          // Anmeldung wird erneuert, wenn sie weniger als so lange gilt
  SETUP_DAYS: 14,
  PW_ITER: 2000,
  PW_MIN: 8,
  MAX_FAILS: 5,
  LOCK_MINUTES: 15,
  LOGIN_RE: /^[a-z0-9][a-z0-9._-]{2,29}$/,
  MSG_WRONG: 'Anmeldename oder Kennwort stimmt nicht.',
};

/* ---------- Hilfen ---------- */

function kontoBytesHex_(bytes) {
  return bytes.map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('');
}

function kontoUtf8_(s) {
  return Utilities.newBlob(String(s)).getBytes();
}

function kontoRandomHex_(n) {
  let hex = '';
  while (hex.length < n) {
    hex += kontoBytesHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Math.random() + Date.now()));
  }
  return hex.slice(0, n);
}

/** Vergleich ohne frühen Abbruch. */
function kontoSame_(a, b) {
  a = String(a || ''); b = String(b || '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

/** PBKDF2-artig: HMAC-SHA-256 mit dem Kennwort als Schlüssel, iter-mal verkettet und aufsummiert (XOR). */
function kontoPwHash_(password, saltHex, iter) {
  const key = kontoUtf8_(password);
  let u = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, kontoUtf8_(saltHex), key);
  const acc = u.slice();
  for (let i = 1; i < iter; i++) {
    u = Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, u, key);
    for (let j = 0; j < acc.length; j++) acc[j] ^= u[j];
  }
  return kontoBytesHex_(acc);
}

function kontoSecret_() {
  const props = PropertiesService.getScriptProperties();
  let s = props.getProperty(KONTO.PROP_SECRET);
  if (!s) {
    s = kontoRandomHex_(64);
    props.setProperty(KONTO.PROP_SECRET, s);
  }
  return s;
}

function kontoSign_(payload) {
  return b64url_(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, kontoUtf8_(payload), kontoUtf8_(kontoSecret_())));
}

function kontoToday_() {
  return Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
}

/** Stichtag (JJJJ-MM-TT) oder ''. */
function codeDeadline_() {
  const d = PropertiesService.getScriptProperties().getProperty(KONTO.PROP_DEADLINE) || '';
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
}

function codesOff_() {
  if (PropertiesService.getScriptProperties().getProperty(KONTO.PROP_CODES_OFF) === '1') return true;
  const d = codeDeadline_();
  return !!d && kontoToday_() >= d;
}

/** Für Antworten an Code-Nutzer: bis wann sie ein Kennwort festlegen müssen ('' = keine Frist). */
function pwDueFor_(user) {
  if (!user || !user.id || user.team || user.account) return '';
  return codesOff_() ? '' : codeDeadline_();
}

function kontoFail_(msg) {
  Utilities.sleep(800);
  const err = new Error(msg || KONTO.MSG_WRONG);
  err.isAuth = true;
  throw err;
}

/* ---------- Anmeldung (signiert) ---------- */

function sessionFor_(entry) {
  const payload = b64url_(JSON.stringify({ u: entry.id, v: entry.tv || 0, e: Date.now() + KONTO.SESSION_DAYS * 864e5 }));
  return `S1.${payload}.${kontoSign_(payload)}`;
}

function isSession_(cred) {
  return typeof cred === 'string' && cred.indexOf('S1.') === 0;
}

/** Prüft eine Anmeldung → user wie authenticate_; renew = neue Anmeldung, falls die alte bald abläuft. */
function authenticateSession_(cred) {
  const parts = String(cred).split('.');
  if (parts.length !== 3 || !kontoSame_(kontoSign_(parts[1]), parts[2])) return kontoFail_('Bitte neu anmelden.');
  let p;
  try {
    const pad = '='.repeat((4 - (parts[1].length % 4)) % 4);
    p = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[1] + pad)).getDataAsString());
  } catch (e) {
    return kontoFail_('Bitte neu anmelden.');
  }
  if (!p || !p.u || !(p.e > Date.now())) return kontoFail_('Deine Anmeldung ist abgelaufen. Bitte neu anmelden.');
  const store = loadCodeStore_() || [];
  const entry = store.find(c => c.id === p.u && !c.team);
  if (!entry || entry.blocked) return kontoFail_('Dein Zugang ist gesperrt oder gelöscht.');
  if ((entry.tv || 0) !== p.v) return kontoFail_('Du wurdest auf diesem Gerät abgemeldet. Bitte neu anmelden.');
  touchLastUsed_(entry);
  const user = { id: entry.id, name: entry.name, role: normalizeRole_(entry.role), book: !!entry.book, team: false, account: true, login: entry.login || '' };
  if (p.e - Date.now() < KONTO.RENEW_BELOW_DAYS * 864e5) user.renew = sessionFor_(entry);
  return user;
}

/* ---------- Ohne Anmeldung erreichbar ---------- */

const KONTO_OPEN_ACTIONS = ['login', 'setupInfo', 'setupAccount'];

function handleKontoOpen_(action, data) {
  if (action === 'login') return kontoLogin_(data);
  if (action === 'setupInfo') return kontoSetupInfo_(data);
  if (action === 'setupAccount') return kontoSetupAccount_(data);
  throw new Error('Unbekannte Aktion.');
}

function userInfoFor_(entry) {
  return userInfo_({ id: entry.id, name: entry.name, role: normalizeRole_(entry.role), book: !!entry.book, team: false, account: true, login: entry.login });
}

/** { login, password } → { session } */
function kontoLogin_(data) {
  const login = String(data.login || '').trim().toLowerCase();
  const password = String(data.password || '');
  if (!login || !password) throw new Error('Bitte Anmeldename und Kennwort eingeben.');
  let outcome = null;
  withCodeStore_(store => {
    const entry = store.find(c => !c.team && c.login === login);
    if (!entry || entry.blocked) { outcome = { fail: true }; return; }
    const now = Date.now();
    if (entry.lockUntil && entry.lockUntil > now) {
      const min = Math.max(1, Math.ceil((entry.lockUntil - now) / 60000));
      outcome = { fail: true, msg: `Zu viele Fehlversuche. Bitte in ${min} ${min === 1 ? 'Minute' : 'Minuten'} nochmal versuchen.` };
      return;
    }
    if (!entry.pw) { outcome = { fail: true, msg: 'Für diesen Zugang ist noch kein Kennwort festgelegt. Bitte den Einrichtungs-Link nutzen oder einen Admin fragen.' }; return; }
    if (!kontoSame_(kontoPwHash_(password, entry.pw.salt, entry.pw.iter), entry.pw.hash)) {
      entry.fails = (entry.fails || 0) + 1;
      if (entry.fails >= KONTO.MAX_FAILS) { entry.fails = 0; entry.lockUntil = now + KONTO.LOCK_MINUTES * 60000; }
      outcome = { fail: true };
      return;
    }
    entry.fails = 0;
    delete entry.lockUntil;
    entry.lastUsed = new Date().toISOString();
    outcome = { session: sessionFor_(entry), info: userInfoFor_(entry) };
  });
  if (outcome.fail) return kontoFail_(outcome.msg);
  return Object.assign({ session: outcome.session, message: 'Angemeldet.' }, outcome.info);
}

function findSetup_(store, setupCode) {
  const clean = normalizeCode_(setupCode);
  if (clean.length < 16) return null;
  const hash = hashCode_('SETUP:' + clean);
  return store.find(c => !c.team && c.setup && c.setup.hash === hash) || null;
}

/** { setup } → { name, login } – zeigt, für wen der Einrichtungs-Link ist. */
function kontoSetupInfo_(data) {
  const entry = findSetup_(loadCodeStore_() || [], data.setup);
  if (!entry || entry.blocked || !(entry.setup.exp > Date.now())) {
    return kontoFail_('Dieser Einrichtungs-Link gilt nicht mehr. Bitte einen Admin um einen neuen.');
  }
  return { name: entry.name, login: entry.login || suggestLogin_(entry.name, loadCodeStore_() || [], entry) };
}

/** { setup, login, password } → Kennwort festlegen, gleich angemeldet. Andere Geräte werden abgemeldet. */
function kontoSetupAccount_(data) {
  const login = String(data.login || '').trim().toLowerCase();
  const password = String(data.password || '');
  checkLogin_(login);
  checkPassword_(password, login);
  let result = null;
  withCodeStore_(store => {
    const entry = findSetup_(store, data.setup);
    if (!entry || entry.blocked || !(entry.setup.exp > Date.now())) {
      result = { fail: 'Dieser Einrichtungs-Link gilt nicht mehr. Bitte einen Admin um einen neuen.' };
      return;
    }
    if (store.some(c => c !== entry && !c.team && c.login === login)) throw new Error(`Den Anmeldenamen „${login}“ gibt es schon. Bitte einen anderen wählen.`);
    const salt = kontoRandomHex_(32);
    entry.login = login;
    entry.pw = { salt, hash: kontoPwHash_(password, salt, KONTO.PW_ITER), iter: KONTO.PW_ITER };
    entry.tv = (entry.tv || 0) + 1;
    entry.fails = 0;
    delete entry.lockUntil;
    delete entry.setup;
    entry.lastUsed = new Date().toISOString();
    result = { session: sessionFor_(entry), info: userInfoFor_(entry) };
  });
  if (result.fail) return kontoFail_(result.fail);
  return Object.assign({ session: result.session, message: 'Dein Zugang ist eingerichtet.' }, result.info);
}

function checkLogin_(login) {
  if (!KONTO.LOGIN_RE.test(login)) {
    throw new Error('Der Anmeldename braucht 3–30 Zeichen: Kleinbuchstaben, Ziffern, Punkt, Strich oder Unterstrich (z. B. „max.muster“).');
  }
}

function checkPassword_(password, login) {
  if (password.length < KONTO.PW_MIN) throw new Error(`Das Kennwort braucht mindestens ${KONTO.PW_MIN} Zeichen.`);
  if (password.length > 200) throw new Error('Das Kennwort ist zu lang.');
  if (login && password.toLowerCase().indexOf(login) !== -1) throw new Error('Das Kennwort darf den Anmeldenamen nicht enthalten.');
}

/** „Lars Muster (Wehrführung)“ → „lars.muster“ (eindeutig gemacht). */
function suggestLogin_(name, store, self) {
  const map = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' };
  const base = String(name || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[äöüß]/g, ch => map[ch])
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).slice(0, 2).join('.') || 'nutzer';
  let login = base.length >= 3 ? base.slice(0, 30) : (base + '.ffw').slice(0, 30);
  let n = 2;
  while (store.some(c => c !== self && !c.team && c.login === login)) login = `${base.slice(0, 27)}${n++}`;
  return login;
}

/* ---------- Mit Anmeldung (eigenes Konto) ---------- */

/** { old, password, login? } – eigenes Kennwort festlegen oder ändern (login nur beim ersten Mal). */
function changePassword_(data, user) {
  if (!user.id || user.team) throw new Error('Mit dem Mannschafts-Code gibt es kein eigenes Kennwort.');
  const password = String(data.password || '');
  let session = null, loginName = '';
  withCodeStore_(store => {
    const entry = store.find(c => c.id === user.id);
    if (!entry) throw new Error('Diesen Zugang gibt es nicht mehr.');
    // Wer mit Anmeldename + Kennwort angemeldet ist, bestätigt mit dem bisherigen Kennwort.
    // (Mit persönlichem Code angemeldet: Der Code ist schon der Nachweis – geht nur, solange Codes gelten.)
    if (entry.pw && user.account && !kontoSame_(kontoPwHash_(String(data.old || ''), entry.pw.salt, entry.pw.iter), entry.pw.hash)) {
      throw new Error('Das bisherige Kennwort stimmt nicht.');
    }
    if (!entry.login) {
      const login = String(data.login || '').trim().toLowerCase();
      checkLogin_(login);
      if (store.some(c => c !== entry && !c.team && c.login === login)) throw new Error(`Den Anmeldenamen „${login}“ gibt es schon. Bitte einen anderen wählen.`);
      entry.login = login;
    }
    checkPassword_(password, entry.login);
    const salt = kontoRandomHex_(32);
    entry.pw = { salt, hash: kontoPwHash_(password, salt, KONTO.PW_ITER), iter: KONTO.PW_ITER };
    delete entry.setup;
    session = sessionFor_(entry); // wer bisher mit Code angemeldet war, ist jetzt mit Kennwort angemeldet
    loginName = entry.login;
  });
  return { session, loginName, message: 'Kennwort gespeichert.' };
}

/** Alle Geräte abmelden (eigenes Konto: alle anderen; dieses Gerät bekommt eine neue Anmeldung). */
function logoutEverywhereSelf_(user) {
  if (!user.account) throw new Error('Das geht nur mit Anmeldename und Kennwort.');
  let session = null;
  withCodeStore_(store => {
    const entry = store.find(c => c.id === user.id);
    if (!entry) throw new Error('Diesen Zugang gibt es nicht mehr.');
    entry.tv = (entry.tv || 0) + 1;
    session = sessionFor_(entry);
  });
  return { session, message: 'Alle anderen Geräte sind abgemeldet.' };
}

/* ---------- Verwaltung (Admin) ---------- */

/** { id } → Einrichtungs-Link (einmalig, 14 Tage). Das bisherige Kennwort gilt bis zur Einrichtung weiter. */
function createSetup_(data, user) {
  const res = withCodeStore_(store => {
    const entry = store.find(c => c.id === data.id);
    if (!entry) throw new Error('Diesen Zugang gibt es nicht mehr. Bitte neu laden.');
    if (entry.team) throw new Error('Die Mannschaft meldet sich weiter mit dem Mannschafts-Link an.');
    if (entry.blocked) throw new Error('Der Zugang ist gesperrt. Bitte erst entsperren.');
    const code = generateCode_();
    entry.setup = { hash: hashCode_('SETUP:' + code), exp: Date.now() + KONTO.SETUP_DAYS * 864e5 };
    return { code, name: entry.name, role: normalizeRole_(entry.role), hasPw: !!entry.pw };
  });
  return listCodes_(user, {
    message: `Einrichtungs-Link für „${res.name}“ erzeugt.`,
    setup: formatCode_(res.code),
    setupFor: { name: res.name, role: res.role, hasPw: res.hasPw, days: KONTO.SETUP_DAYS },
  });
}

/** { id } – alle Geräte dieser Person abmelden (z. B. Handy verloren). */
function logoutEverywhere_(data, user) {
  let name = '';
  withCodeStore_(store => {
    const entry = store.find(c => c.id === data.id);
    if (!entry || entry.team) throw new Error('Diesen Zugang gibt es nicht mehr. Bitte neu laden.');
    if (entry.id === user.id) throw new Error('Für dich selbst: Mehr → „Auf allen anderen Geräten abmelden“.');
    entry.tv = (entry.tv || 0) + 1;
    name = entry.name;
  });
  return listCodes_(user, { message: `„${name}“ ist auf allen Geräten abgemeldet.` });
}

/** { enabled } – persönliche Codes an/aus (harter Schnitt). Ausschalten nur, wer selbst ein Kennwort hat. */
function setCodeLogin_(data, user) {
  const props = PropertiesService.getScriptProperties();
  if (data.enabled) {
    props.deleteProperty(KONTO.PROP_CODES_OFF);
    props.deleteProperty(KONTO.PROP_DEADLINE);
    return listCodes_(user, { message: 'Persönliche Codes gelten wieder (Stichtag entfernt).' });
  }
  requireOwnPassword_(user);
  props.setProperty(KONTO.PROP_CODES_OFF, '1');
  return listCodes_(user, { message: 'Persönliche Codes sind abgeschaltet. Anmeldung nur noch mit Anmeldename und Kennwort.' });
}

function requireOwnPassword_(user) {
  const me = (loadCodeStore_() || []).find(c => c.id === user.id);
  if (!me || !me.pw) throw new Error('Lege zuerst für dich selbst ein Kennwort fest (Mehr → Kennwort festlegen) – sonst sperrst du dich aus.');
}

/** { date: 'JJJJ-MM-TT' | '' } – Stichtag setzen oder entfernen. */
function setCodeDeadline_(data, user) {
  const props = PropertiesService.getScriptProperties();
  const date = String(data.date || '').trim();
  if (!date) {
    props.deleteProperty(KONTO.PROP_DEADLINE);
    return listCodes_(user, { message: 'Stichtag entfernt. Persönliche Codes gelten weiter.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(date + 'T12:00:00Z'))) throw new Error('Bitte ein gültiges Datum wählen.');
  if (date <= kontoToday_()) throw new Error('Der Stichtag muss in der Zukunft liegen. Zum sofortigen Abschalten „Sofort abschalten“ nehmen.');
  requireOwnPassword_(user);
  props.setProperty(KONTO.PROP_DEADLINE, date);
  const [y, m, d] = date.split('-');
  return listCodes_(user, { message: `Stichtag ist der ${d}.${m}.${y}. Bis dahin erinnert die App alle, die noch mit Code angemeldet sind.` });
}

const KONTO_ACTIONS = ['changePassword', 'logoutEverywhereSelf', 'createSetup', 'logoutEverywhere', 'setCodeLogin', 'setCodeDeadline'];

function handleKonto_(action, data, user) {
  switch (action) {
    case 'changePassword': return changePassword_(data, user);
    case 'logoutEverywhereSelf': return logoutEverywhereSelf_(user);
    case 'createSetup': return createSetup_(data, user);
    case 'logoutEverywhere': return logoutEverywhere_(data, user);
    case 'setCodeLogin': return setCodeLogin_(data, user);
    case 'setCodeDeadline': return setCodeDeadline_(data, user);
    default: throw new Error(`Unbekannte Aktion: ${action}`);
  }
}
