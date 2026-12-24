// Service Worker: cacht beim Installieren alle App-Dateien, danach läuft alles offline.
//
// UPDATES: Bei jeder Änderung an einer App-Datei VERSION erhöhen (gleichzeitig mit APP_VERSION in
// js/constants.js, am einfachsten mit `python3 tools/bump_version.py 0.5.0`). Neue Dateien auch in
// ASSETS eintragen (tests/pwa.test.js prüft beides). Der neue Service Worker lädt alles im
// Hintergrund und wartet; die App zeigt "Neue Version verfügbar", erst nach Tipp auf
// "Aktualisieren" wird umgeschaltet. Die Daten (IndexedDB) sind vom Cache unabhängig und bleiben erhalten.

const VERSION = '0.8.1';
const CACHE_PREFIX = 'wine-rack-v';
const CACHE_NAME = `${CACHE_PREFIX}${VERSION}`;

// Die Weinliste (ca. 3 MB) hat einen eigenen Cache: App-Updates laden sie nicht jedes Mal neu.
// Nach tools/build_lwin.py DATA_VERSION erhöhen.
const DATA_VERSION = '1';
const DATA_PREFIX = 'wine-rack-data-';
const DATA_CACHE = `${DATA_PREFIX}${DATA_VERSION}`;
const DATA_ASSETS = ['data/lwin.tsv.gz'];

// Relative Pfade: lösen sich gegen den Ort von sw.js auf, funktioniert also auch unter /wine-rack/.
const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'js/app.js',
  'js/backup-flow.js',
  'js/backup.js',
  'js/constants.js',
  'js/crops.js',
  'js/db.js',
  'js/device.js',
  'js/icons.js',
  'js/image.js',
  'js/images.js',
  'js/logic.js',
  'js/lwin-worker.js',
  'js/migrations.js',
  'js/nav.js',
  'js/ui.js',
  'js/update.js',
  'js/views/archive.js',
  'js/views/cropper.js',
  'js/views/detail.js',
  'js/views/devicechooser.js',
  'js/views/drink.js',
  'js/views/filtersheet.js',
  'js/views/notices.js',
  'js/views/rating.js',
  'js/views/settings.js',
  'js/views/setup.js',
  'js/views/shelf.js',
  'js/views/slotpicker.js',
  'js/views/wineform.js',
  'js/views/wines.js',
  'js/views/winesuggest.js',
  'js/winesearch.js',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  // cache: 'reload' umgeht den HTTP-Cache, damit wirklich die neuen Dateien im Cache landen.
  // Bewusst KEIN skipWaiting() hier: die App entscheidet über die Umschaltung (siehe unten).
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      // Schlägt nur die Weinliste fehl, wird die App trotzdem installiert (die Liste folgt bei der ersten Suche)
      .then(() => caches.open(DATA_CACHE))
      .then((cache) => Promise.all(DATA_ASSETS.map(async (url) => (await cache.match(url)) || cache.add(url))))
      .catch((err) => caches.has(CACHE_NAME).then((ok) => { if (!ok) throw err; }))
  );
});

// Auf Wunsch der App ("Aktualisieren") sofort übernehmen
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// Alte Cache-Versionen löschen, Seiten übernehmen
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => (k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME) || (k.startsWith(DATA_PREFIX) && k !== DATA_CACHE))
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Cache zuerst, Netz nur als Rückfall
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((res) => {
        // Weinliste beim ersten Laden nachträglich speichern
        if (res.ok && DATA_ASSETS.some((a) => new URL(a, self.location).href === request.url)) {
          const copy = res.clone();
          caches.open(DATA_CACHE).then((cache) => cache.put(request, copy));
        }
        return res;
      }).catch(() => {
        // Offline und unbekannte Adresse: für Seitenaufrufe die App selbst liefern
        if (request.mode === 'navigate') return caches.match('./');
        return Response.error();
      });
    })
  );
});
