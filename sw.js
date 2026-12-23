// Service worker: instalación, carga rápida y notificaciones push.
// Los datos siempre vienen en vivo de Supabase (no se guardan en caché).
// Si cambias archivos de la app, sube el número de versión.
const VERSION = "tareas-v100";
const ARCHIVOS = ["./", "index.html", "config.js", "manifest.json", "icon-192.png", "icon-512.png"];
const INSIGNIA = "tareas-insignia";  // cuántos mensajes sin leer muestra la burbuja roja del ícono

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION && k !== INSIGNIA).map((k) => caches.delete(k)))));
  self.clients.claim();
});

// Archivos propios: primero red (para recibir actualizaciones), si no hay red usa caché.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Librerías (Supabase desde jsDelivr): primero caché para que la app abra sin conexión
  if (e.request.method === "GET" && url.hostname === "cdn.jsdelivr.net") {
    e.respondWith(caches.match(e.request).then((c) => c || fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(VERSION).then((x) => x.put(e.request, copia)); }
      return r;
    })));
    return;
  }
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
  // Comentario en una tarea: al tocar el aviso se abre directo el chat de esa tarea
  const esChat = (d.title || "").startsWith("💬") && (d.url || "").includes("#t/");
  if (esChat) d.url = d.url.replace("#t/", "#chat/");
  // Con la app abierta, se le avisa para que muestre el mensaje al momento
  const avisarApp = self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((vs) => vs.forEach((v) => v.postMessage({ tipo: "push", url: d.url || "" }))).catch(() => {});
  e.waitUntil(Promise.all([avisarApp, esChat ? sumarInsignia() : null, self.registration.showNotification(d.title || "Tareas", {
    body: d.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: d.tag,
    renotify: true,
    requireInteraction: (d.title || "").includes("Recordatorio"),
    data: { url: d.url || "./" },
    // Acciones rápidas (Android y computadora): marcar hecha sin entrar a buscarla
    actions: !esChat && (d.url || "").includes("#t/") && !(d.title || "").includes("Completada") ? [{ action: "hecha", title: "✓ Marcar hecha" }, { action: "abrir", title: "Abrir" }] : [],
  })]));
});
// Cada mensaje nuevo que llega con la app cerrada (o en segundo plano) suma 1 a la burbuja roja del ícono (al abrir, la app pone el número exacto)
async function sumarInsignia() {
  if (!self.navigator?.setAppBadge) return;
  try {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (ventanas.some((v) => v.visibilityState === "visible")) return;  // con la app a la vista, ella pone el número exacto
    const c = await caches.open(INSIGNIA), r = await c.match("n");
    const n = (r ? parseInt(await r.text(), 10) || 0 : 0) + 1;
    await c.put("n", new Response(String(n)));
    await self.navigator.setAppBadge(n);
  } catch { /* este teléfono no muestra burbujas en el ícono */ }
}

// Al tocar la notificación: abre la app (o la enfoca) en la tarea
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  let url = e.notification.data?.url || "./";
  if (e.action === "hecha") url = url.replace("#t/", "#hecha/");
  const destino = new URL(url, self.registration.scope).href;
  e.waitUntil((async () => {
    const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const v of ventanas) {
      if (v.url.startsWith(self.registration.scope)) { await v.focus(); return v.navigate(destino); }
    }
    return self.clients.openWindow(destino);
  })());
});
