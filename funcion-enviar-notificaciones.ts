// =====================================================================
//  Supabase Edge Function (slug: rapid-function)
//  1) Sin "accion": envía los avisos push pendientes (cron cada minuto).
//  2) ?accion=respaldo: guarda un respaldo diario comprimido en Storage (cron diario; se guardan 14).
//  3) ?accion=ics&t=TOKEN: calendario personal para Google Calendar/Outlook.
//  4) ?accion=usuarios (POST desde la app, solo admin con su sesión):
//     listar, crear (sin enviar correo), eliminar, cambiar contraseña, confirmar.
//  5) ?accion=sincronizar (cada 5 min): Freedcamp → «Posibles tareas» y comentarios al chat.
//  6) ?accion=freedcamp (al instante y cada minuto): mensajes marcados y cambios de tareas → Freedcamp.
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
    const { error } = await sb.auth.admin.deleteUser(id);
    return error ? resp({ error: error.message }, 400) : resp({ ok: true });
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
  // Solo tareas abiertas: 0 = sin empezar, 2 = en progreso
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
        const filas: Record<string, unknown>[] = [];
        for (const x of lista) {
          const id = String(x.id);
          if (conocidos.has(id)) continue;
          const ts = Number(x.created_ts) * 1000 || Date.now();
          if (Date.now() - ts < 120000) { recientes = true; continue; }   // muy reciente: puede ser uno que estamos publicando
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
