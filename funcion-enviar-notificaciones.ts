// =====================================================================
//  Supabase Edge Function (slug: rapid-function)
//  1) Sin "accion": envía los avisos push pendientes (cron cada minuto).
//  2) ?accion=respaldo: guarda un respaldo diario comprimido en Storage (cron diario; se guardan 14).
//  3) ?accion=ics&t=TOKEN: calendario personal para Google Calendar/Outlook.
//  4) ?accion=usuarios (POST desde la app, solo admin con su sesión):
//     listar, crear (sin enviar correo), eliminar, cambiar contraseña, confirmar.
//  5) ?accion=sincronizar (cada 5 min): Freedcamp → «Posibles tareas» y comentarios al chat.
//  6) ?accion=freedcamp (al instante y cada minuto): mensajes marcados y cambios de tareas → Freedcamp.
//  7) Google Calendar en ambos sentidos (v3.90):
//     ?accion=gcal_inicio&s=ESTADO → manda a Google a pedir permiso; /gcal-callback recibe la respuesta.
//     ?accion=gcal_listo → {listo} si ya están GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET.
//     Cada minuto (cron): copia a Google los cambios de tareas y trae los cambios hechos en Google.
//
//  Secretos (Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY,
//  VAPID_SUBJECT, CRON_SECRET. SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY
//  los pone Supabase. "Verify JWT" debe estar APAGADO (el calendario lo
//  consultan Google/Outlook sin sesión); 1) y 2) se protegen con CRON_SECRET.
// =====================================================================
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_URL = Deno.env.get("APP_URL") ?? "https://misfinanzas-latam.github.io/app-tareas/";

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const accion = url.searchParams.get("accion");
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (accion === "ics") return await calendario(url.searchParams.get("t") ?? "");
    if (url.pathname.endsWith("/gcal-callback")) return await gcalCallback(url);
    if (accion === "gcal_inicio") return await gcalInicio(url.searchParams.get("s") ?? "", url);
    if (accion === "drive_token") return await driveToken(req);
    if (accion === "fc_proyectos") return await fcProyectos(req);
    if (accion === "fc_crear") return await fcCrear(req);
    if (accion === "drive_registrar") return await driveRegistrar(req);
    if (accion === "drive_procesar") { if (!(await usuarioDe(req))) return resp({ error: "Sesión no válida" }, 401); await driveAlMinuto(); return resp({ ok: true }); }
    if (accion === "gcal_listo") return resp({ listo: !!(GCID && GCSECRET) });
    if (accion === "gcal_agenda") return await gcalAgenda(req, url);
    if (accion === "usuarios") return await usuarios(req);
    if (accion === "sincronizar_mio") return await sincronizarMio(req);
    if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) {
      return new Response("No autorizado", { status: 401 });
    }
    if (accion === "respaldo") return await respaldo();
    if (accion === "sincronizar") return Response.json({ resultados: await sincronizarTodo(null, true) });
    if (accion === "freedcamp") return Response.json(await procesarSalidaFreedcamp());
    const r = await enviarAvisos();
    await freedcampAlMinuto();   // reintentos de envíos a Freedcamp que quedaron pendientes
    try { await gcalAlMinuto(); } catch (e) { console.error("Google Calendar:", e); }
    try { await driveAlMinuto(); } catch (e) { console.error("Google Drive:", e); }
    try { await fcComentariosAlMinuto(); } catch (e) { console.error("Freedcamp comentarios:", e); }
    return r;
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
});

// ---------------------------------------------------------------------
// 1) Avisos push
// ---------------------------------------------------------------------
async function enviarAvisos() {
  // v3.11: la base llama a esta función al instante de cada cambio (y el cron cada minuto).
  // tomar_avisos() aparta los avisos de forma atómica: aunque dos envíos coincidan,
  // cada aviso sale una sola vez. Si la base aún no la tiene, se usa el método anterior.
  let tomados = true;
  let { data: pendientes, error } = await sb.rpc("tomar_avisos", { limite: 200 });
  if (error) {
    tomados = false;
    ({ data: pendientes, error } = await sb
      .from("notificaciones").select("*")
      .is("enviada_en", null).lte("enviar_en", new Date().toISOString())
      .order("enviar_en").limit(200));
  }
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let enviadas = 0, sinDispositivo = 0;
  // Todos en paralelo para que lleguen en segundos aunque sean varios
  await Promise.all((pendientes ?? []).map(async (n: Record<string, string | null>) => {
    const { data: subs } = await sb.from("push_suscripciones").select("*").eq("usuario_id", n.usuario_id);
    if (!subs?.length) sinDispositivo++;
    let fallo: string | null = null;
    // v3.32: el recordatorio de pendientes (cada 5 min) y el del espacio reemplazan al anterior en el teléfono
    const especial = n.tipo === "pendientes" ? { url: `${APP_URL}#pendientes`, tag: "pendientes" }
      : n.tipo === "uso_plan" ? { url: `${APP_URL}#equipo`, tag: "uso-plan" }
      : n.tipo === "limpieza" ? { url: `${APP_URL}#historial`, tag: "limpieza" } : null;
    // v3.34: al tocar el aviso se abre lo que pasó: el chat si es un mensaje; la tarea con el cambio arriba si no
    const queCambio = encodeURIComponent(String(n.cuerpo || n.titulo || "").slice(0, 160));
    const urlTarea = n.tipo === "comentario" ? `${APP_URL}#chat/${n.tarea_id}` : `${APP_URL}#t/${n.tarea_id}/${queCambio}`;
    const payload = JSON.stringify({
      title: n.titulo, body: n.cuerpo, tipo: n.tipo,
      url: especial?.url ?? (n.tarea_id ? urlTarea : n.tipo === "sugerencia" ? `${APP_URL}#posibles` : APP_URL),
      tag: especial?.tag ?? n.tarea_id ?? n.id,
    });
    for (const s of subs ?? []) {
      try {
        // urgency "high": Android lo entrega de inmediato aunque el teléfono esté en reposo.
        // TTL 24 h: si el teléfono está sin señal, le llega al reconectarse.
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
          { TTL: 86400, urgency: "high" });
        enviadas++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_suscripciones").delete().eq("id", s.id);
        else fallo = String((e as { body?: string }).body ?? (e as Error).message).slice(0, 300);
      }
    }
    if (!tomados) await sb.from("notificaciones").update({ enviada_en: new Date().toISOString(), error: fallo }).eq("id", n.id);
    else if (fallo) await sb.from("notificaciones").update({ error: fallo }).eq("id", n.id);
  }));
  await sb.from("notificaciones").delete().lt("enviada_en", new Date(Date.now() - 30 * 864e5).toISOString());
  return Response.json({ procesadas: pendientes?.length ?? 0, enviadas, sinDispositivo });
}

// ---------------------------------------------------------------------
// 2) Respaldo diario (v3.32: comprimido, se guardan los últimos 14)
// ---------------------------------------------------------------------
const TABLAS = ["perfiles", "proyectos", "proyecto_miembros", "secciones", "tareas", "etiquetas", "tarea_etiquetas",
  "recordatorios", "comentarios", "plantillas", "filtros"];

async function respaldo() {
  const datos: Record<string, unknown[]> = {};
  for (const t of TABLAS) {
    const filas: unknown[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await sb.from(t).select("*").range(desde, desde + 999);
      if (error) throw new Error(`${t}: ${error.message}`);
      filas.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    datos[t] = filas;
  }
  const hoy = new Date().toISOString().slice(0, 10);
  const cuerpo = JSON.stringify({ fecha: new Date().toISOString(), version: 3, datos });
  // Comprimido con gzip: pesa unas 6 veces menos (la app lo descomprime al descargarlo)
  const gz = await new Response(new Blob([cuerpo]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer();
  const archivo = `respaldo-${hoy}.json.gz`;
  const { error } = await sb.storage.from("respaldos").upload(archivo, new Blob([gz], { type: "application/gzip" }), { upsert: true, contentType: "application/gzip" });
  if (error) throw new Error(error.message);
  const { data: lista } = await sb.storage.from("respaldos").list("", { limit: 200, sortBy: { column: "name", order: "desc" } });
  const viejos = (lista ?? []).filter((f) => f.name.startsWith("respaldo-")).slice(14).map((f) => f.name);
  if (viejos.length) await sb.storage.from("respaldos").remove(viejos);
  await sb.from("actividad").delete().lt("creado", new Date(Date.now() - 180 * 864e5).toISOString());
  return Response.json({ ok: true, archivo, bytes: cuerpo.length, comprimido: gz.byteLength, borrados: viejos.length });
}

// ---------------------------------------------------------------------
// 3) Calendario ICS (solo lectura) para suscribirse desde Google/Outlook
// ---------------------------------------------------------------------
const esc = (s: string) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const plegar = (l: string) => { const out: string[] = []; while (l.length > 74) { out.push(l.slice(0, 74)); l = " " + l.slice(74); } out.push(l); return out.join("\r\n"); };
const d8 = (iso: string) => iso.replace(/-/g, "");

async function calendario(token: string) {
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("Enlace no válido", { status: 404 });
  const { data: tk } = await sb.from("calendario_tokens").select("usuario_id").eq("token", token).maybeSingle();
  if (!tk) return new Response("Enlace no válido o renovado", { status: 404 });
  const uid = tk.usuario_id;
  const desde = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const [{ data: asignadas }, { data: propias }, { data: proyectos }, { data: extra }] = await Promise.all([
    sb.from("tareas").select("*").eq("asignado_a", uid).not("fecha_limite", "is", null).gte("fecha_limite", desde),
    sb.from("tareas").select("*").eq("creado_por", uid).is("asignado_a", null).not("fecha_limite", "is", null).gte("fecha_limite", desde),
    sb.from("proyectos").select("id,nombre"),
    sb.from("tarea_asignados").select("tarea_id").eq("usuario_id", uid),
  ]);
  const ids = (extra ?? []).map((x) => x.tarea_id);
  const { data: compartidas } = ids.length
    ? await sb.from("tareas").select("*").in("id", ids).not("fecha_limite", "is", null).gte("fecha_limite", desde)
    : { data: [] };
  const nombreProy = new Map((proyectos ?? []).map((p) => [p.id, p.nombre]));
  const tareas = [...new Map([...(asignadas ?? []), ...(propias ?? []), ...(compartidas ?? [])].map((t) => [t.id, t])).values()];
  const ahora = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//App de Tareas//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Mis tareas", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const t of tareas) {
    const hecha = t.estado === "completada";
    lineas.push("BEGIN:VEVENT", `UID:${t.id}@app-tareas`, `DTSTAMP:${ahora}`);
    if (t.hora) {
      const [h, m] = String(t.hora).split(":").map(Number);
      const ini = new Date(`${t.fecha_limite}T00:00:00Z`); ini.setUTCHours(h, m);
      const fin = new Date(ini.getTime() + (t.duracion_min || 30) * 60000);
      const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").slice(0, 15); // hora local "flotante"
      lineas.push(`DTSTART:${f(ini)}`, `DTEND:${f(fin)}`);
    } else {
      const sig = new Date(`${t.fecha_limite}T00:00:00Z`); sig.setUTCDate(sig.getUTCDate() + 1);
      lineas.push(`DTSTART;VALUE=DATE:${d8(t.fecha_limite)}`, `DTEND;VALUE=DATE:${d8(sig.toISOString().slice(0, 10))}`);
    }
    const proy = t.proyecto_id ? nombreProy.get(t.proyecto_id) : "";
    lineas.push(plegar(`SUMMARY:${esc((hecha ? "✓ " : "") + t.titulo + (proy ? ` [${proy}]` : ""))}`));
    if (t.descripcion) lineas.push(plegar(`DESCRIPTION:${esc(t.descripcion)}`));
    lineas.push(plegar(`URL:${APP_URL}#t/${t.id}`), "STATUS:CONFIRMED", "END:VEVENT");
  }
  lineas.push("END:VCALENDAR");
  return new Response(lineas.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "max-age=900" },
  });
}

