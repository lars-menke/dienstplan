/* Push-Mitteilungen und Installations-Assistent.
 * Wird nach app.js geladen und nutzt dessen Helfer (api, store, openSheet, toast, icon …).
 *
 * Mitteilungen: Das Gerät meldet sich beim Push-Dienst des Browsers an (Apple, Google,
 * Mozilla) und gibt die Push-Adresse an die Schnittstelle (Push.gs). Die Pushs kommen
 * ohne Inhalt; den Text holt der Service-Worker (sw.js) selbst ab.
 */

const KEY_PUSH = 'dienstplan.push';                 // { prefs, key } dieses Geräts
const KEY_PUSH_ASKED = 'dienstplan.pushAsked';      // Frage „Mitteilungen einschalten?“ schon gestellt
// KEY_INSTALL_SEEN steht in app.js (wird dort schon beim Start gebraucht)
const PUSH_DEFAULTS = { changes: true, remind: 'evening', vehicles: true };

const pushState = { sub: null, prefs: null, key: null, busy: false, checkedAt: 0 };
let installPrompt = null; // beforeinstallprompt (Android, Chrome/Edge am Rechner)

(function pushRestore() {
  try {
    const c = JSON.parse(store.get(KEY_PUSH) || 'null');
    if (c) { pushState.key = c.key || null; pushState.prefs = c.prefs || null; }
  } catch (e) { /* egal */ }
})();

function pushSave() {
  store.set(KEY_PUSH, JSON.stringify({ key: pushState.key, prefs: pushState.prefs }));
}

/* ---------- Plattform ---------- */

function platformInfo() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let browser = 'other';
  if (ios) browser = /CriOS/.test(ua) ? 'chrome' : /FxiOS/.test(ua) ? 'firefox' : /EdgiOS/.test(ua) ? 'edge' : 'safari';
  else if (/SamsungBrowser/.test(ua)) browser = 'samsung';
  else if (/Edg\//.test(ua)) browser = 'edge';
  else if (/Firefox\//.test(ua)) browser = 'firefox';
  else if (/Chrome\/|Chromium\//.test(ua)) browser = 'chrome';
  else if (/Safari\//.test(ua)) browser = 'safari';
  const inApp = /FBAN|FBAV|Instagram|Line\/|WhatsApp|GSA\//.test(ua);
  return { os: ios ? 'ios' : android ? 'android' : 'desktop', browser, standalone, inApp };
}

/** ok · denied · ios-install (erst zum Home-Bildschirm) · none */
function pushSupport() {
  const p = platformInfo();
  if (p.os === 'ios' && !p.standalone) return 'ios-install'; // Safari: Push nur in der installierten App
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return p.os === 'ios' && !p.standalone ? 'ios-install' : 'none';
  }
  if (Notification.permission === 'denied') return 'denied';
  return 'ok';
}

// bis zum ersten Abgleich gilt der gemerkte Stand (sonst springt der Schalter kurz auf aus)
const pushOn = () => !!(pushState.prefs && (pushState.sub || !pushState.checkedAt)
  && pushSupport() === 'ok' && Notification.permission === 'granted');

/* ---------- Anmelden / Abmelden ---------- */

function b64UrlToBytes(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function sameKey(sub, key) {
  try {
    const a = new Uint8Array(sub.options.applicationServerKey || []);
    const b = b64UrlToBytes(key);
    return a.length === b.length && a.every((x, i) => x === b[i]);
  } catch (e) {
    return false;
  }
}

async function pushServerKey() {
  if (pushState.key) return pushState.key;
  const res = await api('pushKey');
  pushState.key = res.push.key;
  pushSave();
  return pushState.key;
}

/** Muss direkt aus einem Antippen heraus starten (iOS fragt sonst nicht nach der Erlaubnis). */
async function pushEnable(prefs) {
  const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (permission !== 'granted') {
    toast(permission === 'denied'
      ? 'Mitteilungen sind blockiert – bitte in den Einstellungen erlauben.'
      : 'Ohne Erlaubnis kann die App keine Mitteilungen zeigen.', true);
    return false;
  }
  pushState.busy = true;
  refreshPushSection();
  try {
    const reg = await navigator.serviceWorker.ready;
    const key = await pushServerKey();
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64UrlToBytes(key) });
    const res = await api('pushSubscribe', { subscription: sub.toJSON(),
      prefs: Object.assign({}, prefs || pushState.prefs || PUSH_DEFAULTS, { units: myUnits() }) });
    pushState.sub = sub;
    pushState.prefs = res.push.prefs;
    pushState.checkedAt = Date.now();
    pushSave();
    toast(res.message || 'Mitteilungen sind eingeschaltet.');
    return true;
  } catch (err) {
    toast(err.message && !/AbortError|NotAllowed/.test(err.name || '') ? err.message : 'Mitteilungen ließen sich nicht einschalten.', true);
    return false;
  } finally {
    pushState.busy = false;
    refreshPushSection();
  }
}

async function pushDisable(silent) {
  pushState.busy = true;
  refreshPushSection();
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) {
      api('pushUnsubscribe', { endpoint: sub.endpoint }).catch(() => {});
      await sub.unsubscribe().catch(() => {});
    }
    pushState.sub = null;
    pushState.prefs = null;
    pushSave();
    if (!silent) toast('Mitteilungen sind ausgeschaltet.');
  } finally {
    pushState.busy = false;
    refreshPushSection();
  }
}

