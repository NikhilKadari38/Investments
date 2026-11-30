// NK Trade Tracker — Service Worker
const CACHE = "nktt-v18";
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

// ── Activate: clean old caches ────────────────────────────────────────────────
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// ── Fetch ─────────────────────────────────────────────────────────────────────
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  if (e.request.method !== "GET") return;
  if (!url.protocol.startsWith("http")) return;

  // Firebase / Auth — always network, never cache
  if (url.hostname.includes("firestore.googleapis.com") ||
      url.hostname.includes("firebase") ||
      url.hostname.includes("googleapis.com")) return;

  // Live price APIs — network only
  if (url.hostname.includes("yahoo") || url.hostname.includes("query1")) return;

  // Static CDN assets — cache-first (they are content-hashed / versioned)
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

  // App shell — NETWORK-FIRST so every open gets fresh code from GitHub.
  // Falls back to cache when offline.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res && res.status === 200 && res.type !== "opaque") {
        const clone = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, clone));
      }
      return res;
    }).catch(() =>
      caches.match(e.request).then(
        (cached) => cached || (e.request.mode === "navigate"
          ? caches.match("/Investments/index.html")
          : null)
      )
    )
  );
});