// ---------------------------------------------------------------------
// 4) Gestión de usuarios (solo administradores, con su sesión)
// ---------------------------------------------------------------------
const resp = (cuerpo: unknown, status = 200) => Response.json(cuerpo, { status, headers: CORS });

async function usuarios(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: quien } = await sb.auth.getUser(token);
  if (!quien?.user) return resp({ error: "Sesión no válida" }, 401);
  const { data: yo } = await sb.from("perfiles").select("rol,equipo_id").eq("id", quien.user.id).single();
  if (yo?.rol !== "admin") return resp({ error: "Solo un administrador puede gestionar usuarios" }, 403);
  // v3.33: cada administrador solo ve y maneja a las personas de su equipo
  const { data: mios } = await sb.from("perfiles").select("id").eq("equipo_id", yo.equipo_id);
  const delEquipo = new Set((mios ?? []).map((x) => x.id as string));

  const b = await req.json().catch(() => ({}));
  const op = String(b.op ?? "");

  if (op === "listar") {
    const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return resp({ error: error.message }, 400);
    return resp({ usuarios: data.users.filter((u) => delEquipo.has(u.id)).map((u) => ({
      id: u.id, email: u.email, confirmado: !!u.email_confirmed_at, ultimo: u.last_sign_in_at, creado: u.created_at,
    })) });
  }
  if (op === "crear") {
    const email = String(b.email ?? "").trim().toLowerCase(), nombre = String(b.nombre ?? "").trim();
    const rol = ["admin", "miembro", "invitado"].includes(b.rol) ? b.rol : "miembro";
    if (!email || !nombre) return resp({ error: "Falta el nombre o el correo" }, 400);
    if (String(b.clave ?? "").length < 6) return resp({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
    const { data: eq } = await sb.from("equipos").select("max_personas").eq("id", yo.equipo_id).single();
    if (delEquipo.size >= (eq?.max_personas ?? 7)) return resp({ error: `El equipo está lleno (${delEquipo.size} de ${eq?.max_personas ?? 7} personas)` }, 400);
    // Invitación de un solo uso: la base mete a la persona en este equipo al crear su perfil
    const invitacion = crypto.randomUUID().replace(/-/g, "");
    await sb.from("invitaciones").insert({ codigo: invitacion, equipo_id: yo.equipo_id, creado_por: quien.user.id, un_uso: true });
    const { data, error } = await sb.auth.admin.createUser({ email, password: b.clave, email_confirm: true, user_metadata: { nombre, invitacion } });
    if (error) return resp({ error: error.message.includes("already") ? "Ese correo ya tiene cuenta" : error.message }, 400);
    const id = data.user!.id;
    await sb.from("perfiles").update({ nombre, rol }).eq("id", id);
    const proyectos: string[] = Array.isArray(b.proyectos) ? b.proyectos : [];
    if (proyectos.length) await sb.from("proyecto_miembros").insert(proyectos.map((p) => ({ proyecto_id: p, usuario_id: id })));
    return resp({ ok: true, id });
  }
  const id = String(b.id ?? "");
  if (!id) return resp({ error: "Falta el usuario" }, 400);
  if (!delEquipo.has(id)) return resp({ error: "Esa persona no es de tu equipo" }, 403);
  if (op === "eliminar") {
    if (id === quien.user.id) return resp({ error: "No puedes eliminar tu propia cuenta" }, 400);
    const { data: obj } = await sb.from("perfiles").select("rol").eq("id", id).single();
    if (obj?.rol === "admin") {
      const { count } = await sb.from("perfiles").select("id", { count: "exact", head: true }).eq("rol", "admin").eq("equipo_id", yo.equipo_id);
      if ((count ?? 0) <= 1) return resp({ error: "No puedes eliminar al único administrador" }, 400);
    }
    // v3.99: antes de quitarla, sus archivos de Google Drive se copian al Drive del administrador
    let respaldo: { copiados: number; fallidos: string[] } | null = null;
    const { count: nArch } = await sb.from("drive_archivos").select("id", { count: "exact", head: true }).eq("duenio_id", id);
    if (nArch) {
      try { respaldo = await driveRespaldar(id, quien.user.id); }
      catch (e) { if (!b.sin_respaldo) return resp({ error: String((e as Error).message ?? e), respaldo_pendiente: nArch }, 409); }
      if (respaldo?.fallidos.length && !b.sin_respaldo)
        return resp({ error: `No se pudieron respaldar ${respaldo.fallidos.length} de ${nArch} archivos (${respaldo.fallidos.slice(0, 3).join(", ")}). La persona sigue en el equipo.`, respaldo }, 409);
    }
    const { error } = await sb.auth.admin.deleteUser(id);
    return error ? resp({ error: error.message }, 400) : resp({ ok: true, respaldo });
  }
  if (op === "clave") {
    if (String(b.clave ?? "").length < 6) return resp({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
    const { error } = await sb.auth.admin.updateUserById(id, { password: b.clave });
    return error ? resp({ error: error.message }, 400) : resp({ ok: true });
  }
  if (op === "confirmar") {
    const { error } = await sb.auth.admin.updateUserById(id, { email_confirm: true });
    return error ? resp({ error: error.message }, 400) : resp({ ok: true });
  }
  return resp({ error: "Operación desconocida" }, 400);
}

// ---------------------------------------------------------------------
// 5) Integraciones: Freedcamp → «Posibles tareas»
//    La llave de cada persona está cifrada en Vault; solo esta función la lee
//    (credenciales_integraciones, permitido solo a service_role).
//    ?accion=sincronizar (cron cada 15 min, con CRON_SECRET) → todas las conexiones
//    ?accion=sincronizar_mio (POST desde la app con la sesión) → solo las de esa persona
// ---------------------------------------------------------------------
const FREEDCAMP = "https://freedcamp.com/api/v1/";
type Credencial = { llave: string; secreto?: string | null };

async function hmacSha1Hex(clave: string, texto: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(clave), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const firma = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto));
  return [...new Uint8Array(firma)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Llave segura: api_key + timestamp + hash = HMAC-SHA1(api_key + timestamp, api_secret).
// Llave sin secreto (no segura): solo api_key (Freedcamp las vence a los 30 días).
class ErrorFC extends Error { constructor(m: string, public codigo = 0) { super(m); } }
async function urlFreedcamp(ruta: string, cred: Credencial, params: Record<string, string> = {}) {
  const u = new URL(FREEDCAMP + ruta);
  for (const [k, v] of Object.entries(params)) u.searchParams.append(k, v);
  u.searchParams.set("api_key", cred.llave);
  if (cred.secreto) {
    const ts = String(Math.floor(Date.now() / 1000));
    u.searchParams.set("timestamp", ts);
    u.searchParams.set("hash", await hmacSha1Hex(cred.secreto, cred.llave + ts));
  }
  return u;
}
async function respuestaFreedcamp(r: Response) {
  const j = await r.json().catch(() => ({}));
  const codigo = Number(j.http_code) >= 400 ? Number(j.http_code) : r.status;
  if (!r.ok || (j.http_code && j.http_code >= 400)) {
    const motivo = j.msg || j.error || r.statusText || "sin respuesta";
    if (codigo === 401) throw new ErrorFC(`Freedcamp no aceptó la llave (${motivo}). Revisa que la API key y el secret estén bien copiados.`, codigo);
    if (codigo === 403) throw new ErrorFC(`Freedcamp no dio permiso (${motivo}).`, codigo);
    throw new ErrorFC(`Freedcamp respondió ${codigo}: ${motivo}`, codigo);
  }
  return j.data ?? j;
}
async function freedcamp(ruta: string, cred: Credencial, params: Record<string, string> = {}) {
  const u = await urlFreedcamp(ruta, cred, params);
  return respuestaFreedcamp(await fetch(u, { headers: { "X-API-KEY": cred.llave, Accept: "application/json" } }));
}
// Crear o cambiar en Freedcamp: datos en JSON (o formulario cuando va un archivo); la llave va en la URL
async function freedcampPost(ruta: string, cred: Credencial, datos: Record<string, unknown> | FormData) {
  const u = await urlFreedcamp(ruta, cred), form = datos instanceof FormData;
  return respuestaFreedcamp(await fetch(u, {
    method: "POST", body: form ? datos : JSON.stringify(datos),
    headers: { "X-API-KEY": cred.llave, Accept: "application/json", ...(form ? {} : { "Content-Type": "application/json" }) },
  }));
}

const limpiarHtml = (s: unknown) => String(s ?? "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li)>/gi, "\n").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\n{3,}/g, "\n\n").trim();
// Fecha: usa due_date (AAAA-MM-DD) si viene; si no, el timestamp (segundos) como fecha UTC
const aFecha = (s: unknown, ts: unknown) =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10)
    : ts && Number(ts) > 0 ? new Date(Number(ts) * 1000).toISOString().slice(0, 10) : null;
// Prioridad de Freedcamp (3 alta, 2 media, 1 baja, 0 ninguna) → la de la app (2 alta, 3 media, 4 normal)
const PRIORIDAD_FC: Record<number, number> = { 3: 2, 2: 3 };

async function sincronizarFreedcamp(usuario_id: string, cred: Credencial, alcance: string, avisarNuevas: boolean) {
  const sesion = await freedcamp("sessions/current", cred);
  const yo = sesion?.user_id;
  const proyectos = new Map<string, string>((sesion?.projects ?? []).map((p: Record<string, unknown>) => [String(p.project_id), String(p.project_name ?? "")]));
  const { tareas, completo } = await tareasAbiertasFC(cred, alcance, yo);

  const { data: previas } = await sb.from("sugerencias").select("id,externo_id,estado,tarea_id,comentarios_fc,proyecto_externo_id")
    .eq("usuario_id", usuario_id).eq("origen", "freedcamp");
  const prev = new Map((previas ?? []).map((x) => [x.externo_id, x]));
  const vistos = new Set<string>();
  const nuevas: Record<string, unknown>[] = [], cambios: Record<string, unknown>[] = [];
  const ahora = new Date().toISOString();
  for (const t of tareas) {
    const ext = String(t.id ?? ""); if (!ext || vistos.has(ext)) continue;
    vistos.add(ext);
    const enlace = typeof t.url === "string" && t.url ? (t.url.startsWith("http") ? t.url : "https://freedcamp.com" + t.url) : null;
    const fila = {
      usuario_id, origen: "freedcamp", externo_id: ext,
      titulo: String(t.title ?? "").trim().slice(0, 300) || "(sin título)",
      descripcion: limpiarHtml(t.description).slice(0, 1500),
      fecha_limite: aFecha(t.due_date, t.due_ts), fecha_inicio: aFecha(t.start_date, t.start_ts),
      prioridad: PRIORIDAD_FC[Number(t.priority)] ?? 4,
      proyecto_externo: proyectos.get(String(t.project_id)) || null,
      asignado_externo: (t.assigned_to_fullname as string) || null,
      enlace, actualizado: ahora,
    };
    const p = prev.get(ext);
    if (!p) nuevas.push(fila);
    else if (p.estado === "nueva") cambios.push({ ...fila, id: p.id });
  }
  if (nuevas.length) { const { error } = await sb.from("sugerencias").insert(nuevas); if (error) throw new Error(error.message); }
  if (cambios.length) { const { error } = await sb.from("sugerencias").upsert(cambios); if (error) throw new Error(error.message); }
  // Las que ya se cerraron o borraron en Freedcamp salen de «Posibles tareas»
  if (completo) {
    const quitar = (previas ?? []).filter((x) => x.estado === "nueva" && !vistos.has(x.externo_id)).map((x) => x.id);
    if (quitar.length) await sb.from("sugerencias").delete().in("id", quitar);
  }
  // Comentarios de Freedcamp → chat de las tareas enlazadas (si falla, las posibles tareas igual quedan)
  let comentarios = 0, errorComentarios: string | null = null;
  try {
    const r = await traerComentariosFC(cred, tareas, (previas ?? []) as Previa[]);
    comentarios = r.traidos;
    if (r.fallo) errorComentarios = "No se pudieron traer los comentarios de " + r.fallo;
  } catch (e) { errorComentarios = "No se pudieron traer los comentarios: " + String((e as Error).message ?? e).slice(0, 200); }
  await sb.from("integraciones").update({ ultimo_sync: ahora, ultimo_error: errorComentarios, total: vistos.size, externo_usuario_id: yo ? String(yo) : null })
    .eq("usuario_id", usuario_id).eq("servicio", "freedcamp");
  if (avisarNuevas && nuevas.length) {
    await sb.from("notificaciones").insert({
      usuario_id, tipo: "sugerencia",
      titulo: `📥 ${nuevas.length === 1 ? "1 posible tarea nueva" : `${nuevas.length} posibles tareas nuevas`} de Freedcamp`,
      cuerpo: nuevas.slice(0, 4).map((x) => x.titulo).join(" · ").slice(0, 180),
    });
  }
  return { total: vistos.size, nuevas: nuevas.length, comentarios };
}

// Solo tareas abiertas: 0 = sin empezar, 2 = en progreso
async function tareasAbiertasFC(cred: Credencial, alcance: string, yo: unknown) {
  const params: Record<string, string> = { "status[0]": "0", "status[1]": "2", limit: "200" };
  if (alcance !== "todas" && yo) params["assigned_to_id[0]"] = String(yo);
  const tareas: Record<string, unknown>[] = [];
  let completo = false;
  for (let pagina = 0, offset = 0; pagina < 10; pagina++, offset += 200) {
    const d = await freedcamp("tasks", cred, { ...params, offset: String(offset) });
    const lote = (d?.tasks ?? []) as Record<string, unknown>[];
    tareas.push(...lote);
    if (!d?.meta?.has_more || lote.length < 200) { completo = true; break; }
  }
  return { tareas, completo };
}

// v4.2 · Cada minuto: solo los comentarios nuevos de las tareas ENLAZADAS (antes esperaban la sincronización de cada 15 min).
//   Por conexión: 1 consulta a la lista de tareas (trae cuántos comentarios tiene cada una) y solo pide el detalle de las que cambiaron.
async function fcComentariosAlMinuto() {
  const inicio = Date.now();
  const { data: conexiones, error } = await sb.rpc("credenciales_integraciones", {});
  if (error) throw new Error(error.message);
  for (const c of (conexiones ?? []).filter((x: Record<string, string>) => x.servicio === "freedcamp")) {
    if (Date.now() - inicio > 25000) break;   // no alargar el aviso de cada minuto
    try {
      const { data: previas } = await sb.from("sugerencias").select("id,externo_id,estado,tarea_id,comentarios_fc,proyecto_externo_id")
        .eq("usuario_id", c.usuario_id).eq("origen", "freedcamp").eq("estado", "creada").not("tarea_id", "is", null);
      if (!previas?.length) continue;   // sin tareas enlazadas no hay nada que revisar
      const { data: i } = await sb.from("integraciones").select("externo_usuario_id").eq("usuario_id", c.usuario_id).eq("servicio", "freedcamp").maybeSingle();
      const cred = { llave: c.llave, secreto: c.secreto };
      const { tareas } = await tareasAbiertasFC(cred, c.alcance, i?.externo_usuario_id ?? null);
      const r = await traerComentariosFC(cred, tareas, previas as Previa[]);
      if (r.fallo) console.error("Freedcamp comentarios:", r.fallo);
    } catch (e) { console.error("Freedcamp comentarios:", (e as Error).message); }
  }
}

async function sincronizarTodo(soloUsuario: string | null, avisarNuevas: boolean) {
  const { data: conexiones, error } = await sb.rpc("credenciales_integraciones", soloUsuario ? { solo_usuario: soloUsuario } : {});
  if (error) throw new Error(error.message);
  const resultados: Record<string, unknown>[] = [];
  for (const c of conexiones ?? []) {
    try {
      if (c.servicio === "freedcamp") {
        resultados.push({ servicio: c.servicio, ...(await sincronizarFreedcamp(c.usuario_id, { llave: c.llave, secreto: c.secreto }, c.alcance, avisarNuevas)) });
      }
    } catch (e) {
      const msg = String((e as Error).message ?? e).slice(0, 300);
      await sb.from("integraciones").update({ ultimo_sync: new Date().toISOString(), ultimo_error: msg })
        .eq("usuario_id", c.usuario_id).eq("servicio", c.servicio);
      resultados.push({ servicio: c.servicio, error: msg });
    }
  }
  return resultados;
}

// Botón «Sincronizar ahora» y prueba al conectar (con la sesión de la persona)
async function sincronizarMio(req: Request) {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: quien } = await sb.auth.getUser(token);
  if (!quien?.user) return resp({ error: "Sesión no válida" }, 401);
  return resp({ resultados: await sincronizarTodo(quien.user.id, false) });
}

// ---------------------------------------------------------------------
// v4.2 · Crear en Freedcamp una tarea hecha en la app (con la llave de Freedcamp de quien la crea).
//   Queda enlazada igual que las que vienen de «Posibles tareas»: se guarda como sugerencia «creada»
//   y la base pone tareas.freedcamp_id; desde ahí los cambios y mensajes marcados se copian solos.
async function fcCredDe(uid: string): Promise<Credencial | null> {
  const { data } = await sb.rpc("credenciales_integraciones", {});
  const c = (data ?? []).find((x: Record<string, string>) => x.servicio === "freedcamp" && x.usuario_id === uid);
  return c ? { llave: c.llave, secreto: c.secreto } : null;
}
async function fcProyectos(req: Request) {
  const uid = await usuarioDe(req); if (!uid) return resp({ error: "Sesión no válida" }, 401);
  const cred = await fcCredDe(uid); if (!cred) return resp({ error: "Conecta tu Freedcamp en «Posibles tareas»" }, 400);
  try {
    const sesion = await freedcamp("sessions/current", cred);
    const proyectos = ((sesion?.projects ?? []) as Record<string, unknown>[])
      .map((x) => ({ id: String(x.project_id ?? x.id ?? ""), nombre: String(x.project_name ?? x.name ?? "Proyecto"), grupo: String(x.group_name ?? "") }))
      .filter((x) => x.id).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    return resp({ proyectos });
  } catch (e) { return resp({ error: (e as Error).message }, 400); }
}
async function fcCrear(req: Request) {
  const uid = await usuarioDe(req); if (!uid) return resp({ error: "Sesión no válida" }, 401);
  const b = await req.json().catch(() => ({}));
  const vis = await tareaVisible(uid, String(b.tarea_id ?? "")); if (!vis) return resp({ error: "No tienes acceso a esa tarea" }, 403);
  const { data: t } = await sb.from("tareas").select("id,titulo,descripcion,fecha_limite,fecha_inicio,prioridad,freedcamp_id").eq("id", vis.id).maybeSingle();
  if (!t) return resp({ error: "No se encontró la tarea" }, 404);
  if (t.freedcamp_id) return resp({ error: "Esta tarea ya está enlazada con Freedcamp" }, 409);
  const cred = await fcCredDe(uid); if (!cred) return resp({ error: "Conecta tu Freedcamp en «Posibles tareas»" }, 400);
  const pid = String(b.proyecto_id ?? "");
  try {
    const sesion = await freedcamp("sessions/current", cred);
    const pr = ((sesion?.projects ?? []) as Record<string, unknown>[]).find((x) => String(x.project_id ?? x.id) === pid);
    if (!pr) return resp({ error: "Ese proyecto de Freedcamp no está en tu cuenta" }, 400);
    const prio = ({ 1: 3, 2: 3, 3: 2 } as Record<number, number>)[Number(t.prioridad)] ?? 0;
    const datos: Record<string, unknown> = { project_id: /^\d+$/.test(pid) ? Number(pid) : pid, title: String(t.titulo).slice(0, 300),
      description: t.descripcion ? textoAHtml(String(t.descripcion)) : "", priority: prio };
    if (t.fecha_limite) datos.due_date = String(t.fecha_limite).slice(0, 10);
    if (t.fecha_inicio) datos.start_date = String(t.fecha_inicio).slice(0, 10);
    const d = await freedcampPost("tasks", cred, datos);
    const nt = (d?.tasks?.[0] ?? d?.task ?? d) as Record<string, unknown>;
    const ext = String(nt?.id ?? "");
    if (!ext || ext === "undefined") throw new Error("Freedcamp no devolvió el número de la tarea nueva");
    const enlace = typeof nt.url === "string" && nt.url ? (nt.url.startsWith("http") ? nt.url : "https://freedcamp.com" + nt.url) : null;
    const { error } = await sb.from("sugerencias").upsert({ usuario_id: uid, origen: "freedcamp", externo_id: ext, titulo: String(t.titulo).slice(0, 300),
      descripcion: String(t.descripcion ?? "").slice(0, 1500), fecha_limite: t.fecha_limite, fecha_inicio: t.fecha_inicio, prioridad: t.prioridad ?? 4,
      proyecto_externo: String(pr.project_name ?? pr.name ?? ""), proyecto_externo_id: pid, enlace, estado: "creada", tarea_id: t.id,
      comentarios_fc: 0, actualizado: new Date().toISOString() }, { onConflict: "usuario_id,origen,externo_id" });
    if (error) throw new Error(`Se creó en Freedcamp pero no se pudo enlazar: ${error.message}`);
    return resp({ ok: true, freedcamp_id: ext, enlace, proyecto: pr.project_name ?? pr.name ?? "" });
  } catch (e) { return resp({ error: (e as Error).message }, 400); }
}

// 6) Freedcamp en los dos sentidos (v3.15)
//    · App → Freedcamp: los mensajes que alguien marca con «↗ Freedcamp» (texto, fotos y archivos)
//      y los cambios de la tarea (hecha / en proceso, título, prioridad, fechas). La base los deja
//      en freedcamp_salida y pide ?accion=freedcamp al instante; la llamada de cada minuto reintenta.
//    · Freedcamp → app: en cada revisión (cada 5 min) llegan al chat los comentarios nuevos
//      de las tareas enlazadas.
//    Se publica con la llave de quien escribió (si conectó su Freedcamp); si no, con la de quien
//    importó la tarea y el nombre de quien lo escribió al inicio.
// ---------------------------------------------------------------------
class SinReintento extends Error {}
type Previa = { id: string; externo_id: string; estado: string; tarea_id: string | null; comentarios_fc: number | null; proyecto_externo_id: string | null };
type Salida = { id: number; tipo: "comentario" | "tarea"; tarea_id: string; comentario_id: string | null; autor_id: string | null; cambios: Record<string, unknown> | null; intentos: number };
type Enlace = { usuario_id: string; externo_id: string; proyecto_externo_id: string | null };

const escaparHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const textoAHtml = (s: string) => escaparHtml(s).replace(/\r?\n/g, "<br>");
// Para reconocer un mensaje que ya mandamos (si Freedcamp no devolvió su número)
const normalizar = (s: unknown) => String(s ?? "").replace(/^.*\(desde la app Tareas\):\s*/s, "").replace(/\s+/g, " ").trim().toLowerCase();

async function freedcampAlMinuto() {
  try {
    const { data, error } = await sb.from("freedcamp_salida").select("id").in("estado", ["pendiente", "enviando"])
      .lte("proximo", new Date().toISOString()).limit(1);
    if (!error && data?.length) await procesarSalidaFreedcamp();
  } catch (e) { console.warn("Freedcamp:", (e as Error).message); }
}

async function procesarSalidaFreedcamp() {
  const { data: filas, error } = await sb.rpc("tomar_salida_freedcamp", { limite: 30 });
  if (error) throw new Error(error.message);
  if (!filas?.length) return { enviados: 0, errores: 0 };
  const { data: conexiones, error: e2 } = await sb.rpc("credenciales_integraciones", {});
  if (e2) throw new Error(e2.message);
  const llaves = new Map<string, Credencial>((conexiones ?? []).filter((c: Record<string, string>) => c.servicio === "freedcamp")
    .map((c: Record<string, string>) => [c.usuario_id, { llave: c.llave, secreto: c.secreto }]));
  let enviados = 0, errores = 0;
  for (const f of (filas as Salida[]).sort((a, b) => a.id - b.id)) {
    let enl: Enlace | null = null;
    try {
      // El enlace que vale es la «posible tarea» que se convirtió en esta tarea (no se puede inventar desde la app)
      const { data } = await sb.from("sugerencias").select("usuario_id,externo_id,proyecto_externo_id")
        .eq("tarea_id", f.tarea_id).eq("origen", "freedcamp").eq("estado", "creada").limit(1);
      enl = (data?.[0] as Enlace) ?? null;
      if (!enl) throw new SinReintento("La tarea ya no está enlazada con Freedcamp");
      const opciones: { cred: Credencial; propia: boolean }[] = [];
      if (f.autor_id && llaves.has(f.autor_id)) opciones.push({ cred: llaves.get(f.autor_id)!, propia: true });
      if (enl.usuario_id !== f.autor_id && llaves.has(enl.usuario_id)) opciones.push({ cred: llaves.get(enl.usuario_id)!, propia: false });
      if (!opciones.length) throw new SinReintento("Nadie con Freedcamp conectado puede publicar en esta tarea. Conéctalo en Posibles tareas.");
      let ultimo: unknown = null, hecho = false;
      for (const o of opciones) {
        try {
          if (f.tipo === "comentario") await publicarComentarioFC(f, enl, o.cred, !o.propia);
          else await freedcampPost(`tasks/${enl.externo_id}`, o.cred, f.cambios ?? {});
          hecho = true; break;
        } catch (e) {
          ultimo = e;
          // Con la llave propia sin permiso en ese proyecto se intenta con la de quien importó la tarea
          if (!(e instanceof ErrorFC && [401, 403, 404].includes(e.codigo))) throw e;
        }
      }
      if (!hecho) throw ultimo;
      await sb.from("freedcamp_salida").update({ estado: "enviado", enviado: new Date().toISOString(), error: null }).eq("id", f.id);
      enviados++;
    } catch (e) {
      errores++;
      const msg = String((e as Error)?.message ?? e).slice(0, 300);
      const final = e instanceof SinReintento || f.intentos >= 5;
      await sb.from("freedcamp_salida").update({
        estado: final ? "error" : "pendiente", error: msg,
        proximo: new Date(Date.now() + Math.min(60, 2 ** f.intentos) * 60000).toISOString(),
      }).eq("id", f.id);
      if (f.tipo === "comentario" && f.comentario_id) {
        await sb.from("comentarios").update({ fc_estado: final ? "error" : "pendiente", fc_error: final ? msg : null }).eq("id", f.comentario_id);
      } else if (final && enl) {
        // Un cambio de tarea que no se pudo copiar se ve en «Posibles tareas» de quien la importó
        await sb.from("integraciones").update({ ultimo_error: "No se pudo copiar un cambio a Freedcamp: " + msg })
          .eq("usuario_id", enl.usuario_id).eq("servicio", "freedcamp");
      }
    }
  }
  await sb.from("freedcamp_salida").delete().eq("estado", "enviado").lt("enviado", new Date(Date.now() - 30 * 864e5).toISOString());
  return { enviados, errores };
}

async function publicarComentarioFC(f: Salida, enl: Enlace, cred: Credencial, conNombre: boolean) {
  const { data: filas } = await sb.from("comentarios").select("id,tarea_id,texto,autor_id,foto_path,archivo_nombre,archivo_tipo,freedcamp_id")
    .eq("id", f.comentario_id).limit(1);
  const c = filas?.[0];
  if (!c) throw new SinReintento("El mensaje ya no existe");
  if (c.freedcamp_id) return;   // ya está en Freedcamp
  let html = textoAHtml(c.texto ?? ""), aviso: string | null = null;
  const adjuntos: string[] = [];
  if (c.foto_path) {
    const nombre = c.archivo_nombre || String(c.foto_path).split("/").pop() || "archivo";
    try { adjuntos.push(await subirArchivoFC(c, enl, cred, nombre)); }
    catch (e) {
      aviso = "El archivo no se pudo subir a Freedcamp: " + String((e as Error).message ?? e).slice(0, 200);
      html += `${html ? "<br>" : ""}📎 ${escaparHtml(nombre)} <i>(está en la app Tareas)</i>`;
    }
    if (!html) html = `📎 ${escaparHtml(nombre)}`;
  }
  if (conNombre) {
    const { data: p } = await sb.from("perfiles").select("nombre").eq("id", c.autor_id).limit(1);
    html = `<b>${escaparHtml(p?.[0]?.nombre || "Alguien")}</b> (desde la app Tareas):<br>${html}`;
  }
  // app_id 2 = tareas (APP_TODOS); attached_ids = archivos subidos antes con temporary=1
  const d = await freedcampPost("comments", cred, {
    item_id: enl.externo_id, app_id: "2", description: html,
    ...(adjuntos.length ? { attached_ids: adjuntos.map((x) => (/^\d+$/.test(x) ? Number(x) : x)) } : {}),
  });
  // Ya se publicó: de aquí en adelante nada debe provocar que se vuelva a mandar
  const nuevo = d?.comments?.[0]?.id ?? d?.comment?.id ?? d?.id ?? null;
  const cambios = { freedcamp_id: nuevo != null ? String(nuevo) : null, fc_estado: "enviado", fc_error: aviso };
  for (let i = 0; i < 2; i++) {
    const { error } = await sb.from("comentarios").update(cambios).eq("id", c.id);
    if (!error) break;
    // Si la revisión de cada 5 min ya lo trajo como comentario de Freedcamp, se quita esa copia
    if (error.code === "23505" && nuevo != null)
      await sb.from("comentarios").delete().eq("tarea_id", c.tarea_id).eq("freedcamp_id", String(nuevo)).eq("origen", "freedcamp");
    else console.warn("Freedcamp: no se marcó el mensaje como enviado:", error.message);
  }
}

async function subirArchivoFC(c: Record<string, string>, enl: Enlace, cred: Credencial, nombre: string) {
  const { data: blob, error } = await sb.storage.from("fotos").download(c.foto_path);
  if (error || !blob) throw new Error("no se pudo leer el archivo en la app");
  if (blob.size > 20 * 1024 * 1024) throw new Error("pesa más de 20 MB");
  let proyecto = enl.proyecto_externo_id;
  if (!proyecto) {
    const d = await freedcamp(`tasks/${enl.externo_id}`, cred);
    proyecto = String((d?.tasks?.[0] ?? d?.task ?? d)?.project_id ?? "") || null;
    if (proyecto) await sb.from("sugerencias").update({ proyecto_externo_id: proyecto }).eq("tarea_id", c.tarea_id).eq("origen", "freedcamp");
  }
  const fd = new FormData();
  fd.append("data", JSON.stringify({ ...(proyecto ? { project_id: proyecto } : {}), application_id: 2, temporary: 1 }));
  fd.append("file", new File([blob], nombre, { type: c.archivo_tipo || blob.type || "application/octet-stream" }));
  const d = await freedcampPost("files", cred, fd);
  const id = d?.files?.[0]?.id ?? d?.file?.id ?? d?.id;
  if (id == null) throw new Error("Freedcamp no devolvió el archivo");
  return String(id);
}

// Comentarios nuevos en Freedcamp → chat de la tarea enlazada (solo las tareas abiertas que trajo la revisión)
async function traerComentariosFC(cred: Credencial, tareasFC: Record<string, unknown>[], previas: Previa[]) {
  const porId = new Map(tareasFC.map((t) => [String(t.id), t]));
  const enlazadas = previas.filter((p) => p.estado === "creada" && p.tarea_id && porId.has(p.externo_id));
  if (!enlazadas.length) return { traidos: 0, fallo: null };
  // Las personas de la app que conectaron su Freedcamp salen con su nombre y su foto
  const { data: conex } = await sb.from("integraciones").select("usuario_id,externo_usuario_id").eq("servicio", "freedcamp");
  const deFC = new Map((conex ?? []).filter((x) => x.externo_usuario_id).map((x) => [String(x.externo_usuario_id), x.usuario_id as string]));
  let traidos = 0, fallo: string | null = null;
  for (const p of enlazadas.slice(0, 40)) {
    try {   // si una tarea falla (la borraron, sin permiso…), las demás siguen
      const t = porId.get(p.externo_id)!;
      const cuenta = Number(t.comments_count ?? 0), cambios: Record<string, unknown> = {};
      if (!p.proyecto_externo_id && t.project_id) cambios.proyecto_externo_id = String(t.project_id);
      if (p.comentarios_fc !== cuenta && cuenta === 0) cambios.comentarios_fc = 0;   // no tiene comentarios: no hay nada que pedir
      else if (p.comentarios_fc !== cuenta) {
        const d = await freedcamp(`tasks/${p.externo_id}`, cred);
        const lista = (((d?.tasks?.[0] ?? d?.task ?? d) as Record<string, unknown>)?.comments ?? []) as Record<string, unknown>[];
        const primera = p.comentarios_fc == null;   // la primera vez se traen los anteriores con su fecha (sin avisar)
        const ids = lista.map((x) => String(x.id));
        const conocidos = new Set<string>(), mandados = new Set<string>();
        if (ids.length) {
          const { data: ya } = await sb.from("comentarios").select("freedcamp_id").eq("tarea_id", p.tarea_id).in("freedcamp_id", ids);
          (ya ?? []).forEach((x) => conocidos.add(String(x.freedcamp_id)));
          const { data: sinId } = await sb.from("comentarios").select("texto").eq("tarea_id", p.tarea_id).eq("fc_estado", "enviado").is("freedcamp_id", null);
          (sinId ?? []).forEach((x) => mandados.add(normalizar(x.texto)));
        }
        let recientes = false;
        const { count: saliendo } = await sb.from("freedcamp_salida").select("id", { count: "exact", head: true })
          .eq("tarea_id", p.tarea_id).eq("tipo", "comentario").in("estado", ["pendiente", "enviando"]);
        const filas: Record<string, unknown>[] = [];
        for (const x of lista) {
          const id = String(x.id);
          if (conocidos.has(id)) continue;
          const ts = Number(x.created_ts) * 1000 || Date.now();
          if (saliendo && Date.now() - ts < 120000) { recientes = true; continue; }   // la app está publicando uno: podría ser ese
          const texto = limpiarHtml(x.description_processed ?? x.description);
          if (mandados.has(normalizar(texto))) continue;
          const archivos = ((x.files ?? []) as Record<string, unknown>[])
            .map((a) => `📎 ${a.name ?? a.file_name ?? "archivo"}${typeof a.url === "string" && a.url ? " " + (a.url.startsWith("http") ? a.url : "https://freedcamp.com" + a.url) : ""}`);
          const autor = deFC.get(String(x.created_by_id)) ?? null;   // alguien de la app: sale con su nombre y su foto
          filas.push({
            tarea_id: p.tarea_id, origen: "freedcamp", freedcamp_id: id,
            autor_id: autor,
            autor_externo: autor ? null : String(x.user_full_name ?? "").trim() || "Alguien en Freedcamp",
            texto: [texto, ...archivos].filter(Boolean).join("\n").slice(0, 4000) || "(comentario sin texto)",
            ...(primera ? { creado: new Date(ts).toISOString() } : {}),
          });
        }
        if (filas.length) {
          const { error } = await sb.from("comentarios").upsert(filas, { onConflict: "tarea_id,freedcamp_id", ignoreDuplicates: true });
          if (error) throw new Error(error.message);
          traidos += filas.length;
        }
        if (!recientes) cambios.comentarios_fc = cuenta;   // si quedó alguno muy reciente, se revisa otra vez la próxima
      }
      if (Object.keys(cambios).length) await sb.from("sugerencias").update(cambios).eq("id", p.id);
    } catch (e) {
      fallo ??= `la tarea ${p.externo_id}: ${String((e as Error).message ?? e).slice(0, 200)}`;
    }
  }
  return { traidos, fallo };
}

// ---------------------------------------------------------------------
// 7) Google Calendar en ambos sentidos (v3.90)
//    · Cada persona conecta su cuenta una vez; la app crea en su Google un calendario «Tareas».
//    · App → Google: cada cambio de una tarea entra a gcal_cola; aquí se crea/actualiza/borra su evento.
//    · Google → App: se leen los cambios del calendario «Tareas» (syncToken). Mover o renombrar un evento
//      cambia la tarea; borrarlo la marca como hecha. Los eventos creados a mano en Google no crean tareas.
// ---------------------------------------------------------------------
const GCID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const GCSECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const GCAL = "https://www.googleapis.com/calendar/v3";
const ZONA = "America/El_Salvador";   // UTC-6 todo el año (sin horario de verano)
const REDIR = `${Deno.env.get("SUPABASE_URL")}/functions/v1/rapid-function/gcal-callback`;
// v3.92: además de manejar el calendario «Tareas», puede LEER (no cambiar) los eventos para mostrar las reuniones en la app
const ALCANCE = "openid email https://www.googleapis.com/auth/calendar.app.created https://www.googleapis.com/auth/calendar.events.readonly";

// Supabase muestra como texto las páginas HTML de las funciones: los mensajes se devuelven a la app, que los muestra
const pagina = (titulo: string, texto: string, base = APP_URL) =>
  Response.redirect(`${base}#gcal-error/${encodeURIComponent(`${titulo}. ${texto}`.replace(/<[^>]+>/g, ""))}`, 302);

// v3.99: con &drive=1 también pide Google Drive (solo los archivos que la app crea o que la persona elige);
//        con &vuelta=prueba regresa a la copia de prueba de la app
const ALCANCE_DRIVE = "https://www.googleapis.com/auth/drive.file";
const baseVuelta = (extra: Record<string, unknown> | null | undefined) => (extra?.vuelta === "prueba" ? `${APP_URL}prueba/` : APP_URL);
async function gcalInicio(estado: string, url?: URL) {
  if (!GCID || !GCSECRET) return pagina("Aún no está listo", "El administrador todavía no termina de configurar la conexión con Google Calendar.");
  const { data } = await sb.from("gcal_estados").select("usuario_id").eq("token", estado).gt("expira", new Date().toISOString()).maybeSingle();
  if (!data) return pagina("El enlace venció", "Vuelve a la app y toca otra vez «Conectar Google Calendar».");
  // v4.1: con &elegir=<tarea> abre el selector de Google Drive en página completa (no depende de las cookies del navegador)
  const elegir = /^[0-9a-f-]{36}$/i.test(url?.searchParams.get("elegir") ?? "") ? String(url?.searchParams.get("elegir")) : "";
  const extra = { drive: url?.searchParams.get("drive") === "1", vuelta: url?.searchParams.get("vuelta") === "prueba" ? "prueba" : "", ...(elegir ? { elegir } : {}) };
  if (extra.drive || extra.vuelta || elegir) await sb.from("gcal_estados").update({ extra }).eq("token", estado);
  if (elegir) {
    const { data: g } = await sb.from("google_cal").select("email").eq("usuario_id", data.usuario_id).maybeSingle();
    // Solo el permiso de Drive por archivo; sin «offline»: la conexión guardada de la persona no cambia
    const qe = new URLSearchParams({ client_id: GCID, redirect_uri: REDIR, response_type: "code", scope: ALCANCE_DRIVE,
      access_type: "online", prompt: "consent", trigger_onepick: "true", allow_multiple: "true", state: estado });
    if (g?.email) qe.set("login_hint", String(g.email));
    return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${qe}`, 302);
  }
  const q = new URLSearchParams({ client_id: GCID, redirect_uri: REDIR, response_type: "code", scope: extra.drive ? `${ALCANCE} ${ALCANCE_DRIVE}` : ALCANCE,
    access_type: "offline", prompt: "consent", include_granted_scopes: "true", state: estado });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`, 302);
}

async function gcalCallback(url: URL) {
  const estado = url.searchParams.get("state") ?? "", codigo = url.searchParams.get("code") ?? "";
  const { data: st } = await sb.from("gcal_estados").select("usuario_id,extra").eq("token", estado).gt("expira", new Date().toISOString()).maybeSingle();
  const base = baseVuelta(st?.extra as Record<string, unknown> | null);
  const elegir = String((st?.extra as Record<string, unknown> | null)?.elegir ?? "");
  if (st && elegir) return await driveElegido(url, st.usuario_id as string, elegir, base, estado, codigo);
  if (url.searchParams.get("error")) return Response.redirect(`${base}#gcal-cancelado`, 302);
  if (!st || !codigo) return pagina("El enlace venció", "Vuelve a la app y toca otra vez «Conectar Google Calendar».", base);
  await sb.from("gcal_estados").delete().eq("token", estado);
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    body: new URLSearchParams({ code: codigo, client_id: GCID, client_secret: GCSECRET, redirect_uri: REDIR, grant_type: "authorization_code" }) });
  const tok = await r.json();
  if (!r.ok || !tok.access_token) return pagina("No se pudo conectar", `Google respondió: ${escaparHtml(String(tok.error_description ?? tok.error ?? r.status))}`, base);
  if (!String(tok.scope ?? "").includes("calendar.app.created")) return pagina("Falta un permiso", "Para sincronizar hay que marcar la casilla del calendario en la pantalla de Google. Vuelve a la app e inténtalo otra vez.", base);
  let email = "";
  try { email = JSON.parse(atob(String(tok.id_token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).email ?? ""; } catch { /* sin correo */ }
  const uid = st.usuario_id as string;
  const { data: previo } = await sb.from("google_cal").select("refresh_token,calendario_id").eq("usuario_id", uid).maybeSingle();
  const fila = { usuario_id: uid, email, access_token: tok.access_token, expira: new Date(Date.now() + (tok.expires_in - 60) * 1000).toISOString(),
    refresh_token: tok.refresh_token ?? previo?.refresh_token ?? null, conectado: new Date().toISOString(), error: null, sync_token: null, alcance: String(tok.scope ?? "") };
  if (!fila.refresh_token) return pagina("No se pudo conectar", "Google no entregó el permiso permanente. Vuelve a intentarlo desde la app.", base);
  await sb.from("google_cal").upsert(fila);
  // Calendario «Tareas»: se reutiliza si ya existía y sigue ahí
  let cal = previo?.calendario_id ?? null;
  if (cal) { const g = await fetch(`${GCAL}/calendars/${encodeURIComponent(cal)}`, { headers: { Authorization: `Bearer ${tok.access_token}` } }); if (!g.ok) cal = null; }
  if (!cal) {
    const c = await fetch(`${GCAL}/calendars`, { method: "POST", headers: { Authorization: `Bearer ${tok.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ summary: "Tareas", description: "Tareas de la app (se sincroniza sola en ambos sentidos)", timeZone: ZONA }) });
    const cj = await c.json();
    if (!c.ok) return pagina("No se pudo crear el calendario", escaparHtml(String(cj.error?.message ?? c.status)), base);
    cal = cj.id;
  }
  await sb.from("google_cal").update({ calendario_id: cal }).eq("usuario_id", uid);
  await sb.from("gcal_eventos").delete().eq("usuario_id", uid);
  // Se ponen en cola todas sus tareas con fecha (desde hace 30 días)
  const desde = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const { data: co } = await sb.from("tarea_asignados").select("tarea_id").eq("usuario_id", uid);
  const { data: ts } = await sb.from("tareas").select("id").eq("asignado_a", uid).gte("fecha_limite", desde);
  const ids = [...new Set([...(ts ?? []).map((x) => x.id), ...(co ?? []).map((x) => x.tarea_id)])];
  for (let i = 0; i < ids.length; i += 500) await sb.from("gcal_cola").upsert(ids.slice(i, i + 500).map((id) => ({ tarea_id: id })), { ignoreDuplicates: true });
  try { await gcalAlMinuto(); } catch { /* lo termina el siguiente minuto */ }
  const faltaDrive = (st.extra as Record<string, unknown> | null)?.drive && !String(tok.scope ?? "").includes(ALCANCE_DRIVE);
  return Response.redirect(`${base}#${faltaDrive ? "drive-falta" : "gcal-ok"}`, 302);
}

type CuentaG = { usuario_id: string; email: string | null; refresh_token: string | null; access_token: string | null; expira: string | null; calendario_id: string | null; sync_token: string | null };

async function tokenDe(c: CuentaG): Promise<string | null> {
  if (c.access_token && c.expira && Date.parse(c.expira) > Date.now() + 30000) return c.access_token;
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    body: new URLSearchParams({ client_id: GCID, client_secret: GCSECRET, refresh_token: c.refresh_token ?? "", grant_type: "refresh_token" }) });
  const j = await r.json();
  if (!r.ok) {
    if (j.error === "invalid_grant") {   // quitó el permiso en Google o se venció: hay que volver a conectar
      await sb.from("google_cal").update({ refresh_token: null, access_token: null, error: "Google cerró la conexión: vuelve a conectar" }).eq("usuario_id", c.usuario_id);
      await sb.from("gcal_eventos").delete().eq("usuario_id", c.usuario_id);
    }
    return null;
  }
  c.access_token = j.access_token; c.expira = new Date(Date.now() + (j.expires_in - 60) * 1000).toISOString();
  await sb.from("google_cal").update({ access_token: c.access_token, expira: c.expira, error: null }).eq("usuario_id", c.usuario_id);
  return c.access_token;
}

async function gapi(c: CuentaG, metodo: string, ruta: string, cuerpo?: unknown) {
  const tk = await tokenDe(c); if (!tk) return { ok: false, status: 401, j: {} as Record<string, unknown> };
  const r = await fetch(`${GCAL}${ruta}`, { method: metodo, headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j: j as Record<string, unknown> };
}

const sumarDia = (d: string, n = 1) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const hhmm = (h: string | null) => (h ? String(h).slice(0, 5) : null);
async function firmaDe(o: unknown) {
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(o))));
  return [...b].slice(0, 12).map((x) => x.toString(16).padStart(2, "0")).join("");
}
// Evento que corresponde a la tarea
function eventoDe(t: Record<string, any>, proy: string | null) {
  const hecha = t.estado === "completada";
  const ev: Record<string, unknown> = {
    summary: (hecha ? "✓ " : "") + t.titulo,
    description: `${t.descripcion ? t.descripcion + "\n\n" : ""}${proy ? "📁 " + proy + "\n" : ""}Abrir en la app: ${APP_URL}#t/${t.id}`,
    extendedProperties: { private: { tarea_id: t.id } },
    reminders: { useDefault: false, overrides: [] },   // los avisos ya los da la app
    transparency: "transparent",
  };
  const h = hhmm(t.hora);
  if (h) {
    const ini = `${t.fecha_limite}T${h}:00`;
    const finD = new Date(Date.parse(`${ini}-06:00`) + (t.duracion_min || 60) * 60000);
    const fin = new Date(finD.getTime() - 6 * 3600000).toISOString().slice(0, 19);
    ev.start = { dateTime: ini, timeZone: ZONA }; ev.end = { dateTime: fin, timeZone: ZONA };
  } else {
    ev.start = { date: t.fecha_limite }; ev.end = { date: sumarDia(t.fecha_limite) };
  }
  return ev;
}
// Lo que Google dice del evento, en términos de la tarea (fecha/hora local de El Salvador)
function deEvento(e: Record<string, any>) {
  const titulo = String(e.summary ?? "").replace(/^✓\s*/, "").trim();
  if (e.start?.date) return { titulo, fecha: e.start.date as string, hora: null as string | null, dur: null as number | null };
  const ini = Date.parse(e.start?.dateTime), fin = Date.parse(e.end?.dateTime ?? e.start?.dateTime);
  const loc = new Date(ini - 6 * 3600000).toISOString();
  return { titulo, fecha: loc.slice(0, 10), hora: loc.slice(11, 16), dur: Math.max(5, Math.round((fin - ini) / 60000)) };
}

async function gcalAlMinuto() {
  if (!GCID || !GCSECRET) return;
  const { data: cuentas } = await sb.from("google_cal").select("*").not("refresh_token", "is", null);
  if (!cuentas?.length) { await sb.from("gcal_cola").delete().lt("creado", new Date(Date.now() + 1000).toISOString()); return; }
  const { data: turno } = await sb.rpc("gcal_tomar_turno", { segundos: 55 });
  if (!turno) return;   // ya hay otra revisión trabajando
  try {
    const porId = new Map((cuentas as CuentaG[]).map((c) => [c.usuario_id, c]));
    await gcalEmpujar(porId);
    for (const c of porId.values()) { try { await gcalLeer(c); } catch (e) { console.error("gcalLeer", c.usuario_id, e); } }
  } finally { await sb.rpc("gcal_soltar_turno"); }
}

// App → Google
async function gcalEmpujar(porId: Map<string, CuentaG>) {
  const { data: cola } = await sb.from("gcal_cola").select("tarea_id,creado").order("creado").limit(150);
  if (!cola?.length) return;
  const ids = cola.map((x) => x.tarea_id);
  // Se sacan de la cola antes de procesar: si la tarea cambia mientras tanto, vuelve a entrar
  await sb.from("gcal_cola").delete().in("tarea_id", ids).lte("creado", cola[cola.length - 1].creado);
  const [{ data: ts }, { data: co }, { data: mapas }] = await Promise.all([
    sb.from("tareas").select("id,titulo,descripcion,fecha_limite,hora,duracion_min,estado,archivada,gcal,asignado_a,proyecto_id").in("id", ids),
    sb.from("tarea_asignados").select("tarea_id,usuario_id").in("tarea_id", ids),
    sb.from("gcal_eventos").select("*").in("tarea_id", ids),
  ]);
  const pids = [...new Set((ts ?? []).map((t) => t.proyecto_id).filter(Boolean))];
  const { data: ps } = pids.length ? await sb.from("proyectos").select("id,nombre").in("id", pids) : { data: [] };
  const nombreP = new Map((ps ?? []).map((p) => [p.id, p.nombre]));
  const limite = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  for (const id of ids) {
    const t = (ts ?? []).find((x) => x.id === id);
    const mios = (mapas ?? []).filter((m) => m.tarea_id === id);
    const personas = t ? [...new Set([t.asignado_a, ...(co ?? []).filter((x) => x.tarea_id === id).map((x) => x.usuario_id)].filter(Boolean))] : [];
    const quiere = (u: string) => !!t && porId.has(u) && t.gcal !== false && !!t.fecha_limite && !t.archivada
      && (t.estado !== "completada" || mios.some((m) => m.usuario_id === u)) && (t.fecha_limite >= limite || mios.some((m) => m.usuario_id === u));
    // Quitar donde ya no va (desasignada, sin fecha, archivada, borrada o con «Ver en Google Calendar» apagado)
    for (const m of mios.filter((m) => !personas.includes(m.usuario_id) || !quiere(m.usuario_id))) {
      await sb.from("gcal_eventos").delete().eq("tarea_id", id).eq("usuario_id", m.usuario_id);   // primero se olvida, para que al leer no cuente como «borrada en Google»
      const c = porId.get(m.usuario_id);
      if (c?.calendario_id) await gapi(c, "DELETE", `/calendars/${encodeURIComponent(c.calendario_id)}/events/${encodeURIComponent(m.evento_id)}`);
    }
    // Crear o actualizar donde sí va
    for (const u of personas.filter(quiere)) {
      const c = porId.get(u)!; if (!c.calendario_id) continue;
      const ev = eventoDe(t!, t!.proyecto_id ? nombreP.get(t!.proyecto_id) ?? null : null), firma = await firmaDe(ev);
      const m = mios.find((x) => x.usuario_id === u);
      if (m?.firma === firma) continue;
      const base = `/calendars/${encodeURIComponent(c.calendario_id)}/events`;
      let r = m ? await gapi(c, "PUT", `${base}/${encodeURIComponent(m.evento_id)}`, ev) : null;
      if (!m) {   // ¿ya existe en Google (por ejemplo, se volvió a conectar el mismo calendario)? se reutiliza en vez de duplicar
        const b = await gapi(c, "GET", `${base}?${new URLSearchParams({ privateExtendedProperty: `tarea_id=${id}`, showDeleted: "false", maxResults: "1" })}`);
        const previo = (b.j.items as Record<string, any>[] | undefined)?.[0];
        if (previo?.id) r = await gapi(c, "PUT", `${base}/${encodeURIComponent(previo.id)}`, ev);
      }
      if (!r || r.status === 404 || r.status === 410) r = await gapi(c, "POST", base, ev);
      if (r.ok) await sb.from("gcal_eventos").upsert({ tarea_id: id, usuario_id: u, evento_id: r.j.id, firma, actualizado: r.j.updated });
      else if (r.status !== 401) console.error("gcal push", id, u, r.status, JSON.stringify(r.j).slice(0, 300));
    }
  }
}

// Google → App
async function gcalLeer(c: CuentaG) {
  if (!c.calendario_id) return;
  const base = `/calendars/${encodeURIComponent(c.calendario_id)}/events`;
  let pagina_: string | undefined, sync = c.sync_token, nuevoSync: string | undefined;
  const cambios: Record<string, any>[] = [];
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    const q = new URLSearchParams({ maxResults: "250", showDeleted: "true" });
    if (sync) q.set("syncToken", sync); else q.set("updatedMin", new Date(Date.now() - 864e5).toISOString());
    if (pagina_) q.set("pageToken", pagina_);
    const r = await gapi(c, "GET", `${base}?${q}`);
    if (r.status === 410) { if (!sync) return; sync = null; pagina_ = undefined; cambios.length = 0; await sb.from("google_cal").update({ sync_token: null }).eq("usuario_id", c.usuario_id); continue; }
    if (r.status === 404) { await sb.from("google_cal").update({ calendario_id: null, error: "Se borró el calendario «Tareas» en Google: vuelve a conectar" , refresh_token: null }).eq("usuario_id", c.usuario_id); return; }
    if (!r.ok) return;
    cambios.push(...((r.j.items as Record<string, any>[]) ?? []));
    pagina_ = r.j.nextPageToken as string | undefined; nuevoSync = r.j.nextSyncToken as string | undefined;
    if (!pagina_) break;
  }
  if (cambios.length) {
    const { data: mapas } = await sb.from("gcal_eventos").select("*").eq("usuario_id", c.usuario_id).in("evento_id", cambios.map((e) => e.id));
    for (const e of cambios) {
      const m = (mapas ?? []).find((x) => x.evento_id === e.id);
      if (!m) {
        // v3.92: evento creado a mano en el calendario «Tareas» → nueva tarea de esa persona
        if (e.status === "cancelled" || e.extendedProperties?.private?.tarea_id || e.recurrence || e.recurringEventId || !e.start) continue;
        const d = deEvento(e);
        const { data: nid } = await sb.rpc("gcal_crear", { p_usuario: c.usuario_id, p_titulo: d.titulo, p_desc: e.description ?? null, p_fecha: d.fecha, p_hora: d.hora, p_dur: d.dur });
        if (nid) await sb.from("gcal_eventos").upsert({ tarea_id: nid, usuario_id: c.usuario_id, evento_id: e.id, firma: null, actualizado: e.updated });
        continue;
      }
      if (m.actualizado && e.updated && Date.parse(e.updated) <= Date.parse(m.actualizado)) continue;   // es nuestro propio cambio
      if (e.status === "cancelled") {
        await sb.from("gcal_eventos").delete().eq("tarea_id", m.tarea_id).eq("usuario_id", c.usuario_id);
        await sb.rpc("gcal_aplicar", { p_usuario: c.usuario_id, p_tarea: m.tarea_id, p_titulo: null, p_fecha: null, p_hora: null, p_dur: null, p_completar: true });
        continue;
      }
      const d = deEvento(e);
      const res = await sb.rpc("gcal_aplicar", { p_usuario: c.usuario_id, p_tarea: m.tarea_id, p_titulo: d.titulo, p_fecha: d.fecha, p_hora: d.hora, p_dur: d.dur, p_completar: false });
      // Si no tenía permiso (o falló), se deja la firma vacía: el siguiente minuto devuelve el evento a como está en la app
      await sb.from("gcal_eventos").update({ actualizado: e.updated, firma: res.data === "ok" ? null : "x" }).eq("tarea_id", m.tarea_id).eq("usuario_id", c.usuario_id);
      if (res.data !== "ok") await sb.from("gcal_cola").upsert({ tarea_id: m.tarea_id }, { ignoreDuplicates: true });
    }
  }
  if (nuevoSync && nuevoSync !== c.sync_token) { c.sync_token = nuevoSync; await sb.from("google_cal").update({ sync_token: nuevoSync, ultimo: new Date().toISOString() }).eq("usuario_id", c.usuario_id); }
}

// v3.92 · Reuniones y citas del calendario principal de la persona (solo para verlas en la app)
async function gcalAgenda(req: Request, url: URL) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return resp({ error: "Sesión no válida" }, 401);
  const { data: c } = await sb.from("google_cal").select("*").eq("usuario_id", u.user.id).maybeSingle();
  if (!c?.refresh_token) return resp({ conectado: false, permiso: false, eventos: [] });
  if (!String(c.alcance ?? "").includes("calendar.events.readonly")) return resp({ conectado: true, permiso: false, eventos: [] });
  const desde = String(url.searchParams.get("desde") ?? "").slice(0, 10), hasta = String(url.searchParams.get("hasta") ?? "").slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(desde) || !/^\d{4}-\d\d-\d\d$/.test(hasta)) return resp({ error: "Fechas no válidas" }, 400);
  const q = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", maxResults: "500",
    timeMin: `${desde}T00:00:00-06:00`, timeMax: `${hasta}T23:59:59-06:00` });
  const r = await gapi(c as CuentaG, "GET", `/calendars/primary/events?${q}`);
  if (!r.ok) return resp({ conectado: true, permiso: r.status !== 403, eventos: [] });
  const eventos: Record<string, unknown>[] = [];
  for (const e of (r.j.items as Record<string, any>[]) ?? []) {
    if (e.status === "cancelled") continue;
    const yo = (e.attendees as any[] | undefined)?.find((a) => a.self);
    if (yo?.responseStatus === "declined") continue;   // las que rechazaste no se muestran
    const base = { id: e.id, titulo: e.summary || "(sin título)", lugar: e.location || "", link: e.htmlLink || "" };
    if (e.start?.date) {   // todo el día (puede durar varios días)
      for (let d = e.start.date; d < (e.end?.date ?? sumarDia(e.start.date)) && d <= hasta; d = sumarDia(d))
        if (d >= desde) eventos.push({ ...base, fecha: d, hora: null, fin: null });
    } else {
      const ini = deEvento(e), fin = new Date(Date.parse(e.end?.dateTime ?? e.start.dateTime) - 6 * 3600000).toISOString();
      eventos.push({ ...base, fecha: ini.fecha, hora: ini.hora, fin: fin.slice(11, 16) });
    }
  }
  return resp({ conectado: true, permiso: true, eventos });
}