/** Beim Abmelden: Gerät soll nichts mehr bekommen. Läuft, bevor der Code gelöscht wird. */
function pushForget() {
  try {
    if (!pushState.sub) return;
    const sub = pushState.sub;
    api('pushUnsubscribe', { endpoint: sub.endpoint }).catch(() => {});
    sub.unsubscribe().catch(() => {});
    pushState.sub = null;
    pushState.prefs = null;
    store.del(KEY_PUSH);
  } catch (e) { /* egal */ }
}

async function pushSetPref(name, value) {
  if (!pushState.sub || !pushState.prefs) return;
  const before = pushState.prefs;
  pushState.prefs = Object.assign({}, before, { [name]: value });
  refreshPushSection();
  try {
    const res = await api('pushPrefs', { endpoint: pushState.sub.endpoint, prefs: pushState.prefs });
    pushState.prefs = res.push.prefs;
    pushSave();
  } catch (err) {
    pushState.prefs = before;
    toast(err.message, true);
    // Server kennt das Gerät nicht mehr → neu anmelden (Erlaubnis besteht ja)
    if (/nicht für Mitteilungen angemeldet/.test(err.message)) pushEnable(Object.assign({}, before, { [name]: value }));
  }
  refreshPushSection();
}

/** Abo-Stand des Geräts mit der Schnittstelle abgleichen (beim Öffnen von „Mehr“). */
async function pushCheck(force) {
  if (pushSupport() !== 'ok' || pushState.busy) return;
  if (!force && Date.now() - pushState.checkedAt < 60000) return;
  pushState.checkedAt = Date.now();
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    pushState.sub = sub || null;
    const res = await api('pushKey', sub ? { endpoint: sub.endpoint } : {});
    const keyChanged = pushState.key && pushState.key !== res.push.key;
    pushState.key = res.push.key;
    if (sub && res.push.prefs) {
      pushState.prefs = res.push.prefs;
    } else if (sub && Notification.permission === 'granted' && pushState.prefs) {
      // Gerät war angemeldet, der Server kennt es aber nicht (mehr): still neu anmelden
      await api('pushSubscribe', { subscription: sub.toJSON(), prefs: pushState.prefs });
    } else if (!sub) {
      pushState.prefs = null;
    }
    pushSave();
    if (keyChanged && sub && pushState.prefs) pushEnable(pushState.prefs);
    else pushSyncUnits();
  } catch (e) { /* offline – später nochmal */ }
  refreshPushSection();
}

/** Meine Einheiten auch am Server hinterlegen, damit Mitteilungen nur für sie kommen. */
function pushSyncUnits() {
  if (!pushState.sub || !pushState.prefs) return;
  const mine = myUnits();
  if ((pushState.prefs.units || []).join() === mine.join()) return;
  pushSetPref('units', mine);
}

/* ---------- Bereich „Mitteilungen“ in Mehr ---------- */

function pushSwitch(id, on, disabled) {
  return `<span class="switch"><input type="checkbox" id="${id}" role="switch" ${on ? 'checked' : ''} ${disabled ? 'disabled' : ''}><span class="track"></span><span class="knob"></span></span>`;
}

