// =====================================================================
//  APP DE TAREAS — lógica principal (JavaScript sin compilación)  v2
// =====================================================================
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { CONFIG } from "./config.js";

// ---------- Utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const configurado = /^https?:\/\//.test(CONFIG.SUPABASE_URL) && !CONFIG.SUPABASE_ANON_KEY.startsWith("PEGA");
const sb = configurado ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;

const PRIORIDADES = { 1: "P1 · Urgente", 2: "P2 · Alta", 3: "P3 · Media", 4: "P4 · Normal" };
const ESTADOS = { pendiente: "Pendiente", en_progreso: "En progreso", completada: "Completada" };
const REPETIR = { no: "No se repite", diaria: "Cada día", semanal: "Cada semana", mensual: "Cada mes", anual: "Cada año" };
const ESTADOS_PROY = { activo: "Activo", pausado: "Pausado", terminado: "Terminado" };

// Fechas en hora local (AAAA-MM-DD)
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const hoy = () => isoLocal(new Date());
const fecha = (iso) => new Date(iso + "T12:00:00");
const sumarDias = (iso, n) => { const d = fecha(iso); d.setDate(d.getDate() + n); return isoLocal(d); };
const difDias = (a, b) => Math.round((fecha(b) - fecha(a)) / 864e5);
function formatoFecha(iso) {
  if (!iso) return "";
  const h = hoy();
  if (iso === h) return "Hoy";
  if (iso === sumarDias(h, 1)) return "Mañana";
  if (iso === sumarDias(h, -1)) return "Ayer";
  return fecha(iso).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
}
const fechaCorta = (iso) => iso ? fecha(iso).toLocaleDateString("es", { day: "numeric", month: "short" }) : "";
const fechaHora = (ts) => new Date(ts).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const aInputLocal = (ts) => { if (!ts) return ""; const d = new Date(ts); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const desdeInputLocal = (v) => (v ? new Date(v).toISOString() : null);
const iniciales = (n) => (n || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const colorDe = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 48%)`; };
const avatar = (p, extra = "") => p ? `<span class="avatar ${extra}" title="${esc(p.nombre)}" style="background:${colorDe(p.id)}">${esc(iniciales(p.nombre))}</span>` : "";

function aviso(texto, error = false) {
  const a = $("#aviso");
  a.textContent = texto;
  a.className = "aviso visible" + (error ? " error" : "");
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (a.className = "aviso"), error ? 5000 : 2500);
}
const errorTexto = (e) => (e?.message || String(e)).replace(/new row violates row-level security policy.*/, "No tienes permiso para esta acción");

// ---------- Estado ----------
const E = {
  yo: null, perfiles: [], proyectos: [], tareas: [], miembros: [], secciones: [],
  vista: "hoy", proyectoId: null, pestañaProy: "lista", verTerminados: false,
  persona: "yo",          // filtro admin en vistas personales: "yo" | "todos" | id
  personaProy: "todos",   // filtro dentro de un proyecto
  calMes: hoy().slice(0, 7), calDia: hoy(),
  iniciado: false,
};
const esAdmin = () => E.yo?.rol === "admin";
const perfil = (id) => E.perfiles.find((p) => p.id === id);
const proyecto = (id) => E.proyectos.find((p) => p.id === id);
const seccion = (id) => E.secciones.find((s) => s.id === id);
const seccionesDe = (pid) => E.secciones.filter((s) => s.proyecto_id === pid).sort((a, b) => a.orden - b.orden || a.creado.localeCompare(b.creado));
const miembrosDe = (pid) => E.miembros.filter((m) => m.proyecto_id === pid).map((m) => perfil(m.usuario_id)).filter(Boolean);
const hecha = (t) => t.estado === "completada";
const yaInicio = (t) => !t.fecha_inicio || t.fecha_inicio <= hoy();

// =====================================================================
//  AUTENTICACIÓN
// =====================================================================
let modoRegistro = false;

function mostrarAuth(mensaje = "", ok = false) {
  $("#cargando").classList.add("oculto");
  $("#app").classList.add("oculto");
  $("#vista-auth").classList.remove("oculto");
  const m = $("#auth-msg");
  m.textContent = mensaje;
  m.className = "msg" + (ok ? " ok" : "");
}

$("#auth-cambiar").onclick = (e) => {
  e.preventDefault();
  modoRegistro = !modoRegistro;
  $("#auth-titulo").textContent = modoRegistro ? "Crear cuenta" : "Iniciar sesión";
  $("#auth-boton").textContent = modoRegistro ? "Registrarme" : "Entrar";
  $("#auth-cambiar").textContent = modoRegistro ? "¿Ya tienes cuenta? Inicia sesión" : "¿No tienes cuenta? Regístrate";
  $("#campo-nombre").classList.toggle("oculto", !modoRegistro);
  $("#auth-msg").textContent = "";
};

$("#auth-olvide").onclick = async (e) => {
  e.preventDefault();
  const email = $("#form-auth").email.value.trim();
  if (!email) return mostrarAuth("Escribe tu correo primero y vuelve a tocar «Olvidé mi contraseña».");
  const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  mostrarAuth(error ? errorTexto(error) : "Te enviamos un correo para restablecer la contraseña.", !error);
};

$("#form-auth").onsubmit = async (e) => {
  e.preventDefault();
  if (!sb) return;
  const f = e.target, btn = $("#auth-boton");
  const email = f.email.value.trim(), password = f.password.value;
  btn.disabled = true;
  try {
    if (modoRegistro) {
      const nombre = f.nombre.value.trim();
      if (!nombre) throw new Error("Escribe tu nombre");
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: { nombre }, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) mostrarAuth("Cuenta creada. Revisa tu correo (y la carpeta de spam) para confirmarla y luego inicia sesión.", true);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    mostrarAuth(err.message === "Invalid login credentials" ? "Correo o contraseña incorrectos" :
      err.message === "Email not confirmed" ? "Falta confirmar tu correo. Revisa tu bandeja de entrada o spam." : errorTexto(err));
  } finally {
    btn.disabled = false;
  }
};

$("#btn-salir").onclick = async () => {
  // Este dispositivo deja de recibir los avisos de esta cuenta
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await sb.from("push_suscripciones").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  } catch { /* sin avisos en este navegador */ }
  await sb.auth.signOut();
  location.hash = ""; location.reload();
};

async function iniciar() {
  if (!configurado) {
    mostrarAuth("⚙️ Falta configurar: abre config.js y pega la URL y la anon key de tu proyecto Supabase.");
    $("#form-auth button").disabled = true;
    return;
  }
  sb.auth.onAuthStateChange((evento, sesion) => {
    if (evento === "PASSWORD_RECOVERY") setTimeout(modalNuevaClave, 300);
    if (sesion && !E.iniciado) entrar(sesion);
  });
  const { data } = await sb.auth.getSession();
  if (data.session) entrar(data.session);
  else mostrarAuth();
}

async function entrar(sesion) {
  if (E.iniciado) return;
  E.iniciado = true;
  const { data: yo, error } = await sb.from("perfiles").select("*").eq("id", sesion.user.id).single();
  if (error || !yo) {
    E.iniciado = false;
    await sb.auth.signOut();
    return mostrarAuth("No se encontró tu perfil. ¿Ya ejecutaste el archivo esquema.sql en Supabase?");
  }
  E.yo = yo;
  document.body.classList.toggle("es-admin", esAdmin());
  await cargarTodo();
  $("#cargando").classList.add("oculto");
  $("#vista-auth").classList.add("oculto");
  $("#app").classList.remove("oculto");
  leerRuta();
  suscribirCambios();
  revisarAvisos();
}

// =====================================================================
//  DATOS
// =====================================================================
async function cargarTodo() {
  const [pf, pr, ta, mi, se] = await Promise.all([
    sb.from("perfiles").select("*").order("nombre"),
    sb.from("proyectos").select("*").order("nombre"),
    sb.from("tareas").select("*").order("fecha_limite", { ascending: true, nullsFirst: false }).order("prioridad"),
    sb.from("proyecto_miembros").select("*"),
    sb.from("secciones").select("*").order("orden"),
  ]);
  const err = pf.error || pr.error || ta.error || mi.error || se.error;
  if (err) aviso("Error al cargar: " + errorTexto(err), true);
  E.perfiles = pf.data || [];
  E.proyectos = pr.data || [];
  E.tareas = ta.data || [];
  E.miembros = mi.data || [];
  E.secciones = se.data || [];
  E.yo = perfil(E.yo.id) || E.yo;
  document.body.classList.toggle("es-admin", esAdmin());
}

let recargaPendiente;
function suscribirCambios() {
  const recargar = () => {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(async () => { await cargarTodo(); render(); }, 400);
  };
  const canal = sb.channel("cambios");
  for (const tabla of ["tareas", "proyectos", "perfiles", "secciones", "proyecto_miembros"])
    canal.on("postgres_changes", { event: "*", schema: "public", table: tabla }, recargar);
  canal.on("postgres_changes", { event: "*", schema: "public", table: "comentarios" }, (p) => {
    const tid = p.new?.tarea_id || p.old?.tarea_id;
    if (tid && modalTareaId === tid) cargarComentarios(tid);
  }).subscribe();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) recargar(); });
}

// Tareas "mías" según el filtro (vistas personales)
const filtro = () => (E.vista === "proyecto" ? E.personaProy : E.persona);
function tareasDelFiltro() {
  const f = filtro();
  if (E.vista === "proyecto") return f === "todos" ? E.tareas : E.tareas.filter((t) => t.asignado_a === (f === "yo" ? E.yo.id : f));
  if (!esAdmin()) return E.tareas.filter((t) => t.asignado_a === E.yo.id || (!t.asignado_a && t.creado_por === E.yo.id));
  if (f === "todos") return E.tareas;
  return E.tareas.filter((t) => t.asignado_a === (f === "yo" ? E.yo.id : f));
}
const ordenar = (lista) => [...lista].sort((a, b) =>
  (a.fecha_limite || "9999").localeCompare(b.fecha_limite || "9999") || a.prioridad - b.prioridad || a.creado.localeCompare(b.creado));

function avanceProyecto(pid) {
  const ts = E.tareas.filter((t) => t.proyecto_id === pid);
  const h = hoy();
  const comp = ts.filter(hecha).length;
  return {
    total: ts.length, completadas: comp,
    pendientes: ts.length - comp,
    vencidas: ts.filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite < h).length,
    pct: ts.length ? Math.round((comp / ts.length) * 100) : 0,
  };
}

// =====================================================================
//  NAVEGACIÓN (#hash para que funcione el botón "atrás")
// =====================================================================
const VISTAS = ["panel", "hoy", "proximo", "calendario", "todas", "programadas", "completadas", "proyectos", "equipo"];
function leerRuta() {
  const h = decodeURIComponent(location.hash.slice(1));
  let abrir = null;
  if (h.startsWith("p/")) { E.vista = "proyecto"; E.proyectoId = h.slice(2); }
  else if (h.startsWith("t/")) { abrir = h.slice(2); E.vista = "hoy"; }
  else if (h === "nueva") { abrir = "nueva"; E.vista = "hoy"; }
  else if (VISTAS.includes(h)) E.vista = h;
  else E.vista = "hoy";
  if (E.vista === "equipo" && !esAdmin()) E.vista = "hoy";
  render();
  if (abrir === "nueva") { history.replaceState(null, "", "#hoy"); modalTarea(); }
  else if (abrir) {
    history.replaceState(null, "", "#hoy");
    const t = E.tareas.find((x) => x.id === abrir);
    t ? modalTarea(t) : aviso("No se encontró la tarea (puede que ya no la tengas asignada).", true);
  }
}
window.addEventListener("hashchange", () => E.iniciado && leerRuta());

$("#nav-principal").onclick = (e) => { const a = e.target.closest("a[data-vista]"); if (a) { location.hash = a.dataset.vista; cerrarMenu(); } };
$("#nav-proyectos").onclick = (e) => { const a = e.target.closest("a[data-proyecto]"); if (a) { location.hash = "p/" + a.dataset.proyecto; cerrarMenu(); } };
$("#btn-menu").onclick = () => { $("#lateral").classList.add("abierto"); $("#velo").classList.add("visible"); };
$("#velo").onclick = cerrarMenu;
function cerrarMenu() { $("#lateral").classList.remove("abierto"); $("#velo").classList.remove("visible"); }

$("#filtro-persona").onchange = (e) => { E.vista === "proyecto" ? (E.personaProy = e.target.value) : (E.persona = e.target.value); render(); };
$("#btn-nueva").onclick = () => modalTarea();
$("#fab").onclick = () => modalTarea();
$("#btn-nuevo-proyecto").onclick = () => modalProyecto();
$("#yo").onclick = modalMiPerfil;
if ($("#btn-avisos")) $("#btn-avisos").onclick = activarAvisos;

// =====================================================================
//  DIBUJAR PANTALLAS
// =====================================================================
function render() {
  if (!E.yo) return;
  $("#nombre-app").textContent = CONFIG.APP_NAME;
  document.title = CONFIG.APP_NAME;
  $("#yo").innerHTML = `${avatar(E.yo)}<div><strong>${esc(E.yo.nombre)}</strong><small>${esAdmin() ? "Administrador" : "Miembro"} · editar</small></div>`;

  // Filtro de persona: admin en todas las vistas; miembros solo dentro de un proyecto
  const fp = $("#filtro-persona");
  const enProy = E.vista === "proyecto";
  const personas = enProy ? [...new Map([...miembrosDe(E.proyectoId), ...E.tareas.filter((t) => t.proyecto_id === E.proyectoId).map((t) => perfil(t.asignado_a)).filter(Boolean)].map((p) => [p.id, p])).values()] : E.perfiles;
  fp.innerHTML = `<option value="todos">Todo el equipo</option><option value="yo">Mis tareas</option>` +
    personas.filter((p) => p.id !== E.yo.id).map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("");
  fp.value = filtro();
  if (!fp.value) { fp.value = "todos"; }
  fp.classList.toggle("oculto", ["equipo", "proyectos", "panel"].includes(E.vista) || (!esAdmin() && !enProy));

  // Menú lateral
  $$("#nav-principal a").forEach((a) => a.classList.toggle("activo", a.dataset.vista === E.vista));
  const vistaGuardada = E.vista; E.vista = "hoy";
  const base = tareasDelFiltro(); E.vista = vistaGuardada;
  const h = hoy();
  $("#c-hoy").textContent = base.filter((t) => !hecha(t) && yaInicio(t) && t.fecha_limite && t.fecha_limite <= h).length || "";
  $("#c-prog").textContent = base.filter((t) => !hecha(t) && !yaInicio(t)).length || "";
  $("#nav-proyectos").innerHTML = E.proyectos.filter((p) => !p.archivado && p.estado !== "terminado").map((p) => {
    const n = E.tareas.filter((t) => t.proyecto_id === p.id && !hecha(t)).length;
    return `<a data-proyecto="${p.id}" class="${E.vista === "proyecto" && E.proyectoId === p.id ? "activo" : ""}">
      <span class="punto" style="background:${esc(p.color)}"></span>${esc(p.nombre)}${p.estado === "pausado" ? " ⏸" : ""}<em class="contador">${n || ""}</em></a>`;
  }).join("") || `<p class="nota-menu">${esAdmin() ? "Crea tu primer proyecto con ＋" : "Sin proyectos aún"}</p>`;

  const vistas = { panel: vistaPanel, hoy: vistaHoy, proximo: vistaProximo, calendario: vistaCalendario, todas: vistaTodas,
    programadas: vistaProgramadas, completadas: vistaCompletadas, proyectos: vistaProyectos, proyecto: vistaProyecto, equipo: vistaEquipo };
  (vistas[E.vista] || vistaHoy)();
}

const titulo = (t) => ($("#titulo-vista").innerHTML = t);
const contenido = (html) => ($("#contenido").innerHTML = html);
const vacio = (emoji, texto) => `<div class="vacio"><div class="grande">${emoji}</div><p>${texto}</p></div>`;
const barra = (pct, color = "var(--primario)") => `<div class="progreso"><div style="width:${pct}%;background:${esc(color)}"></div></div>`;

function filaTarea(t, { sinProyecto = false } = {}) {
  const p = proyecto(t.proyecto_id), a = perfil(t.asignado_a), s = seccion(t.seccion_id), h = hoy();
  const meta = [];
  if (t.fecha_limite) {
    const cls = !hecha(t) && t.fecha_limite < h ? "vence" : t.fecha_limite === h ? "hoy" : "";
    meta.push(`<span class="${cls}">📅 ${formatoFecha(t.fecha_limite)}</span>`);
  }
  if (t.fecha_inicio && t.fecha_inicio > h && !hecha(t)) meta.push(`<span>⏳ desde ${fechaCorta(t.fecha_inicio)}</span>`);
  if (t.recordatorio_en && !hecha(t)) meta.push(`<span title="Recordatorio">⏰ ${fechaHora(t.recordatorio_en)}</span>`);
  if (t.repetir && t.repetir !== "no") meta.push(`<span title="${REPETIR[t.repetir]}">🔁</span>`);
  if (t.estado === "en_progreso") meta.push(`<span class="etiqueta-estado">En progreso</span>`);
  if (p && !sinProyecto) meta.push(`<span><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}${s ? " › " + esc(s.nombre) : ""}</span>`);
  if (!p && !sinProyecto) meta.push(`<span>📥 Bandeja</span>`);
  if (a && a.id !== E.yo.id && filtro() !== a.id) meta.push(`<span>👤 ${esc(a.nombre)}</span>`);
  const puedeMarcar = esAdmin() || t.asignado_a === E.yo.id || t.creado_por === E.yo.id;
  return `<div class="tarea ${hecha(t) ? "completa" : ""}" data-id="${t.id}">
    <button class="check p${t.prioridad} ${hecha(t) ? "hecho" : ""}" ${puedeMarcar ? `data-check="${t.id}"` : "disabled"} title="${hecha(t) ? "Reabrir" : "Completar"}">✓</button>
    <div class="tarea-cuerpo"><div class="tarea-titulo">${esc(t.titulo)}</div>${meta.length ? `<div class="tarea-meta">${meta.join("")}</div>` : ""}</div>
    ${a ? avatar(a) : ""}
  </div>`;
}
const grupo = (tit, lista, opc = {}, clase = "", extra = "") => lista.length || extra
  ? `<section class="grupo"><h3 class="${clase}">${tit} <span class="cant">${lista.length}</span>${extra}</h3>${lista.map((t) => filaTarea(t, opc)).join("")}</section>` : "";

// ---------- Panel (tipo widget) ----------
function vistaPanel() {
  titulo("Panel de pendientes");
  E.vista = "hoy"; const mias = tareasDelFiltro(); E.vista = "panel";
  const h = hoy(), man = sumarDias(h, 1), sem = sumarDias(h, 6);
  const pend = mias.filter((t) => !hecha(t) && yaInicio(t));
  const c = {
    vencidas: pend.filter((t) => t.fecha_limite && t.fecha_limite < h),
    hoy: pend.filter((t) => t.fecha_limite === h),
    manana: pend.filter((t) => t.fecha_limite === man),
    semana: pend.filter((t) => t.fecha_limite && t.fecha_limite > h && t.fecha_limite <= sem),
    progreso: pend.filter((t) => t.estado === "en_progreso"),
  };
  const tarjeta = (n, txt, cls, ruta) => `<a class="contador-tarjeta ${cls}" href="#${ruta}"><strong>${n}</strong><span>${txt}</span></a>`;
  const urgentes = ordenar([...c.vencidas, ...c.hoy]).slice(0, 8);
  const proys = E.proyectos.filter((p) => !p.archivado && p.estado === "activo");
  const permiso = "Notification" in window ? Notification.permission : "no";
  contenido(`
    ${permiso !== "granted" ? `<div class="nota aviso-push"><span>🔔 <strong>Activa los recordatorios</strong> en este dispositivo para recibir avisos de tus tareas.</span>
      <button class="btn primario" data-accion="avisos">Activar</button></div>` : ""}
    <div class="contadores">
      ${tarjeta(c.vencidas.length, "Vencidas", c.vencidas.length ? "rojo" : "", "hoy")}
      ${tarjeta(c.hoy.length, "Para hoy", "verde", "hoy")}
      ${tarjeta(c.manana.length, "Mañana", "", "proximo")}
      ${tarjeta(c.semana.length, "Próx. 7 días", "", "proximo")}
      ${tarjeta(c.progreso.length, "En progreso", "azul", "todas")}
    </div>
    <section class="grupo"><h3>Lo urgente <span class="cant">${urgentes.length}</span></h3>
      ${urgentes.map((t) => filaTarea(t)).join("") || `<p class="suave">🎉 Nada vencido ni para hoy.</p>`}</section>
    ${proys.length ? `<section class="grupo"><h3>Proyectos activos</h3>${proys.map((p) => {
      const a = avanceProyecto(p.id);
      return `<a class="mini-proyecto" href="#p/${p.id}"><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>
        <span class="mp-nombre">${esc(p.nombre)}</span><span class="mp-num">${a.pct}%</span>${barra(a.pct, p.color)}
        <small>${a.pendientes} pendientes${a.vencidas ? ` · <span class="rojo-t">${a.vencidas} vencidas</span>` : ""}</small></a>`;
    }).join("")}</section>` : ""}
    <p class="suave pie-panel">💡 Instala la app (menú del navegador → <em>Instalar</em> / <em>Agregar a pantalla de inicio</em>). Mantén presionado su ícono para abrir directo el <strong>Panel</strong>, el <strong>Calendario</strong> o <strong>Nueva tarea</strong>.</p>`);
}

function vistaHoy() {
  const h = hoy();
  titulo(`Hoy <small class="subt">${new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}</small>`);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && yaInicio(t) && t.fecha_limite));
  contenido(grupo("Vencidas", pend.filter((t) => t.fecha_limite < h), {}, "vencido") +
    grupo("Hoy", pend.filter((t) => t.fecha_limite === h)) || vacio("🎉", "No tienes tareas para hoy."));
}

function vistaProximo() {
  titulo("Próximos 7 días");
  const h = hoy(), lim = sumarDias(h, 6);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite <= lim));
  let html = grupo("Vencidas", pend.filter((t) => t.fecha_limite < h), {}, "vencido");
  for (let i = 0; i < 7; i++) {
    const d = sumarDias(h, i);
    const etiqueta = i < 2 ? formatoFecha(d) + " · " + fecha(d).toLocaleDateString("es", { weekday: "long" }) : formatoFecha(d);
    html += grupo(etiqueta, pend.filter((t) => t.fecha_limite === d));
  }
  contenido(html || vacio("🗓️", "Nada programado para los próximos 7 días."));
}

function vistaTodas() {
  const nom = esAdmin() && E.persona !== "yo" ? (E.persona === "todos" ? "Todo el equipo" : esc(perfil(E.persona)?.nombre)) : "Todas mis tareas";
  titulo(nom);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && yaInicio(t)));
  let html = grupo("📥 Bandeja (sin proyecto)", pend.filter((t) => !t.proyecto_id), { sinProyecto: true });
  for (const p of E.proyectos) html += grupo(`<span class="punto" style="background:${esc(p.color)};margin:0"></span> ${esc(p.nombre)}`, pend.filter((t) => t.proyecto_id === p.id), { sinProyecto: true });
  contenido(html || vacio("✨", "No hay tareas pendientes."));
}

function vistaProgramadas() {
  titulo("Programadas <small class=\"subt\">empiezan más adelante</small>");
  const lista = tareasDelFiltro().filter((t) => !hecha(t) && !yaInicio(t)).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
  const porFecha = {};
  lista.forEach((t) => (porFecha[t.fecha_inicio] ||= []).push(t));
  contenido(Object.entries(porFecha).map(([f, ts]) => grupo("Empiezan " + formatoFecha(f), ts)).join("") ||
    vacio("⏳", "No hay tareas programadas a futuro. Al crear una tarea, usa «Fecha de inicio» para que aparezca desde ese día."));
}

function vistaCompletadas() {
  titulo("Completadas");
  const lista = tareasDelFiltro().filter(hecha).sort((a, b) => (b.completada_en || "").localeCompare(a.completada_en || "")).slice(0, 150);
  contenido(lista.length ? `<section class="grupo">${lista.map((t) => filaTarea(t)).join("")}</section>` : vacio("📭", "Aún no hay tareas completadas."));
}

// ---------- Calendario mensual ----------
function vistaCalendario() {
  const [y, m] = E.calMes.split("-").map(Number);
  const primero = new Date(y, m - 1, 1);
  const mayus = (x) => x.charAt(0).toUpperCase() + x.slice(1);
  const nombreMes = mayus(primero.toLocaleDateString("es", { month: "long", year: "numeric" }));
  titulo(`Calendario`);
  const inicio = new Date(primero); inicio.setDate(1 - ((primero.getDay() + 6) % 7)); // lunes
  const h = hoy();
  const lista = tareasDelFiltro().filter((t) => t.fecha_limite);
  const porDia = {};
  lista.forEach((t) => (porDia[t.fecha_limite] ||= []).push(t));
  let celdas = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const iso = isoLocal(d);
    if (i >= 35 && d.getMonth() !== m - 1) break;
    const ts = ordenar(porDia[iso] || []);
    const pend = ts.filter((t) => !hecha(t)).length;
    celdas += `<div class="dia ${d.getMonth() !== m - 1 ? "fuera" : ""} ${iso === h ? "es-hoy" : ""} ${iso === E.calDia ? "sel" : ""} ${pend && iso < h ? "con-vencidas" : ""}" data-dia="${iso}">
      <span class="num">${d.getDate()}</span>
      <div class="chips">${ts.slice(0, 3).map((t) => `<span class="chip ${hecha(t) ? "hecha" : ""}" data-id="${t.id}" style="--c:${esc(proyecto(t.proyecto_id)?.color || "#9ca3af")}">${esc(t.titulo)}</span>`).join("")}
      ${ts.length > 3 ? `<span class="mas">+${ts.length - 3}</span>` : ""}</div>
      ${ts.length ? `<span class="puntos">${ts.slice(0, 4).map((t) => `<i style="background:${esc(proyecto(t.proyecto_id)?.color || "#9ca3af")}"></i>`).join("")}</span>` : ""}
    </div>`;
  }
  const delDia = ordenar(porDia[E.calDia] || []);
  contenido(`
    <div class="cal-cabeza">
      <button class="btn" data-mes="-1">‹</button>
      <strong class="cal-mes">${nombreMes}</strong>
      <button class="btn" data-mes="1">›</button>
      <button class="btn texto" data-mes="0">Hoy</button>
    </div>
    <div class="calendario">${["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => `<div class="dsem">${d}</div>`).join("")}${celdas}</div>
    <section class="grupo cal-lista"><h3>${mayus(formatoFecha(E.calDia))} · ${fecha(E.calDia).toLocaleDateString("es", { day: "numeric", month: "long" })}
      <span class="cant">${delDia.length}</span><button class="btn texto" data-nueva-fecha="${E.calDia}" style="margin-left:auto">＋ Tarea este día</button></h3>
      ${delDia.map((t) => filaTarea(t)).join("") || `<p class="suave">Sin tareas este día.</p>`}</section>`);
}

// ---------- Proyectos: vista general ----------
function vistaProyectos() {
  titulo(`Proyectos ${esAdmin() ? `<button class="btn primario pequeño-btn" id="nuevo-proy-2">＋ Proyecto</button>` : ""}`);
  $("#nuevo-proy-2")?.addEventListener("click", () => modalProyecto());
  const lista = E.proyectos.filter((p) => !p.archivado && (E.verTerminados || p.estado !== "terminado"));
  const tarjetas = lista.map((p) => {
    const a = avanceProyecto(p.id), r = perfil(p.responsable_id), ms = miembrosDe(p.id);
    const atrasado = p.fecha_fin && p.fecha_fin < hoy() && p.estado !== "terminado";
    return `<a class="tarjeta-proy" href="#p/${p.id}" style="--c:${esc(p.color)}">
      <div class="tp-cab"><strong>${esc(p.nombre)}</strong><span class="estado-proy ${p.estado}">${ESTADOS_PROY[p.estado]}</span></div>
      ${p.cliente || p.ubicacion ? `<small>${esc([p.cliente, p.ubicacion].filter(Boolean).join(" · "))}</small>` : ""}
      <div class="tp-avance"><span>${a.pct}% completado</span><span>${a.completadas}/${a.total}</span></div>${barra(a.pct, p.color)}
      <div class="tp-pie">
        <span>${p.fecha_inicio || p.fecha_fin ? `📅 ${fechaCorta(p.fecha_inicio) || "…"} → <span class="${atrasado ? "rojo-t" : ""}">${fechaCorta(p.fecha_fin) || "…"}</span>` : ""}</span>
        <span class="avatares">${r ? avatar(r, "resp") : ""}${ms.filter((x) => x.id !== r?.id).slice(0, 4).map((x) => avatar(x)).join("")}</span>
      </div>
      ${a.vencidas ? `<small class="rojo-t">⚠️ ${a.vencidas} tareas vencidas</small>` : ""}
    </a>`;
  }).join("");
  const items = lista.map((p) => {
    const ts = E.tareas.filter((t) => t.proyecto_id === p.id);
    const fechas = ts.flatMap((t) => [t.fecha_inicio, t.fecha_limite]).filter(Boolean).sort();
    return { id: p.id, tipo: "proyecto", label: p.nombre, color: p.color, inicio: p.fecha_inicio || fechas[0], fin: p.fecha_fin || fechas.at(-1), pct: avanceProyecto(p.id).pct };
  });
  contenido(`
    <div class="filtros-proy"><label class="check-inline"><input type="checkbox" id="ver-term" ${E.verTerminados ? "checked" : ""}/> Mostrar terminados</label></div>
    <div class="grid-proy">${tarjetas || vacio("🏗️", esAdmin() ? "Crea tu primer proyecto con «＋ Proyecto»." : "Aún no participas en proyectos.")}</div>
    ${lista.length ? `<section class="grupo"><h3>Cronograma general</h3>${gantt(items)}</section>` : ""}`);
  $("#ver-term").onchange = (e) => { E.verTerminados = e.target.checked; render(); };
}

// ---------- Proyecto: panel, lista por fases y Gantt ----------
function vistaProyecto() {
  const p = proyecto(E.proyectoId);
  if (!p) { location.hash = "proyectos"; return; }
  titulo(`<span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}
    ${esAdmin() ? `<button class="btn-icono" id="editar-proyecto" title="Editar proyecto">✏️</button>` : ""}`);
  $("#editar-proyecto")?.addEventListener("click", () => modalProyecto(p));
  const a = avanceProyecto(p.id), r = perfil(p.responsable_id), ms = miembrosDe(p.id);
  const lista = ordenar(tareasDelFiltro().filter((t) => t.proyecto_id === p.id));
  const fases = seccionesDe(p.id);
  const info = [p.cliente && `🏢 ${esc(p.cliente)}`, p.ubicacion && `📍 ${esc(p.ubicacion)}`,
    (p.fecha_inicio || p.fecha_fin) && `📅 ${fechaCorta(p.fecha_inicio) || "…"} → ${fechaCorta(p.fecha_fin) || "…"}`,
    r && `👷 ${esc(r.nombre)}`].filter(Boolean);
  let cuerpo = "";
  if (E.pestañaProy === "lista") {
    const bloque = (tit, ts, sid) => {
      const abiertas = ts.filter((t) => !hecha(t)), cerradas = ts.filter(hecha);
      if (!ts.length && sid === undefined) return "";
      const btn = `<button class="btn texto" data-nueva-seccion="${sid ?? ""}" style="margin-left:auto">＋ Tarea</button>`;
      return `<section class="grupo"><h3>${tit} <span class="cant">${abiertas.length}</span>${btn}</h3>
        ${abiertas.map((t) => filaTarea(t, { sinProyecto: true })).join("")}
        ${cerradas.length ? `<details><summary class="suave">Completadas (${cerradas.length})</summary>${cerradas.map((t) => filaTarea(t, { sinProyecto: true })).join("")}</details>` : ""}
      </section>`;
    };
    cuerpo = fases.map((s) => bloque(`📂 ${esc(s.nombre)}${s.fecha_inicio || s.fecha_fin ? ` <small class="subt">${fechaCorta(s.fecha_inicio)} → ${fechaCorta(s.fecha_fin)}</small>` : ""}`, lista.filter((t) => t.seccion_id === s.id), s.id)).join("")
      + bloque(fases.length ? "Sin fase" : "Tareas", lista.filter((t) => !t.seccion_id || !seccion(t.seccion_id)), fases.length ? (lista.some((t) => !t.seccion_id) ? "" : undefined) : "");
    if (!lista.length && !fases.length) cuerpo = vacio("📂", "Este proyecto no tiene tareas aún.") + `<p style="text-align:center"><button class="btn primario" data-nueva-seccion="">＋ Primera tarea</button></p>`;
  } else {
    const items = [];
    for (const s of [...fases, null]) {
      const ts = lista.filter((t) => (s ? t.seccion_id === s.id : !t.seccion_id || !seccion(t.seccion_id)));
      const fs = ts.flatMap((t) => [t.fecha_inicio, t.fecha_limite]).filter(Boolean).sort();
      if (s) items.push({ tipo: "fase", label: s.nombre, color: p.color, inicio: s.fecha_inicio || fs[0], fin: s.fecha_fin || fs.at(-1) });
      else if (ts.length && fases.length) items.push({ tipo: "fase", label: "Sin fase", color: "#9ca3af" });
      ts.forEach((t) => items.push({ id: t.id, tipo: "tarea", label: t.titulo, color: p.color, inicio: t.fecha_inicio || t.fecha_limite, fin: t.fecha_limite || t.fecha_inicio, hecha: hecha(t), persona: perfil(t.asignado_a)?.nombre }));
    }
    const sinFecha = lista.filter((t) => !t.fecha_limite && !t.fecha_inicio).length;
    cuerpo = gantt(items) + (sinFecha ? `<p class="suave">${sinFecha} tareas sin fechas no aparecen en el cronograma.</p>` : "");
  }
  contenido(`
    <div class="cab-proy">
      ${info.length ? `<div class="info-proy">${info.map((x) => `<span>${x}</span>`).join("")}<span class="estado-proy ${p.estado}">${ESTADOS_PROY[p.estado]}</span></div>` : ""}
      ${p.descripcion ? `<p class="suave">${esc(p.descripcion)}</p>` : ""}
      <div class="stats-proy">
        <div><strong>${a.pct}%</strong><span>Avance</span></div>
        <div><strong>${a.pendientes}</strong><span>Pendientes</span></div>
        <div class="${a.vencidas ? "rojo-t" : ""}"><strong>${a.vencidas}</strong><span>Vencidas</span></div>
        <div><strong>${a.completadas}</strong><span>Completadas</span></div>
      </div>${barra(a.pct, p.color)}
      ${ms.length ? `<div class="miembros-proy"><small>Equipo:</small>${ms.map((x) => avatar(x)).join("")}</div>` : ""}
    </div>
    <div class="pestañas"><button data-pest="lista" class="${E.pestañaProy === "lista" ? "activo" : ""}">📋 Lista</button><button data-pest="gantt" class="${E.pestañaProy === "gantt" ? "activo" : ""}">📊 Cronograma</button></div>
    ${cuerpo}`);
}

// ---------- Diagrama de Gantt (HTML/CSS) ----------
function gantt(items) {
  const conFecha = items.filter((i) => i.inicio && i.fin);
  if (!conFecha.length) return `<p class="suave">Agrega fechas (inicio y/o límite) para ver el cronograma.</p>`;
  const h = hoy();
  let min = conFecha.map((i) => (i.inicio < i.fin ? i.inicio : i.fin)).sort()[0];
  let max = conFecha.map((i) => (i.inicio > i.fin ? i.inicio : i.fin)).sort().at(-1);
  if (h < min && difDias(h, min) < 30) min = h;
  if (h > max && difDias(max, h) < 30) max = h;
  min = sumarDias(min, -2); max = sumarDias(max, 3);
  const dias = difDias(min, max) + 1;
  const dw = dias <= 40 ? 28 : dias <= 100 ? 14 : dias <= 250 ? 6 : 3;
  const ancho = dias * dw;
  // Encabezado: meses y días
  let meses = "", numeros = "";
  for (let i = 0; i < dias; i++) {
    const d = sumarDias(min, i), f = fecha(d);
    if (i === 0 || f.getDate() === 1) meses += `<span style="left:${i * dw}px">${f.toLocaleDateString("es", { month: "short", year: "2-digit" })}</span>`;
    if (dw >= 14 || (dw >= 6 && f.getDay() === 1)) numeros += `<span style="left:${i * dw}px;width:${dw >= 14 ? dw : dw * 7}px" class="${f.getDay() === 0 || f.getDay() === 6 ? "finde" : ""}">${f.getDate()}</span>`;
  }
  const xHoy = h >= min && h <= max ? difDias(min, h) * dw + dw / 2 : null;
  const filas = items.map((i) => {
    let barraHtml = "";
    if (i.inicio && i.fin) {
      const a = i.inicio < i.fin ? i.inicio : i.fin, b = i.inicio < i.fin ? i.fin : i.inicio;
      const x = difDias(min, a) * dw, w = Math.max(dw, (difDias(a, b) + 1) * dw);
      const vencida = i.tipo === "tarea" && !i.hecha && i.fin < h;
      barraHtml = `<div class="g-barra g-${i.tipo} ${i.hecha ? "hecha" : ""} ${vencida ? "vencida" : ""}" style="left:${x}px;width:${w}px;--c:${esc(i.color)}"
        title="${esc(i.label)} · ${fechaCorta(a)} → ${fechaCorta(b)}${i.persona ? " · " + esc(i.persona) : ""}" ${i.id ? `data-g="${i.tipo}:${i.id}"` : ""}>
        ${i.pct !== undefined ? `<i style="width:${i.pct}%"></i>` : ""}<em>${i.tipo !== "tarea" ? esc(i.label) : ""}</em></div>`;
    }
    return `<div class="g-fila g-${i.tipo}"><div class="g-etq" ${i.id ? `data-g="${i.tipo}:${i.id}"` : ""} title="${esc(i.label)}">${i.tipo === "tarea" && i.hecha ? "✓ " : ""}${esc(i.label)}</div>
      <div class="g-pista" style="width:${ancho}px">${barraHtml}</div></div>`;
  }).join("");
  return `<div class="gantt"><div class="g-interior">
    <div class="g-fila g-cab"><div class="g-etq"></div><div class="g-pista" style="width:${ancho}px"><div class="g-meses">${meses}</div><div class="g-dias">${numeros}</div></div></div>
    ${filas}
    ${xHoy !== null ? `<div class="g-hoy" style="left:calc(var(--g-etq) + ${xHoy}px)"></div>` : ""}
  </div></div>`;
}

// ---------- Equipo ----------
function vistaEquipo() {
  titulo("Equipo");
  const h = hoy();
  const filas = E.perfiles.map((p) => {
    const suyas = E.tareas.filter((t) => t.asignado_a === p.id && !hecha(t));
    const venc = suyas.filter((t) => t.fecha_limite && t.fecha_limite < h).length;
    return `<div class="persona">${avatar(p)}
      <div class="info"><strong>${esc(p.nombre)}</strong>${p.id === E.yo.id ? " (tú)" : ""}
        <small>${esc(p.email)}</small>
        <small><a data-ver="${p.id}">${suyas.length} pendientes</a>${venc ? ` · <span class="rojo-t">${venc} vencidas</span>` : ""}</small></div>
      <select data-rol="${p.id}">
        <option value="miembro" ${p.rol === "miembro" ? "selected" : ""}>Miembro</option>
        <option value="admin" ${p.rol === "admin" ? "selected" : ""}>Admin</option>
      </select></div>`;
  }).join("");
  contenido(`<div class="nota">
      <strong>¿Cómo agrego personas?</strong> Envíales el enlace de esta app para que se registren con su correo.
      Aparecerán aquí como <em>Miembro</em>. Para que vean un proyecto completo, agrégalos como miembros en ✏️ Editar proyecto.<br>
      <strong>Miembro:</strong> ve sus tareas y los proyectos donde es miembro, cambia el estado de lo suyo y comenta. <strong>Admin:</strong> crea proyectos, asigna y ve todo.
    </div>${filas}`);
}

// ---------- Clics dentro del contenido ----------
$("#contenido").addEventListener("click", async (e) => {
  const chk = e.target.closest("[data-check]");
  if (chk) { e.stopPropagation(); return alternarCompleta(chk.dataset.check); }
  const ver = e.target.closest("[data-ver]");
  if (ver) { E.persona = ver.dataset.ver; location.hash = "todas"; return render(); }
  const acc = e.target.closest("[data-accion]");
  if (acc?.dataset.accion === "avisos") return activarAvisos();
  const pest = e.target.closest("[data-pest]");
  if (pest) { E.pestañaProy = pest.dataset.pest; return render(); }
  const mes = e.target.closest("[data-mes]");
  if (mes) {
    const n = +mes.dataset.mes;
    if (n === 0) { E.calMes = hoy().slice(0, 7); E.calDia = hoy(); }
    else { const [y, m] = E.calMes.split("-").map(Number); const d = new Date(y, m - 1 + n, 1); E.calMes = isoLocal(d).slice(0, 7); }
    return render();
  }
  const nf = e.target.closest("[data-nueva-fecha]");
  if (nf) return modalTarea(null, { fecha_limite: nf.dataset.nuevaFecha });
  const ns = e.target.closest("[data-nueva-seccion]");
  if (ns) return modalTarea(null, { proyecto_id: E.proyectoId, seccion_id: ns.dataset.nuevaSeccion || null });
  const g = e.target.closest("[data-g]");
  if (g) {
    const [tipo, id] = g.dataset.g.split(":");
    if (tipo === "proyecto") location.hash = "p/" + id;
    else if (tipo === "tarea") modalTarea(E.tareas.find((t) => t.id === id));
    return;
  }
  const chip = e.target.closest(".chip[data-id]");
  if (chip) { e.stopPropagation(); return modalTarea(E.tareas.find((t) => t.id === chip.dataset.id)); }
  const dia = e.target.closest("[data-dia]");
  if (dia) { E.calDia = dia.dataset.dia; if (dia.classList.contains("fuera")) E.calMes = E.calDia.slice(0, 7); return render(); }
  const fila = e.target.closest(".tarea");
  if (fila) modalTarea(E.tareas.find((t) => t.id === fila.dataset.id));
});
$("#contenido").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-rol]");
  if (!sel) return;
  const { error } = await sb.from("perfiles").update({ rol: sel.value }).eq("id", sel.dataset.rol);
  if (error) aviso(errorTexto(error), true); else aviso("Rol actualizado");
  await cargarTodo(); render();
});

async function alternarCompleta(id) {
  const t = E.tareas.find((x) => x.id === id);
  if (!t) return;
  const antes = t.estado;
  t.estado = hecha(t) ? "pendiente" : "completada";
  t.completada_en = hecha(t) ? new Date().toISOString() : null;
  render();
  const { error } = await sb.from("tareas").update({ estado: t.estado }).eq("id", id);
  if (error) { t.estado = antes; render(); return aviso(errorTexto(error), true); }
  aviso(hecha(t) ? (t.repetir !== "no" ? "✓ Completada · se programó la siguiente 🔁" : "✓ Tarea completada") : "Tarea reabierta");
  if (t.repetir !== "no") { await cargarTodo(); render(); }
}

// =====================================================================
//  RECORDATORIOS (notificaciones push)
// =====================================================================
const b64aBytes = (b64) => { const p = "=".repeat((4 - (b64.length % 4)) % 4); const s = atob((b64 + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const pushSoportado = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function guardarSuscripcion(sub) {
  const j = sub.toJSON();
  const { error } = await sb.from("push_suscripciones").upsert(
    { usuario_id: E.yo.id, endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, dispositivo: navigator.userAgent.slice(0, 150) },
    { onConflict: "endpoint" });
  return error;
}

async function revisarAvisos() {
  const btn = $("#btn-avisos");
  if (!btn) return;
  if (!pushSoportado() || !CONFIG.VAPID_PUBLIC_KEY) { btn.textContent = "🔕 Avisos no disponibles aquí"; return; }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (Notification.permission === "granted" && sub) {
    btn.textContent = "🔔 Recordatorios activos"; btn.classList.add("activo");
    guardarSuscripcion(sub); // por si cambió de usuario o se perdió
  } else {
    btn.textContent = Notification.permission === "denied" ? "🔕 Avisos bloqueados" : "🔕 Activar recordatorios";
    btn.classList.remove("activo");
  }
}

async function activarAvisos() {
  if (!pushSoportado()) {
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    return aviso(ios ? "En iPhone/iPad: primero agrega la app a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí." : "Este navegador no permite avisos. Usa Chrome, Edge o Firefox.", true);
  }
  if ($("#btn-avisos").classList.contains("activo")) {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification("🔔 Prueba de recordatorio", { body: "Así te llegarán los avisos de tus tareas.", icon: "icon-192.png", badge: "icon-192.png" });
    return aviso("Te envié una notificación de prueba");
  }
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return aviso("Permiso denegado. Actívalo en la configuración del navegador (ícono 🔒 junto a la dirección).", true);
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription() ||
      await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(CONFIG.VAPID_PUBLIC_KEY) });
    const error = await guardarSuscripcion(sub);
    if (error) throw error;
    aviso("🔔 Recordatorios activados en este dispositivo");
    reg.showNotification("🔔 Recordatorios activados", { body: "Recibirás avisos de tareas asignadas y recordatorios.", icon: "icon-192.png" });
  } catch (err) {
    aviso("No se pudo activar: " + errorTexto(err) + (/brave/i.test(navigator.userAgent) || navigator.brave ? " (En Brave: Configuración → Privacidad → activa «Usar servicios de Google para mensajes push»)" : ""), true);
  }
  revisarAvisos();
  if (E.vista === "panel") render();
}

// =====================================================================
//  MODALES
// =====================================================================
const modal = $("#modal");
let modalTareaId = null;
function abrirModal(html) { $("#modal-cuerpo").innerHTML = html; if (!modal.open) modal.showModal(); }
function cerrarModal() { modal.close(); }
modal.addEventListener("close", () => { modalTareaId = null; $("#modal-cuerpo").innerHTML = ""; });
modal.addEventListener("click", (e) => { if (e.target === modal) cerrarModal(); });
const cabezaModal = (t) => `<div class="modal-cabeza"><h3>${t}</h3><button class="btn-icono" type="button" data-cerrar>✕</button></div>`;
$("#modal-cuerpo").addEventListener("click", (e) => { if (e.target.closest("[data-cerrar]")) cerrarModal(); });

// ---------- Tarea (nueva / editar) ----------
function modalTarea(t = null, valores = {}) {
  const nueva = !t;
  const editaTodo = esAdmin() || nueva || t.creado_por === E.yo.id;
  const puedeBorrar = !nueva && (esAdmin() || t.creado_por === E.yo.id);
  const puedeEstado = !nueva && (esAdmin() || t.asignado_a === E.yo.id || t.creado_por === E.yo.id);
  modalTareaId = t?.id || null;

  const def = t || {
    titulo: "", descripcion: "", prioridad: 4, repetir: "no",
    proyecto_id: E.vista === "proyecto" ? E.proyectoId : null, seccion_id: null,
    fecha_limite: E.vista === "hoy" ? hoy() : E.vista === "calendario" ? E.calDia : null,
    fecha_inicio: null, recordatorio_en: null,
    asignado_a: esAdmin() && !["yo", "todos"].includes(filtro()) ? filtro() : E.yo.id,
    ...valores,
  };

  const optsProyecto = `<option value="">📥 Bandeja (sin proyecto)</option>` + E.proyectos.filter((p) => !p.archivado || p.id === def.proyecto_id)
    .map((p) => `<option value="${p.id}" ${p.id === def.proyecto_id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("");
  const optsSeccion = (pid, sel) => `<option value="">— Sin fase —</option>` + seccionesDe(pid).map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.nombre)}</option>`).join("");
  const optsPersona = (esAdmin() ? E.perfiles : [E.yo])
    .map((p) => `<option value="${p.id}" ${p.id === def.asignado_a ? "selected" : ""}>${esc(p.nombre)}${p.id === E.yo.id ? " (yo)" : ""}</option>`).join("")
    + (esAdmin() ? `<option value="" ${!def.asignado_a ? "selected" : ""}>— Sin asignar —</option>` : "");
  const optsPrioridad = Object.entries(PRIORIDADES).map(([k, v]) => `<option value="${k}" ${+k === def.prioridad ? "selected" : ""}>${v}</option>`).join("");
  const optsRepetir = Object.entries(REPETIR).map(([k, v]) => `<option value="${k}" ${k === def.repetir ? "selected" : ""}>${v}</option>`).join("");

  const formulario = editaTodo ? `
    <form id="form-tarea" class="modal-cuerpo" style="padding:0">
      <label>Título<input name="titulo" required value="${esc(def.titulo)}" placeholder="Ej.: Revisar instalación eléctrica" /></label>
      <label>Descripción<textarea name="descripcion" placeholder="Detalles (opcional)">${esc(def.descripcion)}</textarea></label>
      <div class="fila">
        <label>Proyecto<select name="proyecto_id">${optsProyecto}</select></label>
        <label id="campo-fase" class="${def.proyecto_id && seccionesDe(def.proyecto_id).length ? "" : "oculto"}">Fase<select name="seccion_id">${optsSeccion(def.proyecto_id, def.seccion_id)}</select></label>
      </div>
      <div class="fila">
        <label>Asignado a<select name="asignado_a" ${esAdmin() ? "" : "disabled"}>${optsPersona}</select></label>
        <label>Prioridad<select name="prioridad">${optsPrioridad}</select></label>
      </div>
      <div class="fila">
        <label>Fecha límite<input type="date" name="fecha_limite" value="${def.fecha_limite || ""}" /></label>
        <label>Fecha de inicio <small class="ayuda">(aparece desde ese día)</small><input type="date" name="fecha_inicio" value="${def.fecha_inicio || ""}" /></label>
      </div>
      <div class="fila">
        <label>⏰ Recordatorio<input type="datetime-local" name="recordatorio_en" value="${aInputLocal(def.recordatorio_en)}" /></label>
        <label>🔁 Repetir<select name="repetir">${optsRepetir}</select></label>
      </div>
      <p class="ayuda">El recordatorio llega a la persona asignada en los dispositivos donde activó los recordatorios. Al completar una tarea repetitiva se crea la siguiente automáticamente.</p>
      <div class="modal-pie">
        ${puedeBorrar ? `<button type="button" class="btn peligro" id="borrar-tarea">Eliminar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nueva ? "Crear tarea" : "Guardar"}</button></div>
      </div>
    </form>` : `
    <div class="solo-lectura">
      <div style="font-size:1.05rem;color:var(--texto);margin-bottom:.4rem"><strong>${esc(t.titulo)}</strong></div>
      ${t.descripcion ? `<p style="white-space:pre-wrap;margin:.3rem 0 .6rem">${esc(t.descripcion)}</p>` : ""}
      <div>📁 <strong>${esc(proyecto(t.proyecto_id)?.nombre || "Bandeja")}</strong>${seccion(t.seccion_id) ? " › " + esc(seccion(t.seccion_id).nombre) : ""}
        · 📅 <strong>${t.fecha_limite ? formatoFecha(t.fecha_limite) : "Sin fecha"}</strong> · ${PRIORIDADES[t.prioridad]}</div>
      ${t.fecha_inicio ? `<div>⏳ Inicia: <strong>${formatoFecha(t.fecha_inicio)}</strong></div>` : ""}
      ${t.recordatorio_en ? `<div>⏰ Recordatorio: <strong>${fechaHora(t.recordatorio_en)}</strong></div>` : ""}
      ${t.repetir !== "no" ? `<div>🔁 ${REPETIR[t.repetir]}</div>` : ""}
      <div style="margin-top:.3rem">Asignada a <strong>${esc(perfil(t.asignado_a)?.nombre || "—")}</strong> por <strong>${esc(perfil(t.creado_por)?.nombre || "—")}</strong></div>
    </div>`;

  const estado = puedeEstado ? `<div><label style="margin-bottom:.3rem">Estado</label><div class="estados">
      ${Object.entries(ESTADOS).map(([k, v]) => `<button type="button" data-estado="${k}" class="${t.estado === k ? "activo" : ""}">${v}</button>`).join("")}
    </div></div>` : (!nueva ? `<div class="suave">Estado: <strong>${ESTADOS[t.estado]}</strong></div>` : "");

  const comentarios = nueva ? "" : `<div class="comentarios"><h4>💬 Comentarios y fotos</h4><div id="lista-comentarios"><div class="spinner chico"></div></div>
    <form class="nuevo-comentario" id="form-comentario">
      <textarea name="texto" placeholder="Escribe un comentario o avance…" style="min-height:60px"></textarea>
      <img id="previa" class="vista-previa oculto" alt="" />
      <div class="acciones">
        <label class="adjuntar">📷 Adjuntar foto<input type="file" name="foto" accept="image/*" /></label>
        <button class="btn primario" type="submit">Enviar</button>
      </div>
    </form></div>`;

  abrirModal(cabezaModal(nueva ? "Nueva tarea" : "Detalle de tarea") + `<div class="modal-cuerpo">${estado}${formulario}${comentarios}</div>`);
  if (nueva) setTimeout(() => $("#form-tarea [name=titulo]")?.focus(), 50);

  const ft = $("#form-tarea");
  ft?.proyecto_id.addEventListener("change", () => {
    const pid = ft.proyecto_id.value;
    ft.seccion_id.innerHTML = optsSeccion(pid, null);
    $("#campo-fase").classList.toggle("oculto", !pid || !seccionesDe(pid).length);
  });
  ft?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("[type=submit]");
    const datos = {
      titulo: f.titulo.value.trim(),
      descripcion: f.descripcion.value.trim(),
      proyecto_id: f.proyecto_id.value || null,
      seccion_id: f.proyecto_id.value ? f.seccion_id.value || null : null,
      asignado_a: esAdmin() ? (f.asignado_a.value || null) : (nueva ? E.yo.id : t.asignado_a),
      fecha_limite: f.fecha_limite.value || null,
      fecha_inicio: f.fecha_inicio.value || null,
      recordatorio_en: desdeInputLocal(f.recordatorio_en.value),
      repetir: f.repetir.value,
      prioridad: +f.prioridad.value,
    };
    if (!datos.titulo) return;
    if (datos.repetir !== "no" && !datos.fecha_limite) return aviso("Para repetir una tarea ponle una fecha límite.", true);
    if (datos.fecha_inicio && datos.fecha_limite && datos.fecha_inicio > datos.fecha_limite) return aviso("La fecha de inicio no puede ser posterior a la fecha límite.", true);
    if (datos.recordatorio_en && new Date(datos.recordatorio_en) < new Date() && (nueva || datos.recordatorio_en !== t.recordatorio_en)) {
      if (!confirm("La hora del recordatorio ya pasó; se enviará de inmediato. ¿Continuar?")) return;
    }
    btn.disabled = true;
    const r = nueva ? await sb.from("tareas").insert({ ...datos, creado_por: E.yo.id }) : await sb.from("tareas").update(datos).eq("id", t.id);
    btn.disabled = false;
    if (r.error) return aviso(errorTexto(r.error), true);
    aviso(nueva ? "Tarea creada" : "Cambios guardados");
    cerrarModal();
    await cargarTodo(); render();
  });

  $("#borrar-tarea")?.addEventListener("click", async () => {
    if (!confirm("¿Eliminar esta tarea y sus comentarios? No se puede deshacer.")) return;
    const { data: fotos } = await sb.from("comentarios").select("foto_path").eq("tarea_id", t.id).not("foto_path", "is", null);
    if (fotos?.length) await sb.storage.from("fotos").remove(fotos.map((x) => x.foto_path));
    const { error } = await sb.from("tareas").delete().eq("id", t.id);
    if (error) return aviso(errorTexto(error), true);
    aviso("Tarea eliminada"); cerrarModal(); await cargarTodo(); render();
  });

  $$(".estados button").forEach((b) => b.addEventListener("click", async () => {
    const { error } = await sb.from("tareas").update({ estado: b.dataset.estado }).eq("id", t.id);
    if (error) return aviso(errorTexto(error), true);
    t.estado = b.dataset.estado;
    $$(".estados button").forEach((x) => x.classList.toggle("activo", x === b));
    aviso("Estado: " + ESTADOS[t.estado] + (t.estado === "completada" && t.repetir !== "no" ? " · siguiente programada 🔁" : ""));
    await cargarTodo(); render();
  }));

  if (!nueva) {
    cargarComentarios(t.id);
    const fc = $("#form-comentario");
    fc.foto.addEventListener("change", () => {
      const file = fc.foto.files[0], img = $("#previa");
      if (file) { img.src = URL.createObjectURL(file); img.classList.remove("oculto"); } else img.classList.add("oculto");
    });
    fc.addEventListener("submit", (e) => { e.preventDefault(); enviarComentario(t.id, fc); });
  }
}

