const cacheName = `wsj-study:${self.registration.scope}:v3`;
const cachePrefix = `wsj-study:${self.registration.scope}:`;
const shell = [
  "index.html", "style.css", "app.js", "storage.js", "study.js", "platform.js", "ui.js", "progress.js",
  "manifest.webmanifest", "icons/study.svg", "icons/study-192.png", "icons/study-512.png",
].map(path => new URL(path, self.registration.scope).href);

self.addEventListener("install", event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(shell.map(url => new Request(url, { cache: "reload" })))
  ));
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(cachePrefix) && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  if (request.mode === "navigate") {
    const url = new URL(request.url);
    if (![new URL(self.registration.scope).pathname, new URL(shell[0]).pathname].includes(url.pathname)) return;
    event.respondWith(caches.open(cacheName).then(async cache =>
      await cache.match(shell[0]) || fetch(request)
    ));
  } else if (shell.includes(request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      await cache.match(request) || fetch(request)
    ));
  }
});