function pushSectionHtml() {
  const sup = pushSupport();
  let body;
  if (sup === 'ios-install') {
    body = `<div class="group-box">
        <button class="opt" type="button" id="pInstall">${icon('bell', 20)}<span class="grow">Mitteilungen<small>Auf dem iPhone/iPad zuerst die App zum Home-Bildschirm hinzufügen</small></span>${icon('chevronRight', 18)}</button>
      </div>`;
  } else if (sup === 'none') {
    body = `<p class="small-note">Dieser Browser kann keine Mitteilungen empfangen.</p>`;
  } else if (sup === 'denied') {
    body = `<div class="group-box"><div class="opt">${icon('bellOff', 20)}<span class="grow">Mitteilungen blockiert<small>Bitte in den Einstellungen des Geräts bzw. Browsers für diese App erlauben.</small></span></div></div>`;
  } else {
    const on = pushOn();
    const p = pushState.prefs || PUSH_DEFAULTS;
    const busy = pushState.busy;
    const admin = state.role === 'admin';
    const showFz = admin || state.canBook;
    body = `<div class="group-box push-box">
        <label class="opt">${icon('bell', 20)}<span class="grow">Auf diesem Gerät<small>${busy ? 'Einen Moment …' : on ? 'Eingeschaltet' : 'Änderungen, Erinnerungen und Fahrzeuge'}</small></span>${pushSwitch('pMain', on, busy)}</label>
        ${on ? `
        <label class="opt sub-opt"><span class="grow">Änderungen am Dienstplan<small>neue, geänderte und abgesagte Termine</small></span>${pushSwitch('pChanges', p.changes, busy)}</label>
        ${showFz ? `<label class="opt sub-opt"><span class="grow">${admin ? 'Fahrzeug-Anfragen' : 'Meine Fahrzeug-Anfragen'}<small>${admin ? 'neue Anfragen zum Bestätigen' : 'wenn ein Admin bestätigt oder ablehnt'}</small></span>${pushSwitch('pVehicles', p.vehicles, busy)}</label>` : ''}
        <div class="opt sub-opt remind-opt"><span class="grow">Erinnerung an Termine</span>
          <div class="seg remind-seg" role="group" aria-label="Erinnerung an Termine">
            ${[['off', 'Aus'], ['evening', 'Vorabend'], ['2h', '2 Std.']].map(([k, l]) =>
              `<button type="button" data-remind="${k}" aria-pressed="${p.remind === k}" ${busy ? 'disabled' : ''}>${l}</button>`).join('')}
          </div>
        </div>
        <button class="opt sub-opt" type="button" id="pTest" ${busy ? 'disabled' : ''}><span class="grow">Test-Mitteilung senden</span>${icon('send', 18)}</button>` : ''}
      </div>
      ${on && p.remind !== 'off' ? `<p class="small-note">${p.remind === 'evening' ? 'Am Vorabend gegen 18 Uhr' : 'Etwa 2 Stunden vor Beginn'}. Serientermine sind davon ausgenommen.</p>` : ''}
      ${on && state.myUnits.length ? `<p class="small-note">Änderungen und Erinnerungen nur für ${esc(unitsLabel(state.myUnits))} und Termine für alle (Meine Einheiten).</p>` : ''}`;
  }
  return `<div class="stack" id="pushSec"><span class="label">Mitteilungen</span>${body}</div>`;
}

function bindPushSection() {
  const sec = document.getElementById('pushSec');
  if (!sec) return;
  const inst = sec.querySelector('#pInstall');
  if (inst) inst.onclick = () => openInstall();
  const main = sec.querySelector('#pMain');
  if (main) main.onchange = () => {
    if (main.checked) pushEnable(); else pushDisable();
  };
  const ch = sec.querySelector('#pChanges');
  if (ch) ch.onchange = () => pushSetPref('changes', ch.checked);
  const fz = sec.querySelector('#pVehicles');
  if (fz) fz.onchange = () => pushSetPref('vehicles', fz.checked);
  sec.querySelectorAll('[data-remind]').forEach(b => (b.onclick = () => pushSetPref('remind', b.dataset.remind)));
  const test = sec.querySelector('#pTest');
  if (test) test.onclick = async () => {
    if (!pushState.sub) return pushCheck(true);
    test.disabled = true;
    try {
      const res = await api('pushTest', { endpoint: pushState.sub.endpoint });
      toast(res.message || 'Test-Mitteilung ist unterwegs.');
    } catch (err) {
      toast(err.message, true);
    } finally {
      test.disabled = false;
    }
  };
}

function refreshPushSection() {
  const sec = document.getElementById('pushSec');
  if (!sec) return;
  const had = document.activeElement && sec.contains(document.activeElement) ? document.activeElement.id : null;
  sec.outerHTML = pushSectionHtml();
  bindPushSection();
  if (had) { const el = document.getElementById(had); if (el) el.focus({ preventScroll: true }); }
}

