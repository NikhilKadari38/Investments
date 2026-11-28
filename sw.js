// NK Trade Tracker — Service Worker
const CACHE = "nktt-v10";
const SHELL = [
  "/Investments/",
  "/Investments/index.html",
  "/Investments/style.css",
  "/Investments/app.js",
  "/Investments/intraday.js",
  "/Investments/prices.js",
  "/Investments/research.js",
  "/Investments/networth.js",
  "/Investments/parttime.js",
  "/Investments/patterns.js",
  "/Investments/worker.js",
  "/Investments/firebase-config.js",
  "/Investments/manifest.json",
  "/Investments/favicon.svg",
  "/Investments/icons/icon-192.png",
  "/Investments/icons/icon-512.png",
  "/Investments/icons/apple-touch-icon.png",
  "/Investments/icons/icon-512.svg",
  "/Investments/icons/icon-maskable.svg",
];

// ── Install: pre-cache app shell ──────────────────────────────────────────────
self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

// ── Activate: clean old caches, then tell all pages to reload ─────────────────
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: "window" }))
      .then((clients) => clients.forEach((c) => c.postMessage({ type: "SW_UPDATED" })))
  );
});

// ── Fetch: shell = cache-first; Firebase/CDN = network-first ─────────────────
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  // Skip non-GET, chrome-extension, and browser-internal requests
  if (e.request.method !== "GET") return;
  if (!url.protocol.startsWith("http")) return;

  // Firebase Firestore / Auth — always network
  if (url.hostname.includes("firestore.googleapis.com") ||
      url.hostname.includes("firebase") ||
      url.hostname.includes("googleapis.com")) {
    return; // let it go to network unmodified
  }

  // Yahoo Finance / price APIs — network only (live data)
  if (url.hostname.includes("yahoo") || url.hostname.includes("query1")) {
    return;
  }

  // Static CDN assets (Firebase SDK, gridstack, fonts) — cache-first
  if (url.hostname.includes("gstatic.com") ||
      url.hostname.includes("jsdelivr.net") ||
      url.hostname.includes("fonts.googleapis.com") ||
      url.hostname.includes("fonts.gstatic.com")) {
    e.respondWith(
      caches.match(e.request).then((cached) =>
        cached || fetch(e.request).then((res) => {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
          return res;
        })
      )
    );
    return;
  }

  // App shell — cache-first with network fallback
  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request).then((res) => {
        if (res && res.status === 200 && res.type !== "opaque") {
          const clone = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, clone));
        }
        return res;
      }).catch(() => {
        // Offline fallback for navigation
        if (e.request.mode === "navigate") {
          return caches.match("/Investments/index.html");
        }
      });
    })
  );
});