async function cargarComentarios(tareaId) {
  const cont = $("#lista-comentarios");
  if (!cont) return;
  const { data, error } = await sb.from("comentarios").select("*").eq("tarea_id", tareaId).order("creado");
  if (error) { cont.innerHTML = `<p class="msg">${esc(errorTexto(error))}</p>`; return; }
  const rutas = data.filter((c) => c.foto_path).map((c) => c.foto_path);
  const urls = {};
  if (rutas.length) {
    const { data: firmadas } = await sb.storage.from("fotos").createSignedUrls(rutas, 3600);
    (firmadas || []).forEach((f) => { if (f.signedUrl) urls[f.path] = f.signedUrl; });
  }
  if (modalTareaId !== tareaId) return;
  cont.innerHTML = data.length ? data.map((c) => {
    const a = perfil(c.autor_id);
    const borrar = c.autor_id === E.yo.id || esAdmin() ? `<a data-borrar-com="${c.id}" data-ruta="${esc(c.foto_path || "")}" style="margin-left:auto;color:var(--texto-2)">Eliminar</a>` : "";
    return `<div class="comentario">${avatar(a)}<div class="c-cuerpo">
      <div class="c-cab"><strong style="color:var(--texto)">${esc(a?.nombre || "—")}</strong>${fechaHora(c.creado)}${borrar}</div>
      ${c.texto ? `<p>${esc(c.texto)}</p>` : ""}
      ${c.foto_path && urls[c.foto_path] ? `<img src="${urls[c.foto_path]}" alt="Foto adjunta" loading="lazy" data-abrir="${urls[c.foto_path]}" />` : ""}
    </div></div>`;
  }).join("") : `<p class="suave">Sin comentarios todavía.</p>`;
}