/** Zeile „App installieren“ in Mehr – nur im Browser, nicht in der installierten App. */
function installRowHtml() {
  if (platformInfo().standalone) return '';
  return `<div class="stack">
      <span class="label">App</span>
      <div class="group-box">
        <button class="opt" type="button" id="xInstall">${icon('download', 20)}<span class="grow">App installieren<small>auf dem Home-Bildschirm – startet schneller, auch offline</small></span>${icon('chevronRight', 18)}</button>
      </div>
    </div>`;
}

function bindInstallRow() {
  const b = document.getElementById('xInstall');
  if (b) b.onclick = () => openInstall();
}

/* ---------- Installations-Assistent ---------- */

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault(); // eigener Assistent statt Browser-Leiste
  installPrompt = e;
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  store.set(KEY_INSTALL_SEEN, '1');
  if (sheetEl.classList.contains('open') && document.getElementById('installSheet')) closeSheet();
  toast('App installiert – du findest sie jetzt bei deinen Apps.');
});

const kbd = (name, label) => `<span class="kbd-ic" aria-label="${esc(label)}" role="img">${icon(name, 16)}</span>`;

/** Schritte als [Text, großes Symbol] – das Symbol zeigt, welcher Knopf gemeint ist. */
function installSteps(p) {
  if (p.os === 'ios') {
    const steps = p.browser === 'safari'
      ? [
        [`Tippe unten in der Adressleiste auf ${kbd('menuLines', 'Menü')} – je nach Ansicht auch ${kbd('more', 'Mehr')}.`, 'menuLines'],
        [`Tippe auf ${kbd('share', 'Teilen')} <b>Teilen</b>.`, 'share'],
        [`Wähle ${kbd('plusSquare', 'Hinzufügen')} <b>Zum Home-Bildschirm</b> (evtl. etwas nach unten wischen).`, 'plusSquare'],
        ['Tippe oben rechts auf <b>Hinzufügen</b> und öffne die App über das neue Symbol.', ''],
      ]
      : [
        [`Tippe auf ${kbd('share', 'Teilen')} <b>Teilen</b> (in der Adressleiste bzw. im Menü).`, 'share'],
        [`Wähle ${kbd('plusSquare', 'Hinzufügen')} <b>Zum Home-Bildschirm</b>.`, 'plusSquare'],
        ['Fehlt der Eintrag: Seite in <b>Safari</b> öffnen und dort hinzufügen.', ''],
      ];
    return { steps, note: p.inApp ? 'Du bist in einer anderen App (z.B. WhatsApp). Öffne die Seite zuerst in Safari.' : '' };
  }
  if (installPrompt) return { prompt: true, steps: [] };
  if (p.os === 'android') {
    if (p.browser === 'samsung') return { steps: [[`Tippe unten auf das Menü ${kbd('menuLines', 'Menü')}.`, 'menuLines'], ['Wähle <b>Seite hinzufügen zu</b> → <b>Startbildschirm</b>.', 'plusSquare']] };
    if (p.browser === 'firefox') return { steps: [[`Tippe auf ${kbd('menuDots', 'Menü')} oben rechts.`, 'menuDots'], ['Wähle <b>Installieren</b> bzw. <b>Zum Startbildschirm hinzufügen</b>.', 'download']] };
    return {
      steps: [[`Tippe auf ${kbd('menuDots', 'Menü')} oben rechts.`, 'menuDots'], ['Wähle <b>App installieren</b> bzw. <b>Zum Startbildschirm hinzufügen</b>.', 'download'], ['Bestätige mit <b>Installieren</b>.', '']],
      note: p.inApp ? 'Du bist in einer anderen App (z.B. WhatsApp). Öffne die Seite zuerst in Chrome (Menü ⋮ → „Im Browser öffnen“).' : '',
    };
  }
  if (p.browser === 'safari') return { steps: [['Öffne in der Menüleiste <b>Ablage</b>.', ''], ['Wähle <b>Zum Dock hinzufügen</b>.', '']] };
  if (p.browser === 'firefox') return { steps: [], note: 'Firefox kann am Rechner keine Apps installieren. Der Dienstplan funktioniert aber auch hier im Browser – am besten als Lesezeichen speichern.' };
  return { steps: [[`Klicke rechts in der Adressleiste auf ${kbd('download', 'Installieren')} oder öffne das Menü ${kbd('menuDots', 'Menü')}.`, 'download'], ['Wähle <b>App installieren</b> bzw. <b>Dienstplan installieren</b>.', '']] };
}