// ---------------------------------------------------------------------
// 8) v3.99 · Google Drive: los archivos del chat se guardan en el Drive de quien los sube
//    · Permiso drive.file: la app solo ve lo que ella crea o lo que la persona elige (no el resto de su Drive).
//    · Carpetas: «Tareas» → una por proyecto (o «Bandeja»).
//    · Se comparten (solo lectura) con quien creó la tarea, sus asignados y los miembros del proyecto;
//      si cambian las personas, el acceso se ajusta solo (cola drive_cola, cada minuto).
//    · Al quitar a alguien del equipo, sus archivos se copian al Drive del administrador.
// ---------------------------------------------------------------------
const DRIVE = "https://www.googleapis.com/drive/v3";
const DRIVE_UP = "https://www.googleapis.com/upload/drive/v3";
const PICKER_KEY = Deno.env.get("GOOGLE_PICKER_KEY") ?? "";
const PROYECTO_GOOGLE = "572475543533";
type CuentaD = CuentaG & { alcance?: string | null };

async function usuarioDe(req: Request) {
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data } = await sb.auth.getUser(jwt);
  return data?.user?.id ?? null;
}
async function cuentaDrive(uid: string): Promise<CuentaD | null> {
  const { data: c } = await sb.from("google_cal").select("*").eq("usuario_id", uid).maybeSingle();
  if (!c?.refresh_token || !String(c.alcance ?? "").includes(ALCANCE_DRIVE)) return null;
  return c as CuentaD;
}
async function dapi(c: CuentaD, metodo: string, ruta: string, cuerpo?: unknown) {
  const tk = await tokenDe(c); if (!tk) return { ok: false, status: 401, j: {} as Record<string, any> };
  const r = await fetch(`${DRIVE}${ruta}`, { method: metodo, headers: { Authorization: `Bearer ${tk}`, "Content-Type": "application/json" },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo) });
  const j = r.status === 204 ? {} : await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j: j as Record<string, any> };
}
type TareaD = { id: string; equipo_id: string; proyecto_id: string | null; asignado_a: string | null; creado_por: string | null; titulo: string };
// Misma regla que puede_ver_tarea() de la base
async function tareaVisible(uid: string, tid: string): Promise<TareaD | null> {
  const { data: t } = await sb.from("tareas").select("id,equipo_id,proyecto_id,asignado_a,creado_por,titulo").eq("id", tid).maybeSingle();
  const { data: p } = await sb.from("perfiles").select("rol,equipo_id").eq("id", uid).maybeSingle();
  if (!t || !p || t.equipo_id !== p.equipo_id) return null;
  if (p.rol === "admin" || t.asignado_a === uid || t.creado_por === uid) return t as TareaD;
  const { count: a } = await sb.from("tarea_asignados").select("tarea_id", { count: "exact", head: true }).eq("tarea_id", tid).eq("usuario_id", uid);
  if (a) return t as TareaD;
  if (t.proyecto_id) { const { count: m } = await sb.from("proyecto_miembros").select("usuario_id", { count: "exact", head: true }).eq("proyecto_id", t.proyecto_id).eq("usuario_id", uid); if (m) return t as TareaD; }
  return null;
}
// Personas involucradas: quien la creó, asignados y miembros (y encargado) del proyecto
async function involucrados(t: TareaD) {
  const ids = new Set<string>([t.creado_por, t.asignado_a].filter(Boolean) as string[]);
  const { data: as } = await sb.from("tarea_asignados").select("usuario_id").eq("tarea_id", t.id);
  (as ?? []).forEach((x) => ids.add(x.usuario_id));
  if (t.proyecto_id) {
    const { data: ms } = await sb.from("proyecto_miembros").select("usuario_id").eq("proyecto_id", t.proyecto_id);
    (ms ?? []).forEach((x) => ids.add(x.usuario_id));
    const { data: pr } = await sb.from("proyectos").select("responsable_id").eq("id", t.proyecto_id).maybeSingle();
    if (pr?.responsable_id) ids.add(pr.responsable_id);
  }
  const lista = [...ids];
  const { data: ps } = await sb.from("perfiles").select("id,email,equipo_id").in("id", lista);
  const { data: gs } = await sb.from("google_cal").select("usuario_id,email").in("usuario_id", lista);
  const gmail = new Map((gs ?? []).map((g) => [g.usuario_id, g.email]));
  // El correo de su Google conectado manda; si no se ha conectado, el de su cuenta en la app
  return (ps ?? []).filter((p) => p.equipo_id === t.equipo_id).map((p) => ({ id: p.id as string, email: String(gmail.get(p.id) || p.email || "").toLowerCase() })).filter((p) => p.email);
}
async function carpetaDe(c: CuentaD, clave: string, nombre: string, padre?: string): Promise<string> {
  const { data } = await sb.from("drive_carpetas").select("drive_id").eq("usuario_id", c.usuario_id).eq("clave", clave).maybeSingle();
  if (data?.drive_id) { const g = await dapi(c, "GET", `/files/${data.drive_id}?fields=id,trashed`); if (g.ok && !g.j.trashed) return data.drive_id; }
  const r = await dapi(c, "POST", "/files?fields=id", { name: nombre, mimeType: "application/vnd.google-apps.folder", ...(padre ? { parents: [padre] } : {}) });
  if (!r.ok) throw new Error(`No se pudo crear la carpeta «${nombre}» en Google Drive`);
  await sb.from("drive_carpetas").upsert({ usuario_id: c.usuario_id, clave, drive_id: r.j.id });
  return r.j.id;
}
async function carpetaTarea(c: CuentaD, t: TareaD) {
  const raiz = await carpetaDe(c, "raiz", "Tareas");
  if (!t.proyecto_id) return await carpetaDe(c, "bandeja", "Bandeja", raiz);
  const { data: pr } = await sb.from("proyectos").select("nombre").eq("id", t.proyecto_id).maybeSingle();
  return await carpetaDe(c, `p:${t.proyecto_id}`, String(pr?.nombre ?? "Proyecto").slice(0, 120), raiz);
}