$("#modal-cuerpo").addEventListener("click", async (e) => {
  const img = e.target.closest("[data-abrir]");
  if (img) return window.open(img.dataset.abrir, "_blank");
  const b = e.target.closest("[data-borrar-com]");
  if (!b || !confirm("¿Eliminar este comentario?")) return;
  if (b.dataset.ruta) await sb.storage.from("fotos").remove([b.dataset.ruta]);
  const { error } = await sb.from("comentarios").delete().eq("id", b.dataset.borrarCom);
  if (error) return aviso(errorTexto(error), true);
  cargarComentarios(modalTareaId);
});

async function comprimirFoto(file, max = 1600, calidad = 0.8) {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, "image/jpeg", calidad));
  } catch { return file; }
}

async function enviarComentario(tareaId, f) {
  const texto = f.texto.value.trim(), archivo = f.foto.files[0];
  if (!texto && !archivo) return;
  const btn = f.querySelector("[type=submit]");
  btn.disabled = true; btn.textContent = archivo ? "Subiendo…" : "Enviando…";
  try {
    let foto_path = null;
    if (archivo) {
      const blob = await comprimirFoto(archivo);
      foto_path = `${tareaId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { error } = await sb.storage.from("fotos").upload(foto_path, blob, { contentType: "image/jpeg" });
      if (error) throw error;
    }
    const { error } = await sb.from("comentarios").insert({ tarea_id: tareaId, autor_id: E.yo.id, texto, foto_path });
    if (error) throw error;
    f.reset(); $("#previa").classList.add("oculto");
    cargarComentarios(tareaId);
  } catch (err) {
    aviso(errorTexto(err), true);
  } finally {
    btn.disabled = false; btn.textContent = "Enviar";
  }
}

// ---------- Proyecto (solo admin): datos, miembros y fases ----------
function modalProyecto(p = null) {
  const nuevo = !p;
  const miembrosAct = new Set(p ? E.miembros.filter((m) => m.proyecto_id === p.id).map((m) => m.usuario_id) : []);
  const fases = p ? seccionesDe(p.id) : [];
  const filaFase = (s = {}) => `<div class="fase-fila" data-fase-id="${s.id || ""}">
      <input name="f_nombre" placeholder="Nombre de la fase (ej. Obra civil)" value="${esc(s.nombre || "")}" />
      <input type="date" name="f_inicio" value="${s.fecha_inicio || ""}" title="Inicio" />
      <input type="date" name="f_fin" value="${s.fecha_fin || ""}" title="Fin" />
      <button type="button" class="btn-icono" data-quitar-fase title="Quitar fase">✕</button></div>`;
  abrirModal(cabezaModal(nuevo ? "Nuevo proyecto" : "Editar proyecto") + `
    <form id="form-proyecto" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required value="${esc(p?.nombre)}" placeholder="Ej.: Remodelación local 27" /></label>
      <div class="fila">
        <label>Cliente<input name="cliente" value="${esc(p?.cliente)}" placeholder="Opcional" /></label>
        <label>Ubicación<input name="ubicacion" value="${esc(p?.ubicacion)}" placeholder="Opcional" /></label>
      </div>
      <div class="fila">
        <label>Responsable<select name="responsable_id"><option value="">— Ninguno —</option>${E.perfiles.map((x) => `<option value="${x.id}" ${x.id === p?.responsable_id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select></label>
        <label>Estado<select name="estado">${Object.entries(ESTADOS_PROY).map(([k, v]) => `<option value="${k}" ${k === (p?.estado || "activo") ? "selected" : ""}>${v}</option>`).join("")}</select></label>
      </div>
      <div class="fila">
        <label>Fecha de inicio<input type="date" name="fecha_inicio" value="${p?.fecha_inicio || ""}" /></label>
        <label>Fecha de fin<input type="date" name="fecha_fin" value="${p?.fecha_fin || ""}" /></label>
      </div>
      <label>Descripción<textarea name="descripcion" placeholder="Opcional">${esc(p?.descripcion)}</textarea></label>
      <div class="fila">
        <label>Color<input type="color" name="color" value="${esc(p?.color || "#4f46e5")}" style="height:44px;padding:.2rem" /></label>
        ${nuevo ? "" : `<label class="check-inline" style="margin-top:1.4rem"><input type="checkbox" name="archivado" ${p.archivado ? "checked" : ""}/> Archivado (ocultar)</label>`}
      </div>
      <fieldset><legend>👥 Miembros del proyecto <small class="ayuda">(ven todo el proyecto)</small></legend>
        <div class="lista-check">${E.perfiles.map((x) => `<label class="check-inline"><input type="checkbox" name="miembro" value="${x.id}" ${miembrosAct.has(x.id) ? "checked" : ""}/> ${avatar(x)} ${esc(x.nombre)}${x.rol === "admin" ? " <small class=\"ayuda\">(admin)</small>" : ""}</label>`).join("")}</div>
      </fieldset>
      <fieldset><legend>📂 Fases / etapas</legend>
        <div id="fases">${fases.map(filaFase).join("")}</div>
        <button type="button" class="btn texto" id="agregar-fase">＋ Agregar fase</button>
      </fieldset>
      <div class="modal-pie">
        ${nuevo ? "" : `<button type="button" class="btn peligro" id="borrar-proyecto">Eliminar proyecto</button>`}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nuevo ? "Crear" : "Guardar"}</button></div>
      </div>
    </form>`);
  setTimeout(() => $("#form-proyecto [name=nombre]").focus(), 50);
  $("#agregar-fase").onclick = () => { $("#fases").insertAdjacentHTML("beforeend", filaFase()); $("#fases .fase-fila:last-child input").focus(); };
  $("#fases").addEventListener("click", (e) => { const b = e.target.closest("[data-quitar-fase]"); if (b) b.closest(".fase-fila").remove(); });

  $("#form-proyecto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("[type=submit]");
    const datos = {
      nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim(), color: f.color.value,
      cliente: f.cliente.value.trim(), ubicacion: f.ubicacion.value.trim(),
      responsable_id: f.responsable_id.value || null, estado: f.estado.value,
      fecha_inicio: f.fecha_inicio.value || null, fecha_fin: f.fecha_fin.value || null,
    };
    if (datos.fecha_inicio && datos.fecha_fin && datos.fecha_inicio > datos.fecha_fin) return aviso("La fecha de inicio no puede ser posterior a la de fin.", true);
    if (!nuevo) datos.archivado = f.archivado.checked;
    btn.disabled = true;
    try {
      const r = nuevo ? await sb.from("proyectos").insert({ ...datos, creado_por: E.yo.id }).select().single()
                      : await sb.from("proyectos").update(datos).eq("id", p.id).select().single();
      if (r.error) throw r.error;
      const pid = r.data.id;
      // Miembros
      const elegidos = new Set($$("[name=miembro]:checked", f).map((x) => x.value));
      const quitar = [...miembrosAct].filter((id) => !elegidos.has(id));
      const agregar = [...elegidos].filter((id) => !miembrosAct.has(id));
      if (quitar.length) { const q = await sb.from("proyecto_miembros").delete().eq("proyecto_id", pid).in("usuario_id", quitar); if (q.error) throw q.error; }
      if (agregar.length) { const q = await sb.from("proyecto_miembros").insert(agregar.map((u) => ({ proyecto_id: pid, usuario_id: u }))); if (q.error) throw q.error; }
      // Fases
      const filas = $$(".fase-fila", f).map((el, i) => ({ id: el.dataset.faseId || null, nombre: el.querySelector("[name=f_nombre]").value.trim(),
        fecha_inicio: el.querySelector("[name=f_inicio]").value || null, fecha_fin: el.querySelector("[name=f_fin]").value || null, orden: i })).filter((x) => x.nombre);
      const quedan = new Set(filas.filter((x) => x.id).map((x) => x.id));
      const borrar = fases.filter((s) => !quedan.has(s.id)).map((s) => s.id);
      if (borrar.length) { const q = await sb.from("secciones").delete().in("id", borrar); if (q.error) throw q.error; }
      for (const x of filas) {
        const { id, ...resto } = x;
        const q = id ? await sb.from("secciones").update(resto).eq("id", id) : await sb.from("secciones").insert({ ...resto, proyecto_id: pid });
        if (q.error) throw q.error;
      }
      cerrarModal(); await cargarTodo();
      aviso(nuevo ? "Proyecto creado" : "Proyecto actualizado");
      location.hash = "p/" + pid; render();
    } catch (err) {
      aviso(errorTexto(err), true);
    } finally { btn.disabled = false; }
  });

  $("#borrar-proyecto")?.addEventListener("click", async () => {
    const n = E.tareas.filter((t) => t.proyecto_id === p.id).length;
    if (!confirm(`¿Eliminar «${p.nombre}» y sus ${n} tareas? No se puede deshacer.\n\nSugerencia: si solo quieres ocultarlo, márcalo como Archivado o Terminado.`)) return;
    const { error } = await sb.from("proyectos").delete().eq("id", p.id);
    if (error) return aviso(errorTexto(error), true);
    cerrarModal(); await cargarTodo(); location.hash = "proyectos";
  });
}

// ---------- Mi perfil ----------
function modalMiPerfil() {
  abrirModal(cabezaModal("Mi perfil") + `
    <form id="form-perfil" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required value="${esc(E.yo.nombre)}" /></label>
      <label>Correo<input value="${esc(E.yo.email)}" disabled /></label>
      <label>Nueva contraseña (opcional)<input name="clave" type="password" minlength="6" autocomplete="new-password" placeholder="Dejar vacío para no cambiar" /></label>
      <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
    </form>`);
  $("#form-perfil").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from("perfiles").update({ nombre: f.nombre.value.trim() }).eq("id", E.yo.id);
    if (error) return aviso(errorTexto(error), true);
    if (f.clave.value) {
      const r = await sb.auth.updateUser({ password: f.clave.value });
      if (r.error) return aviso(errorTexto(r.error), true);
    }
    aviso("Perfil actualizado"); cerrarModal(); await cargarTodo(); render();
  });
}

function modalNuevaClave() {
  abrirModal(cabezaModal("Crear nueva contraseña") + `
    <form id="form-clave" class="modal-cuerpo">
      <label>Nueva contraseña<input name="clave" type="password" required minlength="6" autocomplete="new-password" /></label>
      <div class="modal-pie"><div class="der"><button class="btn primario">Guardar</button></div></div>
    </form>`);
  $("#form-clave").addEventListener("submit", async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: e.target.clave.value });
    if (error) return aviso(errorTexto(error), true);
    aviso("Contraseña actualizada"); cerrarModal();
  });
}

// =====================================================================
//  ARRANQUE
// =====================================================================
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
  // Si se instala una versión nueva de la app, recarga una sola vez para usarla completa
  let recargado = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!recargado && !modal.open) { recargado = true; location.reload(); } });
}
iniciar();