/** Hinweis-Streifen in der Terminliste: Anleitung wieder öffnen, solange die App nicht installiert ist.
 *  Erst nachdem die Anleitung einmal weggedrückt wurde; ✕ blendet ihn 14 Tage aus. */
const KEY_INSTALL_BAR = 'dienstplan.installBarHidden';
function installBarHtml() {
  const p = platformInfo();
  if (p.standalone || p.os === 'desktop' || !store.get(KEY_INSTALL_SEEN)) return '';
  if (Date.now() < Number(store.get(KEY_INSTALL_BAR) || 0)) return '';
  return `<div class="install-bar">
      <img src="apple-touch-icon.png" alt="" width="36" height="36">
      <span class="grow"><b>Als App installieren</b><small>startet schneller${p.os === 'ios' ? ', mit Mitteilungen' : ''}</small></span>
      <button class="btn small" type="button" id="ibShow">Anleitung</button>
      <button class="icon-btn ib-close" type="button" id="ibClose" aria-label="Hinweis ausblenden">${icon('x', 18)}</button>
    </div>`;
}
function bindInstallBar() {
  const show = document.getElementById('ibShow');
  if (show) show.onclick = () => openInstall();
  const close = document.getElementById('ibClose');
  if (close) close.onclick = () => {
    store.set(KEY_INSTALL_BAR, String(Date.now() + 14 * 864e5));
    toast('Ausgeblendet. Die Anleitung findest du unter Mehr → App installieren.');
    render();
  };
}

function openInstall() {
  if (store.get(KEY_INSTALL_SEEN) !== 'never') store.set(KEY_INSTALL_SEEN, '1');
  store.set(KEY_INSTALL_AT, String(Date.now()));
  const p = platformInfo();
  if (p.standalone) { toast('Die App ist schon installiert.'); return; }
  const g = installSteps(p);
  const code = store.get(KEY_CODE);
  openSheet(`<div class="sheet-scroll" id="installSheet">
    ${grip}
    <div class="install-hero">
      <img src="apple-touch-icon.png" alt="" width="56" height="56">
      <div><h2 id="sheetTitle">App installieren</h2>
      <p class="sub">Startet wie eine richtige App – ohne Adressleiste, schneller, auch offline${p.os === 'ios' || g.prompt || p.os === 'android' ? ' und mit Mitteilungen' : ''}.</p></div>
    </div>
    ${g.steps.length ? `<ol class="steps">${g.steps.map(([t, ic]) => `<li><span>${t}</span>${ic ? `<span class="step-ic" aria-hidden="true">${icon(ic, 26)}</span>` : ''}</li>`).join('')}</ol>` : ''}
    ${g.note ? `<p class="hint-box">${esc(g.note)}</p>` : ''}
    ${p.os === 'ios' && state.account ? `<div class="hint-box">
        <p>Das iPhone trennt die Home-Bildschirm-App vom Browser. Melde dich dort einmal mit deinem Anmeldenamen <b>${esc(state.login)}</b> und deinem Kennwort an.</p>
      </div>` : ''}
    ${p.os === 'ios' && code && !state.account ? `<div class="hint-box">
        <p>Das iPhone trennt die Home-Bildschirm-App vom Browser. Gib dort einmal deinen Zugangscode ein – am einfachsten vorher kopieren.</p>
        <button class="btn" type="button" id="iCopy">${icon('copy', 18)}Zugangscode kopieren</button>
      </div>` : ''}
    <div class="actions">
      ${g.prompt ? `<button class="btn primary" type="button" id="iGo" data-autofocus>${icon('download', 18)}Jetzt installieren</button>` : ''}
      <button class="btn${g.prompt ? '' : ' primary'}" type="button" id="iLater" ${g.prompt ? '' : 'data-autofocus'}>${g.prompt ? 'Später' : 'Verstanden'}</button>
    </div>
    <p class="small-note center">Findest du jederzeit wieder unter Mehr → App installieren.</p>
    ${p.os !== 'desktop' && store.get(KEY_INSTALL_SEEN) !== 'never' ? '<button class="link-btn center" type="button" id="iNever">Nicht mehr anzeigen – ich bleibe im Browser</button>' : ''}
  </div>`);
  const go = document.getElementById('iGo');
  if (go) go.onclick = async () => {
    const ev = installPrompt;
    if (!ev) return closeSheet();
    installPrompt = null;
    ev.prompt();
    try { await ev.userChoice; } catch (e) { /* egal */ }
    closeSheet();
  };
  document.getElementById('iLater').onclick = () => { closeSheet(); render(); }; // Liste zeigt danach den Hinweis-Streifen
  const never = document.getElementById('iNever');
  if (never) never.onclick = () => { store.set(KEY_INSTALL_SEEN, 'never'); closeSheet(); render(); toast('Kommt nicht mehr von selbst. Die Anleitung findest du unter Mehr → App installieren.'); };
  const cp = document.getElementById('iCopy');
  if (cp) cp.onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      cp.innerHTML = `${icon('check', 18)}Kopiert`;
    } catch (e) {
      toast(`Dein Code: ${code}`);
    }
  };
}

