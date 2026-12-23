/* 공통 PWA 서비스 워커 — 빌드 번호는 등록 URL 의 ?build= 값 */
importScripts("./sw.config.js");

const build = new URL(self.location.href).searchParams.get("build") || "1";
const CACHE_NAME = `${CACHE_PREFIX}-${build}`;

const APP_SHELL = [
  "./",
  "./index.html",
  "./guide/index.html",
  "./offline.html",
  "./privacy.html",
  "./terms.html",
  "./css/styles.css",
  "./js/app-updater.js",
  "./js/text-corrector.js",
  "./js/app.js",
  "./js/cloud-sync.js",
  "./version.json",
  "./manifest.webmanifest",
  "./pwa.config.json",
  "./sw.config.js",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/og-share.jpg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (
    request.mode === "navigate" ||
    url.pathname.endsWith("/version.json") ||
    url.pathname.startsWith("/js/") ||
    url.pathname.startsWith("/css/")
  ) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

self.addEventListener("message", (event) => {
  const data = event.data || {};

  if (data.type === "SKIP_WAITING") {
    self.skipWaiting();
    return;
  }

  if (data.type === "GET_VERSION") {
    event.source?.postMessage({ type: "VERSION", version: CACHE_NAME });
  }
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;
    if (request.mode === "navigate") {
      const url = new URL(request.url);
      if (url.pathname === "/guide" || url.pathname === "/guide/" || url.pathname === "/guide/index.html") {
        const guideCached = await caches.match("./guide/index.html");
        if (guideCached) return guideCached;
      }
      const indexCached = await caches.match("./index.html");
      if (indexCached) return indexCached;
    }
    const offline = await caches.match("./offline.html");
    if (offline) return offline;
    return new Response("오프라인 상태이고, 저장된 페이지가 없습니다.", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;
  try {
    const fresh = await fetch(request);
    if (fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    return new Response("오프라인", { status: 503 });
  }
}