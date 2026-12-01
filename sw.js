// Service worker: caches the app so it opens and runs with no connection.
// Change CACHE (v1 -> v2 ...) whenever you publish new files so phones pick them up.
const CACHE = "chess-openings-v2";
const P = ["K", "Q", "R", "B", "N", "P"];
const FILES = [
  "./", "index.html", "style.css", "app.js", "chess.js", "db.js", "online.js", "book.js", "engine.js", "worker.js",
  "manifest.webmanifest", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png",
  ...P.flatMap(p => [`pieces/w${p}.svg`, `pieces/b${p}.svg`]),
];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await Promise.all(FILES.map(f => c.add(f).catch(() => { })));   // a missing piece image must not break the install
    self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// App files: answer from the cache at once and refresh the cache in the background.
// Lichess requests are on other origins and are never touched here.
self.addEventListener("fetch", e => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), hit = await c.match(r, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => null);
    e.waitUntil(net);
    return hit || (await net) || new Response("Offline", { status: 503 });
  })());
});
