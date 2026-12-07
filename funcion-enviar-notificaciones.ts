// =====================================================================
//  Supabase Edge Function: enviar-notificaciones
//  Envía los avisos push pendientes (asignaciones y recordatorios).
//  La ejecuta cada minuto un cron de la base de datos (pg_cron + pg_net).
//
//  Secretos necesarios (Supabase → Edge Functions → Secrets):
//    VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, CRON_SECRET
//  SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
// =====================================================================
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@example.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const APP_URL = Deno.env.get("APP_URL") ?? "https://misfinanzas-latam.github.io/app-tareas/";

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) {
    return new Response("No autorizado", { status: 401 });
  }

  const ahora = new Date().toISOString();
  const { data: pendientes, error } = await sb
    .from("notificaciones").select("*")
    .is("enviada_en", null).lte("enviar_en", ahora)
    .order("enviar_en").limit(200);
  if (error) return Response.json({ error: error.message }, { status: 500 });

  let enviadas = 0, sinDispositivo = 0;
  for (const n of pendientes ?? []) {
    const { data: subs } = await sb.from("push_suscripciones").select("*").eq("usuario_id", n.usuario_id);
    if (!subs?.length) sinDispositivo++;
    let fallo: string | null = null;
    const payload = JSON.stringify({
      title: n.titulo,
      body: n.cuerpo,
      url: n.tarea_id ? `${APP_URL}#t/${n.tarea_id}` : APP_URL,
      tag: n.tarea_id ?? n.id,
    });
    for (const s of subs ?? []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 });
        enviadas++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) {
          await sb.from("push_suscripciones").delete().eq("id", s.id); // dispositivo dado de baja
        } else {
          fallo = String((e as { body?: string }).body ?? (e as Error).message).slice(0, 300);
        }
      }
    }
    await sb.from("notificaciones").update({ enviada_en: new Date().toISOString(), error: fallo }).eq("id", n.id);
  }

  // Limpieza: borra avisos enviados hace más de 30 días
  await sb.from("notificaciones").delete().lt("enviada_en", new Date(Date.now() - 30 * 864e5).toISOString());

  return Response.json({ procesadas: pendientes?.length ?? 0, enviadas, sinDispositivo });
});