// La app pide un pase corto (1 h) para subir directo a SU Drive y para el selector de archivos
async function driveToken(req: Request) {
  const uid = await usuarioDe(req); if (!uid) return resp({ error: "Sesión no válida" }, 401);
  const b = await req.json().catch(() => ({}));
  const c = await cuentaDrive(uid);
  if (!c) return resp({ conectado: false, picker: !!PICKER_KEY });
  const token = await tokenDe(c);
  if (!token) return resp({ conectado: false, error: "Google cerró la conexión: vuelve a conectar", picker: !!PICKER_KEY });
  let carpeta: string | null = null;
  if (b.tarea_id) {
    const t = await tareaVisible(uid, String(b.tarea_id)); if (!t) return resp({ error: "No tienes acceso a esa tarea" }, 403);
    carpeta = await carpetaTarea(c, t);
  }
  return resp({ conectado: true, token, expira: c.expira, carpeta, picker: !!PICKER_KEY, picker_key: PICKER_KEY, app_id: PROYECTO_GOOGLE });
}

// Después de subir (o elegir) un archivo y guardar su mensaje en el chat: se registra y se comparte
async function driveRegistrar(req: Request) {
  const uid = await usuarioDe(req); if (!uid) return resp({ error: "Sesión no válida" }, 401);
  const b = await req.json().catch(() => ({}));
  const { data: com } = await sb.from("comentarios").select("id,tarea_id,autor_id,drive_id").eq("id", String(b.comentario_id ?? "")).maybeSingle();
  if (!com?.tarea_id || com.autor_id !== uid || !com.drive_id) return resp({ error: "Mensaje no válido" }, 400);
  const t = await tareaVisible(uid, com.tarea_id); if (!t) return resp({ error: "No tienes acceso a esa tarea" }, 403);
  const c = await cuentaDrive(uid); if (!c) return resp({ error: "Conecta tu Google Drive" }, 400);
  const m = await dapi(c, "GET", `/files/${encodeURIComponent(com.drive_id)}?fields=id,name,mimeType,size,webViewLink,ownedByMe&supportsAllDrives=true`);
  if (!m.ok) return resp({ error: "Google Drive no encontró el archivo" }, 400);
  await sb.from("comentarios").update({ drive_enlace: m.j.webViewLink ?? null }).eq("id", com.id);
  const { error } = await sb.from("drive_archivos").upsert({ comentario_id: com.id, equipo_id: t.equipo_id, tarea_id: t.id, subido_por: uid, duenio_id: uid,
    drive_id: com.drive_id, nombre: m.j.name, mime: m.j.mimeType, tamano: m.j.size ? Number(m.j.size) : null, enlace: m.j.webViewLink ?? null,
    origen: b.origen === "elegido" ? "elegido" : "subido" }, { onConflict: "comentario_id" });
  if (error) return resp({ error: error.message }, 400);
  const r = await driveSincronizar(t.id);
  return resp({ ok: true, enlace: m.j.webViewLink ?? null, ...r });
}

