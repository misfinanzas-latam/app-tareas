// =====================================================================
//  Supabase Edge Function (slug: rapid-function)
//  1) Sin "accion": envía los avisos push pendientes (cron cada minuto).
//  2) ?accion=respaldo: guarda un respaldo diario en Storage (cron diario).
//  3) ?accion=ics&t=TOKEN: calendario personal para Google Calendar/Outlook.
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

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const accion = url.searchParams.get("accion");
  try {
    if (accion === "ics") return await calendario(url.searchParams.get("t") ?? "");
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
  const { data: pendientes, error } = await sb
    .from("notificaciones").select("*")
    .is("enviada_en", null).lte("enviar_en", new Date().toISOString())
    .order("enviar_en").limit(200);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let enviadas = 0, sinDispositivo = 0;
  for (const n of pendientes ?? []) {
    const { data: subs } = await sb.from("push_suscripciones").select("*").eq("usuario_id", n.usuario_id);
    if (!subs?.length) sinDispositivo++;
    let fallo: string | null = null;
    const payload = JSON.stringify({
      title: n.titulo, body: n.cuerpo,
      url: n.tarea_id ? `${APP_URL}#t/${n.tarea_id}` : APP_URL,
      tag: n.tarea_id ?? n.id,
    });
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
        enviadas++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_suscripciones").delete().eq("id", s.id);
        else fallo = String((e as { body?: string }).body ?? (e as Error).message).slice(0, 300);
      }
    }
    await sb.from("notificaciones").update({ enviada_en: new Date().toISOString(), error: fallo }).eq("id", n.id);
  }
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
  const [{ data: asignadas }, { data: propias }, { data: proyectos }] = await Promise.all([
    sb.from("tareas").select("*").eq("asignado_a", uid).not("fecha_limite", "is", null).gte("fecha_limite", desde),
    sb.from("tareas").select("*").eq("creado_por", uid).is("asignado_a", null).not("fecha_limite", "is", null).gte("fecha_limite", desde),
    sb.from("proyectos").select("id,nombre"),
  ]);
  const nombreProy = new Map((proyectos ?? []).map((p) => [p.id, p.nombre]));
  const tareas = [...(asignadas ?? []), ...(propias ?? [])];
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
