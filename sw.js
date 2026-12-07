// Service worker: instalación, carga rápida y notificaciones push.
// Los datos siempre vienen en vivo de Supabase (no se guardan en caché).
// Si cambias archivos de la app, sube el número de versión.
const VERSION = "tareas-v4";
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
    fetch(e.request, { cache: "no-cache" }) // siempre revisa si hay versión nueva
      .then((r) => { const copia = r.clone(); caches.open(VERSION).then((c) => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request))
  );
});

// ---------- Notificaciones push ----------
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { title: "Tareas", body: e.data?.text() || "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Tareas", {
    body: d.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: d.tag,
    renotify: true,
    requireInteraction: (d.title || "").includes("Recordatorio"),
    data: { url: d.url || "./" },
  }));
});

// Al tocar la notificación: abre la app (o la enfoca) en la tarea
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope)) { await v.focus(); return v.navigate(destino); }
    }
    return self.clients.openWindow(destino);
  })());
});