// Deja el acceso de cada archivo de la tarea igual a las personas involucradas (solo quita lo que la app agregó)
async function driveSincronizar(tid: string) {
  const { data: t } = await sb.from("tareas").select("id,equipo_id,proyecto_id,asignado_a,creado_por,titulo").eq("id", tid).maybeSingle();
  const { data: archivos } = await sb.from("drive_archivos").select("*").eq("tarea_id", tid);
  const salida = { compartido: [] as string[], errores: [] as string[] };
  if (!t || !archivos?.length) return salida;
  const gente = await involucrados(t as TareaD);
  for (const a of archivos) {
    if (!a.duenio_id) continue;
    const c = await cuentaDrive(a.duenio_id);
    if (!c) { await sb.from("drive_archivos").update({ error: "Quien lo subió ya no está conectado a Google Drive" }).eq("id", a.id); continue; }
    const dueno = String(c.email ?? "").toLowerCase();
    const quiero = new Set(gente.filter((p) => p.id !== a.duenio_id && p.email !== dueno).map((p) => p.email));
    const tenia = new Set<string>((a.compartido ?? []).map((x: string) => x.toLowerCase()));
    let l = await dapi(c, "GET", `/files/${encodeURIComponent(a.drive_id)}/permissions?fields=permissions(id,emailAddress,role,type)&supportsAllDrives=true`);
    // v4: archivo elegido que no es suyo (solo lo puede ver): se hace una copia en SU carpeta de la tarea y se comparte la copia
    if (l.status === 403 && a.origen === "elegido" && !a.respaldo_de) {
      const copia = await copiarParaCompartir(c, a, t as TareaD);
      if (!copia) { await sb.from("drive_archivos").update({ error: "No es tuyo y su dueño no permite copiarlo: solo lo abre quien ya tenga acceso" }).eq("id", a.id); continue; }
      a.drive_id = copia; a.compartido = [];
      l = await dapi(c, "GET", `/files/${encodeURIComponent(a.drive_id)}/permissions?fields=permissions(id,emailAddress,role,type)&supportsAllDrives=true`);
    }
    if (!l.ok) { await sb.from("drive_archivos").update({ error: l.status === 404 ? "El archivo ya no está en Google Drive" : `Google Drive respondió ${l.status}` }).eq("id", a.id); continue; }
    const actuales = new Map<string, Record<string, string>>();
    for (const p of (l.j.permissions ?? []) as Record<string, string>[]) if (p.type === "user" && p.emailAddress) actuales.set(p.emailAddress.toLowerCase(), p);
    const nuevo = new Set<string>(), errores: string[] = [];
    for (const e of quiero) {
      if (actuales.has(e)) { if (tenia.has(e)) nuevo.add(e); continue; }   // ya tenía acceso
      let r = await dapi(c, "POST", `/files/${encodeURIComponent(a.drive_id)}/permissions?sendNotificationEmail=false&supportsAllDrives=true`, { type: "user", role: "reader", emailAddress: e });
      // Correos sin cuenta de Google: Google exige mandarles la invitación por correo
      if (!r.ok && r.status === 400) r = await dapi(c, "POST", `/files/${encodeURIComponent(a.drive_id)}/permissions?sendNotificationEmail=true&supportsAllDrives=true`, { type: "user", role: "reader", emailAddress: e });
      if (r.ok) nuevo.add(e); else errores.push(e);
    }
    for (const e of tenia) {
      if (quiero.has(e)) continue;
      const p = actuales.get(e);
      if (p?.role === "reader") await dapi(c, "DELETE", `/files/${encodeURIComponent(a.drive_id)}/permissions/${p.id}?supportsAllDrives=true`);
    }
    await sb.from("drive_archivos").update({ compartido: [...nuevo], error: errores.length ? `No se pudo compartir con ${errores.join(", ")}` : null }).eq("id", a.id);
    salida.compartido.push(...nuevo); salida.errores.push(...errores);
  }
  salida.compartido = [...new Set(salida.compartido)];
  return salida;
}

