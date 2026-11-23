// TİD Hybrid service worker: makes the app open and translate with no network.
// - Page (navigation): network-first, falls back to the cached page offline.
// - Built JS/CSS (/assets/*, hashed names) and sign data (/data/*): cache-first.
// - Other same-origin files: stale-while-revalidate.
// - Cross-origin requests (Firebase, Gemini, reCAPTCHA) are never cached.
const VERSION = "tid-v1";
const PRECACHE = ["/", "/index.html", "/data/vocab.json", "/data/signs.bin", "/favicon.svg", "/manifest.webmanifest"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function put(req, res) {
  if (res && res.ok) (await caches.open(VERSION)).put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((res) => put(req, res))
        .catch(async () => (await caches.match(req)) || (await caches.match("/index.html")))
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/data/")) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res))));
    return;
  }

  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => put(req, res)).catch(() => hit);
      return hit || net;
    })
  );
});
