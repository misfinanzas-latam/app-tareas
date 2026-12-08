// =====================================================================
//  Supabase Edge Function (slug: rapid-function)
//  1) Sin "accion": envía los avisos push pendientes (cron cada minuto).
//  2) ?accion=respaldo: guarda un respaldo diario en Storage (cron diario).
//  3) ?accion=ics&t=TOKEN: calendario personal para Google Calendar/Outlook.
//  4) ?accion=usuarios (POST desde la app, solo admin con su sesión):
//     listar, crear (sin enviar correo), eliminar, cambiar contraseña, confirmar.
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
    if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) {
      return new Response("No autorizado", { status: 401 });
    }
    if (accion === "respaldo") return await respaldo();
    return await enviarAvisos();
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
    const payload = JSON.stringify({
      title: n.titulo, body: n.cuerpo, tipo: n.tipo,
      url: n.tarea_id ? `${APP_URL}#t/${n.tarea_id}` : APP_URL,
      tag: n.tarea_id ?? n.id,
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
// 2) Respaldo diario (se guardan los últimos 30)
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
  const { error } = await sb.storage.from("respaldos").upload(`respaldo-${hoy}.json`, new Blob([cuerpo], { type: "application/json" }), { upsert: true });
  if (error) throw new Error(error.message);
  const { data: lista } = await sb.storage.from("respaldos").list("", { limit: 200, sortBy: { column: "name", order: "desc" } });
  const viejos = (lista ?? []).filter((f) => f.name.startsWith("respaldo-")).slice(30).map((f) => f.name);
  if (viejos.length) await sb.storage.from("respaldos").remove(viejos);
  await sb.from("actividad").delete().lt("creado", new Date(Date.now() - 180 * 864e5).toISOString());
  return Response.json({ ok: true, archivo: `respaldo-${hoy}.json`, bytes: cuerpo.length, borrados: viejos.length });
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
  const { data: yo } = await sb.from("perfiles").select("rol").eq("id", quien.user.id).single();
  if (yo?.rol !== "admin") return resp({ error: "Solo un administrador puede gestionar usuarios" }, 403);

  const b = await req.json().catch(() => ({}));
  const op = String(b.op ?? "");

  if (op === "listar") {
    const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (error) return resp({ error: error.message }, 400);
    return resp({ usuarios: data.users.map((u) => ({
      id: u.id, email: u.email, confirmado: !!u.email_confirmed_at, ultimo: u.last_sign_in_at, creado: u.created_at,
    })) });
  }
  if (op === "crear") {
    const email = String(b.email ?? "").trim().toLowerCase(), nombre = String(b.nombre ?? "").trim();
    const rol = ["admin", "miembro", "invitado"].includes(b.rol) ? b.rol : "miembro";
    if (!email || !nombre) return resp({ error: "Falta el nombre o el correo" }, 400);
    if (String(b.clave ?? "").length < 6) return resp({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
    const { data, error } = await sb.auth.admin.createUser({ email, password: b.clave, email_confirm: true, user_metadata: { nombre } });
    if (error) return resp({ error: error.message.includes("already") ? "Ese correo ya tiene cuenta" : error.message }, 400);
    const id = data.user!.id;
    await sb.from("perfiles").update({ nombre, rol }).eq("id", id);
    const proyectos: string[] = Array.isArray(b.proyectos) ? b.proyectos : [];
    if (proyectos.length) await sb.from("proyecto_miembros").insert(proyectos.map((p) => ({ proyecto_id: p, usuario_id: id })));
    return resp({ ok: true, id });
  }
  const id = String(b.id ?? "");
  if (!id) return resp({ error: "Falta el usuario" }, 400);
  if (op === "eliminar") {
    if (id === quien.user.id) return resp({ error: "No puedes eliminar tu propia cuenta" }, 400);
    const { data: obj } = await sb.from("perfiles").select("rol").eq("id", id).single();
    if (obj?.rol === "admin") {
      const { count } = await sb.from("perfiles").select("id", { count: "exact", head: true }).eq("rol", "admin");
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
