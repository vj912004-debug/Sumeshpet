/* Sumesh ERP technician app service worker.
 * Scope is the whole origin, but it only handles the technician app:
 *  - /tech pages: network first, cached copy when offline
 *  - /api/tech/jobs: network first, cached copy when offline
 *  - /_next/static and fonts: cache first (content-hashed)
 * Everything else (the office app, other APIs) passes through untouched. */
const VERSION = "tech-v1";
const SHELL = ["/tech"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL).catch(() => undefined)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    const res = await fetch(req);
    if (res.ok && !res.redirected) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === "/tech" || url.pathname.startsWith("/tech/")) return e.respondWith(networkFirst(req));
  if (url.pathname === "/api/tech/jobs") return e.respondWith(networkFirst(req));
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/fonts/")) return e.respondWith(cacheFirst(req));
});

// The page sends the static assets it already loaded, so the first visit is enough to work offline.
self.addEventListener("message", (e) => {
  const data = e.data || {};
  if (data.type !== "precache" || !Array.isArray(data.urls)) return;
  const urls = data.urls.filter((u) => typeof u === "string" && u.startsWith(self.location.origin) && (u.includes("/_next/static/") || u.includes("/fonts/")));
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(urls.map((u) => c.match(u).then((hit) => hit || c.add(u).catch(() => undefined))))));
});
