// Jarvis service worker (S28). It caches only the app shell, so the app opens fast and installs as an app:
// the page itself (network first, the cached copy when offline) and the build's hashed assets and icons.
// It never caches the API or audio, so nothing personal or spoken is ever stored here; anything not listed
// below (the speech models under /vad/ and /wake/ included, which have their own long-lived HTTP caching)
// is left to the network.
const CACHE = "jarvis-shell-v1";
// Stored under "/": Cloudflare serves the page there (and redirects /index.html to it).
const SHELL = "/";
const MAX_ASSETS = 60;

/** How a request is handled: "shell" (a page), "asset" (cache first), "static" (refresh in the background), or null (left to the network). */
function routeFor(url, request) {
  if (request.method !== "GET" || url.origin !== self.location.origin) return null;
  const path = url.pathname;
  if (path.startsWith("/api/") || path === "/sw.js") return null;
  if (request.destination === "audio" || /\.(mp3|wav|ogg|oga|webm|m4a|opus)$/i.test(path)) return null;
  if (request.mode === "navigate") return "shell";
  if (path.startsWith("/assets/")) return "asset";
  if (path === "/favicon.svg" || path === "/manifest.webmanifest" || path.startsWith("/icons/")) return "static";
  return null;
}

const cacheable = (response) => response?.ok && response.type === "basic" && !response.redirected;

/** Keeps the cache from growing forever across deploys: drops the oldest hashed assets. */
async function prune(cache) {
  const keys = (await cache.keys()).filter((r) => new URL(r.url).pathname.startsWith("/assets/"));
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX_ASSETS))) await cache.delete(old);
}

async function shell(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (cacheable(response) && (response.headers.get("content-type") || "").includes("text/html"))
      await cache.put(SHELL, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(SHELL);
    if (cached) return cached;
    throw error;
  }
}

async function asset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (cacheable(response)) {
    await cache.put(request, response.clone());
    await prune(cache);
  }
  return response;
}

async function staticFile(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fresh = fetch(request)
    .then(async (response) => {
      if (cacheable(response)) await cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || fresh;
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        Promise.all(
          [SHELL, "/favicon.svg", "/manifest.webmanifest"].map((path) =>
            fetch(path)
              .then((response) => (cacheable(response) ? cache.put(path, response) : undefined))
              .catch(() => {}),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((n) => n.startsWith("jarvis-") && n !== CACHE).map((n) => caches.delete(n))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const route = routeFor(new URL(event.request.url), event.request);
  if (route === "shell") event.respondWith(shell(event.request));
  else if (route === "asset") event.respondWith(asset(event.request));
  else if (route === "static") event.respondWith(staticFile(event.request));
});
