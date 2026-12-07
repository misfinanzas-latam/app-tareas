// Service worker: permite instalar la app y abrirla rápido.
// Los datos siempre vienen en vivo de Supabase (no se guardan en caché).
// Si cambias archivos de la app, sube el número de versión para forzar la actualización.
const VERSION = "tareas-v1";
const ARCHIVOS = ["./", "index.html", "styles.css", "app.js", "config.js", "manifest.json", "icon-192.png", "icon-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Archivos propios: primero red (para recibir actualizaciones), si no hay red usa caché.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request))
  );
});