// v4.1 · Vuelta del selector de Google Drive en página completa. Google devuelve los archivos elegidos en «picked_file_ids».
// Aquí solo se comprueba y se regresa a la app, que los agrega al chat (igual que con el selector dentro de la app).
async function driveElegido(url: URL, uid: string, tid: string, base: string, estado: string, codigo: string) {
  await sb.from("gcal_estados").delete().eq("token", estado);
  const vuelta = (ids: string, error = "") => Response.redirect(`${base}#drive-elegido/${tid}/${ids}${error ? `/${encodeURIComponent(error)}` : ""}`, 302);
  if (url.searchParams.get("error") || !codigo) return vuelta("");
  const ids = (url.searchParams.get("picked_file_ids") ?? "").split(",").map((x) => x.trim()).filter((x) => /^[\w-]{10,}$/.test(x)).slice(0, 20);
  // El código se canjea para cerrar el permiso en Google; ese pase no se guarda
  try { const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST",
    body: new URLSearchParams({ code: codigo, client_id: GCID, client_secret: GCSECRET, redirect_uri: REDIR, grant_type: "authorization_code" }) }); await r.text(); } catch { /* no impide seguir */ }
  if (!ids.length) return vuelta("");
  const c = await cuentaDrive(uid);
  if (!c) return vuelta("", "Conecta tu Google Drive en Mi perfil");
  const ruta = `/files/${encodeURIComponent(ids[0])}?fields=id&supportsAllDrives=true`;
  let m = await dapi(c, "GET", ruta);
  if (!m.ok) { await new Promise((r) => setTimeout(r, 1500)); m = await dapi(c, "GET", ruta); }
  if (!m.ok) return vuelta("", `Ese archivo está en otra cuenta de Google. Elige con ${c.email || "la cuenta que conectaste"}`);
  return vuelta(ids.join(","));
}

