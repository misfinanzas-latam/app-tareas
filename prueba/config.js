// =====================================================================
//  CONFIGURACIÓN — el ÚNICO archivo que necesitas editar
//  Supabase → Project Settings → API (o "Data API")
// =====================================================================
export const CONFIG = {
  // Ejemplo: "https://abcdefghijk.supabase.co"
  SUPABASE_URL: "https://mqsudjlxwslxbtwumruj.supabase.co",

  // La clave "anon" / "publishable" (es pública, la protege la seguridad RLS).
  // ⚠️ NUNCA pongas aquí la "service_role" / "secret" key.
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1xc3Vkamx4d3NseGJ0d3VtcnVqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NjMzNzIsImV4cCI6MjExMjIzOTM3Mn0.rIObQpdMg24zCDQH5yqSNpwhqunfQiwZ_B7wWee4BRE",

  // Nombre que se muestra en la app
  APP_NAME: "Tareas",

  // Nombre (slug) de la Edge Function: avisos, respaldos y calendario ICS
  FUNCION_SERVIDOR: "rapid-function",

  // Clave PÚBLICA para notificaciones push (la privada está solo en Supabase)
  VAPID_PUBLIC_KEY: "BKkbcAH0pB3aV2VOZQAsJhdmNq6tmgRhyVA0OZWhtfYsTB9lzZRtvDrU405cumotcwxLqiP7dOq9HNynK4Ef0gE",
};
