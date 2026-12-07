// =====================================================================
//  APP DE TAREAS — lógica principal (JavaScript sin compilación)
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

// Fechas en hora local (formato AAAA-MM-DD)
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const hoy = () => isoLocal(new Date());
const sumarDias = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoLocal(d); };
function formatoFecha(iso) {
  if (!iso) return "";
  const h = hoy();
  if (iso === h) return "Hoy";
  if (iso === sumarDias(h, 1)) return "Mañana";
  if (iso === sumarDias(h, -1)) return "Ayer";
  return new Date(iso + "T12:00:00").toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
}
const fechaHora = (ts) => new Date(ts).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const iniciales = (n) => (n || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const colorDe = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 48%)`; };
const avatar = (p) => p ? `<span class="avatar" title="${esc(p.nombre)}" style="background:${colorDe(p.id)}">${esc(iniciales(p.nombre))}</span>` : "";

function aviso(texto, error = false) {
  const a = $("#aviso");
  a.textContent = texto;
  a.className = "aviso visible" + (error ? " error" : "");
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (a.className = "aviso"), error ? 5000 : 2500);
}
const errorTexto = (e) => (e?.message || String(e)).replace("new row violates row-level security policy", "No tienes permiso para esta acción");

// ---------- Estado ----------
const E = {
  yo: null, perfiles: [], proyectos: [], tareas: [],
  vista: "hoy", proyectoId: null,
  persona: "yo",          // filtro admin en vistas personales: "yo" | "todos" | id
  personaProy: "todos",   // filtro admin dentro de un proyecto
  iniciado: false,
};
const esAdmin = () => E.yo?.rol === "admin";
const perfil = (id) => E.perfiles.find((p) => p.id === id);
const proyecto = (id) => E.proyectos.find((p) => p.id === id);
const hecha = (t) => t.estado === "completada";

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
      if (!data.session) mostrarAuth("Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesión.", true);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    mostrarAuth(err.message === "Invalid login credentials" ? "Correo o contraseña incorrectos" : errorTexto(err));
  } finally {
    btn.disabled = false;
  }
};

$("#btn-salir").onclick = async () => { await sb.auth.signOut(); location.hash = ""; location.reload(); };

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
  E.persona = "yo";
  await cargarTodo();
  $("#cargando").classList.add("oculto");
  $("#vista-auth").classList.add("oculto");
  $("#app").classList.remove("oculto");
  leerRuta();
  suscribirCambios();
}

// =====================================================================
//  DATOS
// =====================================================================
async function cargarTodo() {
  const [pf, pr, ta] = await Promise.all([
    sb.from("perfiles").select("*").order("nombre"),
    sb.from("proyectos").select("*").order("nombre"),
    sb.from("tareas").select("*").order("fecha_limite", { ascending: true, nullsFirst: false }).order("prioridad"),
  ]);
  const err = pf.error || pr.error || ta.error;
  if (err) aviso("Error al cargar: " + errorTexto(err), true);
  E.perfiles = pf.data || [];
  E.proyectos = pr.data || [];
  E.tareas = ta.data || [];
  E.yo = perfil(E.yo.id) || E.yo;
  document.body.classList.toggle("es-admin", esAdmin());
}

let recargaPendiente;
function suscribirCambios() {
  const recargar = () => {
    clearTimeout(recargaPendiente);
    recargaPendiente = setTimeout(async () => { await cargarTodo(); render(); }, 400);
  };
  sb.channel("cambios")
    .on("postgres_changes", { event: "*", schema: "public", table: "tareas" }, recargar)
    .on("postgres_changes", { event: "*", schema: "public", table: "proyectos" }, recargar)
    .on("postgres_changes", { event: "*", schema: "public", table: "perfiles" }, recargar)
    .on("postgres_changes", { event: "*", schema: "public", table: "comentarios" }, (p) => {
      const tid = p.new?.tarea_id || p.old?.tarea_id;
      if (tid && modalTareaId === tid) cargarComentarios(tid);
    })
    .subscribe();
  // Al volver a la app (p.ej. desde otra pestaña o el teléfono bloqueado) refresca
  document.addEventListener("visibilitychange", () => { if (!document.hidden) recargar(); });
}

// Tareas según el filtro de persona (solo admin puede cambiarlo)
const filtro = () => (E.vista === "proyecto" ? E.personaProy : E.persona);
function tareasDelFiltro() {
  if (!esAdmin()) return E.tareas;
  const f = filtro();
  if (f === "todos") return E.tareas;
  const id = f === "yo" ? E.yo.id : f;
  return E.tareas.filter((t) => t.asignado_a === id);
}
const ordenar = (lista) => [...lista].sort((a, b) =>
  (a.fecha_limite || "9999") .localeCompare(b.fecha_limite || "9999") || a.prioridad - b.prioridad || a.creado.localeCompare(b.creado));

// =====================================================================
//  NAVEGACIÓN (usa #hash para que funcione el botón "atrás")
// =====================================================================
function leerRuta() {
  const h = location.hash.slice(1);
  if (h.startsWith("p/")) { E.vista = "proyecto"; E.proyectoId = h.slice(2); }
  else if (["hoy", "proximo", "todas", "completadas", "equipo"].includes(h)) E.vista = h;
  else E.vista = "hoy";
  if (E.vista === "equipo" && !esAdmin()) E.vista = "hoy";
  render();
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

// =====================================================================
//  DIBUJAR PANTALLAS
// =====================================================================
function render() {
  if (!E.yo) return;
  $("#nombre-app").textContent = CONFIG.APP_NAME;
  document.title = CONFIG.APP_NAME;
  $("#yo").innerHTML = `${avatar(E.yo)}<div><strong>${esc(E.yo.nombre)}</strong><small>${esAdmin() ? "Administrador" : "Miembro"} · editar</small></div>`;

  // Filtro de persona (admin)
  const fp = $("#filtro-persona");
  fp.innerHTML = `<option value="yo">Mis tareas</option><option value="todos">Todo el equipo</option>` +
    E.perfiles.filter((p) => p.id !== E.yo.id).map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("");
  fp.value = filtro();
  fp.classList.toggle("oculto", E.vista === "equipo");

  // Menú lateral
  $$("#nav-principal a").forEach((a) => a.classList.toggle("activo", a.dataset.vista === E.vista));
  const base = esAdmin() && E.persona !== "todos" ? E.tareas.filter((t) => t.asignado_a === (E.persona === "yo" ? E.yo.id : E.persona)) : E.tareas;
  const h = hoy();
  $("#c-hoy").textContent = base.filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite <= h).length || "";
  $("#nav-proyectos").innerHTML = E.proyectos.filter((p) => !p.archivado).map((p) => {
    const n = E.tareas.filter((t) => t.proyecto_id === p.id && !hecha(t)).length;
    return `<a data-proyecto="${p.id}" class="${E.vista === "proyecto" && E.proyectoId === p.id ? "activo" : ""}">
      <span class="punto" style="background:${esc(p.color)}"></span>${esc(p.nombre)}<em class="contador">${n || ""}</em></a>`;
  }).join("") || `<p style="padding:0 .6rem;font-size:.85rem;color:var(--texto-2)">${esAdmin() ? "Crea tu primer proyecto con ＋" : "Sin proyectos aún"}</p>`;

  const vistas = { hoy: vistaHoy, proximo: vistaProximo, todas: vistaTodas, completadas: vistaCompletadas, proyecto: vistaProyecto, equipo: vistaEquipo };
  (vistas[E.vista] || vistaHoy)();
}

const titulo = (t) => ($("#titulo-vista").innerHTML = t);
const contenido = (html) => ($("#contenido").innerHTML = html);
const vacio = (emoji, texto) => `<div class="vacio"><div class="grande">${emoji}</div><p>${texto}</p></div>`;

function filaTarea(t, { sinProyecto = false } = {}) {
  const p = proyecto(t.proyecto_id), a = perfil(t.asignado_a), h = hoy();
  const meta = [];
  if (t.fecha_limite) {
    const cls = !hecha(t) && t.fecha_limite < h ? "vence" : t.fecha_limite === h ? "hoy" : "";
    meta.push(`<span class="${cls}">📅 ${formatoFecha(t.fecha_limite)}</span>`);
  }
  if (t.estado === "en_progreso") meta.push(`<span class="etiqueta-estado">En progreso</span>`);
  if (p && !sinProyecto) meta.push(`<span><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}</span>`);
  if (!p && !sinProyecto) meta.push(`<span>📥 Bandeja</span>`);
  if (esAdmin() && a && a.id !== E.yo.id && filtro() !== a.id) meta.push(`<span>👤 ${esc(a.nombre)}</span>`);
  return `<div class="tarea ${hecha(t) ? "completa" : ""}" data-id="${t.id}">
    <button class="check p${t.prioridad} ${hecha(t) ? "hecho" : ""}" data-check="${t.id}" title="${hecha(t) ? "Reabrir" : "Completar"}">✓</button>
    <div class="tarea-cuerpo"><div class="tarea-titulo">${esc(t.titulo)}</div>${meta.length ? `<div class="tarea-meta">${meta.join("")}</div>` : ""}</div>
    ${a ? avatar(a) : ""}
  </div>`;
}
const grupo = (tit, lista, opc = {}, clase = "") => lista.length
  ? `<section class="grupo"><h3 class="${clase}">${tit} <span class="cant">${lista.length}</span></h3>${lista.map((t) => filaTarea(t, opc)).join("")}</section>` : "";

function vistaHoy() {
  const h = hoy();
  titulo(`Hoy <small style="font-weight:400;color:var(--texto-2);font-size:.9rem">${new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}</small>`);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && t.fecha_limite));
  const vencidas = pend.filter((t) => t.fecha_limite < h), deHoy = pend.filter((t) => t.fecha_limite === h);
  contenido(grupo("Vencidas", vencidas, {}, "vencido") + grupo("Hoy", deHoy) || vacio("🎉", "No tienes tareas para hoy."));
}

function vistaProximo() {
  titulo("Próximos 7 días");
  const h = hoy(), lim = sumarDias(h, 6);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite <= lim));
  let html = grupo("Vencidas", pend.filter((t) => t.fecha_limite < h), {}, "vencido");
  for (let i = 0; i < 7; i++) {
    const d = sumarDias(h, i);
    const etiqueta = i < 2 ? formatoFecha(d) + " · " + new Date(d + "T12:00:00").toLocaleDateString("es", { weekday: "long" }) : formatoFecha(d);
    html += grupo(etiqueta, pend.filter((t) => t.fecha_limite === d));
  }
  contenido(html || vacio("🗓️", "Nada programado para los próximos 7 días."));
}

function vistaTodas() {
  const nom = esAdmin() && E.persona !== "yo" ? (E.persona === "todos" ? "Todo el equipo" : esc(perfil(E.persona)?.nombre)) : "Todas mis tareas";
  titulo(nom);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t)));
  let html = grupo("📥 Bandeja (sin proyecto)", pend.filter((t) => !t.proyecto_id), { sinProyecto: true });
  for (const p of E.proyectos) html += grupo(`<span class="punto" style="background:${esc(p.color)};margin:0"></span> ${esc(p.nombre)}`, pend.filter((t) => t.proyecto_id === p.id), { sinProyecto: true });
  contenido(html || vacio("✨", "No hay tareas pendientes."));
}

function vistaCompletadas() {
  titulo("Completadas");
  const lista = tareasDelFiltro().filter(hecha).sort((a, b) => (b.completada_en || "").localeCompare(a.completada_en || "")).slice(0, 150);
  contenido(lista.length ? `<section class="grupo">${lista.map((t) => filaTarea(t)).join("")}</section>` : vacio("📭", "Aún no hay tareas completadas."));
}

function vistaProyecto() {
  const p = proyecto(E.proyectoId);
  if (!p) { location.hash = "hoy"; return; }
  titulo(`<span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}
    ${esAdmin() ? `<button class="btn-icono" id="editar-proyecto" title="Editar proyecto">✏️</button>` : ""}`);
  $("#editar-proyecto")?.addEventListener("click", () => modalProyecto(p));
  const lista = ordenar(tareasDelFiltro().filter((t) => t.proyecto_id === p.id));
  const comp = lista.filter(hecha);
  let html = p.descripcion ? `<p style="color:var(--texto-2);margin-top:0">${esc(p.descripcion)}</p>` : "";
  html += grupo("En progreso", lista.filter((t) => t.estado === "en_progreso"), { sinProyecto: true });
  html += grupo("Pendientes", lista.filter((t) => t.estado === "pendiente"), { sinProyecto: true });
  if (comp.length) html += `<details class="grupo"><summary style="cursor:pointer;color:var(--texto-2);font-size:.9rem">Completadas (${comp.length})</summary>${comp.map((t) => filaTarea(t, { sinProyecto: true })).join("")}</details>`;
  contenido(html.trim() ? html : vacio("📂", "Este proyecto no tiene tareas aún."));
}

function vistaEquipo() {
  titulo("Equipo");
  const h = hoy();
  const filas = E.perfiles.map((p) => {
    const suyas = E.tareas.filter((t) => t.asignado_a === p.id && !hecha(t));
    const venc = suyas.filter((t) => t.fecha_limite && t.fecha_limite < h).length;
    return `<div class="persona">${avatar(p)}
      <div class="info"><strong>${esc(p.nombre)}</strong>${p.id === E.yo.id ? " (tú)" : ""}
        <small>${esc(p.email)}</small>
        <small><a data-ver="${p.id}">${suyas.length} pendientes</a>${venc ? ` · <span style="color:var(--rojo)">${venc} vencidas</span>` : ""}</small></div>
      <select data-rol="${p.id}">
        <option value="miembro" ${p.rol === "miembro" ? "selected" : ""}>Miembro</option>
        <option value="admin" ${p.rol === "admin" ? "selected" : ""}>Admin</option>
      </select></div>`;
  }).join("");
  contenido(`<div class="nota">
      <strong>¿Cómo agrego personas?</strong> Envíales el enlace de esta app para que se registren con su correo.
      Aparecerán aquí como <em>Miembro</em> y ya podrás asignarles tareas.<br>
      <strong>Miembro:</strong> ve solo sus tareas, cambia su estado y comenta. <strong>Admin:</strong> crea proyectos, asigna y ve todo.
    </div>${filas}`);
}

// Clics dentro de la lista
$("#contenido").addEventListener("click", async (e) => {
  const chk = e.target.closest("[data-check]");
  if (chk) { e.stopPropagation(); return alternarCompleta(chk.dataset.check); }
  const ver = e.target.closest("[data-ver]");
  if (ver) { E.persona = ver.dataset.ver; location.hash = "todas"; return render(); }
  const fila = e.target.closest(".tarea");
  if (fila) modalTarea(E.tareas.find((t) => t.id === fila.dataset.id));
});
$("#contenido").addEventListener("change", async (e) => {
  const sel = e.target.closest("[data-rol]");
  if (!sel) return;
  const { error } = await sb.from("perfiles").update({ rol: sel.value }).eq("id", sel.dataset.rol);
  if (error) { aviso(errorTexto(error), true); }
  else aviso("Rol actualizado");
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
  if (error) { t.estado = antes; render(); aviso(errorTexto(error), true); }
  else aviso(hecha(t) ? "✓ Tarea completada" : "Tarea reabierta");
}

// =====================================================================
//  MODALES
// =====================================================================
const modal = $("#modal");
let modalTareaId = null;
function abrirModal(html) {
  $("#modal-cuerpo").innerHTML = html;
  if (!modal.open) modal.showModal();
}
function cerrarModal() { modal.close(); }
modal.addEventListener("close", () => { modalTareaId = null; $("#modal-cuerpo").innerHTML = ""; });
modal.addEventListener("click", (e) => { if (e.target === modal) cerrarModal(); });
const cabezaModal = (t) => `<div class="modal-cabeza"><h3>${t}</h3><button class="btn-icono" type="button" data-cerrar>✕</button></div>`;
$("#modal-cuerpo").addEventListener("click", (e) => { if (e.target.closest("[data-cerrar]")) cerrarModal(); });

// ---------- Tarea (nueva / editar) ----------
function modalTarea(t = null) {
  const nueva = !t;
  const editaTodo = esAdmin() || nueva || t.creado_por === E.yo.id;
  const puedeBorrar = !nueva && (esAdmin() || t.creado_por === E.yo.id);
  modalTareaId = t?.id || null;

  // Valores por defecto para una tarea nueva
  const def = t || {
    titulo: "", descripcion: "", prioridad: 4,
    proyecto_id: E.vista === "proyecto" ? E.proyectoId : null,
    fecha_limite: E.vista === "hoy" ? hoy() : null,
    asignado_a: esAdmin() && !["yo", "todos"].includes(filtro()) ? filtro() : E.yo.id,
  };

  const optsProyecto = `<option value="">📥 Bandeja (sin proyecto)</option>` + E.proyectos.filter((p) => !p.archivado || p.id === def.proyecto_id)
    .map((p) => `<option value="${p.id}" ${p.id === def.proyecto_id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("");
  const optsPersona = (esAdmin() ? E.perfiles : [E.yo])
    .map((p) => `<option value="${p.id}" ${p.id === def.asignado_a ? "selected" : ""}>${esc(p.nombre)}${p.id === E.yo.id ? " (yo)" : ""}</option>`).join("")
    + (esAdmin() ? `<option value="" ${!def.asignado_a ? "selected" : ""}>— Sin asignar —</option>` : "");
  const optsPrioridad = Object.entries(PRIORIDADES).map(([k, v]) => `<option value="${k}" ${+k === def.prioridad ? "selected" : ""}>${v}</option>`).join("");

  const formulario = editaTodo ? `
    <form id="form-tarea" class="modal-cuerpo" style="padding:0">
      <label>Título<input name="titulo" required value="${esc(def.titulo)}" placeholder="Ej.: Revisar instalación eléctrica" /></label>
      <label>Descripción<textarea name="descripcion" placeholder="Detalles (opcional)">${esc(def.descripcion)}</textarea></label>
      <div class="fila">
        <label>Proyecto<select name="proyecto_id">${optsProyecto}</select></label>
        <label>Asignado a<select name="asignado_a" ${esAdmin() ? "" : "disabled"}>${optsPersona}</select></label>
      </div>
      <div class="fila">
        <label>Fecha límite<input type="date" name="fecha_limite" value="${def.fecha_limite || ""}" /></label>
        <label>Prioridad<select name="prioridad">${optsPrioridad}</select></label>
      </div>
      <div class="modal-pie">
        ${puedeBorrar ? `<button type="button" class="btn peligro" id="borrar-tarea">Eliminar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nueva ? "Crear tarea" : "Guardar"}</button></div>
      </div>
    </form>` : `
    <div class="solo-lectura">
      <div style="font-size:1.05rem;color:var(--texto);margin-bottom:.4rem"><strong>${esc(t.titulo)}</strong></div>
      ${t.descripcion ? `<p style="white-space:pre-wrap;margin:.3rem 0 .6rem">${esc(t.descripcion)}</p>` : ""}
      <div>📁 <strong>${esc(proyecto(t.proyecto_id)?.nombre || "Bandeja")}</strong> · 📅 <strong>${t.fecha_limite ? formatoFecha(t.fecha_limite) : "Sin fecha"}</strong> · ${PRIORIDADES[t.prioridad]}</div>
      <div style="margin-top:.3rem">Asignada por <strong>${esc(perfil(t.creado_por)?.nombre || "—")}</strong></div>
    </div>`;

  const estado = nueva ? "" : `<div><label style="margin-bottom:.3rem">Estado</label><div class="estados">
      ${Object.entries(ESTADOS).map(([k, v]) => `<button type="button" data-estado="${k}" class="${t.estado === k ? "activo" : ""}">${v}</button>`).join("")}
    </div></div>`;

  const comentarios = nueva ? "" : `<div class="comentarios"><h4>💬 Comentarios y fotos</h4><div id="lista-comentarios"><div class="spinner" style="width:22px;height:22px;border-width:3px"></div></div>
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

  $("#form-tarea")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("[type=submit]");
    const datos = {
      titulo: f.titulo.value.trim(),
      descripcion: f.descripcion.value.trim(),
      proyecto_id: f.proyecto_id.value || null,
      asignado_a: esAdmin() ? (f.asignado_a.value || null) : (nueva ? E.yo.id : t.asignado_a),
      fecha_limite: f.fecha_limite.value || null,
      prioridad: +f.prioridad.value,
    };
    if (!datos.titulo) return;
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
    aviso("Estado: " + ESTADOS[t.estado]);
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
  // URLs temporales (1 hora) para las fotos privadas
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
  }).join("") : `<p style="color:var(--texto-2);font-size:.9rem">Sin comentarios todavía.</p>`;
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