// Copia de un archivo ajeno (compartido solo para ver) dentro de la carpeta de la tarea de quien lo eligió
async function copiarParaCompartir(c: CuentaD, a: Record<string, any>, t: TareaD): Promise<string | null> {
  const carpeta = await carpetaTarea(c, t).catch(() => null);
  const r = await dapi(c, "POST", `/files/${encodeURIComponent(a.drive_id)}/copy?fields=id,name,mimeType,size,webViewLink&supportsAllDrives=true`,
    { name: a.nombre ?? undefined, ...(carpeta ? { parents: [carpeta] } : {}) });
  if (!r.ok || !r.j.id) return null;
  await sb.from("drive_archivos").update({ drive_id: r.j.id, respaldo_de: a.drive_id, enlace: r.j.webViewLink ?? null, compartido: [], error: null,
    tamano: r.j.size ? Number(r.j.size) : a.tamano ?? null }).eq("id", a.id);
  if (a.comentario_id) await sb.from("comentarios").update({ drive_id: r.j.id, drive_enlace: r.j.webViewLink ?? null }).eq("id", a.comentario_id);
  return r.j.id;
}

// Cada minuto: tareas cuyas personas cambiaron (la base las pone en drive_cola)
async function driveAlMinuto() {
  const { data: cola } = await sb.from("drive_cola").select("tarea_id").order("creado").limit(15);
  for (const x of cola ?? []) {
    await sb.from("drive_cola").delete().eq("tarea_id", x.tarea_id);
    try { await driveSincronizar(x.tarea_id); } catch (e) { console.error("Drive:", e); }
  }
}

