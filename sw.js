// Service Worker: hält die App-Dateien vor, damit sie schnell startet
// und auch ohne Netz öffnet. Termine kommen immer frisch vom Server.
// Bei jeder Änderung an den App-Dateien die Versionsnummer erhöhen.
const CACHE = 'dienstplan-v55';
const FILES = [
  './',
  'index.html',
  'app.css',
  'app.js',
  'push.js',
  'table.js',
  'import.js',
  'pdf.js',
  // vendor/ (Excel-Leser ~950 KB, PDF-Baustein ~450 KB) bewusst NICHT vorab – wird erst bei Bedarf geladen
  'icons.js',
  'tz.js',
  'config.js',
  'manifest.webmanifest',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'apple-touch-icon.png',
  'favicon.png',
  'fonts/permanent-marker.woff2',
  'fonts/barlow-condensed-600.woff2',
  'fonts/roboto-slab-700.woff2',
];

self.addEventListener('install', event => {
  // cache: 'reload' – am Browser-Zwischenspeicher vorbei, sonst landen evtl. noch alte Dateien im neuen Cache
  event.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

// Alte Caches entfernen – auch die der früheren Testversion (dienstplan-beta-*)
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('dienstplan') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Erst das Netz fragen (immer aktuell), bei Funkloch aus dem Speicher.
// cache: 'no-cache' – GitHub Pages erlaubt 10 Minuten Zwischenspeichern; so fragt der Browser
// jedes Mal kurz nach (unverändert = kleine 304-Antwort) und neue Versionen sind sofort da.
// Anfragen an die Schnittstelle (andere Domain) laufen unverändert durch.
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match('index.html'))
      )
  );
});

/* ---------- Push-Mitteilungen ----------
 * Der Push kommt OHNE Inhalt (über den Push-Dienst laufen keine Termindaten).
 * Den Text holt sich der Service-Worker hier sicher von der Schnittstelle ab –
 * erkennbar nur an der geheimen Push-Adresse dieses Geräts.
 * Safari verlangt bei JEDEM Push eine Anzeige, sonst entzieht es die Erlaubnis.
 */
self.window = self;
try { importScripts('config.js'); } catch (e) { /* ohne Link: Ersatztext */ }

async function fetchPushInbox() {
  const sub = await self.registration.pushManager.getSubscription();
  const url = self.DIENSTPLAN_CONFIG && self.DIENSTPLAN_CONFIG.API_URL;
  if (!sub || !url) return [];
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action: 'pushInbox', data: { endpoint: sub.endpoint } }),
  });
  const json = await res.json();
  return Array.isArray(json.messages) ? json.messages : [];
}

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let msgs = [];
    try {
      // Daten im Push (falls doch einmal mitgeschickt) haben Vorrang
      const inline = event.data ? event.data.json() : null;
      msgs = inline ? [inline] : await fetchPushInbox();
    } catch (e) {
      msgs = [];
    }
    if (!msgs.length) msgs = [{ title: 'Dienstplan', body: 'Es gibt Neuigkeiten im Dienstplan.', tag: 'dienstplan' }];
    await Promise.all(msgs.map(m => self.registration.showNotification(m.title || 'Dienstplan', {
      body: m.body || '',
      tag: m.tag || 'dienstplan',
      icon: 'icon-192.png',
      badge: 'favicon.png',
      lang: 'de',
      data: { url: './' },
    })));
    // App ist offen: Liste gleich neu laden
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    wins.forEach(w => w.postMessage({ type: 'push' }));
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const scope = self.registration.scope;
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find(w => w.url.startsWith(scope));
    if (win) {
      await win.focus();
      win.postMessage({ type: 'push' });
      return;
    }
    await self.clients.openWindow(scope);
  })());
});

// Push-Dienst hat das Abo erneuert: App meldet es beim nächsten Öffnen neu an
self.addEventListener('pushsubscriptionchange', event => {
  event.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => ws.forEach(w => w.postMessage({ type: 'pushsubchange' }))));
});