/** Erste Frage in der installierten App (bzw. im Browser am Rechner/Android). */
function openPushAsk() {
  store.set(KEY_PUSH_ASKED, '1');
  openSheet(`<div class="sheet-scroll">
    ${grip}
    <div class="push-ask-ic" aria-hidden="true">${icon('bell', 28)}</div>
    <div><h2 id="sheetTitle">Mitteilungen einschalten?</h2>
      <p class="sub">Die App meldet sich, wenn sich am Dienstplan etwas ändert, erinnert am Vorabend an Termine und gibt Bescheid bei Fahrzeug-Anfragen.</p></div>
    <p class="small-note">Was genau, stellst du jederzeit unter Mehr → Mitteilungen ein.</p>
    <div class="actions">
      <button class="btn primary" type="button" id="paYes" data-autofocus>Einschalten</button>
      <button class="btn" type="button" id="paNo">Nicht jetzt</button>
    </div>
  </div>`);
  document.getElementById('paYes').onclick = () => {
    const p = pushEnable(PUSH_DEFAULTS); // Erlaubnis-Abfrage direkt aus dem Antippen
    closeSheet();
    p.then(() => { if (state.view === 'more') render(); });
  };
  document.getElementById('paNo').onclick = () => closeSheet();
}

/** Installations-Anleitung fällig? Handy im Browser: bei jedem Öffnen (höchstens alle 6 Stunden),
 *  bis „Nicht mehr anzeigen“; Rechner: nur einmal. */
const KEY_INSTALL_AT = 'dienstplan.installShownAt';
function installDue(p) {
  if (p.standalone || (p.os === 'desktop' && p.browser === 'firefox')) return false;
  const seen = store.get(KEY_INSTALL_SEEN);
  if (p.os === 'desktop') return !seen;
  if (seen === 'never') return false;
  return !seen || Date.now() - Number(store.get(KEY_INSTALL_AT) || 0) > 6 * 3600e3;
}

/** Nach der Anmeldung bzw. beim Start: höchstens eine Frage auf einmal. */
function maybeOnboard() {
  setTimeout(() => {
    if (document.documentElement.classList.contains('splash-on')) return maybeOnboard(); // erst nach der Start-Animation
    if (!store.get(KEY_CODE) || appEl.hidden || state.page || !sheetEl.hidden) return;
    const p = platformInfo();
    if (installDue(p)) {
      openInstall();
      return;
    }
    if (pushSupport() === 'ok' && Notification.permission === 'default' && !store.get(KEY_PUSH_ASKED)
      && (p.standalone || p.os !== 'ios')) {
      openPushAsk();
    }
  }, 900);
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && installDue(platformInfo())) maybeOnboard();
});

/* ---------- Service-Worker-Nachrichten ---------- */

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message', e => {
    const t = e.data && e.data.type;
    if (t === 'push' && store.get(KEY_CODE) && !state.busy) {
      if (state.view === 'fz') loadFz(); else load(true);
    }
    if (t === 'pushsubchange' && pushState.prefs) pushCheck(true);
  });
}

// Abo des Geräts gleich beim Start lesen (ohne Schnittstelle)
if (pushSupport() === 'ok' && Notification.permission === 'granted' && navigator.serviceWorker) {
  navigator.serviceWorker.getRegistration()
    .then(reg => reg && reg.pushManager.getSubscription())
    .then(sub => { pushState.sub = sub || null; if (!sub) pushState.prefs = null; refreshPushSection(); })
    .catch(() => {});
}

// Start: schon angemeldet → ggf. Assistent bzw. Frage zeigen
if (store.get(KEY_CODE)) maybeOnboard();