async function subirMultipart(c: CuentaD, nombre: string, mime: string, datos: Uint8Array, padre: string) {
  const tk = await tokenDe(c); if (!tk) throw new Error("Google cerró la conexión del administrador");
  const lim = "tareas" + crypto.randomUUID().replace(/-/g, "");
  const cuerpo = new Blob([`--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nombre, parents: [padre] })}\r\n--${lim}\r\nContent-Type: ${mime}\r\n\r\n`, datos, `\r\n--${lim}--`]);
  const r = await fetch(`${DRIVE_UP}/files?uploadType=multipart&fields=id,name,webViewLink`, { method: "POST", headers: { Authorization: `Bearer ${tk}`, "Content-Type": `multipart/related; boundary=${lim}` }, body: cuerpo });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Drive no aceptó «${nombre}»`);
  return j as { id: string; name: string; webViewLink: string };
}
const EXPORTAR: Record<string, [string, string]> = {
  "application/vnd.google-apps.document": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document", ".docx"],
  "application/vnd.google-apps.spreadsheet": ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".xlsx"],
  "application/vnd.google-apps.presentation": ["application/vnd.openxmlformats-officedocument.presentationml.presentation", ".pptx"],
};
// Al quitar a una persona: copia sus archivos (los que subió o eligió en la app) al Drive del administrador
async function driveRespaldar(uid: string, adminId: string) {
  const { data: archivos } = await sb.from("drive_archivos").select("*").eq("duenio_id", uid);
  const salida = { copiados: 0, fallidos: [] as string[] };
  if (!archivos?.length) return salida;
  const adm = await cuentaDrive(adminId);
  if (!adm) throw new Error("Para respaldar sus archivos antes de quitarla, primero conecta tu Google Drive en la app (Mi perfil → Google).");
  const c = await cuentaDrive(uid);
  const { data: p } = await sb.from("perfiles").select("nombre").eq("id", uid).maybeSingle();
  const nombre = String(p?.nombre ?? "persona");
  const raiz = await carpetaDe(adm, "raiz", "Tareas");
  const carpeta = await carpetaDe(adm, `respaldo:${uid}`, `Respaldo de ${nombre}`, raiz);
  const tareas = new Set<string>();
  for (const a of archivos) {
    try {
      if (!c) throw new Error("sin conexión");
      const tk = await tokenDe(c); if (!tk) throw new Error("sin conexión");
      const m = await dapi(c, "GET", `/files/${encodeURIComponent(a.drive_id)}?fields=name,mimeType&supportsAllDrives=true`);
      if (!m.ok) throw new Error("no encontrado");
      const ex = EXPORTAR[m.j.mimeType];
      const ruta = ex ? `/files/${encodeURIComponent(a.drive_id)}/export?mimeType=${encodeURIComponent(ex[0])}` : `/files/${encodeURIComponent(a.drive_id)}?alt=media&supportsAllDrives=true`;
      const d = await fetch(`${DRIVE}${ruta}`, { headers: { Authorization: `Bearer ${tk}` } });
      if (!d.ok) throw new Error("no se pudo descargar");
      const datos = new Uint8Array(await d.arrayBuffer());
      const nuevo = await subirMultipart(adm, ex ? `${m.j.name}${ex[1]}` : m.j.name, ex ? ex[0] : m.j.mimeType, datos, carpeta);
      await sb.from("drive_archivos").update({ duenio_id: adminId, drive_id: nuevo.id, enlace: nuevo.webViewLink, nombre: nuevo.name, respaldo_de: nombre, compartido: [], error: null }).eq("id", a.id);
      if (a.comentario_id) await sb.from("comentarios").update({ drive_id: nuevo.id, drive_enlace: nuevo.webViewLink }).eq("id", a.comentario_id);
      tareas.add(a.tarea_id); salida.copiados++;
    } catch { salida.fallidos.push(String(a.nombre ?? "archivo")); }
  }
  for (const tid of tareas) { try { await driveSincronizar(tid); } catch { /* lo retoma la cola */ } }
  return salida;
}