// Reduce fotos del teléfono (pueden pesar 5–10 MB) a ~200–400 KB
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

// ---------- Proyecto (solo admin) ----------
function modalProyecto(p = null) {
  const nuevo = !p;
  abrirModal(cabezaModal(nuevo ? "Nuevo proyecto" : "Editar proyecto") + `
    <form id="form-proyecto" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required value="${esc(p?.nombre)}" placeholder="Ej.: Remodelación local 27" /></label>
      <label>Descripción<textarea name="descripcion" placeholder="Opcional">${esc(p?.descripcion)}</textarea></label>
      <div class="fila">
        <label>Color<input type="color" name="color" value="${esc(p?.color || "#4f46e5")}" style="height:44px;padding:.2rem" /></label>
        ${nuevo ? "" : `<label style="flex-direction:row;align-items:center;gap:.5rem;margin-top:1.4rem"><input type="checkbox" name="archivado" style="width:auto" ${p.archivado ? "checked" : ""}/> Archivado (ocultar del menú)</label>`}
      </div>
      <div class="modal-pie">
        ${nuevo ? "" : `<button type="button" class="btn peligro" id="borrar-proyecto">Eliminar proyecto</button>`}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nuevo ? "Crear" : "Guardar"}</button></div>
      </div>
    </form>`);
  setTimeout(() => $("#form-proyecto [name=nombre]").focus(), 50);

  $("#form-proyecto").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const datos = { nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim(), color: f.color.value };
    if (!nuevo) datos.archivado = f.archivado.checked;
    const r = nuevo ? await sb.from("proyectos").insert({ ...datos, creado_por: E.yo.id }).select().single()
                    : await sb.from("proyectos").update(datos).eq("id", p.id).select().single();
    if (r.error) return aviso(errorTexto(r.error), true);
    cerrarModal(); await cargarTodo();
    location.hash = "p/" + r.data.id; render();
  });

  $("#borrar-proyecto")?.addEventListener("click", async () => {
    const n = E.tareas.filter((t) => t.proyecto_id === p.id).length;
    if (!confirm(`¿Eliminar «${p.nombre}» y sus ${n} tareas? No se puede deshacer.\n\nSugerencia: si solo quieres ocultarlo, márcalo como Archivado.`)) return;
    const { error } = await sb.from("proyectos").delete().eq("id", p.id);
    if (error) return aviso(errorTexto(error), true);
    cerrarModal(); await cargarTodo(); location.hash = "hoy";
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
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
iniciar();
