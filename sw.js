// Service worker: rende l'app installabile, veloce da aprire e sempre aggiornata.
const CACHE = 'soldi-v10';
const SHELL = ['./', 'index.html', 'styles.css', 'app.js', 'config.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  // 'reload' = scarica i file freschi dal sito, senza passare dalla cache del browser
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.hostname.endsWith('supabase.co')) return; // i dati vanno sempre in rete
  const same = url.origin === location.origin;
  // I file dell'app vengono sempre ricontrollati sul sito (se non sono cambiati la risposta è immediata),
  // così una nuova versione si vede subito invece che dopo 10 minuti.
  const req = same && e.request.mode !== 'navigate' ? new Request(e.request, { cache: 'no-cache' }) : e.request;
  // Prima la rete, poi la copia salvata se sei offline
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok && (same || url.hostname === 'cdn.jsdelivr.net')) {
        const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request))
  );
});
