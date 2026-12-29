// =====================================================================
//  APP DE TAREAS — lógica principal (JavaScript sin compilación)  v3
// =====================================================================
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { CONFIG } from "./config.js";

// ---------- Utilidades ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const pad = (n) => String(n).padStart(2, "0");
const configurado = /^https?:\/\//.test(CONFIG.SUPABASE_URL) && !CONFIG.SUPABASE_ANON_KEY.startsWith("PEGA");
const sb = configurado ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY) : null;
// v3.99 · Copia de PRUEBA (/prueba/): usa la función «tareas-prueba» y trae Google Drive. La app real no cambia.
const PRUEBA = /\/prueba\//.test(location.pathname);
if (PRUEBA) CONFIG.FUNCION_SERVIDOR = "tareas-prueba";
const DRIVE_ON = true;   // v4.0: Google Drive para todos
// v4 (en prueba): panel de actividad, barras integradas con efecto vidrio y registro de ingresos
const V4 = true;   // v4.0: para todos
if (V4) document.documentElement.classList.add("v4");
if (PRUEBA) document.addEventListener("DOMContentLoaded", () => document.body.insertAdjacentHTML("beforeend", `<div class="marca-prueba" aria-hidden="true">🧪 Copia de prueba · Google Drive</div>`));
if (PRUEBA && document.readyState !== "loading") document.body.insertAdjacentHTML("beforeend", `<div class="marca-prueba" aria-hidden="true">🧪 Copia de prueba · Google Drive</div>`);

const PRIORIDADES = { 1: "P1 · Urgente", 2: "P2 · Alta", 3: "P3 · Media", 4: "P4 · Normal" };
const ESTADOS = { pendiente: "Pendiente", en_progreso: "En progreso", completada: "Completada" };
const REPETIR = { no: "No se repite", diaria: "Diariamente", habil: "De lunes a viernes", semanal: "Semanalmente", quincenal: "Cada 15 días", mensual: "Mensualmente", trimestral: "Cada 3 meses", semestral: "Cada 6 meses", anual: "Anualmente" };
// Repetición: frecuencia + «cada N» + fin (fecha o número de veces)
const UNIDAD_REP = { diaria: ["día", "días"], habil: ["día hábil", "días hábiles"], semanal: ["semana", "semanas"], mensual: ["mes", "meses"], anual: ["año", "años"] };
// Las repeticiones antiguas (cada 15 días, 3 y 6 meses) se leen como «semanal cada 2», «mensual cada 3/6»
const REP_ANTIGUA = { quincenal: ["semanal", 2], trimestral: ["mensual", 3], semestral: ["mensual", 6] };
const normRep = (rep, cada = 1) => REP_ANTIGUA[rep] ? { repetir: REP_ANTIGUA[rep][0], cada: REP_ANTIGUA[rep][1] * (Math.max(1, +cada || 1)) }
  : { repetir: rep || "no", cada: Math.max(1, +cada || 1) };
const fechaCompleta = (iso) => fecha(iso).toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
// «Cada cuánto» = número + unidad. Con 1 se lee en singular («cada día»); con más, en plural («cada 3 días»).
// Los días hábiles ya no son una unidad aparte: se eligen con «Días que cuentan» (L M M J V S D)
const UNIDADES_UI = ["diaria", "semanal", "mensual", "anual"];
const optsUnidad = (sel, n) => `<option value="no" ${sel === "no" ? "selected" : ""}>No se repite</option>` + UNIDADES_UI.map((k) =>
  `<option value="${k}" ${k === sel ? "selected" : ""}>${UNIDAD_REP[k][+n > 1 ? 1 : 0]}</option>`).join("");
// Días de la semana: 1 = lunes … 7 = domingo (como en la base de datos)
const LETRAS_DIA = ["L", "M", "M", "J", "V", "S", "D"], NOMBRES_DIA = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"];
const diaSemana = (iso) => ((fecha(iso).getDay() + 6) % 7) + 1;
const normDias = (d) => { const s = [...new Set(String(d || "").replace(/[^1-7]/g, ""))].sort().join(""); return s && s !== "1234567" ? s : null; };
const textoDias = (d) => { d = normDias(d); return !d ? "" : d === "12345" ? "lun a vie" : d === "123456" ? "lun a sáb" : [...d].map((x) => NOMBRES_DIA[x - 1]).join(", "); };
// Feriados del equipo (los carga cargarTodo)
let feriadosSet = new Set();
const indexarFeriados = () => (feriadosSet = new Set((E.feriados || []).map((f) => f.fecha)));
const diaCuenta = (iso, dias, sinFeriados) => (!dias || dias.includes(String(diaSemana(iso)))) && !(sinFeriados && feriadosSet.has(iso));
// Siguiente vez (igual que la base de datos): en días cuenta solo los días que cuentan; en semanas, meses
// y años usa la fecha normal y, si cae en un día que no cuenta o en feriado, pasa al siguiente que sí.
function siguienteRep(actual, nominal, rep, cada = 1, dias = null, sinFeriados = true) {
  const { repetir, cada: n } = normRep(rep, cada);
  const dd = repetir === "habil" ? normDias(dias) || "12345" : normDias(dias);
  if (repetir === "diaria" || repetir === "habil") {
    let d = actual, i = 0, g = 0;
    while (i < n && g++ < 3700) { d = sumarDias(d, 1); if (diaCuenta(d, dd, sinFeriados)) i++; }
    return { proxima: d, nominal: null };
  }
  const nom = siguienteFecha(nominal || actual, repetir, n);
  let d = nom, g = 0;
  while (!diaCuenta(d, dd, sinFeriados) && g++ < 400) d = sumarDias(d, 1);
  return { proxima: d, nominal: d === nom ? null : nom };
}
// Cuántas veces cae la repetición entre «desde» y «hasta» (ambas incluidas) y cuál es la última fecha
function serieRep(desde, rep, cada, hasta, dias = null, sinFeriados = true) {
  let n = 1, d = desde, nom = null, ultima = desde;
  while (n < 1000) { const s = siguienteRep(d, nom, rep, cada, dias, sinFeriados); d = s.proxima; nom = s.nominal; if (d > hasta) break; ultima = d; n++; }
  return { n, ultima };
}
function textoRepeticion(t, conFin = true) {
  if (!t?.repetir || t.repetir === "no") return "No se repite";
  const { repetir, cada } = normRep(t.repetir, t.repetir_cada);
  let x = repetir === "habil" ? (cada === 1 ? "De lunes a viernes" : `Cada ${cada} días hábiles`)
    : cada === 1 ? REPETIR[repetir] : `Cada ${cada} ${UNIDAD_REP[repetir]?.[1] || ""}`;
  if (repetir !== "habil" && textoDias(t.repetir_dias)) x += ` (${textoDias(t.repetir_dias)})`;
  if (conFin && t.repetir_hasta) x += ` hasta el ${fechaCompleta(t.repetir_hasta)}`;
  if (conFin && t.repetir_veces) x += t.repetir_veces === 1 ? " · última vez" : ` · quedan ${t.repetir_veces} veces`;
  return x;
}
const ESTADOS_PROY = { activo: "Activo", pausado: "Pausado", terminado: "Terminado" };
const DURACIONES = [15, 30, 45, 60, 90, 120, 180, 240, 480];
const ROLES = { admin: "Admin", miembro: "Miembro", invitado: "Invitado" };
const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

// Fechas en hora local (AAAA-MM-DD)
const isoLocal = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const hoy = () => isoLocal(new Date());
const fecha = (iso) => new Date(iso + "T12:00:00");
const sumarDias = (iso, n) => { const d = fecha(iso); d.setDate(d.getDate() + n); return isoLocal(d); };
const difDias = (a, b) => Math.round((fecha(b) - fecha(a)) / 864e5);
const lunesDe = (iso) => sumarDias(iso, -((fecha(iso).getDay() + 6) % 7));
const mayus = (x) => x.charAt(0).toUpperCase() + x.slice(1);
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
const horaCorta = (h) => (h ? String(h).slice(0, 5) : "");
const fmtDur = (m) => !m ? "" : m < 60 ? `${m} min` : `${+(m / 60).toFixed(1)} h`;
const fmtTam = (b) => !b ? "" : b < 1048576 ? `${Math.round(b / 1024)} KB` : `${(b / 1048576).toFixed(1)} MB`;
const aInputLocal = (ts) => { if (!ts) return ""; const d = new Date(ts); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const iniciales = (n) => (n || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
const colorDe = (id) => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 55% 48%)`; };
const avatar = (p, extra = "") => !p ? "" : p.foto_url
  ? `<span class="avatar con-foto ${extra}" title="${esc(p.nombre)}" style="background:${colorDe(p.id)}"><img src="${esc(p.foto_url)}" alt="${esc(iniciales(p.nombre))}" loading="lazy" onerror="this.remove()" /></span>`
  : `<span class="avatar ${extra}" title="${esc(p.nombre)}" style="background:${colorDe(p.id)}">${esc(iniciales(p.nombre))}</span>`;
// Foto de perfil: recorta al centro en cuadrado, la reduce y la sube a la carpeta pública "avatares"
async function subirFotoPerfil(uid, file) {
  if (!file || !file.type.startsWith("image/")) throw new Error("Elige una imagen (foto)");
  const bmp = await createImageBitmap(file);
  const lado = Math.min(bmp.width, bmp.height), T = 320;
  const c = document.createElement("canvas"); c.width = c.height = T;
  c.getContext("2d").drawImage(bmp, (bmp.width - lado) / 2, (bmp.height - lado) / 2, lado, lado, 0, 0, T, T);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.85));
  const ruta = `${uid}/foto-${Date.now()}.jpg`;
  const up = await sb.storage.from("avatares").upload(ruta, blob, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw up.error;
  const url = sb.storage.from("avatares").getPublicUrl(ruta).data.publicUrl;
  const r = await sb.from("perfiles").update({ foto_url: url }).eq("id", uid);
  if (r.error) throw r.error;
  const p = perfil(uid); if (p) p.foto_url = url; if (E.yo.id === uid) E.yo.foto_url = url;
  return url;
}
async function quitarFotoPerfil(uid) {
  const r = await sb.from("perfiles").update({ foto_url: null }).eq("id", uid);
  if (r.error) throw r.error;
  const p = perfil(uid); if (p) p.foto_url = null; if (E.yo.id === uid) E.yo.foto_url = null;
}
const bloqueFoto = (p) => `<div class="foto-perfil" data-uid="${p.id}">
    <span class="fp-avatar">${avatar(p)}</span>
    <div class="fp-acc"><strong>Foto de perfil</strong><small>Así todos saben de quién es cada tarea, comentario y actividad.</small>
      <div class="fp-botones"><label class="btn primario chico">📷 ${p.foto_url ? "Cambiar" : "Agregar"} foto<input type="file" accept="image/*" hidden data-foto-subir /></label>
      ${p.foto_url ? `<button type="button" class="btn chico" data-foto-quitar>Quitar</button>` : ""}</div></div></div>`;
function activarBloqueFoto(cont) {
  const caja = cont.querySelector(".foto-perfil"); if (!caja) return;
  const uid = caja.dataset.uid;
  const repintar = () => { caja.outerHTML = bloqueFoto(perfil(uid) || E.yo); activarBloqueFoto(cont); render(); };
  caja.querySelector("[data-foto-subir]").onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    caja.classList.add("guardando");
    try { await subirFotoPerfil(uid, f); aviso("📷 Foto actualizada"); repintar(); }
    catch (err) { caja.classList.remove("guardando"); aviso(errorTexto(err), true); }
  };
  caja.querySelector("[data-foto-quitar]")?.addEventListener("click", async () => {
    try { await quitarFotoPerfil(uid); aviso("Foto quitada"); repintar(); } catch (err) { aviso(errorTexto(err), true); }
  });
}

function aviso(texto, error = false) {
  const a = $("#aviso");
  // Si hay una ventana abierta, el aviso va dentro de ella (si no, queda oculto detrás en el celular)
  const dlg = [...document.querySelectorAll("dialog[open]")].pop();
  const destino = dlg || document.body;
  if (a.parentElement !== destino) destino.appendChild(a);
  // En el chat queda justo encima de la caja de escribir, tenga la altura que tenga
  const caja = dlg?.querySelector(".chat-redactar");
  a.style.bottom = caja ? caja.offsetHeight + 10 + "px" : "";
  a.textContent = texto;
  a.className = "aviso visible" + (error ? " error" : "");
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (a.className = "aviso"), error ? Math.max(5000, String(texto).length * 60) : 2600);   // los avisos largos duran más
}
const errorTexto = (e) => (e?.message || String(e)).replace(/new row violates row-level security policy.*/, "No tienes permiso para esta acción");

// ---------- Apariencia (tema, modo, fondo) ----------
const TEMAS = { sol: "Sol", oceano: "Océano", coral: "Coral" };
const MODOS = { auto: "Automático", claro: "Claro", intermedio: "Intermedio", oscuro: "Oscuro" };
const FONDOS = { aurora: "Aurora", liso: "Liso", burbujas: "Burbujas", degradado: "Degradado" };
const ESTILOS_CHAT = { whatsapp: "WhatsApp", iphone: "iPhone", moderno: "Moderno" };   // cómo se ve el chat (cada quien elige)
// La copia de prueba guarda su propia apariencia: probar un estilo ahí no cambia el de la app real en este teléfono
const SUF_AP = PRUEBA ? "-prueba" : "";
function apariencia() {
  const base = { tema: "sol", modo: "auto", fondo: "aurora", chat: "moderno", titulo: 1 };
  try {
    const a = { ...base, ...JSON.parse(localStorage.getItem("apariencia" + SUF_AP) || localStorage.getItem("apariencia") || "{}") }; if (!ESTILOS_CHAT[a.chat]) a.chat = "moderno";
    // v3.83: el fondo «Aurora» se pone una vez para todos; después cada quien puede cambiarlo en Apariencia
    if (!localStorage.getItem("fondo-aurora" + SUF_AP)) { a.fondo = "aurora"; localStorage.setItem("fondo-aurora" + SUF_AP, "1"); localStorage.setItem("apariencia" + SUF_AP, JSON.stringify(a)); }
    // v4.2.1: el chat «Moderno» se pone una vez para todos; después cada quien puede cambiarlo en Apariencia
    if (!localStorage.getItem("chat-moderno" + SUF_AP)) { a.chat = "moderno"; localStorage.setItem("chat-moderno" + SUF_AP, "1"); localStorage.setItem("apariencia" + SUF_AP, JSON.stringify(a)); }
    if (!FONDOS[a.fondo]) a.fondo = "aurora";
    return a;
  } catch { return base; }
}
function aplicarApariencia(cambios = {}) {
  const a = { ...apariencia(), ...cambios };
  try { localStorage.setItem("apariencia" + SUF_AP, JSON.stringify(a)); } catch { /* sin almacenamiento */ }
  const r = document.documentElement;
  // v3.61: «Intermedio» usa todo lo del modo oscuro con un gris pizarra más suave (data-tono)
  r.dataset.tema = a.tema; r.dataset.modo = a.modo === "intermedio" ? "oscuro" : a.modo; r.dataset.tono = a.modo === "intermedio" ? "intermedio" : ""; r.dataset.fondo = a.fondo;
  r.style.setProperty("--esc-tit", Math.min(1, Math.max(.7, +a.titulo || 1)));   // v3.64: tamaño de los títulos (el máximo es el de siempre)
  document.querySelectorAll("dialog.chat").forEach((d) => (d.dataset.estilo = a.chat));
  const oscuro = a.modo === "oscuro" || (a.modo === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  $('meta[name="theme-color"]')?.setAttribute("content", a.modo === "intermedio" ? "#474d57" : oscuro ? "#0d0e10" : a.fondo === "aurora" ? "#d8dde6" : "#f4f4f0");
}
aplicarApariencia();
// v3.83 · Fondo Aurora que responde al toque: en claro, las manchas de color se apartan como si presionaras y sale una onda;
// en oscuro, una luz se enciende donde tocas y te sigue mientras arrastras.
(() => {
  const raiz = document.documentElement;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let abajo = false, cuadro = 0, px = 0, py = 0, desde = 0, apagar = 0;
  const poner = (x, y) => {
    px = x; py = y; if (cuadro) return;
    cuadro = requestAnimationFrame(() => {
      cuadro = 0;
      raiz.style.setProperty("--tx", px + "px"); raiz.style.setProperty("--ty", py + "px");
      raiz.style.setProperty("--dx", ((px / innerWidth) - .5).toFixed(3)); raiz.style.setProperty("--dy", ((py / innerHeight) - .5).toFixed(3));
    });
  };
  addEventListener("pointerdown", (e) => {
    if (raiz.dataset.fondo !== "aurora") return;
    abajo = true; poner(e.clientX, e.clientY); desde = performance.now(); clearTimeout(apagar);
    raiz.classList.add("toca");
  }, { passive: true, capture: true });
  addEventListener("pointermove", (e) => { if (abajo) poner(e.clientX, e.clientY); }, { passive: true, capture: true });
  addEventListener("touchmove", (e) => { if (abajo && e.touches[0]) poner(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true, capture: true });   // al deslizar el teléfono cancela el «pointer», pero la luz te sigue
  // v3.86: un toque normal dura ~0.1 s; el efecto se queda al menos 0.5 s para que alcance a verse
  const soltar = () => { if (!abajo) return; abajo = false; apagar = setTimeout(() => raiz.classList.remove("toca"), Math.max(0, 500 - (performance.now() - desde))); };
  ["pointerup", "touchend", "touchcancel"].forEach((ev) => addEventListener(ev, soltar, { passive: true, capture: true }));
})();

// ---------- Estado ----------
const E = {
  yo: null, perfiles: [], proyectos: [], tareas: [], miembros: [], secciones: [],
  etiquetas: [], tareaEtiquetas: [], coasig: [], filtros: [], plantillas: [], recordatorios: [],
  feriados: [], conteos: [], enLinea: new Map(), misLecturas: new Map(), lecturas: new Map(), recep: new Map(),
  vista: "hoy", proyectoId: null, pestañaProy: "lista", verTerminados: false,
  persona: "yo", personaProy: "todos",
  calModo: "semana", personaCal: "todos", calRangos: false, calMes: hoy().slice(0, 7), calDia: hoy(), calSemana: lunesDe(hoy()),
  filtroId: null, busqueda: "",
  iniciado: false,
};
const esAdmin = () => E.yo?.rol === "admin";
const esInvitado = () => E.yo?.rol === "invitado";
const perfil = (id) => E.perfiles.find((p) => p.id === id);
// Autor de un comentario: alguien de la app, o el nombre que trae un comentario de Freedcamp
const autorDe = (c) => perfil(c?.autor_id) || (c?.autor_externo ? { id: "fc:" + c.autor_externo, nombre: c.autor_externo } : null);
const nombreAutor = (c) => autorDe(c)?.nombre || "—";
const proyecto = (id) => E.proyectos.find((p) => p.id === id);
const seccion = (id) => E.secciones.find((s) => s.id === id);
const etiqueta = (id) => E.etiquetas.find((x) => x.id === id);
const tarea = (id) => E.tareas.find((t) => t.id === id);
const seccionesDe = (pid) => E.secciones.filter((s) => s.proyecto_id === pid).sort((a, b) => a.orden - b.orden || a.creado.localeCompare(b.creado));
const miembrosDe = (pid) => E.miembros.filter((m) => m.proyecto_id === pid).map((m) => perfil(m.usuario_id)).filter(Boolean);
const etiquetasDe = (tid) => E.tareaEtiquetas.filter((x) => x.tarea_id === tid).map((x) => etiqueta(x.etiqueta_id)).filter(Boolean);
const subtareasDe = (tid) => E.tareas.filter((t) => t.parent_id === tid).sort((a, b) => a.creado.localeCompare(b.creado));
const recordatoriosDe = (tid) => E.recordatorios.filter((r) => r.tarea_id === tid).sort((a, b) => a.en.localeCompare(b.en));
const hecha = (t) => t.estado === "completada";
const yaInicio = (t) => !t.fecha_inicio || t.fecha_inicio <= hoy();
const raiz = (lista) => lista.filter((t) => !t.parent_id || !tarea(t.parent_id));
// Varias personas por tarea: responsable principal (asignado_a) + adicionales (tarea_asignados)
const extrasDe = (tid) => E.coasig.filter((x) => x.tarea_id === tid).map((x) => x.usuario_id);
const asignadosDe = (t) => [...new Set([t.asignado_a, ...extrasDe(t.id)].filter(Boolean))];
const asignadaA = (t, uid) => t.asignado_a === uid || E.coasig.some((x) => x.tarea_id === t.id && x.usuario_id === uid);
// Encargados de proyecto: admin, responsable o miembro marcado como encargado
const esEncargado = (pid) => !!pid && (esAdmin() || proyecto(pid)?.responsable_id === E.yo.id ||
  E.miembros.some((m) => m.proyecto_id === pid && m.usuario_id === E.yo.id && m.encargado));
const encargadosDe = (pid) => [...new Set([proyecto(pid)?.responsable_id, ...E.miembros.filter((m) => m.proyecto_id === pid && m.encargado).map((m) => m.usuario_id)].filter(Boolean))].map(perfil).filter(Boolean);
const puedeEditar = (t) => esAdmin() || t.creado_por === E.yo.id || asignadaA(t, E.yo.id) || esEncargado(t.proyecto_id);
function avatarEstado(t, p) {
  if (!E.lecturas || p.id === E.yo?.id || hecha(t)) return avatar(p);
  const e = estadoLectura(t, p.id, E.lecturas);
  const [cls, txt] = e.clase === "sin-leer" ? ["av-sin", "aún no la recibe"] : e.clase === "recibida" ? ["av-recibida", `la recibió ${cuandoCorto(e.recibido)} · aún no la abre`] : e.clase === "cambio" ? ["av-cambio", "la vio antes del último cambio"]
    : t.estado === "en_progreso" ? ["av-trabajando", `la vio (${cuandoCorto(e.visto)}) · en progreso`] : ["av-visto", `la vio ${cuandoCorto(e.visto)}`];
  return `<span class="av-est ${cls}" title="${esc(p.nombre.split(" ")[0])}: ${txt}">${avatar(p)}</span>`;
}
const avatares = (t, max = 3) => { const ps = asignadosDe(t).map(perfil).filter(Boolean);
  return ps.length ? `<span class="avatares" data-av="${t.id}">${ps.slice(0, max).map((p) => avatarEstado(t, p)).join("")}${ps.length > max ? `<span class="avatar mas-av">+${ps.length - max}</span>` : ""}</span>` : ""; };
// v3.65 · Personas de la fila de tarea: columna fija, en dos filas; si son muchas se enciman sin salirse del espacio
const avatares2 = (t) => {
  const ps = asignadosDe(t).map(perfil).filter(Boolean), MAX = 6;
  let lista = ps.map((p) => avatarEstado(t, p));
  if (lista.length > MAX) lista = [...lista.slice(0, MAX - 1), `<span class="avatar mas-av">+${ps.length - MAX + 1}</span>`];
  const mitad = Math.ceil(lista.length / 2);
  const filas = lista.length <= 2 ? [lista] : [lista.slice(0, mitad), lista.slice(mitad)];
  return `<span class="avatares av2" data-av="${t.id}">${filas.filter((f) => f.length).map((f) => `<span class="av2-fila" style="--n:${f.length}">${f.join("")}</span>`).join("")}</span>`;
};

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
function modoAuth(registro) {
  modoRegistro = registro;
  $("#auth-modo-entrar").classList.toggle("activo", !registro);
  $("#auth-modo-crear").classList.toggle("activo", registro);
  $("#auth-boton").textContent = registro ? "Crear cuenta" : "Entrar";
  $("#campo-nombre").classList.toggle("oculto", !registro);
  $("#campo-equipo").classList.toggle("oculto", !registro || !!invitacionPendiente());
  $("#auth-msg").textContent = "";
}
// ---------- v3.33 · Equipos: enlace de invitación #unirse/CÓDIGO ----------
const invitacionPendiente = () => { try { return localStorage.getItem("invitacion") || ""; } catch { return ""; } };
const olvidarInvitacion = () => { try { localStorage.removeItem("invitacion"); } catch {} };
{ const m = /^#unirse\/([A-Za-z0-9]{6,40})$/.exec(location.hash);
  if (m) { try { localStorage.setItem("invitacion", m[1]); } catch {} history.replaceState(null, "", location.pathname + "#inicio"); } }
// Pantalla de entrada con invitación: dice a qué equipo te invitaron y abre «Crear cuenta»
async function pintarInvitacionAuth() {
  const cod = invitacionPendiente(), el = $("#auth-invitacion");
  if (!cod || !sb) return el.classList.add("oculto");
  const { data } = await sb.rpc("ver_invitacion", { cod });
  const x = data?.[0];
  el.classList.remove("oculto");
  if (!x || !x.activa) { el.textContent = "⚠️ Esa invitación ya no está activa. Pide un enlace nuevo a quien te invitó."; olvidarInvitacion(); $("#campo-equipo").classList.toggle("oculto", !modoRegistro); return; }
  el.innerHTML = x.personas >= x.max_personas
    ? `⚠️ El equipo <b>${esc(x.equipo)}</b> ya está lleno (${x.personas} de ${x.max_personas}).`
    : `👥 Te invitaron al equipo <b>${esc(x.equipo)}</b>. Crea tu cuenta o entra con la que ya tienes.`;
  modoAuth(true);
}
$("#auth-modo-entrar").onclick = () => modoAuth(false);
$("#auth-modo-crear").onclick = () => modoAuth(true);
$("#auth-olvide").onclick = async (e) => {
  e.preventDefault();
  const email = $("#form-auth").email.value.trim();
  if (!email) return mostrarAuth("Escribe tu correo primero y vuelve a tocar «¿Olvidaste tu contraseña?».");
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
      const nombre = f.nombre.value.trim(), cod = invitacionPendiente(), equipo = f.equipo.value.trim();
      if (!nombre) throw new Error("Escribe tu nombre");
      if (!cod && !equipo) throw new Error("Escribe el nombre de tu equipo");
      // Con invitación entra a ese equipo; sin ella crea su equipo y queda como administrador
      const meta = cod ? { nombre, invitacion: cod } : { nombre, equipo };
      const { data, error } = await sb.auth.signUp({ email, password, options: { data: meta, emailRedirectTo: location.origin + location.pathname } });
      if (error) throw error;
      if (!data.session) mostrarAuth("Cuenta creada. Revisa tu correo (y la carpeta de spam) para confirmarla y luego inicia sesión.", true);
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (err) {
    mostrarAuth(/rate limit/i.test(err.message) ? "Se alcanzó el límite de correos de registro por hora. Pide al administrador que te cree la cuenta desde Equipo → ＋ Usuario." :
      err.message === "Invalid login credentials" ? "Correo o contraseña incorrectos" :
      err.message === "Email not confirmed" ? "Falta confirmar tu correo. Revisa tu bandeja de entrada o spam." : errorTexto(err));
  } finally { btn.disabled = false; }
};
$("#btn-salir").onclick = async () => {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (sub) { await sb.from("push_suscripciones").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
  } catch { /* sin avisos en este navegador */ }
  await ponerInsignia(0);
  await sb.auth.signOut();
  location.hash = ""; location.reload();
};

async function iniciar() {
  if (!configurado) {
    mostrarAuth("⚙️ Falta configurar: abre config.js y pega la URL y la anon key de tu proyecto Supabase.");
    $("#form-auth button[type=submit]").disabled = true;
    return;
  }
  sb.auth.onAuthStateChange((evento, sesion) => {
    if (evento === "PASSWORD_RECOVERY") setTimeout(modalNuevaClave, 300);
    if (sesion && !E.iniciado) entrar(sesion);
  });
  const { data } = await sb.auth.getSession();
  if (data.session) entrar(data.session); else { mostrarAuth(); pintarInvitacionAuth(); }
}

async function entrar(sesion) {
  if (E.iniciado) return;
  E.iniciado = true;
  setTimeout(() => cargarGcal(), 2500);
  if (DRIVE_ON) setTimeout(() => cargarDrive(), 2600);
  if (V4) setTimeout(() => mostrarNovedades(), 3600);
  if (V4) setTimeout(() => cargarAvisos().then(() => mostrarAvisos()).catch(() => {}), 4300);   // v4.2: avisos generales   // ventana de novedades: una sola vez por versión   // v3.90: estado de Google Calendar (para la invitación y Mi perfil)
  let { data: yo, error } = await sb.from("perfiles").select("*").eq("id", sesion.user.id).single();
  if (error && esErrorRed(error)) { const c = leerCacheDatos(); if (c?.yo?.id === sesion.user.id) { yo = c.yo; error = null; } }
  if (error || !yo) {
    E.iniciado = false;
    await sb.auth.signOut();
    return mostrarAuth("No se encontró tu perfil. ¿Ya ejecutaste el archivo esquema.sql en Supabase?");
  }
  E.yo = yo;
  if (await revisarInvitacion()) return;
  sb.from("equipos").select("*").eq("id", yo.equipo_id).maybeSingle().then(({ data }) => { if (data) { E.equipo = data; E.repintarEquipo?.(); } });
  await cargarTodo();
  $("#cargando").classList.add("oculto");
  $("#vista-auth").classList.add("oculto");
  $("#app").classList.remove("oculto");
  leerRuta();
  suscribirCambios();
  iniciarPresencia();
  revisarAvisos();
  vaciarCola();
  enviarBorradosPend();
  registrarUso();
  cargarIntegraciones().then(render);
}
// La app anota qué versión y qué dispositivo usa cada persona (el admin lo ve en Equipo)
const dispositivoCorto = () => { const u = navigator.userAgent;
  return (/iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Windows/.test(u) ? "PC" : /Mac/.test(u) ? "Mac" : "Otro")
    + (matchMedia("(display-mode: standalone)").matches || navigator.standalone === true ? " · app instalada" : " · navegador"); };
let usoRegistrado = 0;
async function registrarUso() {
  if (!E.yo || Date.now() - usoRegistrado < 110000) return;  // como mucho cada ~2 minutos
  usoRegistrado = Date.now();
  try { await sb.rpc("registrar_uso", { version_: VERSION_APP, dispositivo_: dispositivoCorto() }); } catch { /* base sin v3.11 */ }
  if (V4) try { await sb.rpc("registrar_ingreso", { dispositivo_: dispositivoCorto() }); } catch { /* base sin v4 */ }
}

// =====================================================================
//  DATOS
// =====================================================================
async function cargarTodo() {
  const consultas = [
    sb.from("perfiles").select("*").order("nombre"),
    sb.from("proyectos").select("*").order("nombre"),
    sb.from("tareas").select("*").order("fecha_limite", { ascending: true, nullsFirst: false }).order("prioridad").limit(5000),
    sb.from("proyecto_miembros").select("*"),
    sb.from("secciones").select("*").order("orden"),
    sb.from("etiquetas").select("*").order("nombre"),
    sb.from("tarea_etiquetas").select("*").limit(10000),
    sb.from("filtros").select("*").order("creado"),
    sb.from("plantillas").select("*").order("nombre"),
    sb.from("recordatorios").select("*").limit(5000),
    sb.from("tarea_asignados").select("tarea_id,usuario_id").limit(10000),
  ];
  // Feriados y conteo de comentarios/adjuntos: si la base aún no los tiene, la app sigue igual
  const extras = Promise.all([
    sb.from("feriados").select("fecha,nombre").order("fecha"),
    sb.from("conteo_comentarios").select("tarea_id,comentarios,adjuntos,ultimo").limit(20000),
    sb.from("lecturas").select("tarea_id,usuario_id,visto").limit(20000),   // v3.32: también las de las demás personas de mis tareas
    sb.from("recepciones").select("tarea_id,usuario_id,recibido,abierta").limit(20000),   // v3.41: constancia de recepción
  ]).catch(() => [{}, {}, {}, {}]);
  const r = await Promise.all(consultas);
  const err = r.find((x) => x.error)?.error;
  if (err && esErrorRed(err)) {
    const c = leerCacheDatos();
    if (c) { CLAVES_DATOS.forEach((k) => (E[k] = c[k] || [])); indexarFeriados(); indexarConteos(); }
    marcarOffline(true);
    document.body.classList.toggle("es-admin", esAdmin()); document.body.classList.toggle("es-invitado", esInvitado());
    return;
  }
  if (err) aviso("Error al cargar: " + errorTexto(err), true);
  [E.perfiles, E.proyectos, E.tareas, E.miembros, E.secciones, E.etiquetas, E.tareaEtiquetas, E.filtros, E.plantillas, E.recordatorios, E.coasig] = r.map((x) => x.data || []);
  const [fe, co, le, rc] = await extras;
  if (rc?.data && !rc.error) { E.recep = new Map(rc.data.map((x) => [`${x.tarea_id}:${x.usuario_id}`, x])); setTimeout(marcarRecibidas, 1500); }
  if (le?.data && !le.error) {
    E.lecturas = new Map(le.data.map((x) => [`${x.tarea_id}:${x.usuario_id}`, x]));
    E.misLecturas = new Map(le.data.filter((x) => x.usuario_id === E.yo.id).map((x) => [x.tarea_id, x.visto]));
  }
  if (fe?.data && !fe.error) E.feriados = fe.data;
  if (co?.data && !co.error) E.conteos = co.data;
  indexarFeriados(); indexarConteos();
  cargarOrden();   // v3.69: orden personal (no detiene la carga)
  // v3.71: lo que abriste sin señal sigue contando como visto
  if (E.lecturas) leerLecturasPend().forEach((id) => { const k = `${id}:${E.yo.id}`; if (!E.lecturas.has(k)) E.lecturas.set(k, { tarea_id: id, usuario_id: E.yo.id, visto: new Date().toISOString() }); });
  setTimeout(enviarLecturasPendientes, 3000);
  // Cambios hechos sin conexión que aún no se envían: se ven aplicados
  leerCola().forEach((op) => { if (op.tabla !== "tareas") return;
    if (op.tipo === "update") op.ids.forEach((id) => { const t = E.tareas.find((x) => x.id === id); if (t) Object.assign(t, op.datos); });
    else if (!E.tareas.some((x) => x.id === op.datos.id)) E.tareas.push({ ...op.datos, estado: "pendiente", creado: new Date().toISOString() }); });
  const pendBorrar = new Set(leerBorrados());
  if (borrando.size || pendBorrar.size) E.tareas = E.tareas.filter((t) => !borrando.has(t.id) && !pendBorrar.has(t.id));
  if (!err) { guardarCacheDatos(); if (E.offline && !leerCola().length) marcarOffline(false); }
  E.yo = perfil(E.yo.id) || E.yo;
  document.body.classList.toggle("es-admin", esAdmin());
  document.body.classList.toggle("es-invitado", esInvitado());
  contarSinLeer();
}
// Recargas sin amontonarse: si llega otra mientras una está en curso, se hace una sola más al terminar
let cargaEnCurso = null, cargaOtraVez = false;
const recargar = async () => {
  if (!E.yo) return;  // sesión cerrada o vencida: no hay nada que recargar
  if (cargaEnCurso) { cargaOtraVez = true; return cargaEnCurso; }
  cargaEnCurso = (async () => { try { await cargarTodo(); render(); } finally { cargaEnCurso = null; } })();
  await cargaEnCurso;
  if (cargaOtraVez) { cargaOtraVez = false; await recargar(); }
};

// ---------- Modo sin conexión: datos guardados + cola de cambios ----------
const CLAVES_DATOS = ["perfiles", "proyectos", "tareas", "miembros", "secciones", "etiquetas", "tareaEtiquetas", "filtros", "plantillas", "recordatorios", "coasig", "feriados", "conteos"];
// Comentarios y adjuntos por tarea (para marcarlos en las listas)
let conteosMap = new Map();
const indexarConteos = () => (conteosMap = new Map((E.conteos || []).map((x) => [x.tarea_id, x])));
let recargaConteos;
const refrescarConteos = () => { clearTimeout(recargaConteos); recargaConteos = setTimeout(async () => {
  const { data, error } = await sb.from("conteo_comentarios").select("tarea_id,comentarios,adjuntos,ultimo").limit(20000);
  if (!error && data) { E.conteos = data; indexarConteos(); render(); contarSinLeer(); } }, 800); };
const esErrorRed = (err) => !navigator.onLine || /Failed to fetch|NetworkError|Load failed|network|fetch/i.test(err?.message || String(err || ""));
function guardarCacheDatos() {
  try { const d = { yo: E.yo, t: Date.now() }; CLAVES_DATOS.forEach((k) => (d[k] = E[k])); localStorage.setItem("cache-datos", JSON.stringify(d)); } catch {}
}
function leerCacheDatos() { try { return JSON.parse(localStorage.getItem("cache-datos") || "null"); } catch { return null; } }
const leerCola = () => { try { return JSON.parse(localStorage.getItem("cola-offline") || "[]"); } catch { return []; } };
const guardarCola = (c) => { try { localStorage.setItem("cola-offline", JSON.stringify(c)); } catch {} };
async function ejecutarOp(op) {
  const q = op.tipo === "insert" ? sb.from(op.tabla).insert(op.datos) : sb.from(op.tabla).update(op.datos).in("id", op.ids);
  const r = await q; if (r.error) throw r.error;
}
// Escribe en Supabase; si no hay señal, guarda el cambio para enviarlo después
async function escribir(op) {
  const encolar = () => { guardarCola([...leerCola(), op]); marcarOffline(true); return { enCola: true }; };
  if (!navigator.onLine) return encolar();
  try { await ejecutarOp(op); return {}; } catch (err) { if (esErrorRed(err)) return encolar(); throw err; }
}
async function vaciarCola() {
  const cola = leerCola(); if (!cola.length) return marcarOffline(!navigator.onLine);
  if (!navigator.onLine) return;
  const quedan = [];
  for (const op of cola) { try { await ejecutarOp(op); } catch (err) { if (esErrorRed(err)) quedan.push(op); else console.warn("Cambio descartado:", err); } }
  guardarCola(quedan);
  if (cola.length > quedan.length) { aviso(`☁️ Se enviaron ${cola.length - quedan.length} cambios hechos sin conexión`); await recargar(); }
  marcarOffline(quedan.length > 0 || !navigator.onLine);
}
function marcarOffline(v) {
  E.offline = !!v; document.body.classList.toggle("sin-conexion", !!v);
  const b = $("#estado-red"); if (!b) return;
  const n = leerCola().length;
  b.classList.toggle("oculto", !v);
  b.innerHTML = `📴 <strong>Sin conexión</strong> · ${n ? `${n} ${n === 1 ? "cambio" : "cambios"} por enviar` : "mostrando datos guardados"}`;
}
addEventListener("online", () => { vaciarCola(); enviarBorradosPend(); recargar(); });
addEventListener("offline", () => marcarOffline(true));

let recargaPendiente;
let canalCambios = null, estadoCanal = "", reintentoCanal = 0;
const programarRecarga = () => { clearTimeout(recargaPendiente); recargaPendiente = setTimeout(recargar, 400); };
// v3.48: si la conexión en vivo se cae (pantalla apagada, cambio de señal), se vuelve a conectar sola
function reconectarCanal(motivo) {
  clearTimeout(reconectarCanal.t);
  reconectarCanal.t = setTimeout(() => {
    const viejo = canalCambios; canalCambios = null; estadoCanal = ""; pintarVivo();
    try { if (viejo) sb.removeChannel(viejo); } catch {}
    crearCanal();
    refrescoRapido();   // lo que llegó mientras estaba caída
  }, motivo === "ya" ? 0 : Math.min(30000, 1000 * 2 ** reintentoCanal++));
}
// Trae lo nuevo sin recargar toda la app: conteos, burbuja de chats y el chat abierto
function refrescoRapido() {
  if (!E.yo) return;
  refrescarConteos(); contarSinLeer();
  if (chatDlg.open && chatRef) cargarHilo(chatRef, chatLista);
}
function suscribirCambios() {
  crearCanal();
  E.notas = E.notas.filter((n) => n.usuario_id === E.yo.id);   // en un teléfono compartido no se ven las notas de otra persona
  pintarFlotantes(); cargarNotas();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    programarRecarga(); revisarAvisos(); registrarUso();
    if (estadoCanal !== "SUBSCRIBED") reconectarCanal("ya"); else refrescoRapido();
  });
  addEventListener("online", () => reconectarCanal("ya"));
  addEventListener("focus", () => { if (estadoCanal !== "SUBSCRIBED") reconectarCanal("ya"); });
  // Respaldo: aunque la conexión en vivo falle sin avisar, cada 20 s se revisa si hay mensajes nuevos
  setInterval(() => { if (!document.hidden && navigator.onLine) vigilarChat(); }, 20000);
  // Aviso que llega al teléfono con la app abierta: se actualiza al momento
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.tipo === "push") refrescoRapido(); });
}
async function vigilarChat() {
  try {
    const { data } = await sb.from("comentarios").select("id,creado").order("creado", { ascending: false }).limit(1);
    const ult = data?.[0]?.id || "";
    if (vigilarChat.ult && ult && ult !== vigilarChat.ult) refrescoRapido();
    vigilarChat.ult = ult;
  } catch {}
}
function crearCanal() {
  const programar = programarRecarga;
  const canal = sb.channel("cambios-" + Date.now());
  canalCambios = canal;
  for (const tabla of ["tareas", "proyectos", "perfiles", "secciones", "proyecto_miembros", "etiquetas", "tarea_etiquetas", "filtros", "plantillas", "tarea_asignados"])
    canal.on("postgres_changes", { event: "*", schema: "public", table: tabla }, programar);
  let recargaPosibles;
  for (const tabla of ["sugerencias", "integraciones"])
    canal.on("postgres_changes", { event: "*", schema: "public", table: tabla }, () => {
      clearTimeout(recargaPosibles); recargaPosibles = setTimeout(() => cargarIntegraciones().then(render), 600); });
  // Feriados (cambian las repeticiones) y lecturas (página de seguimiento del admin)
  canal.on("postgres_changes", { event: "*", schema: "public", table: "feriados" }, () => recargarFeriados().then(() => render()));
  canal.on("postgres_changes", { event: "*", schema: "public", table: "recepciones" }, (p) => {
    const x = p.new; if (x?.tarea_id && x.usuario_id) { E.recep.set(`${x.tarea_id}:${x.usuario_id}`, x); lecturaCambio(x); }
  });
  canal.on("postgres_changes", { event: "*", schema: "public", table: "lecturas" }, (p) => {
    const x = p.new; if (x?.usuario_id && x.usuario_id === E.yo?.id) { E.misLecturas.set(x.tarea_id, x.visto); pintarPuntosChat(x.tarea_id); contarSinLeer(); }
    if (x?.tarea_id && x.usuario_id) { E.lecturas.set(`${x.tarea_id}:${x.usuario_id}`, x); lecturaCambio(x); }
    E.recargarLecturas?.();
  });
  // v3.49: reacciones del chat abierto y notas (por si se editan desde otro aparato)
  canal.on("postgres_changes", { event: "*", schema: "public", table: "reacciones" }, (p) => {
    const id = p.new?.comentario_id || p.old?.comentario_id;
    if (id && chatDlg.open && chatDatos.some((x) => x.id === id)) cargarReacciones([id]);
  });
  canal.on("postgres_changes", { event: "*", schema: "public", table: "notas" }, () => { clearTimeout(cargarNotas.t); cargarNotas.t = setTimeout(cargarNotas, 1500); });
  // Comentario nuevo o borrado: se actualizan las cajas abiertas de ese hilo (página y ventana) y los conteos 💬 📎
  canal.on("postgres_changes", { event: "*", schema: "public", table: "comentarios" }, (p) => {
    refrescarConteos();
    const c = p.new?.id ? p.new : p.old; if (!c) return;
    for (const l of $$(".lista-comentarios")) {
      const r = l.hilo; if (!r || l === chatLista) continue;
      if (r.tarea_id ? c.tarea_id === r.tarea_id || (!c.tarea_id && !c.proyecto_id) : !c.tarea_id && (!c.proyecto_id || c.proyecto_id === r.proyecto_id)) cargarHilo(r, l);
    }
    // Chat abierto: el mensaje se agrega (o se quita) al instante, sin recargar todo
    if (chatDlg.open && chatRef) {
      if (p.eventType === "INSERT" && p.new?.tarea_id === chatRef.tarea_id) chatAgregar(p.new);
      else if (p.eventType === "DELETE") chatQuitar(p.old?.id);
      else if (p.eventType === "UPDATE" && p.new?.tarea_id === chatRef.tarea_id) cargarHilo(chatRef, chatLista);
    }
    // Si ese chat está abierto, el mensaje que llega ya se vio
    if (p.eventType === "INSERT" && chatDlg.open && chatRef?.tarea_id === c.tarea_id && c.autor_id !== E.yo.id) {
      clearTimeout(marcarChatVisto.t); marcarChatVisto.t = setTimeout(() => marcarChatVisto(c.tarea_id), 1200); }
    if (p.eventType === "INSERT") vigilarChat.ult = p.new?.id || vigilarChat.ult;
  }).subscribe((estado) => {
    if (canal !== canalCambios) return;
    estadoCanal = estado; pintarVivo();
    if (estado === "SUBSCRIBED") reintentoCanal = 0;
    else if (["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"].includes(estado)) reconectarCanal();
  });
}

// Tareas "mías" según el filtro de persona
const filtro = () => (E.vista === "proyecto" ? E.personaProy : E.vista === "calendario" ? E.personaCal : E.persona);
const visible = (t) => !t.archivada;
function tareasDelFiltro() { return tareasDelFiltroTodas().filter(visible); }
function tareasDelFiltroTodas() {
  const f = filtro();
  if (E.vista === "calendario") return f === "todos" ? E.tareas : f === "yo" ? mias() : E.tareas.filter((t) => asignadaA(t, f));
  if (E.vista === "proyecto") return f === "todos" ? E.tareas : E.tareas.filter((t) => asignadaA(t, f === "yo" ? E.yo.id : f));
  if (!esAdmin()) return mias();
  if (f === "todos") return E.tareas;
  return E.tareas.filter((t) => asignadaA(t, f === "yo" ? E.yo.id : f));
}
const mias = () => E.tareas.filter((t) => visible(t) && (asignadaA(t, E.yo.id) || (!t.asignado_a && t.creado_por === E.yo.id && !extrasDe(t.id).length)));
const ordenar = (lista) => [...lista].sort((a, b) =>
  (a.fecha_limite || "9999").localeCompare(b.fecha_limite || "9999") || (a.hora || "99").localeCompare(b.hora || "99") ||
  a.prioridad - b.prioridad || a.creado.localeCompare(b.creado));

function avanceProyecto(pid) {
  const ts = raiz(E.tareas.filter((t) => t.proyecto_id === pid));
  const h = hoy(), comp = ts.filter(hecha).length;
  return { total: ts.length, completadas: comp, pendientes: ts.length - comp,
    vencidas: ts.filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite < h).length,
    pct: ts.length ? Math.round((comp / ts.length) * 100) : 0 };
}

// =====================================================================
//  NAVEGACIÓN (#hash)
// =====================================================================
const VISTAS = ["inicio", "calendario", "completadas", "proyectos", "equipo", "actividad", "buscar", "posibles", "seguimiento", "escritorio", "ajustes"];
// Rutas antiguas → Inicio con su lista
const ALIAS = { panel: "hoy", hoy: "hoy", proximo: "semana", todas: "todas", programadas: "todas", filtros: "hoy" };
function leerRuta() {
  const h = decodeURIComponent(location.hash.slice(1));
  if ($("#reporte")) { $("#reporte").remove(); document.body.classList.remove("con-reporte"); }
  let abrir = null, cambioAviso = "";
  if (h.startsWith("p/")) { E.vista = "proyecto"; E.proyectoId = h.slice(2); }

  else if (h.startsWith("t/")) { const [id, ...m] = h.slice(2).split("/"); abrir = id; cambioAviso = m.join("/"); E.vista = "inicio"; }
  else if (h.startsWith("chat/")) { abrir = "chat:" + h.slice(5); E.vista = "inicio"; }
  else if (h.startsWith("hecha/")) { const t = tarea(h.slice(6).split("/")[0]); history.replaceState(null, "", "#inicio"); E.vista = "inicio";
    if (t && !hecha(t) && puedeEditar(t)) setTimeout(() => alternarCompleta(t.id), 300); else if (!t) aviso("No se encontró la tarea", true); }
  else if (h === "buscar-ya") { history.replaceState(null, "", "#inicio"); E.vista = "inicio"; setTimeout(() => $("#rapida-texto").focus(), 400); }
  else if (h === "historial") { abrir = "historial"; E.vista = "inicio"; }
  else if (h === "imprimir") { abrir = "imprimir"; E.vista = "inicio"; }
  else if (h === "visita") { abrir = "visita"; E.vista = "inicio"; }
  else if (h === "nueva") { abrir = "nueva"; E.vista = "inicio"; }
  else if (h === "pendientes") { abrir = "pendientes"; E.vista = "inicio"; }
  else if (h.startsWith("gcal-error/")) { history.replaceState(null, "", "#inicio"); E.vista = "inicio";
    const msg = h.slice(11) || "No se pudo conectar Google Calendar";   // el hash ya viene decodificado
    setTimeout(() => { aviso("📆 " + msg, true); cargarGcal(); }, 600); }
  else if (h.startsWith("drive-elegido/")) { const [, tid, ids = "", ...err] = h.split("/"); history.replaceState(null, "", "#inicio"); E.vista = "inicio";
    setTimeout(() => driveElegido(tid, ids.split(",").filter(Boolean), err.join("/")), 500); }
  else if (h === "drive-falta") { history.replaceState(null, "", "#inicio"); E.vista = "inicio";
    setTimeout(() => { aviso("📁 Google se conectó, pero sin Google Drive: vuelve a tocar «Conectar Google Drive» y marca la casilla de Drive.", true); cargarGcal(); cargarDrive(); }, 600); }
  else if (h === "gcal-ok" || h === "gcal-cancelado") { history.replaceState(null, "", "#inicio"); E.vista = "inicio";
    if (DRIVE_ON) setTimeout(() => cargarDrive(), 700);
    setTimeout(() => { aviso(h === "gcal-ok" ? "✅ Google Calendar conectado: tus tareas aparecen en el calendario «Tareas» en 1–2 minutos" : "No se conectó Google Calendar", h !== "gcal-ok"); cargarGcal(); }, 600); }
  else if (VISTAS.includes(h)) E.vista = h;
  else if (ALIAS[h] || h.startsWith("f/")) { E.vista = "inicio"; E.lista = ALIAS[h] || "hoy"; }
  else E.vista = "inicio";
  render();
  if (abrir === "nueva") { history.replaceState(null, "", "#inicio"); if (!esInvitado()) modalTarea(); }
  else if (abrir === "pendientes") { history.replaceState(null, "", "#inicio"); setTimeout(abrirPendientes, 500); }
  else if (abrir === "historial") { history.replaceState(null, "", "#inicio"); modalHistorial(); }
  else if (abrir === "visita") { history.replaceState(null, "", "#inicio"); modalNotaVisita(); }
  else if (abrir === "imprimir") { history.replaceState(null, "", "#inicio"); if (esAdmin()) modalImprimir(); else aviso("La impresión es solo para la administración", true); }
  else if (abrir?.startsWith("chat:")) { history.replaceState(null, "", "#inicio"); abrirChat(tarea(abrir.slice(5))); }
  else if (abrir) {
    history.replaceState(null, "", "#inicio");
    const t = tarea(abrir);
    if (!t) aviso("No se encontró la tarea (puede que ya no la tengas asignada).", true);
    else { modalTarea(t); if (cambioAviso) $("#modal-cuerpo .modal-cuerpo")?.insertAdjacentHTML("afterbegin", `<div class="banner-cambio">🔔 <span>${esc(cambioAviso)}</span></div>`); }
  }
}
window.addEventListener("hashchange", () => E.iniciado && leerRuta());

// Barras "dormidas": casi invisibles hasta que las tocas
function despertable(el) {
  if (!el) return;
  let t;
  const dormir = () => { clearTimeout(t); t = setTimeout(() => { if (!el.contains(document.activeElement) && !(el.querySelector("input")?.value)) el.classList.remove("despierta"); }, 2500); };
  const despertar = () => { el.classList.add("despierta"); dormir(); };
  ["pointerdown", "touchstart", "focusin", "mouseenter"].forEach((ev) => el.addEventListener(ev, despertar, { passive: true }));
  el.addEventListener("focusout", dormir);
  el.addEventListener("input", despertar);
}
despertable($("#rapida")); despertable($("#barra-inferior"));
// Indicador de cristal que se desliza a la pestaña activa (estilo iPhone)
function moverIndicador() {
  const nav = $("#barra-inferior"); if (!nav) return;
  let ind = nav.querySelector(".bi-indicador");
  if (!ind) { ind = document.createElement("span"); ind.className = "bi-indicador"; nav.prepend(ind); }
  const a = nav.querySelector("a.activo");
  if (!a || !nav.offsetWidth) { ind.style.opacity = "0"; return; }
  ind.style.opacity = "1";
  ind.style.width = a.offsetWidth + "px";
  ind.style.transform = `translateX(${a.offsetLeft}px)`;
}
addEventListener("resize", moverIndicador);
// v3.73 · La lente de la barra se puede deslizar con el dedo (como WhatsApp en iPhone): crece como lupa y al soltar cae en la pestaña más cercana
(() => {
  const nav = $("#barra-inferior"); if (!nav) return;
  let x0 = 0, y0 = 0, activo = false, sobre = null, toque = false;
  const tabs = () => [...nav.querySelectorAll("a[data-tab]")];
  const masCercana = (x) => tabs().reduce((m, a) => { const c = a.offsetLeft + a.offsetWidth / 2; return Math.abs(c - x) < Math.abs(m.d) ? { a, d: c - x } : m; }, { a: null, d: Infinity }).a;
  const colocar = (cx) => {
    const ind = nav.querySelector(".bi-indicador"), a0 = nav.querySelector("a.activo") || tabs()[0]; if (!ind || !a0) return;
    const w = a0.offsetWidth, min = w / 2, max = nav.clientWidth - w / 2;
    const c = Math.max(min - 6, Math.min(max + 6, cx));
    ind.style.width = w + "px"; ind.style.transform = `translateX(${c - w / 2}px)`;
    const a = masCercana(c);
    if (a !== sobre) { sobre?.classList.remove("bajo-lente"); a?.classList.add("bajo-lente"); if (sobre) navigator.vibrate?.(5); sobre = a; }
  };
  const xLocal = (cx) => cx - nav.getBoundingClientRect().left - nav.clientLeft;
  const inicio = (cx, cy) => { x0 = cx; y0 = cy; activo = false; toque = true; };
  const mover = (cx, cy, e) => {
    if (!toque) return;
    if (!activo) { if (Math.abs(cx - x0) < 7 || Math.abs(cy - y0) > Math.abs(cx - x0)) return; activo = true; nav.classList.add("deslizando"); sobre = null; }
    e?.cancelable && e.preventDefault(); colocar(xLocal(cx));
  };
  const fin = () => {
    if (!toque) return; toque = false;
    if (!activo) return; activo = false;
    nav.classList.remove("deslizando"); sobre?.classList.remove("bajo-lente");
    const a = sobre; sobre = null; nav.dataset.arrastre = String(Date.now());
    if (a) { tabs().forEach((x) => x.classList.toggle("activo", x === a)); moverIndicador(); navigator.vibrate?.(10);
      if (location.hash !== "#" + a.dataset.tab) location.hash = a.dataset.tab; window.scrollTo({ top: 0, behavior: "smooth" }); }
    else moverIndicador();
  };
  nav.addEventListener("touchstart", (e) => { if (e.touches.length === 1) inicio(e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  nav.addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t) mover(t.clientX, t.clientY, e); }, { passive: false });
  nav.addEventListener("touchend", fin); nav.addEventListener("touchcancel", fin);
  nav.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" && e.button === 0) { inicio(e.clientX, e.clientY); nav.setPointerCapture?.(e.pointerId); } });
  nav.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") mover(e.clientX, e.clientY, e); });
  nav.addEventListener("pointerup", (e) => { if (e.pointerType === "mouse") fin(); });
})();
$("#barra-inferior").onclick = (e) => { if (Date.now() - (+$("#barra-inferior").dataset.arrastre || 0) < 400) { e.preventDefault(); return; }
  const a = e.target.closest("a[data-tab]"); if (a) { $$("#barra-inferior a").forEach((x) => x.classList.toggle("activo", x === a)); moverIndicador(); if (location.hash === "#" + a.dataset.tab) render(); else location.hash = a.dataset.tab; window.scrollTo({ top: 0, behavior: "smooth" }); } };
$("#nav-principal").onclick = (e) => { const a = e.target.closest("a[data-vista]"); if (a) { location.hash = a.dataset.vista; cerrarMenu(); } };
// Submenús del menú lateral: recuerdan si estaban abiertos
$$(".grupo-menu").forEach((d) => {
  try { const v = localStorage.getItem("menu-" + d.dataset.grupo); if (v !== null) d.open = v === "1"; } catch {}
  d.addEventListener("toggle", () => { try { localStorage.setItem("menu-" + d.dataset.grupo, d.open ? "1" : "0"); } catch {} });
});
$("#btn-menu").onclick = () => { $("#lateral").classList.add("abierto"); $("#velo").classList.add("visible"); };
$("#velo").onclick = cerrarMenu;
function cerrarMenu() { $("#lateral").classList.remove("abierto"); $("#velo").classList.remove("visible"); }
$("#lateral").addEventListener("click", (e) => { if (e.target.closest(".mi-cuenta a, #yo, #nav-principal a")) setTimeout(cerrarMenu, 50); });
$("#filtro-persona").onchange = (e) => { const v = e.target.value; if (E.vista === "proyecto") E.personaProy = v; else if (E.vista === "calendario") E.personaCal = v; else E.persona = v; render(); };
$("#btn-nueva").onclick = () => modalRapida();
$("#fab").onclick = () => modalRapida();
// v3.66: destello al tocar el ＋ (se enciende y vuelve a su tono discreto)
$("#fab").addEventListener("pointerdown", (e) => { const b = e.currentTarget; b.classList.remove("destello"); void b.offsetWidth; b.classList.add("destello"); clearTimeout(b._t); b._t = setTimeout(() => b.classList.remove("destello"), 550); });
// ---------- Planes de mantenimiento: actividades recurrentes por equipo o lugar ----------
const PRESETS_MTTO = {
  "Aire acondicionado": [["Limpieza de filtros", "mensual"], ["Revisión de drenaje y bandeja", "trimestral"], ["Limpieza de serpentines y revisión de gas", "semestral"], ["Mantenimiento preventivo completo", "anual"]],
  "Extintores": [["Inspección visual (presión, sello, acceso)", "mensual"], ["Revisión técnica", "trimestral"], ["Recarga y prueba", "anual"]],
  "Planta eléctrica": [["Arranque de prueba sin carga", "semanal"], ["Revisión de aceite, agua y combustible", "mensual"], ["Prueba con carga", "trimestral"], ["Cambio de aceite y filtros", "semestral"]],
  "Tablero eléctrico": [["Inspección visual y temperatura", "mensual"], ["Reapriete de conexiones", "semestral"], ["Termografía", "anual"]],
  "Bombas y cisterna": [["Revisión de funcionamiento y presión", "semanal"], ["Limpieza y desinfección de cisterna", "semestral"], ["Mantenimiento de bomba", "anual"]],
  "Campana y extracción": [["Limpieza de filtros de grasa", "semanal"], ["Limpieza de ductos", "trimestral"], ["Revisión de motor y fajas", "semestral"]],
  "Refrigeración": [["Revisión de temperaturas", "semanal"], ["Limpieza de condensador", "mensual"], ["Revisión de empaques y puertas", "trimestral"], ["Preventivo completo", "semestral"]],
};
function modalMantenimiento() {
  const guardadas = E.plantillas.filter((x) => x.datos?.tipo === "mantenimiento");
  // «trimestral», «mensual:3»… → «mensual:3» (sirve para listas guardadas antes)
  const clave = (r) => { const [rep, n] = String(r || "mensual").split(":"); const x = normRep(rep, n); return x.repetir + ":" + x.cada; };
  // Cada actividad: «Cada [n] [días/semanas/meses/años]» (en mantenimiento siempre se repite)
  const unidades = (rep, n) => optsUnidad(rep, n).replace(/<option value="no"[^>]*>[^<]*<\/option>/, "");
  const st = { resp: E.yo.id, filas: [] };
  const resFechas = () => `Comienza ${f.inicio.value ? (f.inicio.value === hoy() ? "hoy" : "el " + fechaCorta(f.inicio.value)) : "hoy"}${textoDias(f.dias.value) ? " · " + textoDias(f.dias.value) : ""} · ${f.hasta.value ? "termina el " + fechaCorta(f.hasta.value) : "sin fecha de fin"}`;
  const resQuien = () => `${esc(st.resp === E.yo.id ? "Yo" : perfil(st.resp)?.nombre.split(" ")[0] || "—")} · ${esc(proyecto(f.proyecto_id.value)?.nombre || "Sin proyecto")}`;
  abrirModal(cabezaModal("🛠 Plan de mantenimiento", "Crea actividades que se repiten solas") + `
    <form id="form-mtto" class="modal-cuerpo" autocomplete="off" novalidate>
      <div class="submenus">
      ${seccionD("equipo", "🛠 Equipo o lugar", `<label>Equipo o lugar<input name="lugar" required placeholder="Ej.: Aire acondicionado · Local 27" /></label>
        <label>Tipo de equipo</label>
        <div class="seg-estado" id="mtto-tipos">${[...Object.keys(PRESETS_MTTO).map((k) => [k, k]), ...guardadas.map((g) => ["g:" + g.id, "⭐ " + g.nombre]), ["", "Personalizado"]]
          .map(([k, v]) => `<button type="button" class="pill" data-tipo="${esc(k)}">${esc(v)}</button>`).join("")}</div>`, { abierta: true, resumen: "Falta escribirlo" })}
      ${seccionD("actividades", "☑ Actividades y cada cuánto", `<div class="lista-mtto" id="mtto-filas"></div>
        <button type="button" class="btn agregar-linea" id="mtto-mas">＋ Agregar actividad</button>
        <p class="ayuda">Cada actividad se repite sola: al marcarla como hecha, aparece la siguiente.</p>`, { abierta: true, resumen: "Ninguna" })}
      ${seccionD("fechas", "📅 Comienza y termina", `<div class="props">
          ${propF("Comienza", `<input type="date" name="inicio" class="fecha-chica" value="${hoy()}" aria-label="Cuándo comienza" /><small class="ayuda">La primera vez de todas las actividades.</small>`)}
          ${propF("Días que cuentan", `<div class="dias-sem" role="group" aria-label="Días que cuentan">${LETRAS_DIA.map((l, i) => `<button type="button" class="dia-chip activo" data-dia="${i + 1}" title="${NOMBRES_DIA[i]}">${l}</button>`).join("")}</div>
            <div class="dias-atajos"><button type="button" class="pill chico" data-dias="1234567">Todos</button><button type="button" class="pill chico" data-dias="12345">Lun a vie</button><button type="button" class="pill chico" data-dias="123456">Lun a sáb</button></div>
            <input type="hidden" name="dias" value="1234567" />
            <label class="check-inline"><input type="checkbox" name="feriados" checked /> Saltar feriados del equipo</label>
            <small class="ayuda">Si una actividad cae en un día sin marcar o en feriado, pasa al siguiente día marcado.</small>`)}
          ${propF("Termina", `<div class="campo-limpiar"><input type="date" name="hasta" class="fecha-chica" aria-label="Cuándo termina" />${btnLimpiar("hasta", "Sin fecha de finalización")}</div>
            <small class="ayuda">En blanco = sin fecha de finalización. Si pones una fecha, el plan termina ese día.</small>`)}
        </div>`, { resumen: "Comienza hoy · sin fecha de fin" })}
      ${seccionD("quien", "👤 Quién y proyecto", `<label>¿Quién las hace?</label><div class="r-personas" id="mtto-resp"></div>
        <label>Proyecto (opcional)<select name="proyecto_id"><option value="">Sin proyecto</option>${E.proyectos.filter((p) => !p.archivado).map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("")}</select></label>`, { resumen: "Yo · Sin proyecto" })}
      </div>
      ${esAdmin() ? `<label class="interruptor"><input type="checkbox" name="guardar" /><span class="sw"></span><span><strong>Guardar como plantilla</strong><small>Para usar la misma lista en otros equipos o locales.</small></span></label>` : ""}
      <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Programar</button></div></div>
    </form>`);
  const f = $("#form-mtto");
  const pintarFilas = () => {
    $("#mtto-filas").innerHTML = st.filas.map((r, i) => { const [rep, n] = clave(r[1]).split(":");
      return `<div class="fila-mtto" data-i="${i}"><input value="${esc(r[0])}" data-campo="0" placeholder="Actividad" aria-label="Actividad" />
      <div class="rep-cada"><span class="suave">Cada</span><input type="number" min="1" max="366" inputmode="numeric" class="num-chico" data-campo="n" value="${n}" aria-label="Cada cuántos" />
        <select data-campo="u" aria-label="Días, semanas, meses o años">${unidades(rep, +n)}</select></div>
      <button type="button" class="btn-icono" data-quitar aria-label="Quitar">🗑</button></div>`; }).join("") || `<p class="ayuda">Elige un tipo de equipo o agrega actividades.</p>`;
    const n = st.filas.filter((r) => r[0].trim()).length;
    resumenSec("actividades", n ? `${n} ${n === 1 ? "actividad" : "actividades"}` : "Ninguna");
  };
  const pintarResp = () => { $("#mtto-resp").innerHTML = E.perfiles.filter((p) => p.rol !== "invitado").map((p) => `<button type="button" data-p="${p.id}" class="${st.resp === p.id ? "activo" : ""}">${avatar(p)}<span>${esc(p.id === E.yo.id ? "Yo" : p.nombre.split(" ")[0])}</span></button>`).join(""); resumenSec("quien", resQuien()); };
  pintarFilas(); pintarResp();
  $("#mtto-tipos").onclick = (e) => { const b = e.target.closest("[data-tipo]"); if (!b) return;
    $$("#mtto-tipos .pill").forEach((x) => x.classList.toggle("activo", x === b));
    const k = b.dataset.tipo;
    st.filas = k.startsWith("g:") ? (E.plantillas.find((x) => x.id === k.slice(2))?.datos.actividades || []).map((r) => [...r]) : (PRESETS_MTTO[k] || [["", "mensual"]]).map((r) => [...r]);
    if (k && !k.startsWith("g:") && !f.lugar.value) f.lugar.value = k + " · ";
    pintarFilas(); resLugar(); };
  // Guarda lo escrito en cada fila: el título tal cual y la frecuencia como «unidad:número»
  const leerFila = (e) => {
    const fila = e.target.closest(".fila-mtto"); if (!fila) return;
    const r = st.filas[+fila.dataset.i], campo = e.target.dataset.campo;
    if (campo === "0") { r[0] = e.target.value; return; }
    const n = Math.min(366, Math.max(1, Math.round(+fila.querySelector("[data-campo=n]").value) || 1)), u = fila.querySelector("[data-campo=u]").value;
    r[1] = `${u}:${n}`;
    const sel = fila.querySelector("[data-campo=u]");  // «mes» o «meses» según el número
    if (sel.dataset.plural !== String(n > 1)) { sel.innerHTML = unidades(u, n); sel.dataset.plural = String(n > 1); }
  };
  $("#mtto-filas").addEventListener("input", leerFila);
  $("#mtto-filas").addEventListener("change", (e) => { leerFila(e); if (e.target.dataset.campo === "n") e.target.value = clave(st.filas[+e.target.closest(".fila-mtto").dataset.i][1]).split(":")[1];
    const n = st.filas.filter((r) => r[0].trim()).length; resumenSec("actividades", n ? `${n} ${n === 1 ? "actividad" : "actividades"}` : "Ninguna"); });
  $("#mtto-filas").addEventListener("click", (e) => { const b = e.target.closest("[data-quitar]"); if (b) { st.filas.splice(+b.closest(".fila-mtto").dataset.i, 1); pintarFilas(); } });
  $("#mtto-mas").onclick = () => { st.filas.push(["", "mensual:1"]); pintarFilas(); $("#mtto-filas .fila-mtto:last-child input")?.focus(); };
  $("#mtto-resp").onclick = (e) => { const b = e.target.closest("[data-p]"); if (b) { st.resp = b.dataset.p; pintarResp(); } };
  f.proyecto_id.addEventListener("change", () => resumenSec("quien", resQuien()));
  const resLugar = () => resumenSec("equipo", esc(f.lugar.value.trim().replace(/[·\s]+$/, "")) || "Falta escribirlo");
  f.lugar.addEventListener("input", resLugar);
  f.inicio.addEventListener("change", () => resumenSec("fechas", resFechas()));
  f.hasta.addEventListener("change", () => resumenSec("fechas", resFechas()));
  f.addEventListener("click", (e) => {  // días que cuentan
    const b = e.target.closest(".dia-chip"), a = e.target.closest("[data-dias]"); if (!b && !a) return;
    let v = a ? a.dataset.dias : f.dias.value.includes(b.dataset.dia) ? f.dias.value.replace(b.dataset.dia, "") : [...f.dias.value + b.dataset.dia].sort().join("");
    f.dias.value = v;
    $$(".dia-chip", f).forEach((x) => x.classList.toggle("activo", v.includes(x.dataset.dia)));
    resumenSec("fechas", resFechas());
  });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const lugar = f.lugar.value.trim().replace(/[·\s]+$/, ""), filas = st.filas.filter((r) => r[0].trim());
    $$(".campo-error", f).forEach((x) => x.classList.remove("campo-error"));
    if (!lugar) { f.lugar.classList.add("campo-error"); abrirSeccion("equipo", f.lugar); return aviso("Escribe el equipo o lugar", true); }
    if (!filas.length) { abrirSeccion("actividades"); return aviso("Agrega al menos una actividad", true); }
    const inicio = f.inicio.value || hoy(), hasta = f.hasta.value || null;
    if (hasta && hasta < inicio) { f.hasta.classList.add("campo-error"); abrirSeccion("fechas", f.hasta); return aviso("«Termina» no puede ser antes de «Comienza».", true); }
    if (!f.dias.value) { abrirSeccion("fechas"); return aviso("Marca al menos un día en «Días que cuentan».", true); }
    if (!confirmarFechaLejana(f, inicio)) return;
    const btn = f.querySelector(".primario"); btn.disabled = true; btn.textContent = "Programando…";
    try {
      const filasIns = filas.map(([t, r]) => { const [rep, n] = clave(r).split(":");
        return { titulo: `${t.trim()} — ${lugar}`, descripcion: `Plan de mantenimiento: ${lugar}`, fecha_limite: inicio, repetir_hasta: hasta,
          repetir_dias: normDias(f.dias.value), repetir_feriados: f.feriados.checked,
          repetir: rep, repetir_cada: +n || 1, prioridad: 3, proyecto_id: f.proyecto_id.value || null, creado_por: E.yo.id, asignado_a: st.resp }; });
      const { error } = await sb.from("tareas").insert(filasIns);
      if (error) throw error;
      if (f.guardar?.checked) {
        const nombre = (lugar.split("·")[0] || lugar).trim();
        const r = await sb.from("plantillas").insert({ nombre, datos: { tipo: "mantenimiento", actividades: filas } });
        if (r.error) aviso("Se programó, pero no se guardó la plantilla: " + errorTexto(r.error), true);
      }
      aviso(`🛠 ${filas.length} actividades programadas para ${lugar}`); cerrarModal(); recargar();
    } catch (err) { btn.disabled = false; btn.textContent = "Programar"; aviso(errorTexto(err).replace("tareas_repetir_chk", "falta correr la migración v3-13 (repeticiones a la medida)"), true); }
  });
}

// ---------- Reporte semanal del proyecto (para guardar como PDF o imprimir) ----------
async function abrirReporte(pid) {
  const p = proyecto(pid); if (!p) return;
  const h = hoy(), desde = sumarDias(h, -6), hasta = sumarDias(h, 7);
  const ts = E.tareas.filter((t) => t.proyecto_id === pid && !t.parent_id);
  const a = avanceProyecto(pid), fases = seccionesDe(pid);
  const hechasSem = ts.filter((t) => hecha(t) && t.completada_en && isoLocal(new Date(t.completada_en)) >= desde);
  const pend = ordenar(ts.filter((t) => !hecha(t) && !t.archivada));
  const venc = pend.filter((t) => t.fecha_limite && t.fecha_limite < h), prox = pend.filter((t) => t.fecha_limite && t.fecha_limite >= h && t.fecha_limite <= hasta);
  const quien = (t) => asignadosDe(t).map((id) => perfil(id)?.nombre).filter(Boolean).join(", ") || "Sin asignar";
  const filas = (l, conFecha = true) => l.length ? `<table><tr><th>Actividad</th><th>Etapa</th><th>Responsable</th>${conFecha ? "<th>Fecha</th>" : "<th>Hecha</th>"}</tr>${l.map((t) =>
    `<tr><td>${esc(t.titulo)}</td><td>${esc(seccion(t.seccion_id)?.nombre || "—")}</td><td>${esc(quien(t))}</td><td>${conFecha ? (t.fecha_limite ? fechaCorta(t.fecha_limite) : "—") : fechaCorta(isoLocal(new Date(t.completada_en)))}</td></tr>`).join("")}</table>` : `<p class="r-vacio">Ninguna.</p>`;
  const cont = document.createElement("div");
  cont.id = "reporte"; cont.className = "reporte";
  cont.innerHTML = `<div class="r-barra no-imprimir"><button class="btn" id="r-cerrar">‹ Volver</button><div class="der"><button class="btn" id="r-compartir">Compartir</button><button class="btn primario" id="r-pdf">📄 Guardar PDF</button></div></div>
    <article class="r-hoja">
      <header><div><small>Reporte semanal · ${fechaCorta(desde)} al ${fechaCorta(h)} ${new Date().getFullYear()}</small><h1>${esc(p.nombre)}</h1>
        <p>${esc([p.cliente, p.ubicacion].filter(Boolean).join(" · "))}${p.fecha_inicio || p.fecha_fin ? ` · ${fechaCorta(p.fecha_inicio) || "…"} → ${fechaCorta(p.fecha_fin) || "…"}` : ""} · Estado: ${ESTADOS_PROY[p.estado]}</p></div>
        <div class="r-pct" style="--c:${esc(p.color)}"><strong>${a.pct}%</strong><span>avance</span></div></header>
      <div class="r-kpis"><div><strong>${hechasSem.length}</strong><span>hechas esta semana</span></div><div><strong>${pend.length}</strong><span>pendientes</span></div>
        <div class="${venc.length ? "r-rojo" : ""}"><strong>${venc.length}</strong><span>vencidas</span></div><div><strong>${fases.filter(etapaCerrada).length}/${fases.length}</strong><span>etapas cerradas</span></div></div>
      ${fases.length ? `<h2>Etapas</h2><table><tr><th>Etapa</th><th>Fechas</th><th>Avance</th><th>Estado</th></tr>${fases.map((s) => { const av = avanceEtapa(s.id); return `<tr><td>${esc(s.nombre)}</td><td>${fechaCorta(s.fecha_inicio) || "…"} → ${fechaCorta(s.fecha_fin) || "…"}</td><td><div class="r-barra-av"><i style="width:${av.pct}%;background:${esc(p.color)}"></i></div> ${av.pct}% (${av.hechas}/${av.total})</td><td>${etapaCerrada(s) ? "✅ Completada" : s.fecha_fin && s.fecha_fin < h ? "⚠️ Atrasada" : "En curso"}</td></tr>`; }).join("")}</table>` : ""}
      <h2>✅ Hecho esta semana</h2>${filas(hechasSem, false)}
      <h2>⚠️ Vencidas</h2>${filas(venc)}
      <h2>📅 Próximos 7 días</h2>${filas(prox)}
      <h2>📷 Fotos de la semana</h2><div class="r-fotos" id="r-fotos"><p class="r-vacio">Cargando…</p></div>
      <h2>💬 Comentarios de la semana</h2><div id="r-coms"><p class="r-vacio">Cargando…</p></div>
      <footer>Generado el ${new Date().toLocaleString("es")} por ${esc(E.yo.nombre)} · ${esc(CONFIG.APP_NAME)}</footer>
    </article>`;
  document.body.appendChild(cont); document.body.classList.add("con-reporte");
  const cerrar = () => { cont.remove(); document.body.classList.remove("con-reporte"); };
  $("#r-cerrar").onclick = cerrar;
  $("#r-pdf").onclick = () => { try { window.print(); } catch { aviso("Usa Compartir → Imprimir → Guardar en Archivos", true); } };
  $("#r-compartir").onclick = async () => {
    const txt = `*Reporte semanal — ${p.nombre}*\nAvance: ${a.pct}% · Hechas esta semana: ${hechasSem.length} · Pendientes: ${pend.length} · Vencidas: ${venc.length}\n`
      + (hechasSem.length ? "\nHecho:\n" + hechasSem.map((t) => "✅ " + t.titulo).join("\n") : "") + (venc.length ? "\n\nVencidas:\n" + venc.map((t) => "⚠️ " + t.titulo).join("\n") : "");
    if (navigator.share) { try { await navigator.share({ title: "Reporte " + p.nombre, text: txt }); return; } catch {} }
    try { await navigator.clipboard.writeText(txt); aviso("Resumen copiado"); } catch {}
  };
  // Comentarios y fotos de la semana (del proyecto, sus etapas y sus tareas)
  const ids = ts.map((t) => t.id);
  const desdeTs = fecha(desde).toISOString();
  const [c1, c2] = await Promise.all([
    sb.from("comentarios").select("*").eq("proyecto_id", pid).gte("creado", desdeTs).order("creado"),
    ids.length ? sb.from("comentarios").select("*").in("tarea_id", ids.slice(0, 300)).gte("creado", desdeTs).order("creado") : Promise.resolve({ data: [] }),
  ]);
  if (!document.contains(cont)) return;
  const coms = [...(c1.data || []), ...(c2.data || [])].sort((x, y) => x.creado.localeCompare(y.creado));
  const fotos = coms.filter((c) => c.foto_path && !c.archivo_nombre);
  let urls = {};
  if (fotos.length) { const { data } = await sb.storage.from("fotos").createSignedUrls(fotos.map((c) => c.foto_path), 3600); (data || []).forEach((d, i) => (urls[fotos[i].foto_path] = d.signedUrl)); }
  const donde = (c) => c.tarea_id ? tarea(c.tarea_id)?.titulo : c.seccion_id ? "Etapa " + (seccion(c.seccion_id)?.nombre || "") : "Proyecto";
  $("#r-fotos").innerHTML = fotos.length ? fotos.map((c) => `<figure><img src="${esc(urls[c.foto_path] || "")}" alt="" /><figcaption>${esc(donde(c) || "")} · ${fechaCorta(isoLocal(new Date(c.creado)))}</figcaption></figure>`).join("") : `<p class="r-vacio">Sin fotos esta semana.</p>`;
  const textos = coms.filter((c) => c.texto && c.texto !== "📷 Foto de avance");
  $("#r-coms").innerHTML = textos.length ? `<table><tr><th>Fecha</th><th>Quién</th><th>Dónde</th><th>Comentario</th></tr>${textos.map((c) => `<tr><td>${fechaCorta(isoLocal(new Date(c.creado)))}</td><td>${esc(nombreAutor(c))}</td><td>${esc(donde(c) || "")}</td><td>${esc(c.texto)}</td></tr>`).join("")}</table>` : `<p class="r-vacio">Sin comentarios esta semana.</p>`;
}

// Fecha a más de un año (p. ej. 2029 por un error al escribir el año): hay que confirmarla con un segundo toque
function confirmarFechaLejana(form, ...fechas) {
  const lejos = (f) => f && Math.abs(new Date(f + "T12:00") - new Date(hoy() + "T12:00")) > 366 * 864e5;
  const f = fechas.find(lejos);
  if (!f || form.dataset.okFecha === f) return true;
  form.dataset.okFecha = f;
  aviso(`⚠️ La fecha ${f.split("-").reverse().join("/")} es del año ${f.slice(0, 4)}. Si está bien, presiona otra vez para guardar.`, true);
  return false;
}

// ---------- Crear tarea en 1 paso: título, fecha y persona. Lo demás, en «Más detalles» ----------
function modalRapida() {
  if (esInvitado()) return;
  const pid = E.vista === "proyecto" ? E.proyectoId : "";
  const fechaIni = E.vista === "inicio" && E.lista === "sinfecha" ? "" : hoy();
  const st = { fecha: fechaIni, personas: [E.yo.id] };
  const lunes = sumarDias(hoy(), ((8 - new Date().getDay()) % 7) || 7);
  abrirModal(cabezaModal("Nueva tarea", pid ? proyecto(pid)?.nombre : "") + `
    <form id="form-rapida" class="modal-cuerpo rapida-1" autocomplete="off">
      <input name="titulo" class="titulo-grande" placeholder="¿Qué hay que hacer?" required enterkeyhint="done" />
      <div class="r-fila"><span class="r-l" title="Fecha límite">📅</span><div class="atajos-fecha" id="r-fechas">
        ${[["Hoy", hoy()], ["Mañana", sumarDias(hoy(), 1)], ["Próx. lunes", lunes], ["Sin fecha", ""]].map(([v, d]) => `<button type="button" class="pill" data-f="${d}">${v}</button>`).join("")}
        <input type="date" name="fecha" class="fecha-chica" aria-label="Otra fecha" /></div></div>
      <div class="r-fila"><span class="r-l" title="Responsables">👤</span><div class="r-personas" id="r-personas"></div></div>
      <div class="r-fila"><span class="r-l" title="Proyecto">📁</span><select name="proyecto_id" aria-label="Proyecto"><option value="">Sin proyecto</option>
        ${E.proyectos.filter((p) => !p.archivado && p.estado !== "terminado" && (esAdmin() || puedeVerProyecto(p.id))).map((p) => `<option value="${p.id}" ${p.id === pid ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></div>
      <div class="modal-pie"><button type="button" class="btn texto" id="r-mas">Más detalles <small>(repetir, hora…)</small></button>
        <div class="der"><button class="btn primario">Crear tarea</button></div></div>
    </form>`);
  const f = $("#form-rapida");
  const pintar = () => {
    $$("#r-fechas [data-f]").forEach((b) => b.classList.toggle("activo", b.dataset.f === st.fecha));
    f.fecha.value = st.fecha;
    const lista = E.perfiles.filter((p) => p.rol !== "invitado").sort((a, b) => (b.id === E.yo.id) - (a.id === E.yo.id));
    $("#r-personas").innerHTML = lista.map((p) => `<button type="button" class="${st.personas.includes(p.id) ? "activo" : ""}" data-p="${p.id}" title="${esc(p.nombre)}">${avatar(p)}<span>${esc(p.id === E.yo.id ? "Yo" : p.nombre.split(" ")[0])}</span></button>`).join("");
  };
  pintar();
  setTimeout(() => f.titulo.focus(), 80);
  $("#r-fechas").onclick = (e) => { const b = e.target.closest("[data-f]"); if (b) { st.fecha = b.dataset.f; pintar(); } };
  f.fecha.onchange = () => { st.fecha = f.fecha.value; pintar(); };
  $("#r-personas").onclick = (e) => { const b = e.target.closest("[data-p]"); if (!b) return;
    const id = b.dataset.p; st.personas = st.personas.includes(id) ? st.personas.filter((x) => x !== id) : [...st.personas, id]; pintar(); };
  $("#r-mas").onclick = () => modalTarea(null, { titulo: f.titulo.value, fecha_limite: st.fecha || null, proyecto_id: f.proyecto_id.value || null,
    asignado_a: st.personas[0] || null, extras: st.personas.slice(1) });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const titulo = f.titulo.value.trim(); if (!titulo) return;
    if (!confirmarFechaLejana(f, st.fecha)) return;
    const btn = f.querySelector(".primario"); btn.disabled = true;
    const datos = { titulo, fecha_limite: st.fecha || null, proyecto_id: f.proyecto_id.value || null, prioridad: 4, creado_por: E.yo.id, asignado_a: st.personas[0] || null };
    try {
      if (!navigator.onLine) {
        datos.id = crypto.randomUUID();
        await escribir({ tabla: "tareas", tipo: "insert", datos });
        E.tareas.push({ ...datos, estado: "pendiente", creado: new Date().toISOString() });
        aviso("✓ Creada sin conexión · se enviará al volver la señal");
      } else {
        const { data, error } = await sb.from("tareas").insert(datos).select().single();
        if (error) throw error;
        if (st.personas.length > 1) await sb.from("tarea_asignados").insert(st.personas.slice(1).map((u) => ({ tarea_id: data.id, usuario_id: u })));
        E.tareas.push(data); aviso("✓ Tarea creada");
      }
      cerrarModal(); render(); if (navigator.onLine) recargar();
    } catch (err) { btn.disabled = false; aviso(errorTexto(err), true); }
  });
}
$("#yo").onclick = modalMiPerfil;
$("#btn-avisos").onclick = activarAvisos;
$(".mi-cuenta")?.addEventListener("click", (e) => { if (e.target.closest("a")) cerrarMenu(); });
$("#buscar-lateral").addEventListener("input", (e) => { const i = $("#rapida-texto"); i.value = e.target.value; e.target.value = ""; cerrarMenu(); i.focus(); i.dispatchEvent(new Event("input")); });

// =====================================================================
//  DIBUJAR PANTALLAS
// =====================================================================
function render() {
  if (!E.yo) return;
  $("#nombre-app").textContent = CONFIG.APP_NAME;
  document.title = CONFIG.APP_NAME;
  $("#yo").innerHTML = `${avatar(E.yo)}<div><strong>${esc(E.yo.nombre)}</strong><small>${E.yo.foto_url ? ROLES[E.yo.rol] + " · perfil y apariencia" : `<span class="falta-foto">📷 Agrega tu foto</span>`}</small></div><span class="flecha">›</span>`;

  // Filtro de persona
  const fp = $("#filtro-persona");
  const enProy = E.vista === "proyecto";
  const personas = enProy ? [...new Map([...miembrosDe(E.proyectoId), ...E.tareas.filter((t) => t.proyecto_id === E.proyectoId).map((t) => perfil(t.asignado_a)).filter(Boolean)].map((p) => [p.id, p])).values()] : E.perfiles;
  fp.innerHTML = `<option value="todos">Todo el equipo</option><option value="yo">Mis tareas</option>` +
    personas.filter((p) => p.id !== E.yo.id).map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join("");
  fp.value = filtro();
  if (!fp.value) fp.value = "todos";
  fp.classList.toggle("oculto", ["equipo", "proyectos", "actividad", "buscar", "completadas", "posibles", "seguimiento", "escritorio", "ajustes"].includes(E.vista) || (!esAdmin() && !enProy && E.vista !== "calendario"));
  document.body.classList.toggle("en-inicio", E.vista === "inicio");
  try { pintarFranjaPendientes(); } catch {}
  // v3.50: en lugar de ☰ se ve tu foto; al tocarla se abre tu cuenta y la app
  const bm = $("#btn-menu"); if (bm && bm.dataset.clave !== (E.yo.foto_url || "") + "|" + E.yo.nombre) { bm.dataset.clave = (E.yo.foto_url || "") + "|" + E.yo.nombre; bm.innerHTML = avatar(E.yo, "av-menu"); bm.dataset.foto = E.yo.foto_url || ""; bm.dataset.ini = E.yo.nombre; bm.classList.add("con-foto"); bm.setAttribute("aria-label", "Mi cuenta y la app"); }
  document.body.classList.toggle("ancho", ["calendario", "proyecto", "proyectos", "escritorio"].includes(E.vista));
  $("#rapida").classList.remove("oculto");
  if (E.vista !== "buscar" && $("#rapida-texto").value && document.activeElement !== $("#rapida-texto")) { $("#rapida-texto").value = ""; E.busqueda = ""; $("#rapida-limpiar").classList.add("oculto"); }

  // Menú lateral
  $$("#nav-principal a").forEach((a) => a.classList.toggle("activo", a.dataset.vista === (["seguimiento", "ajustes", "actividad"].includes(E.vista) ? "equipo" : E.vista)));
  $("#btn-gestion")?.classList.toggle("activo", E.vista === "posibles");
  const aAct = $(`#nav-principal a[data-vista="${E.vista}"]`); const gAct = aAct?.closest(".grupo-menu"); if (gAct && !gAct.open) gAct.open = true;
  const tabActiva = E.vista === "proyecto" ? "proyectos" : E.vista === "actividad" ? "equipo" : E.vista;
  $$("#barra-inferior a").forEach((a) => a.classList.toggle("activo", a.dataset.tab === tabActiva));
  moverIndicador();
  requestAnimationFrame(() => document.documentElement.style.setProperty("--alto-barra", $(".barra").offsetHeight + "px"));
  const base = mias(), h = hoy();
  $("#c-hoy").textContent = base.filter((t) => !hecha(t) && yaInicio(t) && t.fecha_limite && t.fecha_limite <= h).length || "";
  $("#bi-hoy").textContent = $("#c-hoy").textContent;
  { const np = posiblesNuevas().length, g = $("#btn-gestion .n"); if (g) g.textContent = np > 99 ? "99+" : np || ""; $("#btn-gestion")?.classList.toggle("con", np > 0); }

  const vistas = { inicio: vistaInicio, calendario: vistaCalendario, completadas: vistaCompletadas, proyectos: vistaProyectos,
    proyecto: vistaProyecto, equipo: vistaEquipo, actividad: vistaActividad, buscar: vistaBuscar, posibles: vistaPosibles, seguimiento: vistaSeguimiento, escritorio: vistaEscritorio, ajustes: vistaAjustes };
  (vistas[E.vista] || vistaInicio)();
  pintarFranjaPendientes();
}

const titulo = (t) => ($("#titulo-vista").innerHTML = t);
const contenido = (html) => ($("#contenido").innerHTML = html);
const vacio = (emoji, texto) => `<div class="vacio"><div class="grande">${emoji}</div><p>${texto}</p></div>`;
const barra = (pct, color = "var(--g2)") => `<div class="progreso"><div style="width:${pct}%;background:${esc(color)}"></div></div>`;
const chipEtq = (x) => `<span class="etq" style="--c:${esc(x.color)}">@${esc(x.nombre)}</span>`;

// Color de la tarea según cómo va: en proceso (azul), atrasada (rojo), terminada (verde)
const claseEstado = (t) => hecha(t) ? "est-hecha" : t.fecha_limite && t.fecha_limite < hoy() ? "est-atrasada" : t.estado === "en_progreso" ? "est-proceso" : "";
// Comentarios y adjuntos de la tarea, bien visibles
const marcasCom = (t, { sinCom = false } = {}) => { const c = conteosMap.get(t.id); if (!c) return [];
  return [!sinCom && c.comentarios && `<span class="m-com" title="${c.comentarios} ${c.comentarios === 1 ? "comentario" : "comentarios"}">💬 ${c.comentarios}</span>`,
    c.adjuntos && `<span class="m-adj" title="${c.adjuntos} ${c.adjuntos === 1 ? "archivo o foto" : "archivos o fotos"}">📎 ${c.adjuntos}</span>`].filter(Boolean); };
// Fila de tarea simplificada: fecha, proyecto, avance de subtareas y etiquetas. Las personas se ven en las fotos/avatares.
function metaTarea(t, { sinProyecto = false, padre = true } = {}) {
  const p = proyecto(t.proyecto_id), h = hoy();
  const meta = [];
  // v3.35: las tareas enlazadas con Freedcamp llevan su marca al inicio
  if (t.freedcamp_id) meta.push(`<span class="m-fc" title="Enlazada con Freedcamp: lo que cambies aquí se copia allá" aria-label="Freedcamp">F</span>`);
  if (t.fecha_limite) {
    const cls = !hecha(t) && t.fecha_limite < h ? "vence" : t.fecha_limite === h ? "hoy" : "";
    meta.push(`<span class="m-fecha ${cls}">${formatoFecha(t.fecha_limite)}${t.hora ? " · " + horaCorta(t.hora) : ""}${t.repetir && t.repetir !== "no" ? ` <span class="m-rep" title="${esc(textoRepeticion(t))}">↻</span>` : ""}</span>`);
  } else if (t.hora) meta.push(`<span class="m-fecha">${horaCorta(t.hora)}</span>`);
  if (t.fecha_inicio && t.fecha_inicio > h && !hecha(t)) meta.push(`<span>desde ${fechaCorta(t.fecha_inicio)}</span>`);
  const subs = subtareasDe(t.id);
  if (subs.length) meta.push(`<span>☑ ${subs.filter(hecha).length}/${subs.length}</span>`);
  if (!hecha(t) && t.fecha_limite && t.fecha_limite < h) { const n = difDias(t.fecha_limite, h); meta.push(`<span class="etiqueta-estado atrasada">Atrasada ${n} ${n === 1 ? "día" : "días"}</span>`); }
  if (t.estado === "en_progreso" && !hecha(t)) meta.push(`<span class="etiqueta-estado en-proceso">En proceso</span>`);
  meta.push(...marcasCom(t, { sinCom: true }));
  if (padre && t.parent_id && tarea(t.parent_id)) meta.push(`<span>↳ ${esc(tarea(t.parent_id).titulo)}</span>`);
  if (p && !sinProyecto) meta.push(`<span class="m-proy"><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}</span>`);
  return meta;
}
// v3.32 · A la par de cada tarea: quién de las personas de la tarea ya la vio y cuándo entró por última vez
// ✓✓ azul = vio la versión actual · ✓✓ gris = la vio antes del último cambio · ○ = no la ha abierto
const personasTarea = (t) => [...new Set([t.creado_por, t.asignado_a, ...E.coasig.filter((x) => x.tarea_id === t.id).map((x) => x.usuario_id)])]
  .filter((u) => u && u !== E.yo?.id && perfil(u));
const cuandoCorto = (ts) => { const d = isoLocal(new Date(ts)), h = hoy();
  return d === h ? new Date(ts).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" }) : d === sumarDias(h, -1) ? "ayer" : fechaCorta(d); };
function chipsVistos(t) {
  const ps = personasTarea(t); if (!ps.length) return "";
  const partes = ps.map((u) => { const pf = perfil(u), e = estadoLectura(t, u, E.lecturas), n = esc(pf.nombre.split(" ")[0]);
    const ico = e.clase === "sin-leer" ? "○" : "✓✓";
    return { html: `<span class="mv ${e.clase}">${ico} ${n}${e.visto ? ` <i>${cuandoCorto(e.visto)}</i>` : ""}</span>`, txt: `${pf.nombre}: ${e.clase === "sin-leer" ? "no la ha abierto" : e.txt}` }; });
  return `<span class="m-vistos" data-vistos="${t.id}" title="${esc(partes.map((x) => x.txt).join(" · "))}">${partes.map((x) => x.html).join("")}</span>`;
}
// Alguien abrió una tarea: se actualizan sus marcas, las palomitas del chat abierto y la franja de pendientes
function lecturaCambio(x) {
  const t = tarea(x.tarea_id);
  if (x.usuario_id === E.yo?.id) setTimeout(() => { try { pintarFranjaPendientes(); } catch {} }, 0);
  if (t) $$(`[data-vistos="${t.id}"]`).forEach((el) => { const n = chipsVistos(t); if (n) el.outerHTML = n; });
  if (t) $$(`[data-av="${t.id}"]`).forEach((el) => { el.outerHTML = el.classList.contains("av2") ? avatares2(t) : avatares(t); });
  if (chatRef?.tarea_id === x.tarea_id && estadoChat.tarea === x.tarea_id) {
    const per = estadoChat.personas.find((y) => y.usuario_id === x.usuario_id);
    if (per) per.leido = x.visto; else estadoChat.personas.push({ usuario_id: x.usuario_id, leido: x.visto, entregado: x.visto });
    repintarMarcas();
  }
  pintarFranjaPendientes();
}
// v3.38: a la vista solo la marca F y la fecha corta; lo demás se despliega con la flecha
function filaMeta(meta) {
  const esCorto = (x) => x.startsWith('<span class="m-fc"') || x.startsWith('<span class="m-fecha');
  const corto = meta.filter(esCorto).map((x) => x.startsWith('<span class="m-fecha') ? x.replace(/>([a-záéíóúñ]{3,4}), /i, ">") : x), extra = meta.filter((x) => !esCorto(x));
  if (!corto.length && !extra.length) return "";
  return `<div class="tarea-meta">${corto.join("")}${extra.length ? `<button type="button" class="m-mas" data-mas aria-label="Ver más información"><span>${extra.length}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>` : ""}</div>`
    + (extra.length ? `<div class="tarea-extra">${extra.join("")}</div>` : "");
}
// v3.40 · El título se escribe en un campo que crece con el texto; Enter no hace salto de línea
const ajustarAlto = (el) => { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; };
document.addEventListener("input", (e) => { if (e.target.matches?.("#form-tarea textarea[name=titulo]")) { const v = e.target.value.replace(/\n+/g, " "); if (v !== e.target.value) e.target.value = v; ajustarAlto(e.target); } });
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches?.("#form-tarea textarea[name=titulo]")) { e.preventDefault(); e.target.form?.requestSubmit(); } });
// v3.40 · Al tocar las fotos de una tarea: quién la vio, cuándo y si vio el último cambio
function popEstado(tid, el) {
  $("#pop-estado")?.remove();
  const t = tarea(tid); if (!t) return;
  const seg = (x) => x ? new Date(x).toLocaleString("es", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
  const filas = asignadosDe(t).map(perfil).filter(Boolean).map((p) => {
    let txt, cls = "";
    const r = E.recep.get(`${t.id}:${p.id}`), con = E.estadoEquipo?.[p.id]?.visto;
    if (p.id === E.yo.id) txt = "Tú";
    else {
      const e = estadoLectura(t, p.id, E.lecturas || new Map());
      if (e.clase === "sin-leer") { txt = `Aún no la recibe${con ? ` · última conexión ${fechaHora(con)}` : ""}`; cls = "pe-sin"; }
      else if (e.clase === "recibida") { txt = "Recibida · aún no la abre"; cls = "pe-recibida"; }
      else if (e.clase === "cambio") { txt = "Vio una versión anterior · no ha visto el último cambio"; cls = "pe-cambio"; }
      else if (t.estado === "en_progreso" && !hecha(t)) { txt = "Vista · tarea en progreso"; cls = "pe-trabajando"; }
      else { txt = "Vista"; cls = "pe-visto"; }
    }
    const l = E.lecturas?.get(`${t.id}:${p.id}`);
    const constancia = p.id === E.yo.id || !(r || l) ? "" : `<span class="pe-const">📥 Recibida: ${seg(r?.recibido)}<br>👁 Abierta 1.ª vez: ${seg(r?.abierta)}<br>🕘 Última vista: ${seg(l?.visto)}</span>`;
    return `<div class="pe-fila ${cls}">${avatarEstado(t, p)}<div class="pe-txt"><strong>${esc(p.nombre)}${p.id === t.asignado_a ? " ★" : ""}</strong><small>${txt}</small>${constancia}</div></div>`;
  }).join("");
  document.body.insertAdjacentHTML("beforeend", `<div id="pop-estado" class="pop-estado" role="dialog" aria-label="Quién vio la tarea">
    <div class="pe-tit">¿Quién la recibió y la vio?</div>${filas}
    <div class="pe-leyenda"><span class="pe-l pe-recibida">✓✓ recibida</span><span class="pe-l pe-visto">✓ vista</span><span class="pe-l pe-trabajando">▶ en progreso</span><span class="pe-l pe-cambio">! falta ver cambio</span><span class="pe-l pe-sin">sin recibir</span></div></div>`);
  const pop = $("#pop-estado"), r = el.getBoundingClientRect();
  const arriba = r.bottom + pop.offsetHeight + 12 > innerHeight;
  pop.style.top = Math.max(10, arriba ? r.top - pop.offsetHeight - 8 : r.bottom + 8) + "px";
  pop.style.left = Math.max(10, Math.min(r.left + r.width / 2 - pop.offsetWidth / 2, innerWidth - pop.offsetWidth - 10)) + "px";
  const cerrar = (ev) => { if (ev.type === "click" && ev.target.closest("#pop-estado")) return; pop.remove(); document.removeEventListener("click", cerrar, true); removeEventListener("scroll", cerrar, true); };
  setTimeout(() => { document.addEventListener("click", cerrar, true); addEventListener("scroll", cerrar, true); }, 0);
  // La última conexión de cada persona (para saber si entró a la app y no la abrió)
  if (!E.estadoEquipo && !popEstado.cargando) {
    popEstado.cargando = true;
    sb.rpc("estado_equipo").then(({ data }) => { popEstado.cargando = false; if (!data) return; E.estadoEquipo = Object.fromEntries(data.map((x) => [x.usuario_id, x]));
      if ($("#pop-estado")) popEstado(tid, el); });
  }
}
// v3.41 · Constancia: la app anota sola qué tareas asignadas ya le llegaron a esta persona (una sola vez por tarea)
async function marcarRecibidas() {
  if (!E.yo || !navigator.onLine) return;
  const ids = E.tareas.filter((t) => !t.archivada && asignadaA(t, E.yo.id) && !E.recep.has(`${t.id}:${E.yo.id}`)).map((t) => t.id).slice(0, 500);
  if (!ids.length) return;
  const { error } = await sb.rpc("marcar_recibidas", { ids });
  if (!error) { const ahora = new Date().toISOString(); ids.forEach((id) => { const k = `${id}:${E.yo.id}`; if (!E.recep.has(k)) E.recep.set(k, { tarea_id: id, usuario_id: E.yo.id, recibido: ahora }); });
    try { pintarFranjaPendientes(); } catch {} }
}
setInterval(marcarRecibidas, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(marcarRecibidas, 1500); });
// v3.39 · Ficha de solo lectura de la tarea (lo que se ve al tocarla)
function vistaTareaHTML(t) {
  const p = proyecto(t.proyecto_id), s = seccion(t.seccion_id), etq = etiquetasDe(t.id), h = hoy();
  const fila = (ico, lab, val) => val ? `<div class="vt-fila"><span class="vt-ico" aria-hidden="true">${ico}</span><span class="vt-lab">${lab}</span><span class="vt-val">${val}</span></div>` : "";
  const personas = asignadosDe(t).map(perfil).filter(Boolean)
    .map((x) => `<span class="vt-persona">${avatarEstado(t, x)}<span>${esc(x.nombre.split(" ")[0])}${x.id === t.asignado_a ? " ★" : ""}</span></span>`).join("");
  const vence = t.fecha_limite ? `<span class="${!hecha(t) && t.fecha_limite < h ? "rojo-t" : ""}">${formatoFecha(t.fecha_limite)}${t.hora ? " · " + horaCorta(t.hora) : ""}</span>` : "Sin fecha";
  return `<div class="vista-tarea">
    <div class="vt-cab"><span class="vt-tit">Información</span><span class="vt-botones">${esAdmin() ? `<button type="button" class="btn chico vt-editar" data-imprimir-tarea="${t.id}">🖨️ Imprimir</button>` : ""}${!esInvitado() && !t.parent_id ? `<button type="button" class="btn chico vt-editar" data-duplicar-vt aria-label="Duplicar">📄</button>` : ""}${puedeCrearEnFC(t) ? `<button type="button" class="btn chico vt-editar vt-fc" data-crear-fc="${t.id}" title="Crear esta tarea en Freedcamp y dejarla enlazada">📤 Freedcamp</button>` : ""}<button type="button" class="btn chico vt-editar" data-editar-tarea>✏️ Editar</button></span></div>
    ${t.descripcion ? `<p class="vt-desc">${conEnlaces(t.descripcion)}</p>` : ""}
    ${fila("📅", "Vence", vence)}
    ${fila("👥", "Personas", personas || "—")}
    <details class="plegable vt-mas"><summary>Más detalles<small>${[p && esc(p.nombre), (PRIORIDADES[t.prioridad] || "").split(" · ")[1]].filter(Boolean).join(" · ")}</small><span class="flecha-pl" aria-hidden="true"></span></summary>
    ${fila("📁", "Proyecto", p ? esc(p.nombre) + (s ? ` › ${esc(s.nombre)}` : "") : "")}
    ${fila("🚩", "Prioridad", esc((PRIORIDADES[t.prioridad] || "").split(" · ")[1] || ""))}
    ${t.repetir && t.repetir !== "no" ? fila("🔁", "Se repite", esc(textoRepeticion(t))) : ""}
    ${etq.length ? fila("🏷️", "Etiquetas", etq.map(chipEtq).join("")) : ""}
    ${t.freedcamp_id ? fila(`<span class="m-fc">F</span>`, "Freedcamp", "Enlazada: los cambios se copian allá") : ""}
    </details>
  </div>`;
}
function filaTarea(t, opc = {}) {
  const meta = metaTarea(t, opc);
  const puedeMarcar = puedeEditar(t);
  return `<div class="tarea fila-std ${hecha(t) ? "completa" : ""} ${opc.sub ? "sub" : ""} ${claseEstado(t)} ${t.freedcamp_id ? "es-fc" : ""}" data-id="${t.id}">
    <button class="check p${t.prioridad} ${hecha(t) ? "hecho" : t.estado === "en_progreso" ? "en-prog" : ""}" ${puedeMarcar ? `data-check="${t.id}"` : "disabled"} title="${hecha(t) ? "Reabrir" : t.estado === "en_progreso" ? "En progreso · toca para completarla" : "1 toque: en progreso · 2 toques: completada"}">✓</button>
    <div class="tarea-cuerpo"><div class="tarea-titulo">${esRecien(t) ? `<span class="et-nueva">Nueva</span>` : ""}${esc(t.titulo)}</div>${filaMeta(meta)}</div>
    ${avatares2(t)}${botonChat(t)}<span class="asa" data-asa aria-label="Arrastrar para ordenar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h.01M8 12h.01M8 18h.01M16 6h.01M16 12h.01M16 18h.01"/></svg></span>
    ${puedeMarcar ? `<div class="acciones-desliza">${puedePosponer(t) ? `<button data-desliza="manana" aria-label="Pasar a mañana"><span>→</span>Mañana</button>` : ""}${puedeBorrarT(t) ? `<button data-desliza="eliminar" class="rojo" aria-label="Eliminar"><span>🗑</span>Eliminar</button>` : ""}</div>` : ""}
  </div>`;
}
const borrando = new Set();
const puedeBorrarT = (t) => esAdmin() || t.creado_por === E.yo.id || esEncargado(t.proyecto_id);
// v3.34: pasan la fecha el administrador, quien la creó, el encargado del proyecto y el responsable principal (★)
const puedePosponer = (t) => esAdmin() || t.creado_por === E.yo.id || t.asignado_a === E.yo.id || esEncargado(t.proyecto_id);
// Archivar: la tarea sale de todas las listas y queda en Completados → Archivadas
async function archivarConDeshacer(id, archivar = true) {
  const t = tarea(id); if (!t) return;
  const datos = { archivada: archivar, archivada_en: archivar ? new Date().toISOString() : null };
  Object.assign(t, datos); render();
  let r;
  try { r = await escribir({ tabla: "tareas", tipo: "update", ids: [id], datos }); }
  catch (err) { t.archivada = !archivar; render(); return aviso(errorTexto(err), true); }
  if (!archivar) return aviso("📤 Tarea restaurada");
  const a = $("#aviso");
  a.innerHTML = `🗄 Tarea archivada${r.enCola ? " (sin conexión)" : ""} <button class="deshacer">Deshacer</button>`;
  a.className = "aviso visible con-accion";
  a.querySelector(".deshacer").onclick = () => { a.className = "aviso"; archivarConDeshacer(id, false); };
  clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.className = "aviso"), 5000);
}
// Borrados que esperan el «Deshacer»: quedan anotados en el teléfono hasta llegar al servidor,
// así no se pierden si la app se cierra o se queda sin señal antes de los 5 segundos
const leerBorrados = () => { try { return JSON.parse(localStorage.getItem("borrados-pend") || "[]"); } catch { return []; } };
const guardarBorrados = (l) => { try { localStorage.setItem("borrados-pend", JSON.stringify([...new Set(l)])); } catch {} };
async function borrarEnServidor(id) {
  const { data: archivos } = await sb.from("comentarios").select("foto_path").eq("tarea_id", id).not("foto_path", "is", null);
  if (archivos?.length) await sb.storage.from("fotos").remove(archivos.map((x) => x.foto_path));
  const { error } = await sb.from("tareas").delete().eq("id", id);
  if (error) throw error;
  guardarBorrados(leerBorrados().filter((x) => x !== id));
}
// Al salir de la app (o al abrirla, si quedó algo pendiente) se envían de una vez
async function enviarBorradosPend() {
  if (!navigator.onLine || !E.yo) return;
  for (const id of leerBorrados()) {
    try { await borrarEnServidor(id); }
    catch (err) { if (!esErrorRed(err)) guardarBorrados(leerBorrados().filter((x) => x !== id)); }
  }
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden || !leerBorrados().length) return;
  $("#aviso").className = "aviso";  // ya no se puede deshacer: se envía ahora
  enviarBorradosPend();
});
addEventListener("pagehide", () => { enviarBorradosPend(); });
// Eliminar con «Deshacer» durante 5 segundos
async function eliminarConDeshacer(id) {
  const t = tarea(id); if (!t) return;
  const quitadas = E.tareas.filter((x) => x.id === id || x.parent_id === id);
  quitadas.forEach((x) => borrando.add(x.id));
  guardarBorrados([...leerBorrados(), id]);
  E.tareas = E.tareas.filter((x) => !quitadas.includes(x)); render();
  let deshecho = false;
  const a = $("#aviso");
  a.innerHTML = `🗑 Tarea eliminada <button class="deshacer">Deshacer</button>`;
  a.className = "aviso visible con-accion";
  a.querySelector(".deshacer").onclick = () => {
    if (!leerBorrados().includes(id)) { a.className = "aviso"; return aviso("Ya se había eliminado", true); }
    deshecho = true; guardarBorrados(leerBorrados().filter((x) => x !== id));
    quitadas.forEach((x) => borrando.delete(x.id)); E.tareas.push(...quitadas); render(); a.className = "aviso"; aviso("Tarea recuperada");
  };
  clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.className = "aviso"), 5000);
  setTimeout(async () => {
    if (deshecho || !leerBorrados().includes(id)) return;  // se deshizo, o ya se envió al salir de la app
    try { await borrarEnServidor(id); }
    catch (err) {
      if (esErrorRed(err)) return aviso("📴 Sin señal: la tarea se eliminará al volver la conexión");
      guardarBorrados(leerBorrados().filter((x) => x !== id));
      E.tareas.push(...quitadas); render(); aviso("No se pudo eliminar: " + errorTexto(err), true);
    }
    finally { setTimeout(() => quitadas.forEach((x) => borrando.delete(x.id)), 3000); }
  }, 5200);
}
// Lista con subtareas anidadas debajo de su tarea
const conSubtareas = (lista, opc = {}) => aplicarOrden(raiz(lista)).map((t) =>
  filaTarea(t, opc) + subtareasDe(t.id).filter((s) => !hecha(s)).map((s) => filaTarea(s, { ...opc, sub: true, padre: false })).join("")).join("");
// v3.87: en el inicio cada sección se puede cerrar/abrir tocando su título (se recuerda)
E.plegados = (() => { try { return new Set(JSON.parse(localStorage.getItem("plegados") || "[]")); } catch { return new Set(); } })();
const clavePliegue = (tit) => String(tit).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
function grupo(tit, lista, opc = {}, clase = "", extra = "") { return grupoPlegable(tit, lista, opc, clase, extra); }
function grupoPlegable(tit, lista, opc = {}, clase = "", extra = "") {
  if (!((lista = aplicarOrden(lista)).length || extra)) return "";
  const k = opc.plegar ? clavePliegue(opc.clave || tit) : "", cerrado = k && E.plegados.has(k);
  const nNuevo = opc.sinLeer ? lista.filter((t) => opc.sinLeer.has(t.id)).length : 0;
  const filas = cerrado ? "" : opc.anidar ? conSubtareas(lista, opc) : lista.map((t) => filaTarea(t, opc)).join("");
  return `<section class="grupo ${k ? "plegable" : ""} ${cerrado ? "plegado" : ""}"><h3 class="${clase}" ${k ? `data-plegar="${esc(k)}" role="button" aria-expanded="${!cerrado}" tabindex="0"` : ""}>${k ? `<svg class="pl-flecha" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>` : ""}${tit} <span class="cant">${lista.length}</span>${nNuevo ? PUNTO_NUEVO(nNuevo) : ""}${extra}</h3>${filas}</section>`;
}
document.addEventListener("click", (e) => {
  const h = e.target.closest("[data-plegar]"); if (!h || e.target.closest("button, a, input")) return;
  const k = h.dataset.plegar; E.plegados.has(k) ? E.plegados.delete(k) : E.plegados.add(k);
  try { localStorage.setItem("plegados", JSON.stringify([...E.plegados].slice(-80))); } catch {}
  navigator.vibrate?.(5); render();
});

// ---------- Panel (tipo widget) con productividad ----------
function productividad() {
  const meta = E.yo.meta_diaria || 5;
  const porDia = {};
  mias().filter((t) => t.completada_en).forEach((t) => { const d = isoLocal(new Date(t.completada_en)); porDia[d] = (porDia[d] || 0) + 1; });
  const h = hoy(), hoyN = porDia[h] || 0;
  let semana = 0; for (let d = lunesDe(h); d <= h; d = sumarDias(d, 1)) semana += porDia[d] || 0;
  let racha = 0, d = (porDia[h] || 0) >= meta ? h : sumarDias(h, -1);
  while ((porDia[d] || 0) >= meta) { racha++; d = sumarDias(d, -1); }
  const dias = Array.from({ length: 14 }, (_, i) => sumarDias(h, i - 13));
  const max = Math.max(meta, ...dias.map((x) => porDia[x] || 0));
  return `<section class="grupo"><h3>🏆 Productividad</h3>
    <div class="prod">
      <div class="anillo" style="--p:${Math.min(100, Math.round((hoyN / meta) * 100))}"><div><strong>${hoyN}/${meta}</strong><small>hoy</small></div></div>
      <div>
        <div class="prod-datos"><div><strong>${semana}</strong>esta semana</div><div><strong>${racha} ${racha === 1 ? "día" : "días"}</strong>racha cumpliendo la meta</div><div><strong>${meta}</strong>meta diaria</div></div>
        <div class="barras">${dias.map((x) => `<div class="${(porDia[x] || 0) >= meta ? "ok" : ""} ${x === h ? "hoy-b" : ""}" style="height:${Math.max(6, ((porDia[x] || 0) / max) * 100)}%" title="${fechaCorta(x)}: ${porDia[x] || 0}"></div>`).join("")}</div>
        <p class="suave" style="margin:.4rem 0 0">Últimos 14 días · cambia la meta en tu perfil</p>
      </div>
    </div></section>`;
}
function vistaPanel() {
  titulo(`Hola, ${esc(E.yo.nombre.split(" ")[0])} 👋`);
  const h = hoy(), man = sumarDias(h, 1), sem = sumarDias(h, 6);
  const pend = mias().filter((t) => !hecha(t) && yaInicio(t));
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
    ${tarjetaRiesgo()}
    <div class="contadores">
      ${tarjeta(c.hoy.length, "Para hoy", "destacado", "hoy")}
      ${tarjeta(c.vencidas.length, "Vencidas", c.vencidas.length ? "rojo" : "", "hoy")}
      ${tarjeta(c.manana.length, "Mañana", "", "proximo")}
      ${tarjeta(c.semana.length, "Próx. 7 días", "", "proximo")}
      ${tarjeta(c.progreso.length, "En progreso", "azul", "todas")}
    </div>
    <section class="grupo"><h3>🔥 Lo urgente <span class="cant">${urgentes.length}</span></h3>
      ${urgentes.map((t) => filaTarea(t)).join("") || `<p class="suave">🎉 Nada vencido ni para hoy.</p>`}</section>
    <button class="btn resumen-boton" data-resumen-dia>📝 Lo que se hizo hoy · listo para WhatsApp</button>
    ${productividad()}
    ${proys.length ? `<section class="grupo"><h3>🏗️ Proyectos activos</h3>${proys.map((p) => {
      const a = avanceProyecto(p.id);
      return `<a class="mini-proyecto" href="#p/${p.id}"><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>
        <span class="mp-nombre">${esc(p.nombre)}</span><span class="mp-num">${a.pct}%</span>${barra(a.pct, p.color)}
        <small>${a.pendientes} pendientes${a.vencidas ? ` · <span class="rojo-t">${a.vencidas} vencidas</span>` : ""}</small></a>`;
    }).join("")}</section>` : ""}`);
}

// Etapas abiertas que vencen en 2 días o ya vencieron y tienen actividades pendientes (para quien las gestiona)
function etapasEnRiesgo() {
  const h = hoy(), lim = sumarDias(h, 2);
  return E.secciones.filter((s) => !etapaCerrada(s) && s.fecha_fin && s.fecha_fin <= lim && esEncargado(s.proyecto_id)
      && proyecto(s.proyecto_id)?.estado === "activo" && !proyecto(s.proyecto_id)?.archivado)
    .map((s) => ({ s, a: avanceEtapa(s.id) })).filter((x) => x.a.pendientes > 0).sort((x, y) => x.s.fecha_fin.localeCompare(y.s.fecha_fin));
}
function tarjetaRiesgo() {
  const l = etapasEnRiesgo(), h = hoy(); if (!l.length) return "";
  return `<section class="grupo riesgo"><h3 class="vencido">⚠️ Etapas por atrasarse <span class="cant">${l.length}</span></h3>${l.map(({ s, a }) =>
    `<button class="fila-comp" data-etapa="${s.id}"><span class="fc-ico">${s.fecha_fin < h ? "🔴" : s.fecha_fin === h ? "🟠" : "🟡"}</span><span class="fc-txt"><strong>${esc(s.nombre)}</strong>
      <small>${esc(proyecto(s.proyecto_id).nombre)} · ${a.pendientes} pendientes · ${s.fecha_fin < h ? "venció" : "vence"} ${formatoFecha(s.fecha_fin).toLowerCase()}</small></span><span class="flecha">›</span></button>`).join("")}</section>`;
}
function vistaHoy() {
  const h = hoy();
  titulo(`Hoy <span class="subt">${new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}</span>`);
  let modo = "fecha"; try { modo = localStorage.getItem("hoy-agrupar") || "fecha"; } catch {}
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && yaInicio(t) && t.fecha_limite && t.fecha_limite <= h));
  const venc = pend.filter((t) => t.fecha_limite < h);
  const mover = venc.filter(puedePosponer).length && !esInvitado()
    ? `<span class="acc-grupo"><button class="btn texto" data-posponer-vencidas="0">Pasar a hoy</button><button class="btn texto" data-posponer-vencidas="1">A mañana</button></span>` : "";
  let cuerpo;
  if (modo === "proyecto") {
    const grupos = {};
    pend.forEach((t) => (grupos[t.proyecto_id || ""] ||= []).push(t));
    cuerpo = Object.entries(grupos).sort(([a], [b]) => (proyecto(a)?.nombre || "~").localeCompare(proyecto(b)?.nombre || "~"))
      .map(([pid, ts]) => grupo(pid ? `<span class="punto" style="background:${esc(proyecto(pid)?.color)};margin-left:0"></span>${esc(proyecto(pid)?.nombre || "Proyecto")}` : "📥 Bandeja", ts)).join("")
      + (mover ? `<p class="fila-mover">${venc.length} vencidas ${mover}</p>` : "");
  } else cuerpo = grupo("Vencidas", venc, {}, "vencido", mover) + grupo("Hoy", pend.filter((t) => t.fecha_limite === h));
  contenido(`${tarjetaRiesgo()}
    <div class="hoy-opciones"><div class="segmentado mini">${[["fecha", "Por fecha"], ["proyecto", "Por proyecto"]].map(([k, v]) => `<button data-hoy-agrupar="${k}" class="${modo === k ? "activo" : ""}">${v}</button>`).join("")}</div>
</div>
    ${cuerpo || vacio("🎉", "No tienes tareas para hoy.")}
    ${pend.length ? `<p class="ayuda tip-deslizar">Desliza una tarea → para archivarla · ← para pasarla a mañana o eliminarla</p>` : ""}`);
}
// ---------- Inicio: una sola pantalla con lo de hoy y botones para ver la semana, todo o sin fecha ----------
// ---------- v3.44 · Filtros: Hoy / Semana / Todo + un botón «Filtros» (persona y extras) ----------
const EXTRAS = { sinleer: "👁️ Sin leer", vencidas: "⚠️ Vencidas", alta: "🚩 Urgentes y altas", sinfecha: "📭 Sin fecha", freedcamp: "🔗 Freedcamp" };
E.extras = (() => { try { return new Set(JSON.parse(localStorage.getItem("filtros-extra") || "[]").filter((k) => EXTRAS[k])); } catch { return new Set(); } })();
function guardarExtras() { try { localStorage.setItem("filtros-extra", JSON.stringify([...E.extras])); } catch {} }
// v3.74 · Orden de la lista: por fecha de entrega (la más próxima primero) o por orden de llegada (de la primera a la última agregada)
const ORDENES = { entrega: ["📅", "Por vencimiento", "Las que vencen primero"], llegada: ["➕", "Por creación", "De la más antigua a la más nueva"] };
E.ordenLista = (() => { try { const v = localStorage.getItem("orden-lista"); return ORDENES[v] ? v : "entrega"; } catch { return "entrega"; } })();
function ponerOrdenLista(v) { E.ordenLista = ORDENES[v] ? v : "entrega"; try { localStorage.setItem("orden-lista", E.ordenLista); } catch {} document.body.classList.toggle("orden-llegada", E.ordenLista === "llegada"); }
ponerOrdenLista(E.ordenLista);
// v3.77: «Por creación» se puede invertir (más nuevas primero)
E.nuevasPrimero = (() => { try { return localStorage.getItem("orden-nuevas") === "1"; } catch { return false; } })();
E.lejanasPrimero = (() => { try { return localStorage.getItem("orden-lejanas") === "1"; } catch { return false; } })();
// v3.87: agrupar el inicio por fecha (normal) o por carpeta (proyecto)
E.agrupar = (() => { try { return localStorage.getItem("agrupar") === "carpeta" ? "carpeta" : "fecha"; } catch { return "fecha"; } })();
function ponerAgrupar(v) { E.agrupar = v === "carpeta" ? "carpeta" : "fecha"; try { localStorage.setItem("agrupar", E.agrupar); } catch {} }
function ponerLejanasPrimero(v) { E.lejanasPrimero = !!v; try { localStorage.setItem("orden-lejanas", v ? "1" : "0"); } catch {} }
function ponerNuevasPrimero(v) { E.nuevasPrimero = !!v; try { localStorage.setItem("orden-nuevas", v ? "1" : "0"); } catch {} }
const porLlegada = (l) => [...l].sort((a, b) => ((a.creado || "").localeCompare(b.creado || "") || String(a.id).localeCompare(String(b.id))) * (E.nuevasPrimero ? -1 : 1));
// v3.89 · Punto rojo = hay algo sin leer: tarea nueva o con cambios que no has abierto, o mensajes sin leer en su chat
function idsSinLeer() {
  const s = new Set();
  try { tareasSinAbrir().forEach((t) => s.add(t.id)); } catch {}
  try { sinLeer.porTarea.forEach((x, id) => { if (x?.n) s.add(id); }); } catch {}
  return s;
}
const PUNTO_NUEVO = (n) => `<i class="punto-nuevo" title="${n} ${n === 1 ? "con algo sin leer" : "con algo sin leer"}" aria-label="${n} sin leer"></i>`;
// v3.87 · «Sin leer»: asignada y aún no abierta. Mías: las que otros me asignaron. Si el admin ve a otra persona o al equipo, cuenta lo que ellos no han abierto
function sinLeerPor(t) {
  if (!E.lecturas || !E.yo) return false;
  // v3.96: en tus propias tareas, «Sin leer» = lo mismo que el punto rojo y la franja: sin abrir, con cambios o con mensajes sin leer
  if (!esAdmin() || !E.persona || E.persona === "yo") return (E._sl || idsSinLeer()).has(t.id);
  const quienes = esAdmin() && E.persona === "todos" ? asignadosDe(t) : [esAdmin() && E.persona && E.persona !== "yo" ? E.persona : E.yo.id];
  return quienes.some((u) => asignadaA(t, u) && t.creado_por !== u && ["sin-leer", "recibida"].includes(estadoLectura(t, u, E.lecturas).clase));
}
function pasaExtras(t, h) {
  for (const k of E.extras) {
    if (k === "vencidas" && !(t.fecha_limite && t.fecha_limite < h)) return false;
    if (k === "alta" && !(t.prioridad && t.prioridad <= 2)) return false;
    if (k === "sinfecha" && t.fecha_limite) return false;
    if (k === "freedcamp" && !t.freedcamp_id) return false;
    if (k === "sinleer" && !sinLeerPor(t)) return false;
  }
  return true;
}
function barraFiltros(modo, n, nVenc) {
  const orden = ["hoy", "semana", "todas"], idx = Math.max(0, orden.indexOf(modo));
  const previo = orden.indexOf(E.segPrevio ?? modo); E.segPrevio = modo;
  const seg = (k, txt, c) => `<button type="button" class="${modo === k ? "activo" : ""}" data-lista="${k}" aria-pressed="${modo === k}">${txt}${c ? `<b>${c}</b>` : ""}</button>`;
  const otraPersona = esAdmin() && E.persona && E.persona !== "yo";
  const llegada = E.ordenLista === "llegada";
  const lejanas = !llegada && E.lejanasPrimero;
  const activos = E.extras.size + (otraPersona ? 1 : 0) + (llegada ? 1 : 0) + (lejanas ? 1 : 0) + (E.agrupar === "carpeta" ? 1 : 0);
  const chips = [
    E.agrupar === "carpeta" ? `<button type="button" class="chip-filtro orden" data-quitar-filtro="agrupar">📁 Por carpeta <span aria-hidden="true">✕</span></button>` : "",
    lejanas ? `<button type="button" class="chip-filtro orden" data-quitar-filtro="orden">📅 Lo que vence después arriba <span aria-hidden="true">✕</span></button>` : "",
    llegada ? `<button type="button" class="chip-filtro orden" data-quitar-filtro="orden">${E.nuevasPrimero ? "🆕 Lo más nuevo arriba" : "➕ Lo más viejo arriba"} <span aria-hidden="true">✕</span></button>` : "",
    otraPersona ? `<button type="button" class="chip-filtro" data-quitar-filtro="persona">${E.persona === "todos" ? "👥 Todo el equipo" : `${avatar(perfil(E.persona))} ${esc(perfil(E.persona)?.nombre.split(" ")[0] || "")}`} <span aria-hidden="true">✕</span></button>` : "",
    ...[...E.extras].map((k) => `<button type="button" class="chip-filtro" data-quitar-filtro="${k}">${EXTRAS[k]} <span aria-hidden="true">✕</span></button>`),
  ].join("");
  requestAnimationFrame(() => requestAnimationFrame(() => { const x = $(".filtros-seg"); if (x) x.style.setProperty("--i", x.dataset.i); }));
  return `<div class="filtros v374">
    <div class="filtros-capsula">
      <div class="segmentado filtros-seg" data-i="${idx}" style="--i:${previo < 0 ? idx : previo}">${seg("hoy", "Hoy" + (n.nuevo?.hoy ? PUNTO_NUEVO(n.nuevo.hoy) : ""), n.hoy)}${seg("semana", "Semana" + (n.nuevo?.semana ? PUNTO_NUEVO(n.nuevo.semana) : ""), n.semana)}${seg("todas", "Todo" + (n.nuevo?.todas ? PUNTO_NUEVO(n.nuevo.todas) : ""), n.todas)}</div>
      <button type="button" class="btn-filtros ${activos ? "con" : ""}" data-abrir-filtros aria-label="Ordenar y filtrar${activos ? ` (${activos} activos)` : ""}" title="Ordenar y filtrar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>${activos ? `<span class="n">${activos}</span>` : ""}</button>
    </div>
    ${chips ? `<div class="filtros-activos">${chips}${activos > 1 ? `<button type="button" class="chip-limpiar" data-limpiar-filtros>Quitar todo</button>` : ""}</div>` : ""}
  </div>`;
}
document.addEventListener("click", (e) => { if (e.target.closest("[data-limpiar-filtros]")) { E.extras.clear(); if (esAdmin()) E.persona = "yo"; ponerOrdenLista("entrega"); ponerLejanasPrimero(false); ponerAgrupar("fecha"); guardarExtras(); render(); } });
// v3.75 · «Ordenar y filtrar» como un menú pequeño bajo el botón (no una ventana completa)
const EXTRAS_CORTO = { sinleer: "👁️ Sin leer", vencidas: "⚠️ Vencidas", alta: "🚩 Urgentes", sinfecha: "📭 Sin fecha", freedcamp: "🔗 Freedcamp" };
function hojaFiltros() {
  let m = $("#menu-filtros");
  if (m) return cerrarMenuFiltros();
  m = document.createElement("div"); m.id = "menu-filtros"; m.className = "menu-filtros"; m.setAttribute("role", "dialog"); m.setAttribute("aria-label", "Ordenar y filtrar");
  document.body.append(m); pintarMenuFiltros(); colocarMenuFiltros();
  requestAnimationFrame(() => m.classList.add("visible"));
  setTimeout(() => { document.addEventListener("pointerdown", fueraMenuFiltros, true); addEventListener("scroll", cerrarMenuFiltros, { passive: true, once: true }); }, 0);
}
function pintarMenuFiltros() {
  const m = $("#menu-filtros"); if (!m) return;
  const quien = E.persona === "todos" ? "Todo el equipo" : E.persona && E.persona !== "yo" ? esc(perfil(E.persona)?.nombre.split(" ")[0] || "") : "Mías";
  const algo = E.extras.size || E.ordenLista !== "entrega" || E.lejanasPrimero || E.agrupar === "carpeta" || (esAdmin() && E.persona && E.persona !== "yo");
  const enTodo = true, porCreacion = E.ordenLista === "llegada";   // v3.82: fecha de creación en todas las listas
  const inv = porCreacion ? E.nuevasPrimero : E.lejanasPrimero;
  const frase = porCreacion ? (inv ? "Lo más nuevo va arriba" : "Lo más viejo va arriba") : (inv ? "Lo que vence después va arriba" : "Lo que vence antes va arriba");
  m.innerHTML = `<div class="mf-agrupar"><span>Agrupar por</span><div class="mf-seg" style="--i:${E.agrupar === "carpeta" ? 1 : 0}"><button type="button" data-agrupar="fecha" class="${E.agrupar === "carpeta" ? "" : "activo"}">📅 Fecha</button><button type="button" data-agrupar="carpeta" class="${E.agrupar === "carpeta" ? "activo" : ""}">📁 Carpeta</button></div></div>
    <div class="mf-orden-fila">${enTodo ? `<div class="mf-seg" style="--i:${porCreacion ? 1 : 0}"><button type="button" data-orden-lista="entrega" class="${porCreacion ? "" : "activo"}">Fecha límite</button><button type="button" data-orden-lista="llegada" class="${porCreacion ? "activo" : ""}">Fecha de creación</button></div>` : `<div class="mf-solo">Ordenado por <b>fecha límite</b></div>`}
      <button type="button" class="mf-flechas ${inv ? "inv" : ""}" data-invertir aria-label="Voltear el orden" title="Voltear el orden"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="f-arriba" d="M8 20V5M4 9l4-4 4 4"/><path class="f-abajo" d="M16 4v15M12 15l4 4 4-4"/></svg></button></div>
    <p class="mf-ayuda">${frase}</p>
    <div class="mf-chips">${Object.entries(EXTRAS_CORTO).map(([k, v]) => `<button type="button" data-extra="${k}" class="${E.extras.has(k) ? "activo" : ""}" aria-pressed="${E.extras.has(k)}">${v}</button>`).join("")}</div>
    ${esAdmin() ? `<button type="button" class="mf-fila" data-mf-personas>👤 Ver tareas de <b>${quien}</b><svg class="mf-flecha" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button>
      <div class="mf-personas" hidden>
        <button type="button" data-fp="yo" class="${E.persona === "yo" ? "activo" : ""}">${avatar(E.yo)}<span>Mías</span></button>
        <button type="button" data-fp="todos" class="${E.persona === "todos" ? "activo" : ""}"><span class="avatar mf-equipo">👥</span><span>Equipo</span></button>
        ${E.perfiles.filter((p) => p.id !== E.yo.id).map((p) => `<button type="button" data-fp="${p.id}" class="${E.persona === p.id ? "activo" : ""}">${avatar(p)}<span>${esc(p.nombre.split(" ")[0])}</span></button>`).join("")}</div>` : ""}
    <div class="mf-pie"><a href="#completadas" data-mf-cerrar>✓ Ver hechas</a>${algo ? `<button type="button" id="hf-limpiar">Restablecer</button>` : ""}</div>`;
  m.onclick = (e) => {
    const o = e.target.closest("[data-orden-lista]");
    if (o) { ponerOrdenLista(o.dataset.ordenLista); render(); return pintarMenuFiltros(); }
    const ag = e.target.closest("[data-agrupar]");
    if (ag) { ponerAgrupar(ag.dataset.agrupar); render(); return pintarMenuFiltros(); }
    if (e.target.closest("[data-invertir]")) { E.ordenLista === "llegada" ? ponerNuevasPrimero(!E.nuevasPrimero) : ponerLejanasPrimero(!E.lejanasPrimero); navigator.vibrate?.(6); render(); return pintarMenuFiltros(); }
    const c = e.target.closest("[data-extra]");
    if (c) { const k = c.dataset.extra; E.extras.has(k) ? E.extras.delete(k) : E.extras.add(k); guardarExtras(); render(); return pintarMenuFiltros(); }
    if (e.target.closest("[data-mf-personas]")) { const l = $(".mf-personas", m), f = e.target.closest("[data-mf-personas]"); l.hidden = !l.hidden; f.classList.toggle("abierta", !l.hidden); return; }
    const b = e.target.closest("[data-fp]");
    if (b) { E.persona = b.dataset.fp; render(); return cerrarMenuFiltros(); }
    if (e.target.closest("#hf-limpiar")) { E.extras.clear(); if (esAdmin()) E.persona = "yo"; ponerOrdenLista("entrega"); ponerLejanasPrimero(false); ponerAgrupar("fecha"); guardarExtras(); render(); return pintarMenuFiltros(); }
    if (e.target.closest("[data-mf-cerrar]")) cerrarMenuFiltros();
  };
}
function colocarMenuFiltros() {
  const m = $("#menu-filtros"), b = $("[data-abrir-filtros]"); if (!m || !b) return;
  const r = b.getBoundingClientRect(), w = Math.min(330, innerWidth - 20);
  m.style.width = w + "px"; m.style.top = r.bottom + 8 + "px"; m.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.right - w)) + "px";
  m.style.setProperty("--origen", `${r.left + r.width / 2 - Math.max(10, Math.min(innerWidth - w - 10, r.right - w))}px`);
}
function fueraMenuFiltros(e) { if (!e.target.closest("#menu-filtros, [data-abrir-filtros]")) cerrarMenuFiltros(); }
function cerrarMenuFiltros() {
  const m = $("#menu-filtros"); if (!m) return;
  document.removeEventListener("pointerdown", fueraMenuFiltros, true); removeEventListener("scroll", cerrarMenuFiltros);
  m.classList.remove("visible"); m.id = ""; setTimeout(() => m.remove(), 220);
}
addEventListener("hashchange", cerrarMenuFiltros);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrarMenuFiltros(); });
function vistaInicio() {
  const h = hoy(), lim = sumarDias(h, 6), man = sumarDias(h, 1);
  // v3.44: un solo bloque de filtros. «Sin fecha» y «Freedcamp» pasan a ser filtros extra que se combinan con Hoy/Semana/Todo
  if (["sinfecha", "freedcamp"].includes(E.lista)) { E.extras = new Set([E.lista]); E.lista = "todas"; guardarExtras(); }
  const modo = E.lista || "hoy";
  const quien = esAdmin() && E.persona !== "yo" ? (E.persona === "todos" ? "Todo el equipo" : esc(perfil(E.persona)?.nombre || "")) : "";
  titulo(`<span class="saludo">${quien || `Hola, ${esc(E.yo.nombre.split(" ")[0])}`}</span> <span class="subt fecha-hoy">${new Date().toLocaleDateString("es", { weekday: innerWidth < 430 ? "short" : "long", day: "numeric", month: "short" }).replace(/\./g, "")}</span>`);
  const llegada = E.ordenLista === "llegada";   // v3.82: por creación en Hoy, Semana y Todo
  const inv = !llegada && E.lejanasPrimero;   // v3.78: «Por vencimiento» al revés (las más lejanas primero)
  E.sinOrdenManual = llegada || inv; queueMicrotask(() => (E.sinOrdenManual = false));   // con un orden elegido no se usa tu orden arrastrado
  E._sl = idsSinLeer(); queueMicrotask(() => (E._sl = null));
  const pendTodas = (llegada ? porLlegada : inv ? (l) => ordenar(l).reverse() : ordenar)(tareasDelFiltro().filter((t) => !hecha(t) && pasaExtras(t, h)));
  const unir = (partes) => (inv ? [...partes].reverse() : partes).join("");
  // v3.68: «Recién agregadas» arriba; al abrirlas pasan a su lugar normal
  const pend = pendTodas;
  const activas = pend.filter(yaInicio);
  const venc = activas.filter((t) => t.fecha_limite && t.fecha_limite < h);
  const activasT = pendTodas.filter(yaInicio);
  const n = {
    hoy: activasT.filter((t) => t.fecha_limite && t.fecha_limite <= h).length,
    semana: activasT.filter((t) => t.fecha_limite && t.fecha_limite <= lim).length,
    todas: pendTodas.length,
    sinfecha: activasT.filter((t) => !t.fecha_limite).length,
    freedcamp: pendTodas.filter((t) => t.freedcamp_id).length,
  };
  { const sl = idsSinLeer(), c = (l) => l.filter((t) => sl.has(t.id)).length;   // v3.89: cuántas tienen algo sin leer en cada pestaña
    n.nuevo = { hoy: c(activasT.filter((t) => t.fecha_limite && t.fecha_limite <= h)), semana: c(activasT.filter((t) => t.fecha_limite && t.fecha_limite <= lim)), todas: c(pendTodas) }; }
  const chip = (k, txt) => `<button class="pill ${modo === k ? "activo" : ""}" data-lista="${k}">${txt}${n[k] ? ` <b>${n[k]}</b>` : ""}</button>`;
  const mover = venc.filter(puedePosponer).length && !esInvitado()
    ? `<span class="acc-grupo"><button class="btn texto" data-posponer-vencidas="0">Pasar a hoy</button><button class="btn texto" data-posponer-vencidas="1">A mañana</button></span>` : "";
  let cuerpo = "";
  const sl = idsSinLeer(); E.firmaSL = [...sl].sort().join();
  const grupo = (tit, lista, opc = {}, clase = "", extra = "") => grupoPlegable(tit, lista, { ...opc, plegar: true, sinLeer: sl, clave: modo + "·" + clavePliegue(tit) }, clase, extra);
  if (E.agrupar === "carpeta") {
    // v3.87: por carpeta (proyecto). Respeta Hoy / Semana / Todo y los filtros; el orden dentro de cada carpeta es el elegido
    const base = modo === "hoy" ? activas.filter((t) => t.fecha_limite && t.fecha_limite <= h)
      : modo === "semana" ? activas.filter((t) => t.fecha_limite && t.fecha_limite <= lim) : pend;
    const porP = new Map(); base.forEach((t) => { const k = t.proyecto_id && proyecto(t.proyecto_id) ? t.proyecto_id : ""; porP.set(k, [...(porP.get(k) || []), t]); });
    const claves = [...porP.keys()].sort((a, b) => (!a) - (!b) || (proyecto(a)?.nombre || "").localeCompare(proyecto(b)?.nombre || "", "es"));
    cuerpo = claves.map((k) => { const p = proyecto(k);
      return grupo(p ? `<span class="punto-carpeta" style="background:${esc(p.color || "#94a3b8")}"></span>${esc(p.nombre)}` : "📂 Sin carpeta", porP.get(k), {}, "carpeta"); }).join("")
      || vacio("📁", modo === "hoy" ? "Nada pendiente para hoy." : modo === "semana" ? "Nada para los próximos 7 días." : "No hay tareas pendientes.");
  } else if (modo === "hoy") {
    cuerpo = unir([grupo("Vencidas", venc, {}, "vencido", mover), grupo("Hoy", activas.filter((t) => t.fecha_limite === h))])
      || vacio("🎉", "Nada pendiente para hoy.");
  } else if (modo === "semana") {
    const partes = [grupo("Vencidas", venc, {}, "vencido", mover)];
    for (let i = 0; i < 7; i++) {
      const d = sumarDias(h, i);
      partes.push(grupo(i < 2 ? formatoFecha(d) + " · " + fecha(d).toLocaleDateString("es", { weekday: "long" }) : mayus(formatoFecha(d)), activas.filter((t) => t.fecha_limite === d)));
    }
    cuerpo = unir(partes);
    cuerpo ||= vacio("🗓️", "Nada para los próximos 7 días.");
  } else if (modo === "todas" && llegada) {
    cuerpo = grupo(E.nuevasPrimero ? "🆕 Lo más nuevo arriba" : "➕ Lo más viejo arriba", activas) + grupo("⏳ Empiezan más adelante", pend.filter((t) => !yaInicio(t)))
      || vacio("✨", "No hay tareas pendientes.");
  } else if (modo === "todas") {
    const fut = activas.filter((t) => t.fecha_limite && t.fecha_limite > lim);
    cuerpo = unir([grupo("Vencidas", venc, {}, "vencido", mover), grupo("Hoy", activas.filter((t) => t.fecha_limite === h)),
      grupo("Mañana", activas.filter((t) => t.fecha_limite === man)), grupo("Esta semana", activas.filter((t) => t.fecha_limite > man && t.fecha_limite <= lim)),
      grupo("Más adelante", fut), grupo("Sin fecha", activas.filter((t) => !t.fecha_limite))])
      + grupo("⏳ Empiezan más adelante", pend.filter((t) => !yaInicio(t)).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio)))
      || vacio("✨", "No hay tareas pendientes.");
  } else if (modo === "freedcamp") {
    const fcs = pend.filter((t) => t.freedcamp_id);
    cuerpo = grupo("Vencidas", fcs.filter((t) => t.fecha_limite && t.fecha_limite < h), {}, "vencido") + grupo("Pendientes", fcs.filter((t) => !(t.fecha_limite && t.fecha_limite < h)))
      || vacio("🔗", "No hay tareas pendientes enlazadas con Freedcamp.");
  } else {
    cuerpo = grupo("Sin fecha", activas.filter((t) => !t.fecha_limite)) || vacio("👍", "Todas tus tareas tienen fecha.");
  }
  if (E.extras.has("sinleer") && !cuerpo.includes('class="tarea')) {   // v3.96: con «Sin leer» el mensaje dice si hay algo en otra pestaña
    const otra = modo !== "todas" && n.todas ? "todas" : modo === "hoy" && n.semana ? "semana" : "";
    cuerpo = vacio("👀", otra ? `Aquí no hay nada sin leer, pero en «${otra === "todas" ? "Todo" : "Semana"}» sí.` : "No tienes nada sin leer. 👍");
  }
  // v3.80: ya no hay sección aparte; las nuevas quedan en su lugar con la etiqueta «Nueva» y se avisan arriba en «Nuevo para ti»
  const proys = modo === "hoy" ? E.proyectos.filter((p) => !p.archivado && p.estado === "activo" && puedeVerProyecto(p.id)) : [];
  const nPosibles = posiblesNuevas().length;
  contenido(`${tarjetaGcal()}${tarjetaRiesgo()}${V4 && esAdmin() ? `<section class="grupo tarjeta-inter" id="tarjeta-interaccion">${htmlTarjetaInteraccion()}</section>` : ""}
    ${barraFiltros(modo, n, venc.length)}
    ${cuerpo}
    
    ${activas.length ? `<p class="ayuda tip-deslizar">Desliza una tarea → para archivarla · ← para pasarla a mañana o eliminarla</p>` : ""}`);
}
// Asignada a mí por otra persona en los últimos 7 días y que aún no he abierto
const esRecien = (t) => !!E.lecturas && !!E.yo && asignadaA(t, E.yo.id) && t.creado_por && t.creado_por !== E.yo.id && !t.parent_id
  && Date.now() - Date.parse(t.creado) < 7 * 864e5 && !E.lecturas.has(`${t.id}:${E.yo.id}`);
const puedeVerProyecto = (pid) => esAdmin() || E.miembros.some((m) => m.proyecto_id === pid && m.usuario_id === E.yo.id) || proyecto(pid)?.responsable_id === E.yo.id || E.tareas.some((t) => t.proyecto_id === pid);
// Pasa tareas a hoy (0) o mañana (1) — también sin conexión
async function posponer(ids, dias, fechaFija) {
  const f = fechaFija || sumarDias(hoy(), dias);
  ids = ids.filter((id) => puedePosponer(tarea(id) || {}));
  if (!ids.length) return;
  const antes = ids.map((id) => [id, tarea(id).fecha_limite]);
  ids.forEach((id) => (tarea(id).fecha_limite = f)); render();
  try {
    const r = await escribir({ tabla: "tareas", tipo: "update", ids, datos: { fecha_limite: f } });
    // v3.68: con «Deshacer» (devuelve cada tarea a su fecha anterior)
    const a = $("#aviso");
    a.innerHTML = `📅 ${ids.length === 1 ? "Tarea pasada" : ids.length + " tareas pasadas"} a ${fechaFija ? "el " + formatoFecha(f).toLowerCase() : dias ? "mañana" : "hoy"}${r.enCola ? " · sin señal" : ""} <button class="deshacer">Deshacer</button>`;
    a.className = "aviso visible con-accion";
    a.querySelector(".deshacer").onclick = () => { a.className = "aviso"; deshacerPosponer(antes); };
    clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.className = "aviso"), 6000);
  } catch (err) { antes.forEach(([id, d]) => (tarea(id).fecha_limite = d)); render(); aviso(errorTexto(err), true); }
}
async function deshacerPosponer(antes) {
  antes = antes.filter(([id]) => tarea(id));
  antes.forEach(([id, d]) => (tarea(id).fecha_limite = d)); render();
  const porFecha = new Map(); antes.forEach(([id, d]) => { const k = d || ""; porFecha.set(k, [...(porFecha.get(k) || []), id]); });
  try {
    for (const [d, ids] of porFecha) await escribir({ tabla: "tareas", tipo: "update", ids, datos: { fecha_limite: d || null } });
    aviso(`↩️ ${antes.length === 1 ? "La tarea volvió" : "Las tareas volvieron"} a su fecha anterior`);
  } catch (err) { aviso(errorTexto(err), true); }
}
// v3.68: elegir cuáles vencidas mover (todas o solo algunas)
function elegirVencidas(dias) {
  const h = hoy();
  const lista = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite < h && puedePosponer(t)));
  if (!lista.length) return;
  if (lista.length === 1) return posponer([lista[0].id], dias);
  const destino = dias ? "mañana" : "hoy";
  abrirModal(cabezaModal(`📅 Pasar a ${destino}`, `${lista.length} vencidas · elige cuáles`) + `<div class="modal-cuerpo">
    <label class="ev-todas"><input type="checkbox" id="ev-todas" checked /> <b>Todas</b></label>
    <div class="ev-lista">${lista.map((t) => `<label class="ev-item"><input type="checkbox" value="${t.id}" checked /><span class="ev-tit">${esc(t.titulo)}</span><small>${formatoFecha(t.fecha_limite)}${proyecto(t.proyecto_id) ? " · " + esc(proyecto(t.proyecto_id).nombre) : ""}</small></label>`).join("")}</div>
    <div class="acciones"><button type="button" class="btn" data-cerrar>Cancelar</button><button type="button" class="btn primario" id="ev-ok">Pasar ${lista.length} a ${destino}</button></div></div>`);
  const cajas = () => $$(".ev-lista input", $("#modal-cuerpo"));
  const pintar = () => { const n = cajas().filter((c) => c.checked).length, b = $("#ev-ok");
    b.textContent = n ? `Pasar ${n} a ${destino}` : "Elige al menos una"; b.disabled = !n;
    const t = $("#ev-todas"); t.checked = n === cajas().length; t.indeterminate = n > 0 && n < cajas().length; };
  $("#ev-todas").onchange = (e) => { cajas().forEach((c) => (c.checked = e.target.checked)); pintar(); };
  cajas().forEach((c) => (c.onchange = pintar));
  $("#ev-ok").onclick = () => { const ids = cajas().filter((c) => c.checked).map((c) => c.value); cerrarModal(); posponer(ids, dias); };
}
// Resumen del día listo para WhatsApp
function modalResumenDia() {
  const h = hoy();
  const hechas = E.tareas.filter((t) => hecha(t) && t.completada_en && isoLocal(new Date(t.completada_en)) === h && !t.parent_id);
  const porPersona = {};
  hechas.forEach((t) => { const ps = asignadosDe(t); (ps.length ? ps : [t.creado_por]).forEach((u) => (porPersona[u] ||= []).push(t)); });
  const etapas = E.secciones.filter((s) => s.completada_en && isoLocal(new Date(s.completada_en)) === h);
  const fechaTxt = new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  let txt = `*Resumen del ${fechaTxt}*\n`;
  if (!hechas.length && !etapas.length) txt += "\nHoy aún no se ha completado nada.";
  Object.entries(porPersona).forEach(([u, ts]) => {
    txt += `\n*${perfil(u)?.nombre || "Sin asignar"}* (${ts.length})\n` + ts.map((t) => `✅ ${t.titulo}${proyecto(t.proyecto_id) ? " — " + proyecto(t.proyecto_id).nombre : ""}`).join("\n") + "\n";
  });
  if (etapas.length) txt += `\n*Etapas completadas*\n` + etapas.map((s) => `📂 ${s.nombre} — ${proyecto(s.proyecto_id)?.nombre || ""}`).join("\n") + "\n";
  const pendHoy = E.tareas.filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite <= h && !t.parent_id).length;
  if (pendHoy) txt += `\nQuedan ${pendHoy} pendientes para hoy o vencidas.`;
  abrirModal(cabezaModal("📝 Lo que se hizo hoy", `${hechas.length} tareas · ${etapas.length} etapas`) + `<div class="modal-cuerpo">
    <textarea class="resumen-txt" id="resumen-txt" rows="12">${esc(txt)}</textarea>
    <p class="ayuda">Puedes editar el texto antes de enviarlo.</p>
    <div class="modal-pie"><div class="der"><button type="button" class="btn" id="res-copiar">Copiar</button>
      <button type="button" class="btn primario" id="res-compartir">Enviar por WhatsApp</button></div></div></div>`);
  $("#res-copiar").onclick = async () => { try { await navigator.clipboard.writeText($("#resumen-txt").value); aviso("Resumen copiado"); } catch { $("#resumen-txt").select(); } };
  $("#res-compartir").onclick = async () => {
    const v = $("#resumen-txt").value;
    if (navigator.share) { try { await navigator.share({ text: v }); return; } catch {} }
    window.open("https://wa.me/?text=" + encodeURIComponent(v), "_blank");
  };
}

function vistaProximo() {
  titulo("Próximos 7 días");
  const h = hoy(), lim = sumarDias(h, 6);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && t.fecha_limite && t.fecha_limite <= lim));
  let html = grupo("Vencidas", pend.filter((t) => t.fecha_limite < h), {}, "vencido");
  for (let i = 0; i < 7; i++) {
    const d = sumarDias(h, i);
    const etiqueta = i < 2 ? formatoFecha(d) + " · " + fecha(d).toLocaleDateString("es", { weekday: "long" }) : mayus(formatoFecha(d));
    html += grupo(etiqueta, pend.filter((t) => t.fecha_limite === d));
  }
  contenido(html || vacio("🗓️", "Nada programado para los próximos 7 días."));
}

function vistaTodas() {
  const nom = esAdmin() && E.persona !== "yo" ? (E.persona === "todos" ? "Todo el equipo" : esc(perfil(E.persona)?.nombre)) : "Todas mis tareas";
  titulo(nom);
  const pend = ordenar(tareasDelFiltro().filter((t) => !hecha(t) && yaInicio(t)));
  const opc = { sinProyecto: true, anidar: true };
  let html = grupo("📥 Bandeja (sin proyecto)", raiz(pend.filter((t) => !t.proyecto_id)), opc);
  for (const p of E.proyectos) html += grupo(`<span class="punto" style="background:${esc(p.color)};margin:0"></span> ${esc(p.nombre)}`, raiz(pend.filter((t) => t.proyecto_id === p.id)), opc);
  contenido(html || vacio("✨", "No hay tareas pendientes."));
}

function vistaProgramadas() {
  titulo('Programadas <span class="subt">empiezan más adelante</span>');
  const lista = tareasDelFiltro().filter((t) => !hecha(t) && !yaInicio(t)).sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio));
  const porFecha = {};
  lista.forEach((t) => (porFecha[t.fecha_inicio] ||= []).push(t));
  contenido(Object.entries(porFecha).map(([f, ts]) => grupo("Empiezan " + formatoFecha(f).toLowerCase(), ts)).join("") ||
    vacio("⏳", "No hay tareas programadas a futuro. Al crear una tarea, usa «Fecha de inicio» para que aparezca desde ese día."));
}

// ---------- Completados: tareas, etapas y proyectos en un solo lugar, con filtros ----------
function vistaCompletadas() {
  titulo("Completados");
  const fc = (E.fc ||= { tipo: "todo", persona: "todos", proyecto: "", etapa: "", periodo: "30", texto: "" });
  const h = hoy();
  const desde = { "7": sumarDias(h, -6), "30": sumarDias(h, -29), "90": sumarDias(h, -89), todo: "" }[fc.periodo] || "";
  const diaDe = (ts) => (ts ? isoLocal(new Date(ts)) : "");
  const okPeriodo = (ts) => !desde || (ts && diaDe(ts) >= desde);
  const okTexto = (txt) => !fc.texto || norm(txt).includes(norm(fc.texto));
  const items = [];
  if (fc.tipo === "archivadas")
    E.tareas.filter((t) => t.archivada && !t.parent_id && okTexto(t.titulo) && (!fc.proyecto || t.proyecto_id === fc.proyecto) && (!fc.etapa || t.seccion_id === fc.etapa)
      && (fc.persona === "todos" || asignadaA(t, fc.persona === "yo" ? E.yo.id : fc.persona)))
      .forEach((t) => items.push({ tipo: "archivada", fecha: t.archivada_en || t.completada_en || t.creado, t }));
  if (fc.tipo === "todo" || fc.tipo === "tareas")
    E.tareas.filter((t) => hecha(t) && !t.archivada && !t.parent_id && okPeriodo(t.completada_en) && okTexto(t.titulo)
      && (!fc.proyecto || t.proyecto_id === fc.proyecto) && (!fc.etapa || t.seccion_id === fc.etapa)
      && (fc.persona === "todos" || asignadaA(t, fc.persona === "yo" ? E.yo.id : fc.persona)))
      .forEach((t) => items.push({ tipo: "tarea", fecha: t.completada_en, t }));
  if ((fc.tipo === "todo" || fc.tipo === "etapas") && !fc.etapa)
    E.secciones.filter((x) => x.completada_en && okPeriodo(x.completada_en) && okTexto(x.nombre) && proyecto(x.proyecto_id)
      && (!fc.proyecto || x.proyecto_id === fc.proyecto) && (fc.persona === "todos" || x.completada_por === (fc.persona === "yo" ? E.yo.id : fc.persona)))
      .forEach((x) => items.push({ tipo: "etapa", fecha: x.completada_en, s: x }));
  if ((fc.tipo === "todo" || fc.tipo === "proyectos") && !fc.etapa)
    E.proyectos.filter((x) => x.estado === "terminado" && okPeriodo(x.terminado_en || x.creado) && okTexto(x.nombre) && (!fc.proyecto || x.id === fc.proyecto)
      && (fc.persona === "todos" || x.responsable_id === (fc.persona === "yo" ? E.yo.id : fc.persona)))
      .forEach((x) => items.push({ tipo: "proyecto", fecha: x.terminado_en, p: x }));
  items.sort((a, b) => (b.fecha || "").localeCompare(a.fecha || ""));
  const cuenta = { tarea: 0, etapa: 0, proyecto: 0, archivada: 0 }; items.forEach((x) => cuenta[x.tipo]++);
  const fila = (x) => {
    if (x.tipo === "tarea") return filaTarea(x.t);
    if (x.tipo === "archivada") return `<div class="fila-archivada">${filaTarea(x.t)}${puedeEditar(x.t) ? `<button class="btn chico" data-restaurar="${x.t.id}">📤 Restaurar</button>` : ""}</div>`;
    if (x.tipo === "etapa") { const a = avanceEtapa(x.s.id), pr = proyecto(x.s.proyecto_id);
      return `<button class="fila-comp" data-etapa="${x.s.id}"><span class="fc-ico">📂</span><span class="fc-txt"><strong>Etapa: ${esc(x.s.nombre)}</strong>
        <small><span class="punto" style="background:${esc(pr.color)};margin-left:0"></span>${esc(pr.nombre)} · ${a.hechas}/${a.total} actividades${perfil(x.s.completada_por) ? " · cerró " + esc(perfil(x.s.completada_por).nombre.split(" ")[0]) : ""}</small></span><span class="flecha">›</span></button>`; }
    const a = avanceProyecto(x.p.id);
    return `<a class="fila-comp" href="#p/${x.p.id}"><span class="fc-ico">🏁</span><span class="fc-txt"><strong>Proyecto: ${esc(x.p.nombre)}</strong>
      <small>${a.completadas}/${a.total} tareas · ${seccionesDe(x.p.id).length} etapas${x.p.cliente ? " · " + esc(x.p.cliente) : ""}</small></span><span class="flecha">›</span></a>`;
  };
  const porDia = {};
  items.forEach((x) => (porDia[diaDe(x.fecha) || "sin"] ||= []).push(x));
  const pill = (k, v, txt) => `<button class="pill ${fc[k] === v ? "activo" : ""}" data-fc="${k}" data-v="${v}">${txt}</button>`;
  const proys = E.proyectos.filter((x) => tareasVisibles(x.id));
  const etapas = fc.proyecto ? seccionesDe(fc.proyecto) : [];
  contenido(`
    <div class="filtros-comp">
      <div class="fc-fila">${pill("tipo", "todo", "Todo")}${pill("tipo", "tareas", `☑ Tareas`)}${pill("tipo", "etapas", "📂 Etapas")}${pill("tipo", "proyectos", "🏁 Proyectos")}${pill("tipo", "archivadas", "🗄 Archivadas")}</div>
      <div class="fc-fila">${pill("periodo", "7", "7 días")}${pill("periodo", "30", "30 días")}${pill("periodo", "90", "3 meses")}${pill("periodo", "todo", "Siempre")}</div>
      <div class="fc-selects">
        <select id="fc-persona" aria-label="Persona"><option value="todos">👥 Todo el equipo</option><option value="yo" ${fc.persona === "yo" ? "selected" : ""}>🙋 Solo yo</option>
          ${E.perfiles.filter((x) => x.id !== E.yo.id).map((x) => `<option value="${x.id}" ${fc.persona === x.id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select>
        <select id="fc-proyecto" aria-label="Proyecto"><option value="">🏗️ Todos los proyectos</option>${proys.map((x) => `<option value="${x.id}" ${fc.proyecto === x.id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select>
        ${etapas.length ? `<select id="fc-etapa" aria-label="Etapa"><option value="">📂 Todas las etapas</option>${etapas.map((x) => `<option value="${x.id}" ${fc.etapa === x.id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select>` : ""}
        <input id="fc-texto" type="search" placeholder="🔍 Buscar…" value="${esc(fc.texto)}" />
      </div>
      <p class="fc-resumen">${fc.tipo === "archivadas" ? `${cuenta.archivada} archivadas · ` : ""}${cuenta.tarea} ${cuenta.tarea === 1 ? "tarea" : "tareas"} · ${cuenta.etapa} ${cuenta.etapa === 1 ? "etapa" : "etapas"} · ${cuenta.proyecto} ${cuenta.proyecto === 1 ? "proyecto" : "proyectos"}
        ${fc.proyecto || fc.etapa || fc.persona !== "todos" || fc.texto || fc.tipo !== "todo" ? `<button class="btn texto" data-fc-limpiar>Quitar filtros</button>` : ""}</p>
    </div>
    ${items.length ? Object.entries(porDia).map(([d, xs]) => `<section class="grupo"><h3>${d === "sin" ? "Sin fecha" : formatoFecha(d)} <span class="cant">${xs.length}</span></h3>${xs.map(fila).join("")}</section>`).join("")
      : vacio("📭", "No hay nada completado con estos filtros.")}`);
  const cambiar = (k, v) => { E.fc = { ...E.fc, [k]: v, ...(k === "proyecto" ? { etapa: "" } : {}) }; render(); };
  $("#fc-persona").onchange = (e) => cambiar("persona", e.target.value);
  $("#fc-proyecto").onchange = (e) => cambiar("proyecto", e.target.value);
  $("#fc-etapa")?.addEventListener("change", (e) => cambiar("etapa", e.target.value));
  let tt; $("#fc-texto").oninput = (e) => { clearTimeout(tt); tt = setTimeout(() => { cambiar("texto", e.target.value); const i = $("#fc-texto"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
  $("[data-fc-limpiar]")?.addEventListener("click", () => { E.fc = { tipo: "todo", persona: "todos", proyecto: "", etapa: "", periodo: fc.periodo, texto: "" }; render(); });
}
const tareasVisibles = (pid) => E.tareas.some((t) => t.proyecto_id === pid) || E.secciones.some((x) => x.proyecto_id === pid) || proyecto(pid);

// ---------- Calendario: mes y semana (bloques de tiempo) ----------
// Tareas: por fecha límite (o fecha de inicio si no tiene límite)
const fechaCal = (t) => t.fecha_limite || t.fecha_inicio;
// Próximas repeticiones (aún no creadas) de las tareas que se repiten
function siguienteFecha(iso, rep, cadaN = 1) {
  const { repetir, cada } = normRep(rep, cadaN);
  if (repetir === "diaria") return sumarDias(iso, cada);
  if (repetir === "semanal") return sumarDias(iso, 7 * cada);
  if (repetir === "habil") {  // salta sábados y domingos
    let d = iso; for (let i = 0; i < cada;) { d = sumarDias(d, 1); const w = fecha(d).getDay(); if (w !== 0 && w !== 6) i++; }
    return d;
  }
  const d = fecha(iso), dia = d.getDate();
  d.setDate(1);
  if (repetir === "mensual") d.setMonth(d.getMonth() + cada); else d.setFullYear(d.getFullYear() + cada);
  d.setDate(Math.min(dia, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return isoLocal(d);
}
function repeticiones(lista, desde, hasta) {
  const out = [];
  for (const t of lista) {
    if (hecha(t) || !t.repetir || t.repetir === "no" || !t.fecha_limite) continue;
    let d = t.fecha_limite, nom = t.repetir_base || null, quedan = t.repetir_veces ? t.repetir_veces - 1 : 400;
    for (let k = 0; k < 400 && quedan > 0; k++, quedan--) {
      const s = siguienteRep(d, nom, t.repetir, t.repetir_cada, t.repetir_dias, t.repetir_feriados !== false);
      d = s.proxima; nom = s.nominal;
      if (!d || d > hasta || (t.repetir_hasta && d > t.repetir_hasta)) break;
      if (d >= desde) out.push({ ...t, fecha_limite: d, fecha_inicio: null, _rep: true });
    }
  }
  return out;
}
const chipCal = (t, color, conHora = true) => `<span class="chip ${hecha(t) ? "hecha" : ""} ${t._rep ? "proyectada" : claseEstado(t)}" data-id="${t.id}" style="--c:${color(t)}"
  title="${t._rep ? "Repetición programada" : ""}">${t._rep ? "🔁 " : ""}${conHora && t.hora ? horaCorta(t.hora) + " " : ""}${!t.fecha_limite ? "⏳ " : ""}${esc(t.titulo)}</span>`;
// Proyectos y fases como franjas de varios días, filtradas por persona
function rangosCal() {
  if (!E.calRangos) return [];
  const f = E.personaCal, uid = f === "yo" ? E.yo.id : f;
  const participa = (p) => f === "todos" || p.responsable_id === uid || E.miembros.some((m) => m.proyecto_id === p.id && m.usuario_id === uid) ||
    E.tareas.some((t) => t.proyecto_id === p.id && t.asignado_a === uid);
  const items = [];
  for (const p of E.proyectos.filter((p) => !p.archivado && participa(p))) {
    const fases = seccionesDe(p.id);
    const fechas = [p.fecha_inicio, p.fecha_fin, ...fases.flatMap((s) => [s.fecha_inicio, s.fecha_fin]),
      ...E.tareas.filter((t) => t.proyecto_id === p.id).flatMap((t) => [t.fecha_inicio, t.fecha_limite])].filter(Boolean).sort();
    const ini = p.fecha_inicio || fechas[0], fin = p.fecha_fin || fechas.at(-1);
    if (ini && fin) items.push({ tipo: "proyecto", pid: p.id, label: p.nombre, color: p.color, ini: ini < fin ? ini : fin, fin: ini < fin ? fin : ini, mal: ini > fin });
    for (const s of fases) {
      const a = s.fecha_inicio || s.fecha_fin, b = s.fecha_fin || s.fecha_inicio;
      if (a) items.push({ tipo: "fase", pid: p.id, label: s.nombre, proy: p.nombre, color: p.color, ini: a < b ? a : b, fin: a < b ? b : a, mal: a > b });
    }
  }
  return items.sort((x, y) => x.ini.localeCompare(y.ini) || (x.tipo === "proyecto" ? -1 : 1));
}
// Reparte las franjas de una semana en carriles para que no se encimen
function carrilesSemana(items, d0, d6) {
  const enSemana = items.filter((it) => it.ini <= d6 && it.fin >= d0), finCarril = [];
  return enSemana.map((it) => {
    const a = it.ini < d0 ? d0 : it.ini;
    let c = finCarril.findIndex((fin) => fin < a);
    if (c < 0) { c = finCarril.length; finCarril.push(""); }
    finCarril[c] = it.fin > d6 ? d6 : it.fin;
    return { ...it, c };
  });
}
function franjasDia(iso, semana, d0, d6, max = 3) {
  const n = Math.min(max, semana.reduce((m, it) => Math.max(m, it.c + 1), 0));
  if (!n) return "";
  let html = "";
  for (let c = 0; c < n; c++) {
    const it = semana.find((x) => x.c === c && x.ini <= iso && x.fin >= iso);
    if (!it) { html += `<i class="fr vacia"></i>`; continue; }
    const ini = iso === it.ini, fin = iso === it.fin, etq = ini || iso === d0;
    html += `<i class="fr ${it.tipo} ${ini ? "ini" : ""} ${fin ? "fin" : ""}" style="--c:${esc(it.color)}" data-g="proyecto:${it.pid}"
      title="${esc((it.tipo === "fase" ? it.proy + " › " : "") + it.label)} · ${fechaCorta(it.ini)} → ${fechaCorta(it.fin)}">${etq ? (it.tipo === "proyecto" ? "🏗️ " : "") + esc(it.label) : "&nbsp;"}</i>`;
  }
  const ocultas = semana.filter((x) => x.c >= n && x.ini <= iso && x.fin >= iso).length;
  return `<div class="franjas">${html}${ocultas ? `<small class="mas">+${ocultas} fases</small>` : ""}</div>`;
}
// v3.81 · Calendario nuevo: tira de la semana + lista (normal) y mes compacto («ver mes»)
function vistaCalendario() {
  titulo("Calendario");
  E.calModo === "mes" ? calMesCompacto() : calTiraSemana();
}
const ICO_GCAL_MINI = `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="3" fill="#fff" stroke="#1a73e8" stroke-width="1.8"/><rect x="3" y="4.5" width="18" height="4.5" rx="2" fill="#1a73e8"/><text x="12" y="18.3" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1a73e8" font-family="system-ui,sans-serif">31</text></svg>`;
// v3.92 · Reuniones y citas de Google (solo para ver). Se piden por rango y se guardan 5 minutos
E.agenda = { rango: "", hora: 0, porDia: {}, permiso: true, cargando: false };
async function asegurarAgenda(desde, hasta) {
  if (!E.gcal?.conectado) return;
  const rango = desde + "|" + hasta, a = E.agenda;
  if (a.cargando || (a.rango === rango && Date.now() - a.hora < 300000)) return;
  a.cargando = true;
  try {
    const { data: ses } = await sb.auth.getSession();
    const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=gcal_agenda&desde=${desde}&hasta=${hasta}`,
      { method: "POST", headers: { Authorization: `Bearer ${ses?.session?.access_token || ""}` } });
    const j = await r.json();
    const porDia = {}; (j.eventos || []).forEach((e) => (porDia[e.fecha] ||= []).push(e));
    Object.assign(a, { rango, hora: Date.now(), porDia, permiso: j.permiso !== false });
  } catch { a.hora = Date.now(); a.rango = rango; }
  a.cargando = false;
  if (E.vista === "calendario" && !modal.open) render();
}
const reunionesDe = (iso) => E.agenda.porDia[iso] || [];
function htmlReuniones(iso) {
  const l = reunionesDe(iso); if (!l.length) return "";
  return l.map((e) => `<a class="mini-reunion" href="${esc(e.link)}" target="_blank" rel="noopener" title="Abrir en Google Calendar">
    <span class="mr-hora">${e.hora ? `${e.hora}${e.fin ? "–" + e.fin : ""}` : "Todo el día"}</span><span class="mr-tit">${esc(e.titulo)}</span>${e.lugar ? `<small>📍 ${esc(e.lugar)}</small>` : ""}</a>`).join("");
}
const avisoAgenda = () => E.gcal?.conectado && !E.agenda.permiso
  ? `<div class="aviso-agenda">📅 Para ver aquí tus reuniones de Google, vuelve a conectar una vez. <button type="button" class="btn texto" data-gcal-si>Volver a conectar</button></div>` : "";
function datosCal(desde, hasta) {
  const base = tareasDelFiltro(), porDia = {};
  [...base.filter(fechaCal), ...repeticiones(base, desde, hasta)].forEach((t) => (porDia[fechaCal(t)] ||= []).push(t));
  return porDia;
}
// v3.93 · Cada día del calendario es un panel que se cierra/abre; adentro: Google Calendar (aparte), proyectos, tareas pendientes y hechas
const FLECHA_PL = `<svg class="pl-flecha" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>`;
function panelCal(clave, titulo, cant, cuerpo, { clase = "", abiertoPorDefecto = true, extra = "" } = {}) {
  // Los paneles abiertos por defecto se recuerdan cerrados; los cerrados por defecto se recuerdan abiertos («+»)
  const k = abiertoPorDefecto ? clave : clave + "+", marcado = E.plegados.has(k), abierto = abiertoPorDefecto ? !marcado : marcado;
  return `<div class="cal-panel ${clase} ${abierto ? "" : "plegado"}"><div class="cp-cab" data-plegar="${esc(k)}" role="button" tabindex="0" aria-expanded="${abierto}">${FLECHA_PL}<span class="cp-tit">${titulo}</span>${cant !== "" ? `<span class="cant">${cant}</span>` : ""}${extra}</div>
    ${abierto ? `<div class="cp-cuerpo">${cuerpo}</div>` : ""}</div>`;
}
function listaDiaCal(iso, porDia, rangos, siempre = false) {
  const h = hoy(), ts = porDia[iso] || [];
  const delDia = ordenar(ts.filter((t) => !t._rep)), repDia = ts.filter((t) => t._rep);
  const pend = delDia.filter((t) => !hecha(t)), hechas = delDia.filter(hecha);
  const rangosDia = rangos.filter((r) => r.ini <= iso && r.fin >= iso);
  const reus = reunionesDe(iso);
  if (!siempre && !delDia.length && !repDia.length && !reus.length) return "";
  const nombre = mayus(fecha(iso).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "short" }).replace(".", "")) + (iso === h ? " · hoy" : "");
  const kDia = "cal·" + iso, cerrado = E.plegados.has(kDia);
  const resumen = [pend.length && `${pend.length} ${pend.length === 1 ? "tarea" : "tareas"}`, reus.length && `${reus.length} ${reus.length === 1 ? "reunión" : "reuniones"}`].filter(Boolean).join(" · ");
  const google = E.gcal?.conectado ? panelCal("cal·google", `<span class="cp-ico-g">${ICO_GCAL_MINI}</span>Google Calendar`, reus.length,
      reus.length ? htmlReuniones(iso) : `<p class="suave cp-vacio">Sin reuniones este día.</p>`, { clase: "cp-google" }) : "";
  const tareas = panelCal("cal·tareas", "✅ Tareas", pend.length + repDia.length,
      `${pend.map((t) => filaTarea(t)).join("")}
       ${repDia.map((t) => `<a class="mini-proyecto" data-abrir-tarea="${t.id}"><span class="mp-nombre">🔁 ${esc(t.titulo)}</span><small>${esc(textoRepeticion(t))}</small></a>`).join("")}
       ${pend.length || repDia.length ? "" : `<p class="suave cp-vacio">Nada pendiente. ${iso >= h ? "Toca «＋ Agregar» para crear una tarea." : ""}</p>`}`, { clase: "cp-tareas" });
  const proys = rangosDia.length ? panelCal("cal·proyectos", "🏗️ Proyectos en curso", rangosDia.length,
      rangosDia.map((r) => `<a class="mini-proyecto" data-g="proyecto:${r.pid}"><span class="punto" style="background:${esc(r.color)};margin-left:0"></span>
        <span class="mp-nombre">${r.tipo === "proyecto" ? "🏗️ " : "📂 "}${esc(r.label)}</span><small>${r.tipo === "fase" ? esc(r.proy) + " · " : ""}${fechaCorta(r.ini)} → ${fechaCorta(r.fin)}</small></a>`).join(""), { abiertoPorDefecto: false }) : "";
  const hech = hechas.length ? panelCal("cal·hechas", "✓ Hechas", hechas.length, hechas.map((t) => filaTarea(t)).join(""), { abiertoPorDefecto: false, clase: "cp-hechas" }) : "";
  return `<section class="grupo cal-dia ${cerrado ? "plegado" : ""} ${iso === h ? "es-hoy" : ""}">
    <h3 class="cd-cab" data-plegar="${esc(kDia)}" role="button" tabindex="0" aria-expanded="${!cerrado}">${FLECHA_PL}<span class="cd-txt"><span class="cd-nombre">${nombre}</span>${resumen ? `<small class="cd-res">${resumen}</small>` : ""}</span>
      <button type="button" class="btn texto no-invitado cd-agregar" data-nueva-fecha="${iso}" aria-label="Agregar tarea este día">＋<span class="cd-agregar-txt"> Agregar</span></button></h3>
    ${cerrado ? "" : `<div class="cd-cuerpo ${google ? "con-google" : ""}"><div class="cd-principal">${tareas}${hech}${proys}</div>${google ? `<div class="cd-lado">${google}</div>` : ""}</div>`}
  </section>`;
}
function calTiraSemana() {
  const h = hoy();
  if (!E.calDia) E.calDia = h;
  E.calSemana = lunesDe(E.calDia);
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(E.calSemana, i));
  const porDia = datosCal(dias[0], sumarDias(E.calDia, 7)), rangos = rangosCal();
  asegurarAgenda(dias[0], sumarDias(dias[6], 7));
  const mes = (iso) => fecha(iso).toLocaleDateString("es", { month: "short" }).replace(".", "");
  const rango = mes(dias[0]) === mes(dias[6]) ? `${mayus(mes(dias[0]))} ${+dias[0].slice(8)} – ${+dias[6].slice(8)}` : `${+dias[0].slice(8)} ${mes(dias[0])} – ${+dias[6].slice(8)} ${mes(dias[6])}`;
  const tira = dias.map((iso) => {
    const ts = (porDia[iso] || []).filter((t) => !hecha(t)), n = ts.length, venc = n && iso < h;
    return `<button type="button" class="ct-dia ${iso === E.calDia ? "sel" : ""} ${iso === h ? "es-hoy" : ""}" data-dia="${iso}" aria-label="${fecha(iso).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}${n ? `, ${n} pendientes` : ""}">
      <small>${fecha(iso).toLocaleDateString("es", { weekday: "short" }).replace(".", "").slice(0, 2).toUpperCase()}</small><b>${+iso.slice(8)}</b><em class="${venc ? "venc" : ""} ${n ? "" : "vacio"}">${n || "·"}</em>${reunionesDe(iso).length ? `<i class="ct-reu" title="Reuniones"></i>` : ""}</button>`;
  }).join("");
  // Lista: el día elegido y, debajo, los 6 días siguientes que tienen algo
  const resto = [1, 2, 3, 4, 5, 6].map((i) => listaDiaCal(sumarDias(E.calDia, i), porDia, rangos)).join("");
  contenido(`<div class="cal2-cab">
      <div class="cal2-fila"><button type="button" class="cal2-titulo" data-cal-modo="mes" title="Ver el mes completo">${rango} <span>⌄ ver mes</span></button>
        <span class="cal2-nav"><button type="button" data-semana="-1" aria-label="Semana anterior">‹</button><button type="button" data-semana="1" aria-label="Semana siguiente">›</button></span>
        ${E.calDia !== h ? `<button type="button" class="cal2-hoy" data-semana="0">Hoy</button>` : ""}</div>
      <div class="ct-tira" data-tira>${tira}</div></div>
    ${avisoAgenda()}${listaDiaCal(E.calDia, porDia, rangos, true)}${resto}`);
}
function calMesCompacto() {
  const h = hoy();
  const [y, m] = E.calMes.split("-").map(Number);
  const primero = new Date(y, m - 1, 1);
  const inicio = new Date(primero); inicio.setDate(1 - ((primero.getDay() + 6) % 7));
  const fin = isoLocal(new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 41));
  const porDia = datosCal(isoLocal(inicio), fin), rangos = rangosCal();
  asegurarAgenda(isoLocal(inicio), fin);
  let celdas = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const iso = isoLocal(d);
    if (i >= 35 && d.getMonth() !== m - 1) break;
    const ts = porDia[iso] || [];
    const puntos = ts.slice(0, 3).map((t) => `<i class="${hecha(t) ? "hecha" : iso < h ? "venc" : ""}"></i>`).join("") + (reunionesDe(iso).length ? `<i class="reu"></i>` : "");
    celdas += `<button type="button" class="cm-dia ${d.getMonth() !== m - 1 ? "fuera" : ""} ${iso === h ? "es-hoy" : ""} ${iso === E.calDia ? "sel" : ""}" data-dia="${iso}"><b>${d.getDate()}</b><span class="cm-puntos">${puntos}${ts.length > 3 ? `<i class="mas"></i>` : ""}</span></button>`;
  }
  const nombre = primero.toLocaleDateString("es", { month: "long" });
  contenido(`<div class="cal2-cab">
      <div class="cal2-fila"><button type="button" class="cal2-titulo" data-cal-modo="semana" title="Volver a la semana">${mayus(nombre)} <small>${y}</small> <span>⌄ ver semana</span></button>
        <span class="cal2-nav"><button type="button" data-mes="-1" aria-label="Mes anterior">‹</button><button type="button" data-mes="1" aria-label="Mes siguiente">›</button></span>
        ${E.calMes !== h.slice(0, 7) || E.calDia !== h ? `<button type="button" class="cal2-hoy" data-mes="0">Hoy</button>` : ""}</div>
      <div class="cm-sem">${["L", "M", "M", "J", "V", "S", "D"].map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="cm-grid">${celdas}</div>
      <div class="cm-leyenda"><span><i class="venc"></i>Vencida</span><span><i></i>Pendiente</span><span><i class="hecha"></i>Hecha</span>${E.gcal?.conectado ? `<span><i class="reu"></i>Reunión</span>` : ""}</div></div>
    ${avisoAgenda()}${listaDiaCal(E.calDia, porDia, rangos, true)}`);
}
// Deslizar la tira cambia de semana
(() => {
  let x0 = null, y0 = 0;
  $("#contenido").addEventListener("touchstart", (e) => { x0 = e.target.closest("[data-tira]") ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  $("#contenido").addEventListener("touchend", (e) => {
    if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0, dy = Math.abs(e.changedTouches[0].clientY - y0); x0 = null;
    if (Math.abs(dx) < 50 || dy > Math.abs(dx)) return;
    suprimirClic = true; setTimeout(() => (suprimirClic = false), 350);
    E.calDia = sumarDias(E.calDia, dx < 0 ? 7 : -7); navigator.vibrate?.(6); render();
  }, { passive: true });
})();
function avisoRangos(rangos) {
  const malos = rangos.filter((r) => r.mal);
  return malos.length ? `<div class="nota" style="margin-top:.8rem">⚠️ <strong>Fechas sospechosas:</strong> ${malos.map((r) => `«${esc(r.label)}» termina (${fechaCorta(r.ini)}) antes de empezar (${fechaCorta(r.fin)})`).join("; ")}. Revísalas en ⚙️ Configurar → Fases.</div>` : "";
}
function calendarioMes(seg) {
  const [y, m] = E.calMes.split("-").map(Number);
  const primero = new Date(y, m - 1, 1);
  const nombreMes = mayus(primero.toLocaleDateString("es", { month: "long", year: "numeric" }));
  const inicio = new Date(primero); inicio.setDate(1 - ((primero.getDay() + 6) % 7));
  const h = hoy();
  const porDia = {};
  const base = tareasDelFiltro();
  const finGrid = isoLocal(new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + 41));
  [...base.filter(fechaCal), ...repeticiones(base, isoLocal(inicio), finGrid)].forEach((t) => (porDia[fechaCal(t)] ||= []).push(t));
  const rangos = rangosCal();
  let celdas = "", semana = [], d0 = "", d6 = "";
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const iso = isoLocal(d);
    if (i >= 35 && d.getMonth() !== m - 1) break;
    if (i % 7 === 0) { d0 = iso; d6 = sumarDias(iso, 6); semana = carrilesSemana(rangos, d0, d6); }
    const ts = ordenar(porDia[iso] || []);
    const pend = ts.filter((t) => !hecha(t)).length;
    const color = (t) => esc(proyecto(t.proyecto_id)?.color || "#9ca3af");
    celdas += `<div class="dia ${d.getMonth() !== m - 1 ? "fuera" : ""} ${iso === h ? "es-hoy" : ""} ${iso === E.calDia ? "sel" : ""} ${pend && iso < h ? "con-vencidas" : ""}" data-dia="${iso}">
      <span class="num">${d.getDate()}</span>
      ${franjasDia(iso, semana, d0, d6)}
      <div class="chips">${ts.slice(0, 3).map((t) => chipCal(t, color)).join("")}
      ${ts.length > 3 ? `<span class="mas">+${ts.length - 3}</span>` : ""}</div>
      ${ts.length ? `<span class="puntos">${ts.slice(0, 4).map((t) => `<i style="background:${color(t)}"></i>`).join("")}</span>` : ""}
    </div>`;
  }
  const delDia = ordenar((porDia[E.calDia] || []).filter((t) => !t._rep));
  const repDia = (porDia[E.calDia] || []).filter((t) => t._rep);
  const rangosDia = rangos.filter((r) => r.ini <= E.calDia && r.fin >= E.calDia);
  contenido(`
    <div class="cal-cabeza"><button class="btn chico" data-mes="-1">‹</button><strong class="cal-mes">${nombreMes}</strong><button class="btn chico" data-mes="1">›</button>
      <button class="btn texto" data-mes="0">Hoy</button>${seg}</div>
    <div class="calendario">${["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((d) => `<div class="dsem">${d}</div>`).join("")}${celdas}</div>
    ${avisoRangos(rangos)}
    <section class="grupo cal-lista"><h3>${mayus(formatoFecha(E.calDia))} · ${fecha(E.calDia).toLocaleDateString("es", { day: "numeric", month: "long" })}
      <span class="cant">${delDia.length}</span><button class="btn texto no-invitado" data-nueva-fecha="${E.calDia}" style="margin-left:auto">＋ Tarea este día</button></h3>
      ${rangosDia.map((r) => `<a class="mini-proyecto" data-g="proyecto:${r.pid}"><span class="punto" style="background:${esc(r.color)};margin-left:0"></span>
        <span class="mp-nombre">${r.tipo === "proyecto" ? "🏗️ " : "📂 "}${esc(r.label)}</span><small>${r.tipo === "fase" ? esc(r.proy) + " · " : ""}${fechaCorta(r.ini)} → ${fechaCorta(r.fin)}</small></a>`).join("")}
      ${delDia.map((t) => filaTarea(t)).join("")}
      ${repDia.map((t) => `<a class="mini-proyecto" data-abrir-tarea="${t.id}"><span class="mp-nombre">🔁 ${esc(t.titulo)}</span><small>${esc(textoRepeticion(t))} · la siguiente aparece al completar esta${asignadosDe(t).length ? " · 👤 " + esc(asignadosDe(t).map((id) => perfil(id)?.nombre.split(" ")[0]).filter(Boolean).join(", ")) : ""}</small></a>`).join("")}
      ${delDia.length || repDia.length || rangosDia.length ? "" : `<p class="suave">Sin tareas este día.</p>`}</section>`);
}
const HORA_INI = 6, HORA_FIN = 22, ALTO = 44;
function calendarioSemana(seg) {
  const lun = E.calSemana, h = hoy();
  const dias = Array.from({ length: 7 }, (_, i) => sumarDias(lun, i));
  const rango = `${fechaCorta(dias[0])} – ${fechaCorta(dias[6])}`;
  const base = tareasDelFiltro();
  const lista = [...base.filter((t) => fechaCal(t) >= dias[0] && fechaCal(t) <= dias[6]), ...repeticiones(base, dias[0], dias[6])];
  const semRangos = carrilesSemana(rangosCal(), dias[0], dias[6]);
  const color = (t) => esc(proyecto(t.proyecto_id)?.color || "#9ca3af");
  let cab = `<div class="sem-cab"></div>`, todo = `<div class="sem-todo" style="border-left:none;font-size:.65rem;color:var(--texto-2);justify-content:center">todo el día</div>`, cols = "";
  for (const d of dias) {
    const f = fecha(d);
    cab += `<div class="sem-cab ${d === h ? "es-hoy" : ""}">${f.toLocaleDateString("es", { weekday: "short" })}<strong>${f.getDate()}</strong></div>`;
    const sinHora = ordenar(lista.filter((t) => fechaCal(t) === d && (!t.hora || !t.fecha_limite)));
    todo += `<div class="sem-todo">${franjasDia(d, semRangos, dias[0], dias[6], 4)}${sinHora.map((t) => chipCal(t, color, false)).join("")}</div>`;
    // bloques con hora, en carriles para no encimarse
    const conHora = lista.filter((t) => t.fecha_limite === d && t.hora).map((t) => {
      const [hh, mm] = t.hora.split(":").map(Number);
      const ini = hh * 60 + mm, fin = ini + (t.duracion_min || 30);
      return { t, ini, fin };
    }).sort((a, b) => a.ini - b.ini);
    const carriles = [];
    conHora.forEach((b) => { let c = carriles.findIndex((fin) => fin <= b.ini); if (c < 0) { c = carriles.length; carriles.push(0); } carriles[c] = b.fin; b.c = c; });
    const n = Math.max(1, carriles.length);
    const bloques = conHora.map((b) => {
      const top = Math.max(0, ((b.ini - HORA_INI * 60) / 60) * ALTO), alto = Math.max(22, ((b.fin - b.ini) / 60) * ALTO);
      return `<div class="bloque ${hecha(b.t) ? "hecha" : ""} ${b.t._rep ? "proyectada" : ""}" data-id="${b.t.id}" style="--c:${color(b.t)};top:${top}px;height:${alto}px;left:calc(${(100 / n) * b.c}% + 2px);width:calc(${100 / n}% - 4px)">
        ${esc(b.t.titulo)}<small>${horaCorta(b.t.hora)}${b.t.duracion_min ? " · " + fmtDur(b.t.duracion_min) : ""}</small></div>`;
    }).join("");
    const ahora = new Date(), minAhora = ahora.getHours() * 60 + ahora.getMinutes();
    const linea = d === h && minAhora >= HORA_INI * 60 && minAhora <= HORA_FIN * 60 ? `<div class="linea-ahora" style="top:${((minAhora - HORA_INI * 60) / 60) * ALTO}px"></div>` : "";
    cols += `<div class="sem-col ${d === h ? "es-hoy" : ""}" data-sem-dia="${d}">${bloques}${linea}</div>`;
  }
  const horas = `<div class="sem-horas">${Array.from({ length: HORA_FIN - HORA_INI }, (_, i) => `<span>${pad(HORA_INI + i)}:00</span>`).join("")}</div>`;
  contenido(`
    <div class="cal-cabeza"><button class="btn chico" data-semana="-1">‹</button><strong class="cal-mes">${rango}</strong><button class="btn chico" data-semana="1">›</button>
      <button class="btn texto" data-semana="0">Hoy</button>${seg}</div>
    <div class="semana"><div class="sem-grid">${cab}${todo}${horas}${cols}</div></div>
    <p class="suave">Toca un espacio vacío para crear una tarea a esa hora. Las tareas con hora y duración aparecen como bloques de tiempo.</p>`);
}

// ---------- Proyectos: vista general ----------
function vistaProyectos() {
  titulo(`Proyectos ${esAdmin() ? `<button class="btn primario chico titulo-btn" id="nuevo-proy-2" aria-label="Nuevo proyecto">＋ Nuevo</button>` : ""}
    ${!esInvitado() ? `<button class="btn chico titulo-btn" id="btn-mtto" aria-label="Plan de mantenimiento" title="Plan de mantenimiento">🛠 <span class="solo-ancho">Mantenimiento</span></button>` : ""}`);
  $("#nuevo-proy-2")?.addEventListener("click", () => modalProyecto());
  $("#btn-mtto")?.addEventListener("click", () => modalMantenimiento());
  const gestiona = esAdmin() || E.proyectos.some((p) => esEncargado(p.id));
  if (gestiona && E.modoProy === "gestion") return vistaGestionProyectos();
  const lista = aplicarOrden(E.proyectos.filter((p) => !p.archivado && (E.verTerminados || p.estado !== "terminado")), E.ordenProy);
  const tarjetas = lista.map((p) => {
    const a = avanceProyecto(p.id), r = perfil(p.responsable_id), ms = miembrosDe(p.id);
    const atrasado = p.fecha_fin && p.fecha_fin < hoy() && p.estado !== "terminado";
    return `<a class="tarjeta-proy" href="#p/${p.id}" data-proy="${p.id}" style="--c:${esc(p.color)}">
      <div class="tp-cab"><strong>${esc(p.nombre)}</strong><span class="estado-proy ${p.estado}">${ESTADOS_PROY[p.estado]}</span>
        ${esEncargado(p.id) ? `<button class="btn-icono tp-config" data-editar-proy="${p.id}" title="Configurar proyecto" aria-label="Configurar proyecto">⚙️</button>` : ""}</div>
      ${p.cliente || p.ubicacion ? `<small>${esc([p.cliente, p.ubicacion].filter(Boolean).join(" · "))}</small>` : ""}
      <div class="tp-avance"><span>${a.pct}% completado</span><span>${a.completadas}/${a.total}</span></div>${barra(a.pct, p.color)}
      <div class="tp-pie">
        <span>${p.fecha_inicio || p.fecha_fin ? `📅 ${fechaCorta(p.fecha_inicio) || "…"} → <span class="${atrasado ? "rojo-t" : ""}">${fechaCorta(p.fecha_fin) || "…"}</span>` : ""}</span>
        <span class="avatares ${esEncargado(p.id) ? "tocable" : ""}" ${esEncargado(p.id) ? `data-equipo="${p.id}" title="Cambiar equipo"` : ""}>${r ? avatar(r, "resp") : ""}${ms.filter((x) => x.id !== r?.id).slice(0, 4).map((x) => avatar(x)).join("")}${esEncargado(p.id) ? `<span class="avatar mas-av">＋</span>` : ""}</span>
      </div>
      ${a.vencidas ? `<small class="rojo-t">⚠️ ${a.vencidas} tareas vencidas</small>` : ""}
    </a>`;
  }).join("");
  const items = lista.map((p) => {
    const fechas = E.tareas.filter((t) => t.proyecto_id === p.id).flatMap((t) => [t.fecha_inicio, t.fecha_limite]).filter(Boolean).sort();
    return { id: p.id, tipo: "proyecto", label: p.nombre, color: p.color, inicio: p.fecha_inicio || fechas[0], fin: p.fecha_fin || fechas.at(-1), pct: avanceProyecto(p.id).pct };
  });
  // Mantenimiento programado: solo lo creado con «🛠 Plan de mantenimiento» (v3.55: antes entraba cualquier tarea que se repite)
  const mtto = ordenar(E.tareas.filter((t) => visible(t) && !hecha(t) && t.repetir && t.repetir !== "no" && !t.parent_id && /^Plan de mantenimiento:/.test(t.descripcion || "")));
  const bloqueMtto = mtto.length ? `<details class="grupo mtto-det"><summary><strong>🛠 Mantenimiento programado</strong> <span class="cant">${mtto.length}</span></summary>
    ${mtto.map((t) => filaTarea(t)).join("")}</details>` : "";
  const plantillas = esAdmin() && E.plantillas.length ? `<section class="grupo"><h3>📑 Plantillas <span class="cant">${E.plantillas.length}</span></h3>
    ${E.plantillas.map((pl) => `<div class="fila-filtro"><a>${pl.datos?.tipo === "mantenimiento" ? "🛠 " : ""}${esc(pl.nombre)}</a><small class="suave">${pl.datos?.tipo === "mantenimiento" ? (pl.datos.actividades || []).length + " actividades" : `${(pl.datos.tareas || []).length} tareas · ${(pl.datos.fases || []).length} fases`}</small>
      <button class="btn-icono" data-borrar-plantilla="${pl.id}" title="Eliminar plantilla">🗑</button></div>`).join("")}
    <p class="suave">Usa una plantilla al crear un proyecto nuevo. Para crear una: ⚙️ Configurar → Más opciones → «Guardar como plantilla».</p></section>` : "";
  contenido(`
    <div class="filtros-proy">${gestiona ? `<div class="segmentado" style="margin:0"><button class="activo">Tarjetas</button><button data-modo-proy="gestion">⚙️ Gestión</button></div>` : ""}
      <label class="check-inline"><input type="checkbox" id="ver-term" ${E.verTerminados ? "checked" : ""}/> Mostrar terminados</label></div>
    <div class="grid-proy">${tarjetas || vacio("🏗️", esAdmin() ? "Crea tu primer proyecto con «＋ Proyecto»." : "Aún no participas en proyectos.")}</div>
    ${bloqueMtto}
    ${lista.length ? `<details class="grupo gantt-det"><summary><strong>📊 Cronograma general</strong></summary>${gantt(items)}</details>` : ""}
    ${plantillas}`);
  $("#ver-term").onchange = (e) => { E.verTerminados = e.target.checked; render(); };
}

// ---------- Gestión de proyectos (tabla para admin y encargados) ----------
function vistaGestionProyectos() {
  const filtro = E.filtroGestion || "activos";
  const todos = E.proyectos.filter((p) => esAdmin() || esEncargado(p.id));
  const lista = todos.filter((p) => filtro === "todos" ? true : filtro === "archivados" ? p.archivado : !p.archivado)
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
  const filas = lista.map((p) => {
    const a = avanceProyecto(p.id), enc = encargadosDe(p.id), ms = miembrosDe(p.id);
    const puedeEditarP = esEncargado(p.id);
    return `<tr class="${p.archivado ? "archivado" : ""}">
      <td data-l="Proyecto" class="gp-celda-nombre"><a href="#p/${p.id}" class="gp-nombre"><span class="punto" style="background:${esc(p.color)};margin-left:0"></span>${esc(p.nombre)}</a>
        ${p.cliente || p.ubicacion ? `<small class="suave">${esc([p.cliente, p.ubicacion].filter(Boolean).join(" · "))}</small>` : ""}${p.archivado ? `<small class="suave">🗄 archivado</small>` : ""}</td>
      <td data-l="Estado">${puedeEditarP ? `<select data-estado-proy="${p.id}">${Object.entries(ESTADOS_PROY).map(([k, v]) => `<option value="${k}" ${p.estado === k ? "selected" : ""}>${v}</option>`).join("")}</select>` : ESTADOS_PROY[p.estado]}</td>
      <td data-l="Encargados">${puedeEditarP ? `<button class="chip-btn" data-equipo="${p.id}" title="Cambiar equipo"><span class="avatares">${enc.map((x) => avatar(x)).join("")}</span>${enc.length ? "" : "Asignar"} ✎</button>` : `<span class="avatares">${enc.map((x) => avatar(x)).join("") || `<span class="suave">—</span>`}</span>`}</td>
      <td data-l="Equipo">${puedeEditarP ? `<button class="chip-btn" data-equipo="${p.id}">👥 ${ms.length}</button>` : ms.length}</td>
      <td data-l="Avance"><strong>${a.pct}%</strong> <small class="suave">${a.pendientes} pend.${a.vencidas ? ` · <span class="rojo-t">${a.vencidas} venc.</span>` : ""}</small></td>
      <td data-l="Fechas"><small>${fechaCorta(p.fecha_inicio) || "…"} → ${fechaCorta(p.fecha_fin) || "…"}</small></td>
      <td class="gp-acciones">
        ${puedeEditarP ? `<button class="btn chico" data-gp="editar" data-pid="${p.id}" title="Gestionar">⚙️</button>
          <button class="btn chico" data-gp="${p.archivado ? "restaurar" : "archivar"}" data-pid="${p.id}" title="${p.archivado ? "Restaurar" : "Archivar"}">${p.archivado ? "↩️" : "🗄"}</button>` : ""}
        ${esAdmin() ? `<button class="btn chico" data-gp="duplicar" data-pid="${p.id}" title="Duplicar">📄</button>
          <button class="btn chico peligro" data-gp="eliminar" data-pid="${p.id}" title="Eliminar">🗑</button>` : ""}
      </td></tr>`;
  }).join("");
  contenido(`
    <div class="filtros-proy"><div class="segmentado" style="margin:0"><button data-modo-proy="tarjetas">Tarjetas</button><button class="activo">⚙️ Gestión</button></div>
      <div class="segmentado" style="margin:0">${[["activos", "Activos"], ["archivados", "Archivados"], ["todos", "Todos"]].map(([k, v]) => `<button data-filtro-gp="${k}" class="${filtro === k ? "activo" : ""}">${v}</button>`).join("")}</div></div>
    <div class="tabla-gp"><table>
      <thead><tr><th>Proyecto</th><th>Estado</th><th>Encargados</th><th>Equipo</th><th>Avance</th><th>Fechas</th><th></th></tr></thead>
      <tbody>${filas || `<tr><td colspan="7" class="suave">No hay proyectos en esta lista.</td></tr>`}</tbody></table></div>
    <p class="ayuda">Toca el estado o el equipo para cambiarlos al momento. ⚙️ configura datos y fases · 🗄 archiva (oculta sin borrar) · 📄 duplica · 🗑 elimina.</p>`);
}
async function accionProyecto(accion, pid) {
  const p = proyecto(pid); if (!p) return;
  if (accion === "editar") return modalProyecto(p);
  if (accion === "archivar" || accion === "restaurar") {
    const { error } = await sb.from("proyectos").update({ archivado: accion === "archivar" }).eq("id", pid);
    if (error) return aviso(errorTexto(error), true);
    aviso(accion === "archivar" ? "🗄 Proyecto archivado" : "↩️ Proyecto restaurado"); return recargar();
  }
  if (accion === "duplicar") return duplicarProyecto(p);
  if (accion === "eliminar") {
    const n = E.tareas.filter((t) => t.proyecto_id === pid).length;
    const escrito = prompt(`Se eliminará «${p.nombre}» con sus ${n} tareas, fases y comentarios. No se puede deshacer.\n\nSi solo quieres ocultarlo, usa 🗄 Archivar.\n\nPara confirmar, escribe ELIMINAR:`);
    if (escrito?.trim().toUpperCase() !== "ELIMINAR") return aviso("No se eliminó el proyecto");
    const { error } = await sb.from("proyectos").delete().eq("id", pid);
    if (error) return aviso(errorTexto(error), true);
    aviso("🗑 Proyecto eliminado"); if (E.proyectoId === pid) location.hash = "proyectos"; return recargar();
  }
}
async function duplicarProyecto(p) {
  const nombre = prompt("Nombre del nuevo proyecto:", p.nombre + " (copia)");
  if (!nombre) return;
  try {
    const pl = { datos: crearPlantilla(p) };
    const base = p.fecha_inicio || hoy();
    const { data: np, error } = await sb.from("proyectos").insert({ nombre, descripcion: p.descripcion, color: p.color, cliente: p.cliente, ubicacion: p.ubicacion,
      responsable_id: p.responsable_id, estado: "activo", fecha_inicio: p.fecha_inicio, fecha_fin: p.fecha_fin, creado_por: E.yo.id }).select().single();
    if (error) throw error;
    const ms = E.miembros.filter((m) => m.proyecto_id === p.id);
    if (ms.length) { const q = await sb.from("proyecto_miembros").insert(ms.map((m) => ({ proyecto_id: np.id, usuario_id: m.usuario_id, encargado: !!m.encargado }))); if (q.error) throw q.error; }
    const idsFase = [];
    for (const [i, f] of (pl.datos.fases || []).entries()) {
      const q = await sb.from("secciones").insert({ proyecto_id: np.id, nombre: f.nombre, orden: i,
        fecha_inicio: f.ini != null ? sumarDias(base, f.ini) : null, fecha_fin: f.fin != null ? sumarDias(base, f.fin) : null }).select().single();
      if (q.error) throw q.error; idsFase.push(q.data.id);
    }
    await aplicarPlantilla(pl, np.id, base, idsFase);
    aviso("📄 Proyecto duplicado"); await cargarTodo(); location.hash = "p/" + np.id; render();
  } catch (err) { aviso(errorTexto(err), true); }
}

// ---------- Proyecto: panel, lista, tablero y Gantt ----------
// Proyecto en una sola pantalla: datos, equipo, etapas con sus actividades, cronograma y comentarios
function vistaProyecto() {
  const p = proyecto(E.proyectoId);
  if (!p) { location.hash = "proyectos"; return; }
  const ed = esEncargado(p.id);
  // La caja de comentarios del proyecto se conserva tal cual al redibujar (texto, adjunto y subida en curso)
  const hiloViejo = $(`#contenido .hilo-proyecto[data-pid="${p.id}"]`);
  const abiertasAntes = new Set($$("#contenido details.etapa-det[open]").map((d) => d.dataset.sid));
  const habiaDetalles = !!$("#contenido details.etapa-det");
  const ganttAbierto = $("#contenido details.gantt-det")?.open;
  titulo(`<span class="punto" style="background:${esc(p.color)};margin-left:0"></span><span class="titulo-txt">${esc(p.nombre)}</span>`);
  const a = avanceProyecto(p.id), ms = miembrosDe(p.id);
  const lista = ordenar(tareasDelFiltro().filter((t) => t.proyecto_id === p.id));
  const fases = seccionesDe(p.id);
  const chipInfo = (txt, tab) => ed ? `<button class="chip-btn" data-editar-proy="${p.id}" data-tab="${tab}">${txt}</button>` : `<span class="chip-info">${txt}</span>`;
  const info = [p.cliente && chipInfo(`🏢 ${esc(p.cliente)}`, "general"), p.ubicacion && chipInfo(`📍 ${esc(p.ubicacion)}`, "general"),
    chipInfo(p.fecha_inicio || p.fecha_fin ? `📅 ${fechaCorta(p.fecha_inicio) || "…"} → ${fechaCorta(p.fecha_fin) || "…"}` : "📅 Sin fechas", "general"),
    ed ? `<select class="chip-select estado-proy ${p.estado}" data-estado-proy="${p.id}" title="Cambiar estado">${Object.entries(ESTADOS_PROY).map(([k, v]) => `<option value="${k}" ${p.estado === k ? "selected" : ""}>${v}</option>`).join("")}</select>`
       : `<span class="estado-proy ${p.estado}">${ESTADOS_PROY[p.estado]}</span>`].filter(Boolean);
  const enc = new Set(encargadosDe(p.id).map((x) => x.id));
  const equipoHtml = `<div class="ep-lista compacta">${ms.map((x) => `<${ed ? `button data-equipo="${p.id}"` : "span"} class="persona-chip ${enc.has(x.id) ? "enc" : ""}">${avatar(x)}<span>${esc(x.nombre.split(" ")[0])}</span>${enc.has(x.id) ? `<em>Enc.</em>` : ""}</${ed ? "button" : "span"}>`).join("")}
    ${ed ? `<button class="persona-chip agregar" data-equipo="${p.id}">＋ Equipo</button>` : ""}</div>`;
  const sinFase = (t) => !t.seccion_id || !seccion(t.seccion_id);
  const verComp = (n, sid) => n ? `<button class="link-comp" data-ver-completados="${p.id}|${sid || ""}">✓ ${n} ${n === 1 ? "hecha" : "hechas"} ›</button>` : "";
  const agregar = (sid, ph) => esInvitado() ? "" : `<form class="agregar-inline" data-add-etapa="${sid}" data-proy="${p.id}"><input name="t" placeholder="${ph}" autocomplete="off" /><button class="btn chico" aria-label="Agregar">＋</button></form>`;
  const etapas = fases.map((s) => {
    const ts = lista.filter((t) => t.seccion_id === s.id), av = avanceEtapa(s.id), cerrada = etapaCerrada(s);
    const abiertas = raiz(ts.filter((t) => !hecha(t))), hechas = raiz(ts.filter(hecha));
    const abierta = habiaDetalles ? abiertasAntes.has(s.id) : !cerrada;
    const vence = !cerrada && s.fecha_fin && s.fecha_fin < hoy();
    return `<details class="etapa-det ${cerrada ? "cerrada" : ""}" data-sid="${s.id}" ${abierta ? "open" : ""}>
      <summary><span class="ec-titulo"><strong>${cerrada ? "✅" : "📂"} ${esc(s.nombre)}</strong>
        <small class="${vence ? "rojo-t" : ""}">${s.fecha_inicio || s.fecha_fin ? `${fechaCorta(s.fecha_inicio) || "…"} → ${fechaCorta(s.fecha_fin) || "…"}` : "Sin fechas"} · ${av.hechas}/${av.total}${cerrada ? " · Completada" : vence ? " · Atrasada" : ""}</small></span>
        <span class="ec-pct">${av.total ? av.pct + "%" : ""}</span></summary>
      ${av.total ? barra(av.pct, cerrada ? "var(--verde)" : p.color) : ""}
      ${cerrada ? "" : conSubtareas(abiertas, { sinProyecto: true })}
      ${cerrada ? "" : agregar(s.id, "＋ Nueva actividad…")}
      <div class="etapa-pie">
        ${ed ? `<button class="btn texto" data-cerrar-etapa="${s.id}">${cerrada ? "↺ Reabrir" : "✓ Cerrar etapa"}</button>` : ""}
        <button class="btn texto" data-etapa="${s.id}" data-tab="comentarios">💬 Comentarios</button>
        ${ed ? `<button class="btn texto" data-etapa="${s.id}" data-tab="datos">✎ Editar</button>` : ""}
        ${verComp(hechas.length, s.id)}</div>
    </details>`;
  }).join("");
  const sueltas = lista.filter(sinFase), sueltasAb = raiz(sueltas.filter((t) => !hecha(t)));
  const bloqueSueltas = (sueltas.length || !fases.length) ? `<section class="grupo"><h3>${fases.length ? "Sin etapa" : "Tareas"} <span class="cant">${sueltasAb.length}</span></h3>
      ${conSubtareas(sueltasAb, { sinProyecto: true })}${agregar("", "＋ Nueva tarea…")}${verComp(raiz(sueltas.filter(hecha)).length, "")}</section>` : "";
  // Cronograma (plegado)
  const items = [];
  for (const s of [...fases, null]) {
    const ts = raiz(lista.filter((t) => (s ? t.seccion_id === s.id : sinFase(t))));
    const fs = ts.flatMap((t) => [t.fecha_inicio, t.fecha_limite]).filter(Boolean).sort();
    if (s) items.push({ tipo: "fase", label: (etapaCerrada(s) ? "✅ " : "") + s.nombre, color: etapaCerrada(s) ? "#1d7a43" : p.color, inicio: s.fecha_inicio || fs[0], fin: s.fecha_fin || fs.at(-1) });
    else if (ts.length && fases.length) items.push({ tipo: "fase", label: "Sin etapa", color: "#9ca3af" });
    ts.forEach((t) => items.push({ id: t.id, tipo: "tarea", label: t.titulo, color: p.color, inicio: t.fecha_inicio || t.fecha_limite, fin: t.fecha_limite || t.fecha_inicio, hecha: hecha(t), persona: perfil(t.asignado_a)?.nombre }));
  }
  contenido(`
    <div class="cab-proy">
      <div class="info-proy">${info.join("")}</div>
      ${p.descripcion ? `<p class="suave">${esc(p.descripcion)}</p>` : ""}
      <div class="stats-proy">
        <div><strong>${a.pct}%</strong><span>Avance</span></div><div><strong>${a.pendientes}</strong><span>Pendientes</span></div>
        <div class="${a.vencidas ? "rojo-t" : ""}"><strong>${a.vencidas}</strong><span>Vencidas</span></div><div><strong>${fases.filter(etapaCerrada).length}/${fases.length}</strong><span>Etapas</span></div>
      </div>${barra(a.pct, p.color)}
      ${equipoHtml}
      <div class="acciones-proy"><button class="btn chico" data-reporte="${p.id}">📄 Reporte semanal</button>
        ${ed ? `<button class="btn chico" id="editar-proyecto">⚙️ Configurar</button>` : ""}</div>
    </div>
    ${fases.length ? `<h2 class="sub-seccion">Etapas</h2>${etapas}` : ""}
    ${ed && !fases.length ? `<p class="ayuda" style="text-align:center">¿Trabajas por etapas? <button class="btn texto" data-editar-proy="${p.id}" data-tab="fases">＋ Crear etapas</button></p>` : ""}
    ${bloqueSueltas}
    <details class="gantt-det grupo" ${ganttAbierto ? "open" : ""}><summary><strong>📊 Cronograma</strong></summary>${gantt(items)}</details>
    <section class="grupo hilo-proyecto" data-pid="${p.id}"><h3>💬 Comentarios del proyecto</h3>
      ${formComentarioHTML("Avance, acuerdo, problema o foto de la obra…")}
      ${listaComentariosHTML('style="margin-top:.8rem"')}</section>`);
  $("#editar-proyecto")?.addEventListener("click", () => modalProyecto(p));
  const hueco = $("#contenido .hilo-proyecto");
  if (hiloViejo) hueco.replaceWith(hiloViejo);
  else activarHilo({ proyecto_id: p.id, seccion_id: null, todos: true }, hueco);
}
// Cerrar o reabrir una etapa (desde el proyecto o desde su hoja)
async function alternarCierreEtapa(sid) {
  const s = seccion(sid); if (!s) return false;
  const p = proyecto(s.proyecto_id), cerrada = etapaCerrada(s), a = avanceEtapa(sid);
  if (!cerrada && a.pendientes && !confirm(`Quedan ${a.pendientes} actividades pendientes en «${s.nombre}».\n\n¿Cerrar la etapa de todos modos? Las pendientes seguirán abiertas.`)) return false;
  const cambios = cerrada ? { completada_en: null, completada_por: null } : { completada_en: new Date().toISOString(), completada_por: E.yo.id };
  const { error } = await sb.from("secciones").update(cambios).eq("id", sid);
  if (error) { aviso(errorTexto(error), true); return false; }
  Object.assign(s, cambios);
  aviso(cerrada ? "↺ Etapa reabierta" : "✅ Etapa completada");
  const todas = seccionesDe(p.id);
  if (!cerrada && todas.length && todas.every(etapaCerrada) && p.estado !== "terminado" &&
      confirm(`Todas las etapas de «${p.nombre}» están completadas.\n\n¿Marcar el proyecto como Terminado?`)) {
    const r = await sb.from("proyectos").update({ estado: "terminado" }).eq("id", p.id);
    if (r.error) aviso(errorTexto(r.error), true); else aviso("🏁 Proyecto terminado");
  }
  await recargar();
  return true;
}
function tarjetaTablero(t) {
  const h = hoy(), subs = subtareasDe(t.id);
  const puedeMarcar = puedeEditar(t);
  const fechaTxt = t.fecha_limite ? `<span class="${t.fecha_limite < h ? "rojo-t" : t.fecha_limite === h ? "hoy" : ""}">📅 ${formatoFecha(t.fecha_limite)}${t.hora ? " " + horaCorta(t.hora) : ""}</span>` : "";
  return `<div class="tarjeta-t ${claseEstado(t)} ${t.freedcamp_id ? "es-fc" : ""}" draggable="${esAdmin() || t.creado_por === E.yo.id || esEncargado(t.proyecto_id)}" data-id="${t.id}">
    <div class="tt-cab"><button class="check p${t.prioridad} ${t.estado === "en_progreso" ? "en-prog" : ""}" ${puedeMarcar ? `data-check="${t.id}"` : "disabled"}>✓</button><div class="tarea-titulo">${esc(t.titulo)}</div></div>
    <div class="tarea-meta">${t.freedcamp_id ? `<span class="m-fc" aria-label="Freedcamp">F</span>` : ""}${etiquetasDe(t.id).map(chipEtq).join("")}${t.estado === "en_progreso" && !hecha(t) ? `<span class="etiqueta-estado en-proceso">En proceso</span>` : ""}${marcasCom(t, { sinCom: true }).join("")}</div>
    <div class="tt-pie"><span class="tarea-meta" style="margin:0">${fechaTxt}${subs.length ? `<span>☑ ${subs.filter(hecha).length}/${subs.length}</span>` : ""}</span><span class="tt-der">${botonChat(t)}${avatares(t, 2)}</span></div>
  </div>`;
}

// ---------- Diagrama de Gantt ----------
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
  let meses = "", numeros = "";
  for (let i = 0; i < dias; i++) {
    const f = fecha(sumarDias(min, i));
    if (i === 0 || f.getDate() === 1) meses += `<span style="left:${i * dw}px">${mayus(f.toLocaleDateString("es", { month: "short", year: "2-digit" }))}</span>`;
    if (dw >= 14 || (dw >= 6 && f.getDay() === 1)) numeros += `<span style="left:${i * dw}px;width:${dw >= 14 ? dw : dw * 7}px" class="${f.getDay() === 0 || f.getDay() === 6 ? "finde" : ""}">${f.getDate()}</span>`;
  }
  const xHoy = h >= min && h <= max ? difDias(min, h) * dw + dw / 2 : null;
  const filas = items.map((i) => {
    let b = "";
    if (i.inicio && i.fin) {
      const a = i.inicio < i.fin ? i.inicio : i.fin, z = i.inicio < i.fin ? i.fin : i.inicio;
      const x = difDias(min, a) * dw, w = Math.max(dw, (difDias(a, z) + 1) * dw);
      const vencida = i.tipo === "tarea" && !i.hecha && i.fin < h;
      b = `<div class="g-barra g-${i.tipo} ${i.hecha ? "hecha" : ""} ${vencida ? "vencida" : ""}" style="left:${x}px;width:${w}px;--c:${esc(i.color)}"
        title="${esc(i.label)} · ${fechaCorta(a)} → ${fechaCorta(z)}${i.persona ? " · " + esc(i.persona) : ""}" ${i.id ? `data-g="${i.tipo}:${i.id}"` : ""}>
        ${i.pct !== undefined ? `<i style="width:${i.pct}%"></i>` : ""}<em>${i.tipo !== "tarea" ? esc(i.label) : ""}</em></div>`;
    }
    return `<div class="g-fila g-${i.tipo}"><div class="g-etq" ${i.id ? `data-g="${i.tipo}:${i.id}"` : ""} title="${esc(i.label)}">${i.tipo === "tarea" && i.hecha ? "✓ " : ""}${esc(i.label)}</div>
      <div class="g-pista" style="width:${ancho}px">${b}</div></div>`;
  }).join("");
  return `<div class="gantt"><div class="g-interior">
    <div class="g-fila g-cab"><div class="g-etq"></div><div class="g-pista" style="width:${ancho}px"><div class="g-meses">${meses}</div><div class="g-dias">${numeros}</div></div></div>
    ${filas}${xHoy !== null ? `<div class="g-hoy" style="left:calc(var(--g-etq) + ${xHoy}px)"></div>` : ""}</div></div>`;
}

// ---------- Filtros y etiquetas ----------
function aplicarFiltro(cfg = {}) {
  const h = hoy(), lim = sumarDias(h, 6), txt = norm(cfg.texto || "");
  let base = cfg.persona === "todos" && esAdmin() ? E.tareas : cfg.persona && !["yo", "todos"].includes(cfg.persona) ? E.tareas.filter((t) => t.asignado_a === cfg.persona) : cfg.persona === "todos" ? E.tareas : mias();
  base = base.filter(visible);
  return ordenar(base.filter((t) => {
    if (cfg.estado !== "todas" && (cfg.estado === "completadas" ? !hecha(t) : hecha(t))) return false;
    if (cfg.proyectos?.length && !cfg.proyectos.includes(t.proyecto_id || "bandeja")) return false;
    if (cfg.prioridades?.length && !cfg.prioridades.includes(t.prioridad)) return false;
    if (cfg.etiquetas?.length && !etiquetasDe(t.id).some((x) => cfg.etiquetas.includes(x.id))) return false;
    if (txt && !norm(t.titulo + " " + (t.descripcion || "")).includes(txt)) return false;
    switch (cfg.fecha) {
      case "vencidas": return !!t.fecha_limite && t.fecha_limite < h;
      case "hoy": return t.fecha_limite === h;
      case "7dias": return !!t.fecha_limite && t.fecha_limite >= h && t.fecha_limite <= lim;
      case "sin_fecha": return !t.fecha_limite;
      case "con_fecha": return !!t.fecha_limite;
      default: return true;
    }
  }));
}
function vistaFiltros() {
  titulo("Filtros y etiquetas");
  const conteo = (id) => E.tareaEtiquetas.filter((x) => x.etiqueta_id === id && tarea(x.tarea_id) && !hecha(tarea(x.tarea_id))).length;
  contenido(`
    <section class="grupo"><h3>🔎 Mis filtros guardados <span class="cant">${E.filtros.length}</span><button class="btn texto" data-accion="nuevo-filtro" style="margin-left:auto">＋ Nuevo filtro</button></h3>
      ${E.filtros.map((f) => `<div class="fila-filtro"><span class="punto" style="background:${esc(f.color)}"></span><a href="#f/${f.id}">${esc(f.nombre)}</a>
        <small class="suave">${aplicarFiltro(f.config).length} tareas</small>
        <button class="btn-icono" data-editar-filtro="${f.id}" title="Editar">✏️</button></div>`).join("") ||
        `<p class="suave">Crea filtros como «Urgentes de esta semana» o «Todo lo de @seguridad». Solo tú los ves.</p>`}</section>
    <section class="grupo"><h3>🏷️ Etiquetas del equipo <span class="cant">${E.etiquetas.length}</span>${esInvitado() ? "" : `<button class="btn texto" data-accion="nueva-etiqueta" style="margin-left:auto">＋ Nueva etiqueta</button>`}</h3>
      <div class="lista-etq" style="padding:.6rem 0">${E.etiquetas.map((x) => `<span class="etq-grande" style="--c:${esc(x.color)}" data-ver-etq="${x.id}">@${esc(x.nombre)} <small>${conteo(x.id)}</small>
        ${esAdmin() || x.creado_por === E.yo.id ? `<button class="btn-icono" data-editar-etq="${x.id}" title="Editar" style="font-size:.85rem;padding:0 .2rem">✏️</button>` : ""}</span>`).join("") ||
        `<p class="suave">Aún no hay etiquetas. También se crean al escribir <strong>@nombre</strong> en «Agregar rápido».</p>`}</div></section>`);
}
function vistaFiltro() {
  let cfg, nombre;
  if (E.filtroId?.startsWith("e-")) {
    const x = etiqueta(E.filtroId.slice(2));
    if (!x) { location.hash = "filtros"; return; }
    cfg = { etiquetas: [x.id], persona: esAdmin() ? "todos" : "yo", estado: "pendientes" }; nombre = `<span class="etq" style="--c:${esc(x.color)};font-size:1rem">@${esc(x.nombre)}</span>`;
  } else {
    const f = E.filtros.find((x) => x.id === E.filtroId);
    if (!f) { location.hash = "filtros"; return; }
    cfg = f.config; nombre = `<span class="punto" style="background:${esc(f.color)};margin-left:0"></span>${esc(f.nombre)} <button class="btn-icono" data-editar-filtro="${f.id}">✏️</button>`;
  }
  titulo(nombre);
  const lista = aplicarFiltro(cfg);
  contenido(lista.length ? `<section class="grupo">${lista.map((t) => filaTarea(t)).join("")}</section>` : vacio("🔎", "Ninguna tarea cumple este filtro."));
}

// ---------- Búsqueda ----------
function vistaBuscar() {
  const texto = E.busqueda.trim();
  titulo(`Buscar`);
  if (!texto) return contenido(vacio("🔎", "Escribe arriba para buscar en tareas, proyectos, etapas y personas."));
  const palabras = norm(texto).split(/\s+/).filter(Boolean);
  const coincide = (...campos) => { const t = norm(campos.filter(Boolean).join(" ")); return palabras.every((w) => t.includes(w)); };
  const h = hoy();
  const tareas = E.tareas.filter((t) => coincide(t.titulo, t.descripcion, etiquetasDe(t.id).map((x) => x.nombre).join(" "),
    proyecto(t.proyecto_id)?.nombre, seccion(t.seccion_id)?.nombre, asignadosDe(t).map((id) => perfil(id)?.nombre).join(" ")));
  const proys = E.proyectos.filter((p) => coincide(p.nombre, p.cliente, p.ubicacion, p.descripcion));
  const etapas = E.secciones.filter((x) => proyecto(x.proyecto_id) && coincide(x.nombre, x.descripcion));
  const personas = E.perfiles.filter((p) => coincide(p.nombre, p.email));
  const pend = ordenar(tareas.filter((t) => !hecha(t) && !t.archivada));
  const venc = pend.filter((t) => t.fecha_limite && t.fecha_limite < h), hoyL = pend.filter((t) => t.fecha_limite === h),
    futuras = pend.filter((t) => t.fecha_limite && t.fecha_limite > h), sinF = pend.filter((t) => !t.fecha_limite);
  const archivadas = tareas.filter((t) => t.archivada);
  const comp = tareas.filter((t) => hecha(t) && !t.archivada).sort((a, b) => (b.completada_en || "").localeCompare(a.completada_en || "")).slice(0, 60);
  const r = parsear(texto);
  const crear = esInvitado() ? "" : `<button class="crear-desde-busqueda" id="crear-busqueda"><span class="cb-mas">＋</span>
    <span class="cb-txt"><strong>Crear tarea: «${esc(r.titulo || texto)}»</strong><small>${[r.fecha && "📅 " + formatoFecha(r.fecha) + (r.hora ? " " + r.hora : ""), r.prioridad && PRIORIDADES[r.prioridad], r.proyecto && "📁 " + r.proyecto, r.personas.length && "👤 " + r.personas.join(", ")].filter(Boolean).join(" · ") || "Tip: escribe «mañana 9am», «p1», «#Proyecto» o «+Nombre»"}</small></span></button>`;
  const filaProy = (p) => `<a class="fila-comp" href="#p/${p.id}"><span class="punto grande" style="background:${esc(p.color)}"></span><span class="fc-txt"><strong>${esc(p.nombre)}</strong>
    <small>${ESTADOS_PROY[p.estado]}${p.archivado ? " · archivado" : ""}${p.cliente ? " · " + esc(p.cliente) : ""} · ${avanceProyecto(p.id).pct}%</small></span><span class="flecha">›</span></a>`;
  const filaEtapa = (x) => `<button class="fila-comp" data-etapa="${x.id}"><span class="fc-ico">${etapaCerrada(x) ? "✅" : "📂"}</span><span class="fc-txt"><strong>${esc(x.nombre)}</strong>
    <small>${esc(proyecto(x.proyecto_id).nombre)} · ${avanceEtapa(x.id).hechas}/${avanceEtapa(x.id).total} actividades${etapaCerrada(x) ? " · completada" : ""}</small></span><span class="flecha">›</span></button>`;
  const filaPersona = (p) => `<button class="fila-comp" data-ver="${p.id}">${avatar(p)}<span class="fc-txt"><strong>${esc(p.nombre)}</strong><small>${ROLES[p.rol]} · ver sus tareas</small></span><span class="flecha">›</span></button>`;
  const sec = (tit, lista, fila) => lista.length ? `<section class="grupo"><h3>${tit} <span class="cant">${lista.length}</span></h3>${lista.map(fila).join("")}</section>` : "";
  const total = tareas.length + proys.length + etapas.length + personas.length;
  contenido(`${crear}
    <p class="fc-resumen" style="margin:.2rem 0 .8rem">${total} ${total === 1 ? "resultado" : "resultados"} para «${esc(texto)}»</p>
    ${sec("🏗️ Proyectos", proys, filaProy)}${sec("📂 Etapas", etapas, filaEtapa)}
    ${grupo("Vencidas", venc, {}, "vencido")}${grupo("Hoy", hoyL)}${grupo("Próximas", futuras)}${grupo("Sin fecha", sinF)}
    ${sec("👥 Personas", personas, filaPersona)}
    ${grupo("✅ Completadas", comp)}${grupo("🗄 Archivadas", archivadas)}
    <div id="res-comentarios"></div>
    ${total ? "" : vacio("🔎", "No encontré nada con ese texto en tareas, proyectos, etapas ni personas.")}`);
  $("#crear-busqueda")?.addEventListener("click", crearRapida);
  // Comentarios: se buscan en el servidor
  clearTimeout(vistaBuscar.t);
  vistaBuscar.t = setTimeout(async () => {
    const limpio = texto.replace(/[%_,()*\\]/g, " ").trim();
    const { data } = await sb.from("comentarios").select("id,texto,texto_archivo,archivo_nombre,tarea_id,proyecto_id,seccion_id,autor_id,autor_externo,creado").or(`texto.ilike.*${limpio}*,texto_archivo.ilike.*${limpio}*`).order("creado", { ascending: false }).limit(20);
    const cont = $("#res-comentarios"); if (!cont || E.vista !== "buscar" || E.busqueda.trim() !== texto || !data?.length) return;
    cont.innerHTML = `<section class="grupo"><h3>💬 Comentarios <span class="cant">${data.length}</span></h3>${data.map((c) => {
      const dest = c.tarea_id ? `data-chat-abrir="${c.tarea_id}"` : c.seccion_id ? `data-etapa="${c.seccion_id}" data-tab="comentarios"` : `href="#p/${c.proyecto_id}"`;
      const donde = c.tarea_id ? tarea(c.tarea_id)?.titulo : c.seccion_id ? "Etapa " + (seccion(c.seccion_id)?.nombre || "") : proyecto(c.proyecto_id)?.nombre;
      const enArchivo = !norm(c.texto).includes(norm(limpio)) && c.texto_archivo;
      const trozo = enArchivo ? (() => { const i = Math.max(0, norm(c.texto_archivo).indexOf(norm(limpio)) - 40); return "📄 En el archivo" + (c.archivo_nombre ? ` «${c.archivo_nombre}»` : "") + ": …" + c.texto_archivo.slice(i, i + 110).replace(/\s+/g, " ") + "…"; })() : c.texto;
      return `<a class="fila-comp" ${dest}>${avatar(autorDe(c))}<span class="fc-txt"><strong>${esc(String(trozo || "").slice(0, 160))}</strong><small>${esc(nombreAutor(c))} · ${esc(donde || "")} · ${fechaHora(c.creado)}</small></span></a>`;
    }).join("")}</section>`;
  }, 350);
}

// ---------- v3.34 · Descargar mi historial (PDF): tareas, mensajes y nombres de archivos ----------
function modalHistorial() {
  abrirModal(cabezaModal("📄 Descargar mi historial", "Tus tareas, mensajes y archivos") + `<div class="modal-cuerpo">
    <p>Se arma un documento con <b>todas tus tareas</b> (pendientes y completadas), sus mensajes y los nombres de los archivos que se subieron.</p>
    <p class="ayuda">Se abre la ventana de imprimir: elige <b>«Guardar como PDF»</b>. Guárdalo antes de que se borre lo antiguo: cuando el espacio pasa del 70 % se avisa a todos y, 7 días después, se borran las tareas completadas hace más de 6 meses.</p>
    <button type="button" class="btn primario" id="hist-ir">📄 Generar PDF</button></div>`);
  $("#hist-ir").onclick = () => descargarHistorial($("#hist-ir"));
}
async function descargarHistorial(btn) {
  const w = window.open("", "_blank");   // se abre ya (con el toque) para que el navegador no la bloquee
  if (w) w.document.write("<p style='font:15px system-ui;padding:2rem'>Preparando tu historial…</p>");
  btn.disabled = true; btn.textContent = "Preparando…";
  try {
    const mias = E.tareas.filter((t) => asignadaA(t, E.yo.id) || t.creado_por === E.yo.id)
      .sort((a, b) => String(b.completada_en || b.fecha_limite || b.creado || "").localeCompare(String(a.completada_en || a.fecha_limite || a.creado || "")));
    const coms = [];
    for (let i = 0; i < mias.length; i += 150) {
      const { data, error } = await sb.from("comentarios").select("tarea_id,texto,autor_id,autor_externo,creado,archivo_nombre,foto_path")
        .in("tarea_id", mias.slice(i, i + 150).map((t) => t.id)).order("creado");
      if (error) throw error;
      coms.push(...(data || []));
    }
    const porT = {}; coms.forEach((c) => (porT[c.tarea_id] ||= []).push(c));
    const fmt = (x) => x ? new Date(x).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }) : "";
    const archivos = coms.filter((c) => c.foto_path).length;
    const filas = mias.map((t) => {
      const datos = [proyecto(t.proyecto_id)?.nombre && "Proyecto: " + proyecto(t.proyecto_id).nombre, "Estado: " + (ESTADOS[t.estado] || t.estado),
        t.fecha_limite && "Fecha: " + formatoFecha(t.fecha_limite), t.completada_en && "Completada: " + fmt(t.completada_en),
        "Responsables: " + (asignadosDe(t).map((u) => perfil(u)?.nombre).filter(Boolean).join(", ") || "—")].filter(Boolean);
      return `<article><h2>${hecha(t) ? "✅" : "⬜"} ${esc(t.titulo)}</h2><p class="m">${datos.map(esc).join(" · ")}</p>
        ${t.descripcion ? `<p>${esc(t.descripcion)}</p>` : ""}
        ${(porT[t.id] || []).map((c) => `<p class="c"><b>${esc(perfil(c.autor_id)?.nombre || c.autor_externo || "Alguien")}</b> <small>${fmt(c.creado)}</small><br>${esc(c.texto || "")}${c.foto_path ? `<br>📎 ${esc(c.archivo_nombre || String(c.foto_path).split("/").pop())}` : ""}</p>`).join("")}</article>`;
    }).join("");
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Historial de ${esc(E.yo.nombre)}</title>
      <style>body{font:13px/1.45 system-ui,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}article{border-top:1px solid #ccc;padding:8px 0;break-inside:avoid}h2{font-size:15px;margin:4px 0}.m{color:#555;margin:2px 0}.c{margin:6px 0 6px 14px;padding-left:8px;border-left:3px solid #ddd}small{color:#777}</style></head><body>
      <h1>Historial de ${esc(E.yo.nombre)}</h1><p>${esc(E.equipo?.nombre || "")} · generado el ${fmt(new Date())} · ${mias.length} tareas · ${coms.length} mensajes · ${archivos} archivos (van por nombre; están en la app)</p>
      ${filas || "<p>No hay tareas.</p>"}<script>setTimeout(function(){print()},500)<\/script></body></html>`;
    if (w && !w.closed) { w.document.open(); w.document.write(html); w.document.close(); }
    else {
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "text/html" })); a.download = "historial-tareas.html"; a.click();
      aviso("📄 Se descargó tu historial: ábrelo y elige Imprimir → Guardar como PDF");
    }
    cerrarModal();
  } catch (err) { try { w?.close(); } catch {} btn.disabled = false; btn.textContent = "📄 Generar PDF"; aviso(errorTexto(err), true); }
}

// ---------- v3.41 · Imprimir tareas (solo administración): lista general o detalle, con fecha y hora ----------
function modalImprimir() {
  if (!esAdmin()) return aviso("La impresión es solo para la administración", true);
  const st = E.imp || (E.imp = { formato: "lista", persona: "todos", proyecto: "", estado: "pendientes", desde: "", hasta: "", chat: true, historial: true, constancia: true, quitadas: new Set() });
  const opts = (lista, val) => lista.map(([k, v]) => `<option value="${esc(k)}" ${val === k ? "selected" : ""}>${esc(v)}</option>`).join("");
  abrirModal(cabezaModal("🖨️ Imprimir tareas", "Solo administración · con fecha y hora") + `<div class="modal-cuerpo imp-cuerpo">
    <div class="segmentado imp-formato">${[["lista", "📋 Lista general"], ["detalle", "📄 Detalle de cada tarea"]].map(([k, v]) => `<button type="button" data-imp-formato="${k}" class="${st.formato === k ? "activo" : ""}">${v}</button>`).join("")}</div>
    <div class="imp-filtros">
      <label>Persona<select id="imp-persona">${opts([["todos", "Todo el equipo"], ...E.perfiles.map((p) => [p.id, p.nombre])], st.persona)}</select></label>
      <label>Proyecto<select id="imp-proyecto">${opts([["", "Todos"], ["-", "Sin proyecto"], ...E.proyectos.map((p) => [p.id, p.nombre])], st.proyecto)}</select></label>
      <label>Estado<select id="imp-estado">${opts([["pendientes", "Pendientes"], ["completadas", "Completadas"], ["todas", "Todas"]], st.estado)}</select></label>
      <label>Vence desde<input type="date" id="imp-desde" value="${st.desde}" /></label>
      <label>Vence hasta<input type="date" id="imp-hasta" value="${st.hasta}" /></label>
    </div>
    <div class="imp-incluir" id="imp-incluir">
      <label class="check-inline"><input type="checkbox" id="imp-constancia" ${st.constancia ? "checked" : ""}/> Constancia de recepción (recibida, abierta, última vista)</label>
      <label class="check-inline"><input type="checkbox" id="imp-historial" ${st.historial ? "checked" : ""}/> Historial de cambios</label>
      <label class="check-inline"><input type="checkbox" id="imp-chat" ${st.chat ? "checked" : ""}/> Mensajes del chat</label>
    </div>
    <div class="imp-lista-cab"><strong id="imp-cuenta"></strong><span><button type="button" class="btn texto chico" data-imp-todas="1">Marcar todas</button><button type="button" class="btn texto chico" data-imp-todas="0">Ninguna</button></span></div>
    <div class="imp-lista" id="imp-lista"></div>
    <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button type="button" class="btn primario" id="imp-ir">🖨️ Imprimir</button></div></div>
  </div>`);
  const elegidas = () => {
    const h = hoy();
    return E.tareas.filter((t) => !t.archivada
      && (st.estado === "todas" || (st.estado === "completadas" ? hecha(t) : !hecha(t)))
      && (st.persona === "todos" || asignadaA(t, st.persona))
      && (!st.proyecto || (st.proyecto === "-" ? !t.proyecto_id : t.proyecto_id === st.proyecto))
      && (!st.desde || (t.fecha_limite && t.fecha_limite >= st.desde))
      && (!st.hasta || (t.fecha_limite && t.fecha_limite <= st.hasta)))
      .sort((a, b) => (a.fecha_limite || "9999").localeCompare(b.fecha_limite || "9999") || a.titulo.localeCompare(b.titulo, "es"));
  };
  const pintar = () => {
    const ts = elegidas(), marcadas = ts.filter((t) => !st.quitadas.has(t.id));
    $("#imp-incluir").classList.toggle("oculto", st.formato !== "detalle");
    $("#imp-cuenta").textContent = `${marcadas.length} de ${ts.length} ${ts.length === 1 ? "tarea" : "tareas"}`;
    $("#imp-ir").textContent = `🖨️ Imprimir (${marcadas.length})`; $("#imp-ir").disabled = !marcadas.length;
    $("#imp-lista").innerHTML = ts.map((t) => `<label class="imp-fila"><input type="checkbox" data-imp-t="${t.id}" ${st.quitadas.has(t.id) ? "" : "checked"} />
      <span><strong>${esc(t.titulo)}</strong><small>${[t.fecha_limite ? formatoFecha(t.fecha_limite) : "Sin fecha", asignadosDe(t).map((u) => perfil(u)?.nombre.split(" ")[0]).filter(Boolean).join(", "), proyecto(t.proyecto_id)?.nombre].filter(Boolean).map(esc).join(" · ")}</small></span></label>`).join("")
      || `<p class="suave">No hay tareas con esos filtros.</p>`;
  };
  const c = $("#modal-cuerpo");
  c.querySelector(".imp-cuerpo").addEventListener("change", (e) => {
    const x = e.target;
    if (x.dataset.impT) { x.checked ? st.quitadas.delete(x.dataset.impT) : st.quitadas.add(x.dataset.impT); return pintar(); }
    const mapa = { "imp-persona": "persona", "imp-proyecto": "proyecto", "imp-estado": "estado", "imp-desde": "desde", "imp-hasta": "hasta" };
    if (mapa[x.id]) { st[mapa[x.id]] = x.value; st.quitadas.clear(); return pintar(); }
    if (x.id === "imp-chat" || x.id === "imp-historial" || x.id === "imp-constancia") st[x.id.slice(4)] = x.checked;
  });
  c.querySelector(".imp-cuerpo").addEventListener("click", (e) => {
    const f = e.target.closest("[data-imp-formato]"); if (f) { st.formato = f.dataset.impFormato; c.querySelectorAll("[data-imp-formato]").forEach((b) => b.classList.toggle("activo", b === f)); return pintar(); }
    const tod = e.target.closest("[data-imp-todas]"); if (tod) { if (tod.dataset.impTodas === "1") st.quitadas.clear(); else elegidas().forEach((t) => st.quitadas.add(t.id)); return pintar(); }
  });
  $("#imp-ir").onclick = () => {
    const ids = elegidas().filter((t) => !st.quitadas.has(t.id)).map((t) => t.id);
    const txtFiltros = [st.persona === "todos" ? "Todo el equipo" : perfil(st.persona)?.nombre, st.proyecto ? (st.proyecto === "-" ? "Sin proyecto" : proyecto(st.proyecto)?.nombre) : "Todos los proyectos",
      { pendientes: "Pendientes", completadas: "Completadas", todas: "Todas" }[st.estado], st.desde && `vence desde ${fechaCorta(st.desde)}`, st.hasta && `hasta ${fechaCorta(st.hasta)}`].filter(Boolean).join(" · ");
    imprimirTareas(ids, { formato: st.formato, chat: st.chat, historial: st.historial, constancia: st.constancia, filtros: txtFiltros });
  };
  pintar();
}
async function imprimirTareas(ids, o) {
  if (!esAdmin()) return aviso("La impresión es solo para la administración", true);
  const w = window.open("", "_blank");   // se abre ya (con el toque) para que el navegador no la bloquee
  if (w) w.document.write("<p style='font:15px system-ui;padding:2rem'>Preparando el reporte…</p>");
  try {
    const ts = ids.map(tarea).filter(Boolean);
    const ahora = new Date();
    const f = (x) => x ? new Date(x).toLocaleString("es", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
    const fd = (d) => d ? fecha(d).toLocaleDateString("es", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";
    const nom = (u) => esc(perfil(u)?.nombre || "—");
    const lotes = async (tabla, campos, orden) => { const out = [];
      for (let i = 0; i < ts.length; i += 150) {
        const { data, error } = await sb.from(tabla).select(campos).in("tarea_id", ts.slice(i, i + 150).map((t) => t.id)).order(orden);
        if (error) throw error; out.push(...(data || []));
      } return out; };
    const detalle = o.formato === "detalle";
    const coms = detalle && o.chat ? await lotes("comentarios", "tarea_id,texto,autor_id,autor_externo,creado,archivo_nombre,foto_path", "creado") : [];
    const acts = detalle && o.historial ? await lotes("actividad", "tarea_id,usuario_id,accion,detalle,creado", "creado") : [];
    const porT = (lista) => { const m = {}; lista.forEach((x) => (m[x.tarea_id] ||= []).push(x)); return m; };
    const cT = porT(coms), aT = porT(acts);
    const constancia = (t) => asignadosDe(t).map((u) => { const r = E.recep.get(`${t.id}:${u}`), l = E.lecturas.get(`${t.id}:${u}`);
      return { u, recibido: r?.recibido, abierta: r?.abierta, vista: l?.visto }; });
    const estadoTxt = (t) => hecha(t) ? "Completada" : ESTADOS[t.estado] || t.estado;
    let cuerpo;
    if (!detalle) {
      cuerpo = `<table class="lista"><thead><tr><th>#</th><th>Tarea</th><th>Proyecto</th><th>Responsables</th><th>Estado</th><th>Vence</th><th>Creada</th><th>Constancia (recibida / abierta)</th></tr></thead><tbody>${ts.map((t, i) => `<tr>
        <td>${i + 1}</td><td class="tit">${esc(t.titulo)}${t.freedcamp_id ? " <span class='fc'>F</span>" : ""}</td><td>${esc(proyecto(t.proyecto_id)?.nombre || "—")}</td>
        <td>${asignadosDe(t).map((u) => nom(u) + (u === t.asignado_a ? " ★" : "")).join("<br>") || "—"}</td><td>${estadoTxt(t)}${hecha(t) && t.completada_en ? `<br><small>${f(t.completada_en)}</small>` : ""}</td>
        <td>${fd(t.fecha_limite)}${t.hora ? " " + horaCorta(t.hora) : ""}</td><td><small>${f(t.creado)}</small></td>
        <td><small>${constancia(t).map((x) => `${nom(x.u).split(" ")[0]}: ${x.recibido ? f(x.recibido) : "no recibida"} / ${x.abierta ? f(x.abierta) : x.vista ? f(x.vista) : "no abierta"}`).join("<br>") || "—"}</small></td></tr>`).join("")}</tbody></table>`;
    } else {
      cuerpo = ts.map((t, i) => { const subs = subtareasDe(t.id), p = proyecto(t.proyecto_id), s = seccion(t.seccion_id);
        return `<section class="tarea"><h2><span class="folio">${i + 1}</span>${esc(t.titulo)}</h2>
        <table class="datos"><tr><th>Proyecto</th><td>${esc(p?.nombre || "Sin proyecto")}${s ? " › " + esc(s.nombre) : ""}</td><th>Estado</th><td>${estadoTxt(t)}</td></tr>
          <tr><th>Responsables</th><td>${asignadosDe(t).map((u) => nom(u) + (u === t.asignado_a ? " ★" : "")).join(", ") || "—"}</td><th>Prioridad</th><td>${esc((PRIORIDADES[t.prioridad] || "").split(" · ")[1] || "—")}</td></tr>
          <tr><th>Creada por</th><td>${nom(t.creado_por)} · ${f(t.creado)}</td><th>Vence</th><td>${fd(t.fecha_limite)}${t.hora ? " " + horaCorta(t.hora) : ""}</td></tr>
          <tr><th>Completada</th><td>${hecha(t) && t.completada_en ? f(t.completada_en) : "—"}</td><th>Freedcamp</th><td>${t.freedcamp_id ? "Enlazada" : "No"}</td></tr>
          ${t.repetir && t.repetir !== "no" ? `<tr><th>Repetición</th><td colspan="3">${esc(textoRepeticion(t))}</td></tr>` : ""}</table>
        ${t.descripcion ? `<p class="desc">${esc(t.descripcion)}</p>` : ""}
        ${subs.length ? `<h3>Subtareas</h3><ul>${subs.map((x) => `<li>${hecha(x) ? "☑" : "☐"} ${esc(x.titulo)}</li>`).join("")}</ul>` : ""}
        ${o.constancia ? `<h3>Constancia de recepción</h3><table class="tabla"><tr><th>Persona</th><th>Recibida en su app</th><th>Abierta por primera vez</th><th>Última vez que la vio</th></tr>
          ${constancia(t).map((x) => `<tr><td>${nom(x.u)}</td><td>${f(x.recibido)}</td><td>${x.abierta ? f(x.abierta) : "—"}</td><td>${f(x.vista)}</td></tr>`).join("")}</table>` : ""}
        ${o.historial ? `<h3>Historial de cambios</h3>${(aT[t.id] || []).length ? `<table class="tabla"><tr><th>Fecha y hora</th><th>Quién</th><th>Qué hizo</th></tr>${aT[t.id].map((a) => `<tr><td>${f(a.creado)}</td><td>${nom(a.usuario_id)}</td><td>${esc(a.accion)}${a.detalle ? ": " + esc(a.detalle) : ""}</td></tr>`).join("")}</table>` : "<p class='suave'>Sin cambios registrados.</p>"}` : ""}
        ${o.chat ? `<h3>Mensajes del chat</h3>${(cT[t.id] || []).length ? `<table class="tabla"><tr><th>Fecha y hora</th><th>Autor</th><th>Mensaje</th></tr>${cT[t.id].map((c) => `<tr><td>${f(c.creado)}</td><td>${esc(perfil(c.autor_id)?.nombre || c.autor_externo || "—")}</td><td>${esc(c.texto || "")}${c.foto_path ? `<br>📎 ${esc(c.archivo_nombre || String(c.foto_path).split("/").pop())}` : ""}</td></tr>`).join("")}</table>` : "<p class='suave'>Sin mensajes.</p>"}` : ""}
        </section>`; }).join("");
    }
    // Huella del contenido: si alguien cambia el texto impreso, ya no coincide con la que genera la app
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(cuerpo + ahora.toISOString()));
    const huella = [...new Uint8Array(bytes)].slice(0, 6).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase().replace(/(.{4})(?=.)/g, "$1-");
    const pie = `${esc(E.equipo?.nombre || "")} · Impreso por ${esc(E.yo.nombre)} el ${f(ahora)} · Huella ${huella}`;
    const html = `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Reporte de tareas ${f(ahora)}</title><style>
      @page { size: ${detalle ? "portrait" : "landscape"}; margin: 14mm 12mm 16mm; }
      body { font: 11px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; margin: 0; }
      header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111; padding-bottom: 6px; margin-bottom: 10px; }
      header h1 { font-size: 17px; margin: 0; } header .meta { text-align: right; font-size: 10px; color: #444; }
      .filtros { font-size: 10px; color: #444; margin-bottom: 8px; }
      table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #bbb; padding: 4px 5px; vertical-align: top; text-align: left; }
      th { background: #f1f1f1; font-weight: 700; } .lista td.tit, .tarea h2 { text-transform: uppercase; } .lista tr { break-inside: avoid; }
      .tarea { break-inside: avoid-page; margin-bottom: 14px; padding-bottom: 8px; border-bottom: 1px dashed #999; }
      .tarea h2 { font-size: 13px; margin: 6px 0; } .folio { display: inline-block; min-width: 22px; margin-right: 6px; padding: 1px 6px; border-radius: 4px; background: #111; color: #fff; font-size: 11px; text-align: center; }
      .tarea h3 { font-size: 11px; margin: 8px 0 3px; text-transform: uppercase; letter-spacing: .04em; color: #333; }
      .datos th { width: 15%; } .desc { white-space: pre-wrap; margin: 6px 0; } .suave { color: #666; margin: 2px 0; }
      .fc { display: inline-block; width: 13px; height: 13px; border-radius: 50%; background: #16a34a; color: #fff; font-size: 8px; text-align: center; line-height: 13px; font-weight: 800; }
      footer { position: fixed; bottom: 0; left: 0; right: 0; font-size: 9px; color: #555; border-top: 1px solid #bbb; padding-top: 3px; background: #fff; }
      body { padding-bottom: 26px; } @media print { body { padding-bottom: 0; } footer { bottom: -9mm; } }
      .firmas { display: flex; gap: 40px; margin-top: 28px; } .firmas div { flex: 1; border-top: 1px solid #111; padding-top: 3px; text-align: center; font-size: 10px; }
    </style></head><body>
      <header><div><h1>Reporte de tareas${detalle ? " · detalle" : ""}</h1><div>${esc(E.equipo?.nombre || "")}</div></div>
        <div class="meta">Impreso por <b>${esc(E.yo.nombre)}</b><br>${f(ahora)}<br>${ts.length} ${ts.length === 1 ? "tarea" : "tareas"} · Huella ${huella}</div></header>
      <div class="filtros">Filtros: ${esc(o.filtros || "—")}${detalle ? ` · Incluye: ${[o.constancia && "constancia de recepción", o.historial && "historial", o.chat && "chat"].filter(Boolean).join(", ") || "solo datos"}` : ""}</div>
      ${cuerpo || "<p>No hay tareas.</p>"}
      <div class="firmas"><div>Elaboró</div><div>Revisó</div><div>Recibió</div></div>
      <footer>${pie}</footer>
      <script>setTimeout(function(){print()},500)<\/script></body></html>`;
    if (w && !w.closed) { w.document.open(); w.document.write(html); w.document.close(); }
    else {
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([html], { type: "text/html" })); a.download = `reporte-tareas-${isoLocal(ahora)}.html`; a.click();
      aviso("🖨️ Se descargó el reporte: ábrelo y elige Imprimir");
    }
  } catch (err) { try { w?.close(); } catch {} aviso(errorTexto(err), true); }
}
// =====================================================================
//  v3.43 · Escáner de documentos, texto de fotos y PDF (sin IA), menciones #tarea,
//          nota de visita dictada y enlaces de Google Drive / OneDrive
// =====================================================================
const cargarScript = (src, global) => new Promise((ok, mal) => {
  if (window[global]) return ok(window[global]);
  const s = document.createElement("script"); s.src = src; s.async = true;
  s.onload = () => (window[global] ? ok(window[global]) : mal(new Error("No se pudo cargar " + global)));
  s.onerror = () => mal(new Error("No se pudo cargar la herramienta (revisa tu señal)"));
  document.head.appendChild(s);
});

// ---------- Menciones: #[Título](t:ID) se ve como enlace a la tarea ----------
const RE_MENCION = /#\[([^\]\n]{1,200})\]\(t:([0-9a-zA-Z-]{1,40})\)/g;
const conMenciones = (html) => html.replace(RE_MENCION, (_, tit, id) => `<a class="men-tarea" data-abrir-mencion="${id}">#${tit}</a>`);
const textoMencion = (t) => `#[${String(t.titulo).replace(/[\[\]\n]/g, " ").slice(0, 120)}](t:${t.id})`;
// Enlaces de documentos en la nube: tarjeta con el tipo
function tipoDoc(u) {
  if (/docs\.google\.com\/document/.test(u)) return ["G", "Documento de Google", "gdoc"];
  if (/docs\.google\.com\/spreadsheets/.test(u)) return ["G", "Hoja de cálculo de Google", "gsheet"];
  if (/docs\.google\.com\/presentation/.test(u)) return ["G", "Presentación de Google", "gslide"];
  if (/drive\.google\.com/.test(u)) return ["G", "Archivo en Google Drive", "gdrive"];
  if (/(1drv\.ms|onedrive\.live\.com|sharepoint\.com)/.test(u)) return ["O", "Archivo en OneDrive", "onedrive"];
  return null;
}

// ---------- Texto de fotos y PDF (lectura de caracteres en el teléfono, sin IA) ----------
const textoEscaneado = new WeakMap();   // PDF escaneado → hojas ya enderezadas (para leer su texto)
async function leerTextoImagenes(fuentes) {
  const T = await cargarScript("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js", "Tesseract");
  const w = await T.createWorker("spa");
  try {
    let txt = "";
    for (const f of fuentes.slice(0, 10)) { const r = await w.recognize(f); txt += (r?.data?.text || "") + "\n"; }
    return txt;
  } finally { try { await w.terminate(); } catch {} }
}
async function leerTextoPdf(archivo) {
  const pdfjs = await import("https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs";
  const doc = await pdfjs.getDocument({ data: await archivo.arrayBuffer() }).promise;
  let txt = "";
  for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
    const c = await (await doc.getPage(i)).getTextContent();
    txt += c.items.map((x) => x.str).join(" ") + "\n";
  }
  return txt;
}
// Después de enviar: se lee el texto del archivo y se guarda para que la búsqueda lo encuentre
async function guardarTextoDeArchivo(cid, archivo) {
  try {
    let txt = "";
    const hojas = textoEscaneado.get(archivo);
    if (hojas) txt = await leerTextoImagenes(hojas);
    else if (archivo.type.startsWith("image/")) txt = await leerTextoImagenes([archivo]);
    else if (archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name)) txt = await leerTextoPdf(archivo);
    txt = txt.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
    if (txt.length >= 4) await sb.rpc("guardar_texto_archivo", { cid, txt });
  } catch (e) { console.warn("Lectura de texto:", e?.message || e); }
}

// ---------- Escáner: foto → recortar las 4 esquinas → hoja derecha → PDF ----------
document.body.insertAdjacentHTML("beforeend", `<dialog id="escaner" class="escaner" aria-label="Escanear documento">
  <div class="esc-cab"><strong>📄 Escanear documento</strong><span id="esc-paginas" class="suave"></span><button type="button" class="btn-icono" data-esc="cerrar" aria-label="Cerrar">✕</button></div>
  <div class="esc-area" id="esc-area"><canvas id="esc-lienzo"></canvas>${[0, 1, 2, 3].map((i) => `<span class="esc-punto" data-punto="${i}"></span>`).join("")}<p class="esc-vacio" id="esc-vacio">Toma la foto del documento…</p></div>
  <p class="ayuda esc-ayuda">Arrastra los 4 puntos a las esquinas de la hoja.</p>
  <div class="esc-pie">
    <button type="button" class="btn chico" data-esc="modo">⚫ Blanco y negro</button>
    <button type="button" class="btn chico" data-esc="otra">＋ Otra página</button>
    <button type="button" class="btn primario" data-esc="listo">✓ Listo</button>
  </div>
  <input type="file" accept="image/*" capture="environment" hidden id="esc-foto" />
</dialog>`);
const esc$ = { dlg: $("#escaner"), lienzo: $("#esc-lienzo"), area: $("#esc-area"), foto: $("#esc-foto") };
let escImg = null, escPuntos = [], escHojas = [], escColor = false, escEscala = 1;
function abrirEscaner() {
  escHojas = []; escImg = null; pintarEscaner();
  esc$.dlg.showModal();
  esc$.foto.value = ""; esc$.foto.click();
}
esc$.foto.addEventListener("change", () => {
  const f = esc$.foto.files[0]; if (!f) { if (!escImg && !escHojas.length) esc$.dlg.close(); return; }
  const img = new Image();
  img.onload = () => { escImg = img; const w = img.naturalWidth, h = img.naturalHeight, m = 0.07;
    escPuntos = [[w * m, h * m], [w * (1 - m), h * m], [w * (1 - m), h * (1 - m)], [w * m, h * (1 - m)]]; pintarEscaner(); };
  img.src = URL.createObjectURL(f);
});
function pintarEscaner() {
  $("#esc-paginas").textContent = escHojas.length ? `${escHojas.length} ${escHojas.length === 1 ? "página lista" : "páginas listas"}` : "";
  $("#esc-vacio").classList.toggle("oculto", !!escImg);
  $$(".esc-punto", esc$.area).forEach((p) => p.classList.toggle("oculto", !escImg));
  $('[data-esc="modo"]', esc$.dlg).textContent = escColor ? "🎨 A color" : "⚫ Blanco y negro";
  if (!escImg) { esc$.lienzo.width = esc$.lienzo.height = 0; return; }
  const maxW = esc$.area.clientWidth || 340, maxH = Math.max(260, innerHeight - 250);
  escEscala = Math.min(maxW / escImg.naturalWidth, maxH / escImg.naturalHeight);
  const c = esc$.lienzo; c.width = Math.round(escImg.naturalWidth * escEscala); c.height = Math.round(escImg.naturalHeight * escEscala);
  const x = c.getContext("2d"); x.drawImage(escImg, 0, 0, c.width, c.height);
  x.fillStyle = "rgb(37 99 235 / .16)"; x.strokeStyle = "#2563eb"; x.lineWidth = 2; x.beginPath();
  escPuntos.forEach(([px, py], i) => (i ? x.lineTo(px * escEscala, py * escEscala) : x.moveTo(px * escEscala, py * escEscala))); x.closePath(); x.fill(); x.stroke();
  $$(".esc-punto", esc$.area).forEach((p, i) => { p.style.left = c.offsetLeft + escPuntos[i][0] * escEscala + "px"; p.style.top = c.offsetTop + escPuntos[i][1] * escEscala + "px"; });
}
(() => {
  let activo = null;
  esc$.area.addEventListener("pointerdown", (e) => { const p = e.target.closest("[data-punto]"); if (!p) return; activo = +p.dataset.punto; p.setPointerCapture?.(e.pointerId); e.preventDefault(); });
  esc$.area.addEventListener("pointermove", (e) => {
    if (activo == null || !escImg) return;
    const r = esc$.lienzo.getBoundingClientRect();
    escPuntos[activo] = [Math.min(Math.max((e.clientX - r.left) / escEscala, 0), escImg.naturalWidth), Math.min(Math.max((e.clientY - r.top) / escEscala, 0), escImg.naturalHeight)];
    pintarEscaner();
  });
  const soltar = () => (activo = null);
  esc$.area.addEventListener("pointerup", soltar); esc$.area.addEventListener("pointercancel", soltar);
})();
// Endereza la hoja (transformación de perspectiva) y mejora el contraste como un escáner
function enderezarHoja() {
  const img = escImg, P = escPuntos;
  const lado = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ancho = (lado(P[0], P[1]) + lado(P[3], P[2])) / 2, alto = (lado(P[0], P[3]) + lado(P[1], P[2])) / 2;
  const W = 1240, H = Math.min(2400, Math.max(500, Math.round(W * alto / ancho)));
  // Imagen de origen (máx. 2400 px por lado)
  const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
  const sw = Math.round(img.naturalWidth * k), sh = Math.round(img.naturalHeight * k);
  const sc = document.createElement("canvas"); sc.width = sw; sc.height = sh;
  const sx = sc.getContext("2d", { willReadFrequently: true }); sx.drawImage(img, 0, 0, sw, sh);
  const src = sx.getImageData(0, 0, sw, sh).data;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = P.map(([a, b]) => [a * k, b * k]);
  // Cuadrado unitario → cuadrilátero (Heckbert)
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  let a, b, c, d, e2, f, g = 0, h = 0;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) { a = x1 - x0; b = x2 - x1; c = x0; d = y1 - y0; e2 = y2 - y1; f = y0; }
  else {
    const den = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / den; h = (dx1 * dy3 - dx3 * dy1) / den;
    a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0; d = y1 - y0 + g * y1; e2 = y3 - y0 + h * y3; f = y0;
  }
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const ox = out.getContext("2d"); const od = ox.createImageData(W, H), o = od.data;
  const lum = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    const v = j / (H - 1);
    for (let i = 0; i < W; i++) {
      const u = i / (W - 1), z = g * u + h * v + 1;
      const xs = Math.min(sw - 1, Math.max(0, Math.round((a * u + b * v + c) / z))), ys = Math.min(sh - 1, Math.max(0, Math.round((d * u + e2 * v + f) / z)));
      const si = (ys * sw + xs) * 4, di = (j * W + i) * 4;
      o[di] = src[si]; o[di + 1] = src[si + 1]; o[di + 2] = src[si + 2]; o[di + 3] = 255;
      lum[j * W + i] = (src[si] * 77 + src[si + 1] * 150 + src[si + 2] * 29) >> 8;
    }
  }
  // Contraste: el papel queda blanco y la tinta oscura
  const hist = new Uint32Array(256); lum.forEach((l) => hist[l]++);
  const pct = (p) => { let acc = 0, lim = lum.length * p; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= lim) return i; } return 255; };
  const lo = pct(0.03), hi = Math.max(lo + 30, pct(0.85)), esc = 255 / (hi - lo);
  for (let p = 0, q = 0; p < lum.length; p++, q += 4) {
    if (escColor) for (let ch = 0; ch < 3; ch++) o[q + ch] = Math.max(0, Math.min(255, (o[q + ch] - lo) * esc));
    else { const l = Math.max(0, Math.min(255, (lum[p] - lo) * esc)); o[q] = o[q + 1] = o[q + 2] = l; }
  }
  ox.putImageData(od, 0, 0);
  return out;
}
esc$.dlg.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-esc]"); if (!b) return;
  const acc = b.dataset.esc;
  if (acc === "cerrar") { esc$.dlg.close(); return; }
  if (acc === "modo") { escColor = !escColor; pintarEscaner(); return; }
  if (!escImg) { esc$.foto.value = ""; esc$.foto.click(); return; }
  escHojas.push(enderezarHoja()); escImg = null; pintarEscaner();
  if (acc === "otra") { esc$.foto.value = ""; esc$.foto.click(); return; }
  // Listo: arma el PDF y lo deja listo para enviar en el chat
  b.disabled = true; b.textContent = "Armando PDF…";
  try {
    const J = await cargarScript("https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js", "jspdf");
    const pdf = new J.jsPDF({ unit: "mm", format: "a4" });
    escHojas.forEach((h, i) => { if (i) pdf.addPage(); const alto = Math.min(297, 210 * h.height / h.width); pdf.addImage(h.toDataURL("image/jpeg", 0.82), "JPEG", 0, 0, 210, alto); });
    const ahora = new Date(), nombre = `Documento ${isoLocal(ahora)} ${String(ahora.getHours()).padStart(2, "0")}${String(ahora.getMinutes()).padStart(2, "0")}.pdf`;
    const archivo = new File([pdf.output("blob")], nombre, { type: "application/pdf" });
    textoEscaneado.set(archivo, escHojas.slice());
    esc$.dlg.close(); ponerAdjunto(archivo); chatForm.texto.focus();
    aviso(`📄 ${escHojas.length} ${escHojas.length === 1 ? "página escaneada" : "páginas escaneadas"} · toca enviar`);
  } catch (err) { aviso(errorTexto(err), true); }
  finally { b.disabled = false; b.textContent = "✓ Listo"; }
});
addEventListener("resize", () => esc$.dlg.open && pintarEscaner());

// ---------- Menú «＋» del chat: archivo, escanear, enlace de Drive/OneDrive, documento nuevo de Google ----------
function menuAdjuntar(btn) {
  $("#menu-adjuntar")?.remove();
  btn.insertAdjacentHTML("afterend", `<div id="menu-adjuntar" class="menu-adjuntar" role="menu">
    <button type="button" data-adj="archivo">📎 Archivo o foto de la galería</button>
    <button type="button" data-adj="pegar">📋 Pegar imagen copiada</button>
    <button type="button" data-adj="escanear">📄 Escanear documento (PDF)</button>
    ${DRIVE_ON ? (E.drive?.drive ? `<button type="button" data-adj="drive">🗂️ Elegir de mi Google Drive</button>` : `<button type="button" data-adj="drive-conectar">🔗 Conectar mi Google Drive</button>`) : ""}
    <button type="button" data-adj="enlace">🔗 Enlace de Google Drive, Docs u OneDrive</button>
    <button type="button" data-adj="gdoc">📝 Nuevo documento de Google</button>
    <button type="button" data-adj="gsheet">📊 Nueva hoja de Google</button></div>`);
  const m = $("#menu-adjuntar");
  const cerrar = (ev) => { if (ev && m.contains(ev.target)) return; m.remove(); document.removeEventListener("click", cerrar, true); };
  setTimeout(() => document.addEventListener("click", cerrar, true), 0);
  m.addEventListener("click", (e) => {
    const x = e.target.closest("[data-adj]"); if (!x) return;
    m.remove(); document.removeEventListener("click", cerrar, true);
    const a = x.dataset.adj;
    if (a === "archivo") chatForm.archivo.click();
    else if (a === "pegar") pegarImagenBoton();
    else if (a === "escanear") abrirEscaner();
    else if (a === "drive") elegirDeDrive(chatRef);
    else if (a === "drive-conectar") conectarDrive();
    else if (a === "enlace") {
      const u = prompt("Pega el enlace del documento (Google Drive, Docs u OneDrive).\nEl archivo se queda en tu nube; aquí solo se guarda el enlace.");
      if (!u) return;
      const url = u.trim();
      if (!/^https:\/\//.test(url) || !tipoDoc(url)) return aviso("Ese enlace no es de Google Drive, Docs u OneDrive", true);
      const ta = chatForm.texto; ta.value = (ta.value ? ta.value + "\n" : "") + url; crecerTexto(ta); chatForm.classList.add("con-texto"); ta.focus();
    } else {
      // docs.new y sheets.new crean el archivo en tu Google Drive; luego copia su enlace y pégalo aquí
      window.open(a === "gdoc" ? "https://docs.new" : "https://sheets.new", "_blank", "noopener");
      aviso("Se abrió Google en otra pestaña: cuando termines, toca Compartir → Copiar enlace y pégalo en el chat", false);
    }
  });
}

// ---------- # en el chat: sugerencias de tareas para enlazar (se activa cuando el chat ya existe) ----------
function iniciarMencionesChat() {
  const ta = chatForm.texto;
  chatForm.insertAdjacentHTML("afterbegin", `<div class="sug-mencion oculto" id="sug-mencion" role="listbox"></div>`);
  const caja = $("#sug-mencion");
  const consulta = () => { const m = /(?:^|\s)#([^\s#\[\]]{0,30})$/.exec(ta.value.slice(0, ta.selectionStart)); return m ? m[1] : null; };
  ta.addEventListener("input", () => {
    const q = consulta();
    if (q == null) { caja.classList.add("oculto"); return; }
    const nq = norm(q);
    const ts = E.tareas.filter((t) => !t.archivada && t.id !== chatRef?.tarea_id && (!nq || norm(t.titulo).includes(nq)))
      .sort((a, b) => Number(hecha(a)) - Number(hecha(b)) || String(b.actualizado || "").localeCompare(String(a.actualizado || ""))).slice(0, 6);
    if (!ts.length) { caja.classList.add("oculto"); return; }
    caja.innerHTML = `<small class="suave">Enlazar una tarea</small>` + ts.map((t) => `<button type="button" data-mencionar="${t.id}">#${esc(t.titulo)}<small>${esc(proyecto(t.proyecto_id)?.nombre || "Bandeja")}${hecha(t) ? " · completada" : ""}</small></button>`).join("");
    caja.classList.remove("oculto");
  });
  caja.addEventListener("pointerdown", (e) => e.preventDefault());   // el teclado no se cierra
  caja.addEventListener("click", (e) => {
    const b = e.target.closest("[data-mencionar]"); if (!b) return;
    const t = tarea(b.dataset.mencionar); if (!t) return;
    const pos = ta.selectionStart, antes = ta.value.slice(0, pos).replace(/#([^\s#\[\]]{0,30})$/, textoMencion(t) + " ");
    ta.value = antes + ta.value.slice(pos); ta.selectionStart = ta.selectionEnd = antes.length;
    caja.classList.add("oculto"); crecerTexto(ta); ta.focus();
  });
  ta.addEventListener("blur", () => setTimeout(() => caja.classList.add("oculto"), 150));
}
function abrirMencion(id) {
  const t = tarea(id);
  if (!t) return aviso("No tienes acceso a esa tarea o ya no existe", true);
  if (chatDlg.open) chatDlg.close();
  modalTarea(t);
}

// ---------- Nota de visita: modelo fijo, dictado por voz, pendientes que se vuelven tareas ----------
function dictar(btn, campo) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return aviso("Este teléfono no permite dictar aquí. Usa el micrófono del teclado.", true);
  if (btn._rec) { btn._rec.stop(); return; }
  const rec = new SR(); rec.lang = "es-419"; rec.interimResults = true; rec.continuous = true;
  const base = campo.value ? campo.value.replace(/\s*$/, " ") : "";
  btn._rec = rec; btn.classList.add("escuchando");
  rec.onresult = (e) => { campo.value = base + [...e.results].map((r) => r[0].transcript).join(" "); campo.dispatchEvent(new Event("input", { bubbles: true })); };
  rec.onerror = (e) => { if (e.error === "not-allowed") aviso("Permite el micrófono para dictar", true); };
  rec.onend = () => { btn.classList.remove("escuchando"); btn._rec = null; };
  try { rec.start(); } catch { btn.classList.remove("escuchando"); btn._rec = null; }
}
const mic = (para) => `<button type="button" class="btn-icono mic-nota" data-dictar="${para}" aria-label="Dictar" title="Dictar">🎤</button>`;
function modalNotaVisita(pidIni = null) {
  if (esInvitado()) return aviso("Los invitados no pueden crear notas de visita", true);
  const pid = pidIni || (E.vista === "proyecto" ? E.proyectoId : "");
  const opsProy = `<option value="">📥 Sin proyecto</option>` + E.proyectos.filter((p) => !p.archivado && puedeVerProyecto(p.id)).map((p) => `<option value="${p.id}" ${p.id === pid ? "selected" : ""}>${esc(p.nombre)}</option>`).join("");
  const opsPersona = (sel) => E.perfiles.map((p) => `<option value="${p.id}" ${p.id === sel ? "selected" : ""}>${esc(p.nombre.split(" ")[0])}</option>`).join("");
  const filaPend = () => `<div class="nv-pend"><div class="nv-pend-txt"><textarea rows="1" data-pend placeholder="Qué hay que hacer (ej.: cambiar breaker del área de cocina el viernes)"></textarea>${mic("pend")}</div>
    <div class="nv-pend-datos"><label>Quién<select data-quien>${opsPersona(E.yo.id)}</select></label><label>Para cuándo<input type="date" data-cuando /></label><button type="button" class="btn-icono" data-quitar-pend aria-label="Quitar">🗑</button></div></div>`;
  abrirModal(cabezaModal("📝 Nota de visita", "Se guarda como tarea completada; los pendientes se vuelven tareas") + `<form class="modal-cuerpo nota-visita" id="form-visita" novalidate>
    <div class="nv-fila2"><label>Proyecto<select name="proyecto">${opsProy}</select></label><label>Fecha<input type="date" name="fecha" value="${hoy()}" /></label></div>
    <label>Lugar<div class="nv-campo"><input name="lugar" placeholder="Ej.: Local 27, área de cocina" required />${mic("lugar")}</div></label>
    <div><span class="nv-tit">Asistentes</span><div class="selector-chips" id="nv-asist">${E.perfiles.map((p) => `<button type="button" data-asis="${p.id}" class="${p.id === E.yo.id ? "activo" : ""}">${esc(p.nombre.split(" ")[0])}</button>`).join("")}</div>
      <input name="otros" placeholder="Otros asistentes (contratista, cliente…)" /></div>
    <label>Lo que se encontró<div class="nv-campo"><textarea name="hallazgos" rows="3" placeholder="Estado del lugar, problemas, medidas…"></textarea>${mic("hallazgos")}</div></label>
    <label>Acuerdos<div class="nv-campo"><textarea name="acuerdos" rows="2" placeholder="Lo que se decidió en la visita"></textarea>${mic("acuerdos")}</div></label>
    <div><span class="nv-tit">Pendientes <small class="suave">(cada uno se vuelve una tarea)</small></span><div id="nv-pendientes">${filaPend()}</div>
      <button type="button" class="btn chico" id="nv-mas">＋ Agregar pendiente</button></div>
    <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button type="submit" class="btn primario">Guardar nota</button></div></div>
  </form>`);
  const f = $("#form-visita");
  f.addEventListener("click", (e) => {
    const d = e.target.closest("[data-dictar]");
    if (d) { const campo = d.dataset.dictar === "pend" ? d.closest(".nv-pend").querySelector("[data-pend]") : f.elements[d.dataset.dictar]; return dictar(d, campo); }
    const a = e.target.closest("[data-asis]"); if (a) return a.classList.toggle("activo");
    if (e.target.closest("#nv-mas")) { $("#nv-pendientes").insertAdjacentHTML("beforeend", filaPend()); return $("#nv-pendientes .nv-pend:last-child [data-pend]").focus(); }
    const q = e.target.closest("[data-quitar-pend]"); if (q) { const filas = $$("#nv-pendientes .nv-pend"); if (filas.length > 1) q.closest(".nv-pend").remove(); else q.closest(".nv-pend").querySelector("[data-pend]").value = ""; }
  });
  // La fecha que se dice («el viernes», «mañana») se pone sola en «Para cuándo»
  f.addEventListener("input", (e) => {
    const t = e.target; if (!t.matches("[data-pend]")) return;
    t.style.height = "auto"; t.style.height = t.scrollHeight + "px";
    const r = parsear(t.value), fila = t.closest(".nv-pend");
    if (r.fecha && !fila.dataset.fechaManual) fila.querySelector("[data-cuando]").value = r.fecha;
    if (r.asignados?.[0]) fila.querySelector("[data-quien]").value = r.asignados[0];
  });
  f.addEventListener("change", (e) => { if (e.target.matches("[data-cuando]")) e.target.closest(".nv-pend").dataset.fechaManual = "1"; });
  f.onsubmit = async (e) => {
    e.preventDefault();
    const lugar = f.lugar.value.trim(); if (!lugar) { f.lugar.classList.add("campo-error"); f.lugar.focus(); return aviso("Escribe el lugar de la visita", true); }
    if (!navigator.onLine) return aviso("Necesitas señal para guardar la nota de visita", true);
    const btn = f.querySelector("[type=submit]"); btn.disabled = true; btn.textContent = "Guardando…";
    try {
      const pid = f.proyecto.value || null, fv = f.fecha.value || hoy();
      const asist = [...$$("#nv-asist .activo")].map((b) => perfil(b.dataset.asis)?.nombre).filter(Boolean).concat(f.otros.value.trim() ? [f.otros.value.trim()] : []);
      const pend = [...$$("#nv-pendientes .nv-pend")].map((x) => ({ txt: x.querySelector("[data-pend]").value.trim(), quien: x.querySelector("[data-quien]").value, cuando: x.querySelector("[data-cuando]").value || null })).filter((x) => x.txt);
      const titulo = `VISITA · ${lugar} · ${fechaCorta(fv)}`;
      const cuerpo = (lista) => [`NOTA DE VISITA`, `Lugar: ${lugar}`, `Fecha: ${new Date(fv + "T12:00").toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`, `Asistentes: ${asist.join(", ") || "—"}`, ``,
        `LO QUE SE ENCONTRÓ`, f.hallazgos.value.trim() || "—", ``, `ACUERDOS`, f.acuerdos.value.trim() || "—", ``, `PENDIENTES`, lista.length ? lista.join("\n") : "—"].join("\n");
      const { data: visita, error } = await sb.from("tareas").insert({ titulo, descripcion: cuerpo([]), proyecto_id: pid, fecha_limite: fv, prioridad: 4, creado_por: E.yo.id, asignado_a: E.yo.id, estado: "completada" }).select().single();
      if (error) throw error;
      const lineas = [];
      for (const [i, p] of pend.entries()) {
        const r = parsear(p.txt);
        const { data: t, error: e2 } = await sb.from("tareas").insert({ titulo: (r.titulo || p.txt).slice(0, 200), descripcion: `De la nota de visita ${textoMencion(visita)}\n\n${p.txt}`,
          proyecto_id: pid, fecha_limite: p.cuando || r.fecha || null, prioridad: r.prioridad || 4, creado_por: E.yo.id, asignado_a: p.quien || E.yo.id }).select().single();
        if (e2) { aviso("No se pudo crear un pendiente: " + errorTexto(e2), true); continue; }
        lineas.push(`${i + 1}. ${textoMencion(t)} — ${perfil(t.asignado_a)?.nombre.split(" ")[0] || ""}${t.fecha_limite ? " — " + fechaCorta(t.fecha_limite) : ""}`);
      }
      if (lineas.length) await sb.from("tareas").update({ descripcion: cuerpo(lineas) }).eq("id", visita.id);
      aviso(`📝 Nota de visita guardada${lineas.length ? ` · ${lineas.length} ${lineas.length === 1 ? "tarea creada" : "tareas creadas"}` : ""}`);
      await cargarTodo(); render();
      const v = tarea(visita.id); if (v) modalTarea(v); else cerrarModal();
    } catch (err) { aviso(errorTexto(err), true); btn.disabled = false; btn.textContent = "Guardar nota"; }
  };
}

// ---------- v3.34 · Escritorio: la hoja de Google del equipo dentro de la app ----------
function vistaEscritorio() {
  titulo("Escritorio");
  const url = E.equipo?.hoja_url, adm = esAdmin();
  if (!url) {
    contenido(vacio("📊", adm ? "Aún no conectas la hoja de tu equipo." : "El administrador aún no conecta la hoja del equipo.") + (adm ? `<section class="grupo escritorio-pasos">
      <ol><li>En Google Drive crea una hoja de cálculo (Google Sheets).</li><li>Toca <b>Compartir</b> y agrega los correos de tu equipo como <b>Editor</b>.</li><li>Copia el enlace de la hoja y pégalo aquí.</li></ol>
      <button type="button" class="btn primario" data-cambiar-hoja>🔗 Conectar hoja de Google</button></section>` : ""));
  } else {
    const m = /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[^/?#]+/.exec(url);
    const emb = m ? m[0] + "/edit?rm=minimal" : url;
    contenido(`<div class="escritorio"><div class="esc-barra"><a class="btn chico" href="${esc(url)}" target="_blank" rel="noopener">↗ Abrir en Google Sheets</a>${adm ? `<button type="button" class="btn chico texto" data-cambiar-hoja>Cambiar hoja</button>` : ""}</div>
      <iframe class="esc-hoja" src="${esc(emb)}" title="Hoja del equipo" allow="clipboard-read; clipboard-write"></iframe>
      <p class="ayuda">Si no se ve, entra a tu cuenta de Google en este navegador o toca «Abrir en Google Sheets». En el teléfono se abre mejor con la app de Sheets.</p></div>`);
  }
  $("[data-cambiar-hoja]")?.addEventListener("click", conectarHoja);
}
async function conectarHoja() {
  const url = prompt("Pega el enlace de la hoja de Google (docs.google.com/spreadsheets/…). Déjalo vacío para quitarla.", E.equipo?.hoja_url || "");
  if (url == null) return;
  const v = url.trim() || null;
  if (v && !/^https:\/\/docs\.google\.com\//.test(v)) return aviso("Ese enlace no es de Google Sheets (debe empezar con https://docs.google.com/)", true);
  const { error } = await sb.from("equipos").update({ hoja_url: v }).eq("id", E.yo.equipo_id);
  if (error) return aviso(errorTexto(error), true);
  E.equipo = { ...(E.equipo || {}), hoja_url: v }; render();
}

// ---------- Historial de actividad ----------
async function vistaActividad() {
  titulo("Equipo");
  const adm = esAdmin(), st = E.act || (E.act = { periodo: "semana", quien: adm ? "todos" : "mio" });
  const desde = new Date(); desde.setHours(0, 0, 0, 0);
  if (st.periodo === "semana") desde.setDate(desde.getDate() - ((desde.getDay() + 6) % 7));
  if (st.periodo === "30") desde.setDate(desde.getDate() - 29);
  const quienes = [["mio", "Lo mío"], ["todos", "Todo el equipo"], ...(adm ? E.perfiles.map((p) => [p.id, p.nombre]) : [])];
  contenido(`${tabsEquipo("actividad")}<div class="act-filtros"><div class="segmentado mini">${[["hoy", "Hoy"], ["semana", "Esta semana"], ["30", "30 días"]]
      .map(([k, v]) => `<button type="button" data-act-per="${k}" class="${st.periodo === k ? "activo" : ""}">${v}</button>`).join("")}</div>
      <select id="act-quien" aria-label="De quién">${quienes.map(([k, v]) => `<option value="${k}" ${st.quien === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>
    <button type="button" class="btn resumen-boton" data-resumen-dia>📝 Lo que se hizo hoy · listo para WhatsApp</button>
    <div id="act-lista"><div class="spinner chico"></div></div>`);
  $(".act-filtros").onclick = (e) => { const b = e.target.closest("[data-act-per]"); if (b) { st.periodo = b.dataset.actPer; vistaActividad(); } };
  $("#act-quien").onchange = (e) => { st.quien = e.target.value; vistaActividad(); };
  const { data, error } = await sb.from("actividad").select("*").gte("creado", desde.toISOString()).order("creado", { ascending: false }).limit(800);
  const c = $("#act-lista"); if (E.vista !== "actividad" || !c) return;
  if (error) { c.innerHTML = `<p class="msg">${esc(errorTexto(error))}</p>`; return; }
  const deMi = (a, uid) => { const t = a.tarea_id && tarea(a.tarea_id);
    return a.usuario_id === uid || !!(t && (asignadaA(t, uid) || t.creado_por === uid || (uid === E.yo.id && esEncargado(t.proyecto_id))))
      || (uid === E.yo.id && !a.tarea_id && !!a.proyecto_id && esEncargado(a.proyecto_id)); };
  const xs = st.quien === "todos" ? data : data.filter((a) => deMi(a, st.quien === "mio" ? E.yo.id : st.quien));
  if (!xs.length) { c.innerHTML = vacio("🕘", "No hay cambios en este periodo."); return; }
  const porDia = {}; xs.forEach((a) => (porDia[isoLocal(new Date(a.creado))] ||= []).push(a));
  c.innerHTML = `<p class="ayuda">${xs.length} ${xs.length === 1 ? "cambio" : "cambios"}</p>` + Object.entries(porDia).map(([d, ys]) =>
    `<section class="grupo"><h3>${mayus(fecha(d).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "short" }))} <span class="cant">${ys.length}</span></h3>${ys.map((a) => filaActividad(a)).join("")}</section>`).join("");
}
// El «Resumen de la semana» ahora es la pantalla Actividad
function modalResumenSemana() { E.act = { ...(E.act || {}), periodo: "semana" }; location.hash = "actividad"; }
function filaActividad(a, conProyecto = true) {
  const p = proyecto(a.proyecto_id), t = a.tarea_id && tarea(a.tarea_id);
  // Comentario traído de Freedcamp de alguien que no está en la app: el nombre viene al inicio del detalle
  const fc = !perfil(a.usuario_id) && /^(.{1,60}) \(Freedcamp\): /.exec(a.detalle || "");
  const u = perfil(a.usuario_id) || (fc ? { id: "fc:" + fc[1], nombre: fc[1] } : null);
  const detalle = fc ? a.detalle.slice(fc[0].length) : a.detalle;
  return `<div class="act">${u ? avatar(u) : avatar({ id: "x", nombre: "Sistema" })}<div class="act-cuerpo">
    <strong>${esc(u?.nombre || "Sistema")}</strong>${fc ? ` <span class="fc-tag">Freedcamp</span>` : ""} ${esc(a.accion)}: ${t ? `<a data-abrir-tarea="${t.id}">${esc(detalle)}</a>` : esc(detalle)}
    <small>${new Date(a.creado).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" })}${conProyecto && p ? ` · ${esc(p.nombre)}` : ""}</small></div></div>`;
}

// =====================================================================
//  POSIBLES TAREAS (conector de Freedcamp)
//  El servidor revisa Freedcamp cada 15 min y deja aquí sus tareas abiertas.
//  Nada se crea solo: cada una se crea (con persona y proyecto) o se descarta.
// =====================================================================
E.sugerencias = []; E.integraciones = [];
async function cargarIntegraciones() {
  const [s, i] = await Promise.all([
    sb.from("sugerencias").select("*").neq("estado", "creada").order("fecha_limite", { ascending: true, nullsFirst: false }).limit(1000),
    sb.from("integraciones").select("*"),
  ]);
  if (!s.error) E.sugerencias = s.data || [];
  if (!i.error) E.integraciones = i.data || [];
}
const posiblesNuevas = () => E.sugerencias.filter((x) => x.estado === "nueva");
const conexion = (servicio) => E.integraciones.find((x) => x.servicio === servicio);
async function llamarServidor(accion, cuerpo = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=${accion}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: CONFIG.SUPABASE_ANON_KEY },
    body: JSON.stringify(cuerpo),
  });
  const j = await r.json().catch(() => ({ error: "Respuesta inválida del servidor" }));
  if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
async function sincronizarAhora(boton) {
  if (boton) { boton.disabled = true; boton.textContent = "🔄 Revisando…"; }
  try {
    const { resultados = [] } = await llamarServidor("sincronizar_mio");
    const r = resultados.find((x) => x.servicio === "freedcamp");
    if (!r) aviso("No hay conexión con Freedcamp.", true);
    else if (r.error) aviso("⚠️ " + r.error, true);
    else aviso(`✓ Freedcamp: ${r.total} ${r.total === 1 ? "tarea abierta" : "tareas abiertas"}${r.nuevas ? ` · ${r.nuevas} ${r.nuevas === 1 ? "nueva" : "nuevas"}` : " · nada nuevo"}${r.comentarios ? ` · ${r.comentarios} ${r.comentarios === 1 ? "comentario traído" : "comentarios traídos"} al chat` : ""}`);
  } catch (err) { aviso("No se pudo revisar Freedcamp: " + errorTexto(err), true); }
  await cargarIntegraciones(); render();
}
function vistaPosibles() {
  const fc = conexion("freedcamp");
  titulo(`Gestión exterior ${fc ? `<button class="btn chico" id="btn-sincronizar">🔄 Revisar</button>` : ""}`);
  const pest = E.gestTab || "recibidas";
  const nuevas = posiblesNuevas(), descartadas = E.sugerencias.filter((x) => x.estado === "descartada");
  const estadoFc = !fc ? `<section class="grupo conexion">
      <h3>🔗 Conecta tu Freedcamp</h3>
      <p class="ayuda">Tus tareas abiertas de Freedcamp aparecerán aquí con su fecha, proyecto y descripción. Tú decides cuáles crear en la app y a quién asignarlas. Se revisa sola cada 5 minutos.</p>
      <button class="btn primario" id="btn-conectar-fc">Conectar Freedcamp</button></section>`
    : `<section class="grupo conexion ${fc.ultimo_error ? "con-error" : ""}">
      <div class="conexion-fila"><span class="conexion-logo">FC</span><div class="info"><strong>Freedcamp conectado</strong>
        <small>${fc.alcance === "todas" ? "Todas las tareas abiertas de tus proyectos" : "Solo las tareas asignadas a ti"} · ${fc.ultimo_sync ? `revisado ${fechaHora(fc.ultimo_sync)} · ${fc.total} abiertas` : "aún sin revisar"}</small>
        ${fc.ultimo_error ? `<small class="rojo-t">⚠️ ${esc(fc.ultimo_error)}</small>` : ""}
        <small class="suave">🔁 Las tareas que crees desde aquí quedan enlazadas: hecha, fecha, título y prioridad se copian solos a Freedcamp; en su chat, usa el botón «↗ Subir a Freedcamp» para publicarlo; los comentarios de Freedcamp llegan al chat.</small></div>
        <button class="btn chico" id="btn-conectar-fc">⚙️ Cambiar</button></div></section>`;
  const tarjeta = (x) => `<article class="posible" data-sugerencia="${x.id}">
      <div class="posible-cab"><span class="origen-chip">Freedcamp</span>${x.proyecto_externo ? `<span class="suave">🗂 ${esc(x.proyecto_externo)}</span>` : ""}</div>
      <strong class="posible-titulo">${esc(x.titulo)}</strong>
      <div class="tarea-meta">${x.fecha_limite ? `<span class="${x.fecha_limite < hoy() ? "rojo-t" : ""}">📅 ${formatoFecha(x.fecha_limite)}</span>` : `<span class="suave">Sin fecha</span>`}
        ${x.fecha_inicio ? `<span class="suave">desde ${fechaCorta(x.fecha_inicio)}</span>` : ""}${x.asignado_externo ? `<span class="suave">👤 ${esc(x.asignado_externo)}</span>` : ""}</div>
      ${x.descripcion ? `<p class="posible-desc">${esc(x.descripcion)}</p>` : ""}
      <div class="posible-acciones">${x.estado === "nueva"
        ? `<button class="btn primario chico" data-crear-sug="${x.id}">＋ Crear tarea</button><button class="btn chico" data-descartar-sug="${x.id}">Descartar</button>`
        : `<button class="btn chico" data-restaurar-sug="${x.id}">↩️ Volver a posibles</button>`}
        ${x.enlace ? `<a class="btn texto chico" href="${esc(x.enlace)}" target="_blank" rel="noopener">Ver en Freedcamp ↗</a>` : ""}</div></article>`;
  // v3.50 · Tareas de gestión exterior: lo que llega de otras apps + las conexiones posibles
  const OTRAS = [["TD", "Todoist", "Tareas personales y de equipo"], ["TR", "Trello", "Tableros y tarjetas"], ["AS", "Asana", "Proyectos y tareas"], ["MS", "Microsoft To Do / Planner", "Tareas de Microsoft 365"],
    ["GT", "Google Tasks / Keep", "Tareas y notas de Google"], ["NO", "Notion", "Notas, bases de datos y tareas"], ["CU", "ClickUp", "Gestión de proyectos"], ["MD", "Monday", "Tableros de trabajo"]];
  const pestanas = `<div class="segmentado tabs-equipo">${[["recibidas", `📥 Tareas recibidas${nuevas.length ? ` (${nuevas.length})` : ""}`], ["conexiones", "🔌 Conexiones"]].map(([k, v]) => `<button type="button" data-gest-tab="${k}" class="${pest === k ? "activo" : ""}">${etqTab(v)}</button>`).join("")}</div>`;
  const recibidas = `<p class="ayuda">Tareas que llegan de otras aplicaciones. Tú decides cuáles crear aquí y a quién asignarlas.</p>
    ${!fc ? `<section class="grupo conexion"><p>Todavía no hay ninguna aplicación conectada.</p><button type="button" class="btn primario" data-gest-tab="conexiones">🔌 Ver conexiones</button></section>` : ""}
    ${nuevas.length ? `<section class="lista-posibles">${nuevas.map(tarjeta).join("")}</section>`
      : fc ? vacio("📭", "No hay tareas nuevas. Cuando aparezca algo en Freedcamp lo verás aquí.") : ""}
    ${descartadas.length ? `<details class="grupo"><summary><strong>Descartadas</strong> <span class="subt">${descartadas.length}</span></summary><div class="lista-posibles">${descartadas.map(tarjeta).join("")}</div></details>` : ""}`;
  const conexiones = `${estadoFc}
    <section class="grupo"><h3>Otras aplicaciones</h3><p class="ayuda">Conexiones posibles con apps de tareas y notas. Dinos cuál usa tu equipo y se conecta igual que Freedcamp.</p>
      <div class="lista-apps">${OTRAS.map(([ini, n, d]) => `<div class="app-ext"><span class="conexion-logo">${ini}</span><div class="info"><strong>${n}</strong><small>${d}</small></div><span class="chip-pronto">Próximamente</span></div>`).join("")}</div></section>`;
  contenido(`${pestanas}${pest === "conexiones" ? conexiones : recibidas}`);
  $$("[data-gest-tab]").forEach((b) => b.addEventListener("click", () => { E.gestTab = b.dataset.gestTab; vistaPosibles(); }));
  $("#btn-conectar-fc")?.addEventListener("click", modalFreedcamp);
  $("#btn-sincronizar")?.addEventListener("click", (e) => sincronizarAhora(e.currentTarget));
}
// v4.2 · Crear en Freedcamp una tarea hecha en la app (queda enlazada como las que vienen de «Posibles tareas»)
const puedeCrearEnFC = (t) => !!conexion("freedcamp") && !t.freedcamp_id && !t.parent_id && !hecha(t) && !esInvitado();
async function modalCrearEnFC(tid) {
  const t = tarea(tid); if (!t) return;
  abrirModal(cabezaModal("📤 Crear en Freedcamp", t.titulo) + `<div class="modal-cuerpo"><p class="av-vacio">Cargando tus proyectos de Freedcamp…</p></div>`);
  let lista;
  try { lista = (await llamarServidor("fc_proyectos")).proyectos || []; }
  catch (e) { cerrarModal(); return aviso("Freedcamp: " + errorTexto(e), true); }
  if (!lista.length) { cerrarModal(); return aviso("Tu cuenta de Freedcamp no tiene proyectos", true); }
  let ultimo = ""; try { ultimo = localStorage.getItem("fc-proyecto") || ""; } catch {}
  abrirModal(cabezaModal("📤 Crear en Freedcamp", t.titulo) + `<form id="form-crear-fc" class="modal-cuerpo fc-crear" data-tarea="${t.id}">
    <label>Proyecto de Freedcamp<select name="proyecto" required>${lista.map((x) => `<option value="${esc(x.id)}" ${x.id === ultimo ? "selected" : ""}>${esc(x.nombre)}${x.grupo ? ` · ${esc(x.grupo)}` : ""}</option>`).join("")}</select></label>
    <ul class="fc-lleva">
      <li>Se copia: título, descripción, prioridad${t.fecha_limite ? ", fecha límite" : ""}${t.fecha_inicio ? ", fecha de inicio" : ""}.</li>
      <li>Queda <b>enlazada</b>: lo que cambies aquí (hecha, título, fechas, prioridad) se copia allá, y los mensajes que subas con «↗ Subir a Freedcamp» también.</li>
      <li>En Freedcamp queda <b>sin asignar</b>: asígnala allá si hace falta.</li>
    </ul>
    <div class="nv-botones"><button type="button" class="btn" data-cerrar>Cancelar</button><button type="submit" class="btn primario">📤 Crear en Freedcamp</button></div>
  </form>`);
}
async function crearEnFC(f) {
  const btn = f.querySelector('[type="submit"]'), tid = f.dataset.tarea, pid = f.proyecto.value;
  btn.disabled = true; btn.textContent = "Creando…";
  try {
    const r = await llamarServidor("fc_crear", { tarea_id: tid, proyecto_id: pid });
    try { localStorage.setItem("fc-proyecto", pid); } catch {}
    const t = tarea(tid); if (t) { t.freedcamp_id = r.freedcamp_id; if (r.enlace) t.freedcamp_url = r.enlace; }
    cerrarModal(); aviso(`📤 Creada en Freedcamp${r.proyecto ? ` (${r.proyecto})` : ""} y enlazada`);
    cargarIntegraciones().then(render);
    if (t) setTimeout(() => modalTarea(t), 300);
  } catch (e) { reportarError("fc_crear", e); aviso("Freedcamp: " + errorTexto(e), true); btn.disabled = false; btn.textContent = "📤 Crear en Freedcamp"; }
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-crear-fc]"); if (b) { e.preventDefault(); modalCrearEnFC(b.dataset.crearFc); } });
document.addEventListener("submit", (e) => { if (e.target.id === "form-crear-fc") { e.preventDefault(); crearEnFC(e.target); } });

// Crear la tarea con los datos de Freedcamp (en la ventana completa, para elegir personas y proyecto)
function crearDesdeSugerencia(id) {
  const x = E.sugerencias.find((s) => s.id === id); if (!x) return;
  const desc = [x.descripcion, x.proyecto_externo ? `Proyecto en Freedcamp: ${x.proyecto_externo}` : "", x.enlace ? `Freedcamp: ${x.enlace}` : ""].filter(Boolean).join("\n\n");
  modalTarea(null, { titulo: x.titulo, descripcion: desc, fecha_limite: x.fecha_limite, fecha_inicio: x.fecha_inicio, prioridad: x.prioridad || 4, sugerencia_id: x.id });
}
async function marcarSugerencia(id, estado) {
  const x = E.sugerencias.find((s) => s.id === id); if (!x) return;
  const antes = x.estado; x.estado = estado; render();
  const { error } = await sb.from("sugerencias").update({ estado }).eq("id", id);
  if (error) { x.estado = antes; render(); return aviso(errorTexto(error), true); }
  if (estado !== "descartada") return aviso("Volvió a posibles tareas");
  const a = $("#aviso");
  a.innerHTML = `Descartada <button class="deshacer">Deshacer</button>`;
  a.className = "aviso visible con-accion";
  a.querySelector(".deshacer").onclick = () => { a.className = "aviso"; marcarSugerencia(id, "nueva"); };
  clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.className = "aviso"), 5000);
}
function modalFreedcamp() {
  const fc = conexion("freedcamp");
  abrirModal(cabezaModal("Conectar Freedcamp") + `
    <form id="form-fc" class="modal-cuerpo" autocomplete="off" novalidate>
      <div class="submenus">
      ${seccionD("pasos", "📋 Cómo sacar la llave en Freedcamp", `<ol class="pasos-fc">
        <li>En Freedcamp toca tu nombre (arriba a la derecha) → <b>My Account</b> → <b>Integrations</b> (o <b>API</b>).</li>
        <li>Crea una llave <b>Secured</b> (segura). Te pedirá tu contraseña para mostrar el <b>API secret</b>.</li>
        <li>Copia la <b>API key</b> y el <b>API secret</b> y pégalos abajo.</li>
      </ol>`, { abierta: !fc, resumen: "3 pasos" })}
      ${seccionD("llave", "🔑 Llave", `<label>API key<input name="llave" type="password" ${fc ? `placeholder="Guardada · déjala vacía para no cambiarla"` : ""} autocomplete="off" spellcheck="false" /></label>
        <label>API secret <span class="ayuda">(recomendado: las llaves sin secret vencen a los 30 días)</span><input name="secreto" type="password" autocomplete="off" spellcheck="false" /></label>`,
        { abierta: !fc, resumen: fc ? `<span class="ok-t">Guardada</span>` : "Falta" })}
      ${seccionD("alcance", "📥 Qué tareas traer", `<div class="seg-rol-app">
        <label class="opcion-card"><input type="radio" name="alcance" value="mias" ${fc?.alcance !== "todas" ? "checked" : ""}/><span><strong>Las mías</strong><small>Solo las tareas asignadas a ti</small></span></label>
        <label class="opcion-card"><input type="radio" name="alcance" value="todas" ${fc?.alcance === "todas" ? "checked" : ""}/><span><strong>Todas</strong><small>Todas las tareas abiertas de tus proyectos</small></span></label>
      </div>`, { abierta: !!fc, resumen: fc?.alcance === "todas" ? "Todas" : "Las mías" })}
      </div>
      <p class="ayuda">🔒 La llave se guarda cifrada en el servidor. Ni la app ni nadie del equipo la puede volver a ver; solo se usa para leer tus tareas de Freedcamp. No compartas la llave por chat ni por correo.</p>
      <div class="modal-pie">${fc ? `<button type="button" class="btn texto rojo-t" id="fc-desconectar">Desconectar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">${fc ? "Guardar" : "Conectar y revisar"}</button></div></div>
    </form>`);
  const f = $("#form-fc");
  f.addEventListener("change", (e) => { if (e.target.name === "alcance") resumenSec("alcance", e.target.value === "todas" ? "Todas" : "Las mías"); });
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!fc && !f.llave.value.trim()) { f.llave.classList.add("campo-error"); abrirSeccion("llave", f.llave); return aviso("Pega la API key de Freedcamp.", true); }
    const btn = f.querySelector(".primario"); btn.disabled = true;
    const { error } = await sb.rpc("conectar_servicio", { servicio_: "freedcamp", llave_: f.llave.value.trim(), secreto_: f.secreto.value.trim() || null, alcance_: f.alcance.value });
    if (error) { btn.disabled = false; return aviso(errorTexto(error), true); }
    f.llave.value = ""; f.secreto.value = "";
    cerrarModal(); location.hash = "posibles";
    await cargarIntegraciones(); render();
    sincronizarAhora($("#btn-sincronizar"));
  });
  $("#fc-desconectar")?.addEventListener("click", async () => {
    if (!confirm("¿Desconectar Freedcamp? Se borra tu llave del servidor y las posibles tareas que no has creado.")) return;
    const { error } = await sb.rpc("desconectar_servicio", { servicio_: "freedcamp" });
    if (error) return aviso(errorTexto(error), true);
    cerrarModal(); await cargarIntegraciones(); render(); aviso("Freedcamp desconectado");
  });
}

// ---------- Equipo y gestión de usuarios (admin) ----------
async function llamarUsuarios(op, datos = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=usuarios`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: CONFIG.SUPABASE_ANON_KEY },
    body: JSON.stringify({ op, ...datos }),
  });
  const j = await r.json().catch(() => ({ error: "Respuesta inválida del servidor" }));
  if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
async function vistaEquipo() {
  const adm = esAdmin();
  titulo("Equipo");   // v3.56: «＋ Persona» pasó a la tarjeta del equipo
  const h = hoy();
  let cuentas = {};
  const est = E.estadoEquipo || {};
  // Avisos activos y versión de la app de cada persona (el admin ve a todos; cada uno, lo suyo)
  const lineaEstado = (p) => {
    const x = est[p.id], vivo = E.enLinea.has(p.id);
    // v3.57: aquí también va la conexión que antes estaba en «Seguimiento»
    const partes = [vivo ? `<span class="ok-t">🟢 En línea</span>` : x?.visto && `<span class="suave pe-visto">visto ${haceCuanto(x.visto)}</span>`, x && !x.avisos && p.rol !== "invitado" && `<span class="rojo-t">🔕 Sin avisos</span>`].filter(Boolean);
    return partes.length ? `<small class="estado-app">${partes.join(" · ")}</small>` : "";
  };
  const pintarResumen = () => {
    const r = $("#resumen-equipo"); if (!r || !adm) return;
    // v3.37: solo se avisa de quien no tiene avisos activos (la versión se actualiza sola)
    const sin = E.perfiles.filter((p) => est[p.id] && !est[p.id].avisos && p.rol !== "invitado");
    const viejos = E.perfiles.filter((p) => est[p.id] && (!est[p.id].version || est[p.id].version.localeCompare(VERSION_APP, undefined, { numeric: true }) < 0));
    r.innerHTML = (sin.length ? `<details class="plegable aviso-equipo aviso-pl"><summary>🔕 <span><b>${sin.length} ${sin.length === 1 ? "persona" : "personas"} sin avisos</b> · ${esc(sin.map((p) => p.nombre.split(" ")[0]).join(", "))}</span><span class="flecha-pl" aria-hidden="true"></span></summary>
      <p>Pídeles abrir la app en su teléfono y tocar <b>Activar</b> en el aviso de arriba. En iPhone, primero deben instalarla («Agregar a pantalla de inicio»).</p></details>` : "")
      ;
  };
  const pintar = () => {
    const filas = E.perfiles.map((p) => {
      // Pendientes: las que tiene como responsable o como una de las personas de la tarea (igual que al tocar «pendientes»)
      const suyas = E.tareas.filter((t) => asignadaA(t, p.id) && visible(t) && !hecha(t));
      const venc = suyas.filter((t) => t.fecha_limite && t.fecha_limite < h).length;
      const c = cuentas[p.id];
      // Último ingreso: la última vez que abrió la app (la sesión queda abierta, así que la fecha de iniciar sesión casi no cambia)
      const ultima = [c?.ultimo, est[p.id]?.visto].filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b)).pop();
      const estado = !c ? "" : !c.confirmado ? `<span class="etiqueta-estado" style="background:#fde68a">Correo sin confirmar</span>`
        : ultima ? `<span class="suave">último ingreso ${fechaHora(ultima)}</span>` : `<span class="suave">nunca ha entrado</span>`;
      const proys = E.miembros.filter((m) => m.usuario_id === p.id).map((m) => proyecto(m.proyecto_id)?.nombre).filter(Boolean);
      // v3.56: fila limpia (nombre, rol y pendientes); correo, último ingreso y proyectos van en la flecha pequeña
      const extra = [adm && `<span>✉️ ${esc(p.email)}</span>`, adm && estado && `<span>🕘 ${estado}</span>`, proys.length && `<span>🏗️ ${esc(proys.join(" · "))}</span>`].filter(Boolean);
      return `<div class="persona ${adm ? "tocable" : ""}" ${adm ? `data-gestionar="${p.id}"` : ""}>${avatar(p)}
        <div class="info"><div class="pe-l1"><strong>${esc(p.nombre)}</strong>${p.id === E.yo.id ? ` <span class="suave">(tú)</span>` : ""} <span class="rol-chip rol-${p.rol}">${ROLES[p.rol]}</span></div>
          <small class="pe-l2">${adm ? `<a data-ver="${p.id}">${suyas.length} ${suyas.length === 1 ? "pendiente" : "pendientes"}</a>` : `${suyas.length} ${suyas.length === 1 ? "pendiente" : "pendientes"}`}${venc ? ` · <span class="rojo-t">${venc} ${venc === 1 ? "vencida" : "vencidas"}</span>` : ""}${lineaEstado(p).replace(/^<small class="estado-app">(.*)<\/small>$/, " · $1")}</small>
          ${extra.length ? `<div class="persona-extra">${extra.join("")}</div>` : ""}</div>
        ${extra.length ? `<button type="button" class="mas-persona" data-mas-persona aria-label="Ver más datos"><span class="flecha-pl" aria-hidden="true"></span></button>` : ""}
        ${adm ? `<span class="flecha">›</span>` : ""}</div>`;
    }).join("");
    $("#lista-equipo").innerHTML = filas;
  };
  contenido(`${tabsEquipo("equipo")}
    <section class="grupo equipo-info" id="equipo-info"></section>
    <div id="resumen-equipo"></div>
    ${V4 && adm ? `<section class="grupo panel-act" id="panel-actividad">${htmlPanelActividad()}</section>` : ""}
    <section class="grupo" id="lista-equipo"></section>
    ${adm && DRIVE_ON ? `<section class="grupo drive-equipo" id="drive-equipo"></section>` : ""}
    ${adm ? "" : `<button type="button" class="btn actividad-link" id="btn-feriados">📅 Feriados y días no laborables ›</button>`}`);
  pintar(); pintarResumen(); pintarEquipoInfo();
  $("#btn-feriados")?.addEventListener("click", modalFeriados);
  E.repintarEquipo = () => { if (E.vista === "equipo" && $("#lista-equipo")) { pintar(); pintarEquipoInfo(); } };
  sb.rpc("estado_equipo").then(({ data, error }) => {
    if (error || !data) return;  // base sin v3.11
    data.forEach((x) => (est[x.usuario_id] = x)); E.estadoEquipo = est;
    if (E.vista === "equipo" && $("#lista-equipo")) { pintar(); pintarResumen(); }
  });
  if (!adm) return;
  if (DRIVE_ON) pintarDriveEquipo();
  llamarUsuarios("listar").then((r) => { r.usuarios.forEach((u) => (cuentas[u.id] = u)); if (E.vista === "equipo" && $("#lista-equipo")) pintar(); E.cuentas = cuentas; })
    .catch((e) => aviso("No se pudo leer el estado de las cuentas: " + errorTexto(e), true));
}

// v3.37 · Pestañas de Equipo: Personas · Seguimiento · Ajustes (las dos últimas solo para administradores)
// v3.52: pestañas parejas: ícono arriba y nombre abajo, todas del mismo ancho
const etqTab = (v) => { const i = v.indexOf(" "); return `<span class="te-ico">${v.slice(0, i)}</span><span class="te-txt">${v.slice(i + 1)}</span>`; };
function tabsEquipo(act) {
  if (!esAdmin()) return `<div class="segmentado tabs-equipo">${[["equipo", "👥 Personas"], ["actividad", "🕘 Actividad"]].map(([k, v]) => `<a href="#${k}" class="${act === k ? "activo" : ""}">${etqTab(v)}</a>`).join("")}</div>`;
  return `<div class="segmentado tabs-equipo">${[["equipo", "👥 Personas"], ["actividad", "🕘 Actividad"], ["ajustes", "⚙️ Ajustes"]]
    .map(([k, v]) => `<a href="#${k}" class="${act === k ? "activo" : ""}">${etqTab(v)}</a>`).join("")}</div>`;
}
async function vistaAjustes() {
  if (!esAdmin()) { location.hash = "equipo"; return; }
  titulo("Equipo");
  contenido(`${tabsEquipo("ajustes")}
    <button type="button" class="btn actividad-link" id="btn-feriados">📅 Feriados y días no laborables ›</button>
    ${true ? `<section class="grupo uso-plan" id="uso-plan"><div class="spinner chico"></div></section>` : ""}
    ${true ? `<details class="grupo"><summary><strong>💾 Respaldos automáticos</strong> <span class="subt">uno por día, comprimidos, se guardan 14</span></summary><div id="lista-respaldos"><div class="spinner chico"></div></div></details>` : ""}`)
  $("#btn-feriados").addEventListener("click", modalFeriados);
  // Espacio y respaldos: solo el administrador del equipo principal (los respaldos llevan todos los equipos)
  sb.rpc("uso_plan").then(({ data, error }) => { const x = data?.[0], c = $("#uso-plan"); if (!c) return;
    if (error || !x) { c.remove(); $("#lista-respaldos")?.closest("details")?.remove(); } else c.innerHTML = barraUso(x); });
  const { data, error } = await sb.storage.from("respaldos").list("", { limit: 40, sortBy: { column: "name", order: "desc" } });
  const cont = $("#lista-respaldos");
  if (!cont) return;
  cont.innerHTML = error ? `<p class="suave">${esc(errorTexto(error))}</p>` : (data || []).filter((f) => /\.json(\.gz)?$/.test(f.name)).map((f) =>
    `<div class="fila-filtro"><span>💾</span><a data-respaldo="${esc(f.name)}">${esc(f.name)}</a><small class="suave">${fmtTam(f.metadata?.size)}</small></div>`).join("") ||
    `<p class="suave">El primer respaldo se crea esta madrugada (3:00 a. m.).</p>`;
}
// v3.33 · Mi equipo: nombre, cupo (máx. 7) e invitaciones por enlace
async function pintarEquipoInfo() {
  const c = $("#equipo-info"); if (!c) return;
  const eq = E.equipo, n = E.perfiles.length, max = eq?.max_personas || 10, lleno = n >= max, adm = esAdmin();
  c.innerHTML = `<div class="ei-cab"><div><h3>👥 ${esc(eq?.nombre || "Mi equipo")}</h3>
      <small class="suave">${n} de ${max} personas${lleno ? " · <b class='rojo-t'>equipo lleno</b>" : ""}</small></div>
      ${adm ? `<span class="ei-botones"><button type="button" class="btn-icono ei-btn" id="ei-renombrar" aria-label="Cambiar el nombre del equipo" title="Cambiar nombre">✏️</button><button type="button" class="btn primario chico" id="nuevo-usuario">＋ Persona</button></span>` : ""}</div>
    ${adm ? `<details class="plegable ei-plegable"><summary>🔗 Invitar personas<span class="flecha-pl" aria-hidden="true"></span></summary>
      <p class="ayuda">Solo las personas de este equipo ven sus tareas, proyectos y chats.</p>
      <div class="ei-acciones"><button type="button" class="btn primario chico" id="ei-invitar" ${lleno ? "disabled" : ""}>🔗 Crear enlace de invitación</button></div>
      ${lleno ? `<p class="ayuda">El equipo llegó a ${max} personas. Para ampliarlo, escribe al administrador general.</p>` : `<p class="ayuda">Quien abra el enlace y cree su cuenta entra directo a este equipo. Si ya tiene cuenta en otro equipo, se cambia a este.</p>`}
      <div id="ei-lista"></div></details>` : ""}`;
  if (!adm) return;
  $("#nuevo-usuario").onclick = () => modalUsuario();
  $("#ei-renombrar").onclick = async () => {
    const nombre = prompt("Nombre del equipo", eq?.nombre || ""); if (!nombre?.trim()) return;
    const { data, error } = await sb.from("equipos").update({ nombre: nombre.trim().slice(0, 60) }).eq("id", E.yo.equipo_id).select().maybeSingle();
    if (error) return aviso(errorTexto(error), true);
    E.equipo = data || { ...eq, nombre: nombre.trim() }; pintarEquipoInfo();
  };
  $("#ei-invitar").onclick = async () => {
    const { data, error } = await sb.rpc("crear_invitacion");
    if (error) return aviso(errorTexto(error), true);
    await pintarInvitaciones(); compartirInvitacion(data);
  };
  pintarInvitaciones();
}
const enlaceInvitacion = (cod) => `${location.origin}${location.pathname}#unirse/${cod}`;
// v3.94 · Registro real: quién entró, por dónde (enlace o agregada por el admin) y si ya inició sesión
async function pintarInvitaciones() {
  const l = $("#ei-lista"); if (!l) return;
  const [{ data }, { data: ing }] = await Promise.all([
    sb.from("invitaciones").select("*").eq("activa", true).eq("un_uso", false).order("creado", { ascending: false }),
    sb.rpc("ingresos_equipo"),
  ]);
  const gente = ing || [];
  const estado = (p) => p.ultimo_ingreso ? `<span class="ei-ok">✓ Ya entró</span>` : p.confirmado ? `<span class="ei-pend">⏳ Aún no entra</span>` : `<span class="ei-pend">✉️ Falta confirmar su correo</span>`;
  const enlaces = (data || []).map((i) => { const usaron = gente.filter((p) => p.codigo === i.codigo);
    return `<div class="ei-inv"><code>${esc(enlaceInvitacion(i.codigo))}</code>
      <small class="suave">${usaron.length ? `Entraron con este enlace: <b>${usaron.map((p) => esc(p.nombre)).join(", ")}</b>` : "Nadie ha entrado con este enlace todavía"} · creado ${fechaHora(i.creado)}</small>
      <span class="ei-botones"><button type="button" class="btn chico" data-inv-compartir="${i.codigo}">📤 Enviar</button><button type="button" class="btn chico" data-inv-off="${i.codigo}">Desactivar</button></span></div>`; }).join("");
  const COMO = { enlace: "🔗 Con el enlace", agregada: "＋ La agregó el administrador", creador: "⭐ Creó el equipo", otro: "—" };
  const lista = gente.length ? `<h4 class="ei-sub">Quién entró y cómo <span class="cant">${gente.length}</span></h4>
    <div class="ei-gente">${gente.map((p) => `<div class="ei-persona"><div><b>${esc(p.nombre)}</b><small class="suave">${esc(p.email || "")}</small></div>
      <div class="ei-det"><small>${COMO[p.como] || "—"} · ${fechaHora(p.cuando)}</small>${estado(p)}</div></div>`).join("")}</div>` : "";
  l.innerHTML = enlaces + lista;
  l.onclick = async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.invCompartir) return compartirInvitacion(b.dataset.invCompartir);
    if (b.dataset.invOff && confirm("¿Desactivar este enlace? Ya nadie podrá entrar con él.")) {
      const { error } = await sb.from("invitaciones").update({ activa: false }).eq("codigo", b.dataset.invOff);
      if (error) aviso(errorTexto(error), true); else pintarInvitaciones();
    }
  };
}
// Enviar el enlace: compartir del teléfono (WhatsApp, correo…), o copiar y abrir el correo
async function compartirInvitacion(cod) {
  const url = enlaceInvitacion(cod), eq = E.equipo?.nombre || "mi equipo";
  const texto = `Te invito a «${eq}» en la app Tareas. Abre este enlace y crea tu cuenta: ${url}`;
  try { if (navigator.share) { await navigator.share({ title: "Invitación a " + eq, text: texto, url }); return; } } catch (e) { if (e?.name === "AbortError") return; }
  try { await navigator.clipboard.writeText(url); aviso("🔗 Enlace copiado"); } catch {}
  if (confirm("Enlace copiado. ¿Abrir el correo para enviarlo?")) location.href = `mailto:?subject=${encodeURIComponent("Invitación a " + eq + " en la app Tareas")}&body=${encodeURIComponent(texto)}`;
}
// Entró con un enlace de invitación: si es de otro equipo, pregunta si se cambia
async function revisarInvitacion() {
  const cod = invitacionPendiente(); if (!cod) return false;
  const { data } = await sb.rpc("ver_invitacion", { cod });
  const x = data?.[0];
  if (!x?.activa) { olvidarInvitacion(); return false; }
  const { data: mio } = await sb.from("equipos").select("nombre").eq("id", E.yo.equipo_id).maybeSingle();
  if (mio?.nombre === x.equipo) { olvidarInvitacion(); return false; }   // ya es de ese equipo (p. ej. se registró con el enlace)
  olvidarInvitacion();
  if (!confirm(`Te invitaron al equipo «${x.equipo}».\n\n¿Cambiarte a ese equipo? Dejarás de ver las tareas de «${mio?.nombre || "tu equipo actual"}».`)) return false;
  const { error } = await sb.rpc("unirse_equipo", { cod });
  if (error) { alert(errorTexto(error)); return false; }
  location.reload(); return true;
}
// v3.32 · Espacio del plan gratis de Supabase (solo el administrador lo ve)
const tamGrande = (b) => b >= 1073741824 ? `${(b / 1073741824).toFixed(b % 1073741824 ? 1 : 0)} GB` : b >= 1048576 ? `${Math.round(b / 1048576)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
function barraUso(x) {
  const pct = (a, b) => Math.min(100, Math.round((a * 1000) / b) / 10);
  const fila = (nombre, usado, limite) => { const p = pct(usado, limite);
    return `<div class="up-fila ${p >= 70 ? "alto" : ""}"><div class="up-txt"><b>${nombre}</b><span>${tamGrande(usado)} de ${tamGrande(limite)} · ${p} %</span></div><div class="up-barra"><span style="width:${Math.max(1, p)}%"></span></div></div>`; };
  const alto = pct(x.archivos, x.limite_archivos) >= 70 || pct(x.base, x.limite_base) >= 70;
  return `<h3 class="up-tit">📦 Espacio del plan gratis</h3>${fila("Archivos (fotos, PDF y respaldos)", x.archivos, x.limite_archivos)}${fila("Base de datos", x.base, x.limite_base)}
    <p class="ayuda">${alto ? "⚠️ Pasó del 70 %: conviene pasar a Pro ($25 al mes) o liberar espacio." : "Al llegar al 70 % te llega un aviso (una vez por semana)."}</p>`;
}
// ---------- Feriados del equipo: las repeticiones con «Saltar feriados» pasan al siguiente día que cuenta ----------
// Domingo de Pascua (cálculo gregoriano) para ubicar la Semana Santa de cualquier año
function pascua(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return `${y}-${pad(mes)}-${pad(dia)}`;
}
// Asuetos del Código de Trabajo de El Salvador (art. 190). El 3 y 5 de agosto aplican solo en San Salvador.
function feriadosSV(y, agostoCapital = false) {
  const p = pascua(y);
  const f = [[`${y}-01-01`, "Año Nuevo"], [sumarDias(p, -3), "Jueves Santo"], [sumarDias(p, -2), "Viernes Santo"], [sumarDias(p, -1), "Sábado Santo"],
    [`${y}-05-01`, "Día del Trabajo"], [`${y}-05-10`, "Día de la Madre"], [`${y}-06-17`, "Día del Padre"], [`${y}-08-06`, "Fiestas agostinas"],
    [`${y}-09-15`, "Día de la Independencia"], [`${y}-11-02`, "Día de los Difuntos"], [`${y}-12-25`, "Navidad"]];
  if (agostoCapital) f.push([`${y}-08-03`, "Fiestas agostinas (San Salvador)"], [`${y}-08-05`, "Fiestas agostinas (San Salvador)"]);
  return f.sort((a, b) => a[0].localeCompare(b[0]));
}
async function recargarFeriados() {
  const { data, error } = await sb.from("feriados").select("fecha,nombre").order("fecha");
  if (!error && data) { E.feriados = data; indexarFeriados(); }
  return !error;
}
function modalFeriados() {
  const adm = esAdmin(), anio = new Date().getFullYear();
  const proximos = () => (E.feriados || []).filter((x) => x.fecha >= hoy());
  const lista = () => {
    const h = hoy(), ls = (E.feriados || []).filter((x) => x.fecha >= sumarDias(h, -31));
    return ls.map((x) => `<div class="fila-feriado ${x.fecha < h ? "pasado" : ""}"><span class="ff-fecha">${esc(mayus(fecha(x.fecha).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short", year: "numeric" })))}</span>
      <span class="ff-nombre">${esc(x.nombre || "Día no laborable")}</span>${adm ? `<button type="button" class="btn-icono" data-quitar-feriado="${x.fecha}" title="Quitar" aria-label="Quitar">🗑</button>` : ""}</div>`).join("")
      || `<p class="ayuda">Aún no hay feriados registrados.${adm ? " Agrégalos abajo." : " Los registra el administrador."}</p>`;
  };
  const resLista = () => { const n = proximos().length; return n ? `${n} ${n === 1 ? "próximo" : "próximos"}` : "Ninguno"; };
  abrirModal(cabezaModal("📅 Feriados y días no laborables", "Las repeticiones con «Saltar feriados» pasan al siguiente día que cuenta") + `
    <div class="modal-cuerpo"><div class="submenus">
      ${seccionD("lista", "📅 Feriados registrados", `<div id="lista-feriados">${lista()}</div>`, { abierta: true, resumen: resLista() })}
      ${adm ? seccionD("agregar", "➕ Agregar un día", `<form id="form-feriado" class="form-col" autocomplete="off" novalidate>
          <div class="fila"><label>Fecha<input type="date" name="fecha" /></label><label>Nombre<input name="nombre" placeholder="Ej.: Inventario anual" /></label></div>
          <button class="btn primario">Agregar</button></form>`, { resumen: "Un día de la empresa" }) : ""}
      ${adm ? seccionD("sv", "🇸🇻 Feriados de El Salvador", `<p class="ayuda">Código de Trabajo, art. 190: 1 de enero; Jueves, Viernes y Sábado Santo; 1 y 10 de mayo; 17 de junio; 6 de agosto; 15 de septiembre; 2 de noviembre y 25 de diciembre.</p>
          <div class="fila-agregar"><select id="sv-anio" aria-label="Año">${[anio, anio + 1].map((y) => `<option value="${y}" ${y === anio + (new Date().getMonth() >= 10 ? 1 : 0) ? "selected" : ""}>${y}</option>`).join("")}</select>
            <button type="button" class="btn primario chico" id="sv-cargar">Agregar los del año</button></div>
          <label class="check-inline"><input type="checkbox" id="sv-agosto" /> Incluir 3 y 5 de agosto (solo aplican en San Salvador)</label>
          <p class="ayuda" id="sv-vista"></p>`, { resumen: "Agregar los oficiales" }) : ""}
    </div></div>`);
  const repintar = () => { $("#lista-feriados").innerHTML = lista(); resumenSec("lista", resLista()); };
  const vistaSV = () => { const y = +$("#sv-anio").value; const p = pascua(y); $("#sv-vista").textContent = `Semana Santa ${y}: ${fechaCorta(sumarDias(p, -3))} al ${fechaCorta(sumarDias(p, -1))}.`; };
  if (adm) { vistaSV(); $("#sv-anio").onchange = vistaSV; }
  $("#lista-feriados").onclick = async (e) => {
    const b = e.target.closest("[data-quitar-feriado]"); if (!b) return;
    const { error } = await sb.from("feriados").delete().eq("fecha", b.dataset.quitarFeriado);
    if (error) return aviso(errorTexto(error), true);
    await recargarFeriados(); repintar(); aviso("Feriado quitado");
  };
  $("#form-feriado")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!f.fecha.value) { f.fecha.classList.add("campo-error"); return aviso("Elige la fecha.", true); }
    if (!confirmarFechaLejana(f, f.fecha.value)) return;
    const { error } = await sb.from("feriados").upsert({ fecha: f.fecha.value, nombre: f.nombre.value.trim() });
    if (error) return aviso(errorTexto(error), true);
    f.reset(); await recargarFeriados(); repintar(); aviso("📅 Día agregado");
  });
  $("#sv-cargar")?.addEventListener("click", async (e) => {
    const y = +$("#sv-anio").value, filas = feriadosSV(y, $("#sv-agosto").checked).map(([fecha, nombre]) => ({ fecha, nombre }));
    e.target.disabled = true;
    const { error } = await sb.from("feriados").upsert(filas, { onConflict: "equipo_id,fecha", ignoreDuplicates: true });
    e.target.disabled = false;
    if (error) return aviso(errorTexto(error), true);
    await recargarFeriados(); repintar(); aviso(`🇸🇻 Feriados de ${y} agregados`);
  });
}

// ---------- En línea ahora (Realtime Presence) y última conexión ----------
let canalPresencia = null;
function iniciarPresencia() {
  if (canalPresencia || !E.yo || !sb.channel) return;
  const yo = () => ({ dispositivo: dispositivoCorto(), version: VERSION_APP, desde: new Date().toISOString() });
  canalPresencia = sb.channel(`presencia-equipo-${E.yo.equipo_id || "x"}`, { config: { presence: { key: E.yo.id } } });
  canalPresencia.on?.("presence", { event: "sync" }, () => {
    const st = canalPresencia.presenceState?.() || {};
    E.enLinea = new Map(Object.entries(st).filter(([, v]) => v?.length).map(([k, v]) => [k, v[0]]));
    E.repintarEquipo?.(); E.repintarSeguimiento?.(); if (chatDlg.open) { pintarPersonasChat(); repintarMarcas(); }
  });
  canalPresencia.on?.("broadcast", { event: "escribiendo" }, (m) => mostrarEscribiendo(m?.payload));
  canalPresencia.subscribe?.((s) => { if (s === "SUBSCRIBED" && !document.hidden) canalPresencia.track?.(yo()); });
  // Con la app en segundo plano deja de contar como «en línea»
  document.addEventListener("visibilitychange", () => { if (!canalPresencia) return; document.hidden ? canalPresencia.untrack?.() : canalPresencia.track?.(yo()); });
  // Última conexión: se anota cada 2 minutos mientras la app está a la vista
  setInterval(() => { if (!document.hidden) registrarUso(); }, 120000);
}
const haceCuanto = (ts) => { if (!ts) return ""; const m = Math.round((Date.now() - new Date(ts)) / 60000);
  return m < 1 ? "hace un momento" : m < 60 ? `hace ${m} min` : m < 1440 ? `hace ${Math.round(m / 60)} h` : `hace ${Math.round(m / 1440)} ${Math.round(m / 1440) === 1 ? "día" : "días"}`; };

// ---------- Seguimiento (admin): conexión del equipo y lectura de tareas ----------
// Estado de lectura de una persona en una tarea: leída, vio una versión anterior o sin leer
function estadoLectura(t, uid, lecturas) {
  const l = lecturas.get(`${t.id}:${uid}`), cambio = t.cambiado || t.creado;
  if (!l) { const r = E.recep?.get(`${t.id}:${uid}`);
    return r ? { clase: "recibida", txt: `Recibida ${fechaHora(r.recibido)} · aún no la abre`, orden: 0.5, recibido: r.recibido } : { clase: "sin-leer", txt: "Sin recibir", orden: 0 }; }
  if (cambio && l.visto < cambio && t.cambiado_por !== uid) return { clase: "cambio", txt: `Vio antes del cambio de ${fechaHora(cambio)}`, orden: 1, visto: l.visto };
  return { clase: "leida", txt: `Leída ${fechaHora(l.visto)}`, orden: 2, visto: l.visto };
}
async function vistaSeguimiento() {
  // v3.57: «Seguimiento» se unió a «Personas» (conexión y avisos); la lectura de tareas se quitó
  location.hash = "equipo"; return;
  if (!esAdmin()) { location.hash = "inicio"; return; }
  titulo("Equipo");
  const st = E.seg || (E.seg = { filtro: "pendientes", persona: "todos", mias: false });
  contenido(`${tabsEquipo("seguimiento")}<section class="grupo"><h3>🟢 Conexión del equipo</h3><div class="lista-seg" id="seg-personas"><div class="spinner chico"></div></div>
      <p class="ayuda">«En línea» = tiene la app abierta en este momento. La última conexión se anota cada 2 minutos mientras la usan.</p></section>
    <section class="grupo"><h3>📬 Lectura de tareas <span class="cant" id="seg-cant"></span></h3>
      <div class="seg-filtros">
        <div class="seg-estado" id="seg-filtro">${[["pendientes", "Sin leer o con cambios"], ["sin-leer", "Sin leer"], ["cambio", "Con cambios sin ver"], ["leida", "Leídas"], ["todas", "Todas"]]
          .map(([k, v]) => `<button type="button" class="pill ${st.filtro === k ? "activo" : ""}" data-f="${k}">${v}</button>`).join("")}</div>
        <div class="fila"><select id="seg-persona" aria-label="Persona"><option value="todos">Todo el equipo</option>${E.perfiles.filter((p) => p.id !== E.yo.id).map((p) => `<option value="${p.id}" ${st.persona === p.id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select>
          <label class="check-inline"><input type="checkbox" id="seg-mias" ${st.mias ? "checked" : ""} /> Solo las que yo creé o asigné</label></div>
      </div>
      <div id="seg-lista"><div class="spinner chico"></div></div>
      <p class="ayuda">Una tarea cuenta como leída cuando la persona la abre. Si alguien la cambia después (fecha, responsable, descripción, estado…), vuelve a quedar pendiente de ver.</p></section>`);
  let est = {}, lecturas = new Map();
  const pintarPersonas = () => {
    const c = $("#seg-personas"); if (!c) return;
    c.innerHTML = E.perfiles.map((p) => {
      const x = est[p.id], vivo = E.enLinea.get(p.id) || (p.id === E.yo.id ? { dispositivo: dispositivoCorto() } : null);
      const linea = vivo ? `<span class="ok-t">🟢 En línea ahora</span>`
        : x?.visto ? `⚪ Última conexión ${haceCuanto(x.visto)} <span class="suave">(${fechaHora(x.visto)})</span>`
        : `<span class="suave">⚪ Sin registro de conexión todavía</span>`;
      return `<div class="fila-seg">${avatar(p)}<div class="info"><strong>${esc(p.nombre)}${p.id === E.yo.id ? " (tú)" : ""}</strong>
        <small>${linea}${x ? ` · ${x.avisos ? "🔔 avisos activos" : `<span class="rojo-t">🔕 sin avisos</span>`}` : ""}</small></div></div>`;
    }).join("");
  };
  const pintarLista = () => {
    const c = $("#seg-lista"); if (!c) return;
    const filas = [];
    for (const t of E.tareas) {
      if (hecha(t) || t.archivada) continue;
      if (st.mias && t.creado_por !== E.yo.id) continue;
      const personas = asignadosDe(t).filter((u) => u !== E.yo.id && (st.persona === "todos" || u === st.persona));
      if (!personas.length) continue;
      const estados = personas.map((u) => ({ u, ...estadoLectura(t, u, lecturas) }));
      const pasa = st.filtro === "todas" || estados.some((x) => st.filtro === "pendientes" ? x.clase !== "leida" : st.filtro === "sin-leer" ? ["sin-leer", "recibida"].includes(x.clase) : x.clase === st.filtro);
      if (pasa) filas.push({ t, estados, orden: Math.min(...estados.map((x) => x.orden)) });
    }
    filas.sort((a, b) => a.orden - b.orden || (a.t.fecha_limite || "9999").localeCompare(b.t.fecha_limite || "9999"));
    $("#seg-cant").textContent = filas.length || "";
    c.innerHTML = filas.slice(0, 300).map(({ t, estados }) => `<div class="fila-lectura ${claseEstado(t)}" data-abrir-tarea="${t.id}">
        <div class="fl-titulo"><strong>${esc(t.titulo)}</strong><small>${[t.fecha_limite && `📅 ${formatoFecha(t.fecha_limite)}`, proyecto(t.proyecto_id)?.nombre && esc(proyecto(t.proyecto_id).nombre),
          perfil(t.creado_por) && `creada por ${esc(perfil(t.creado_por).nombre.split(" ")[0])}`].filter(Boolean).join(" · ")}</small></div>
        <div class="fl-personas">${estados.map((x) => `<span class="lectura ${x.clase}" title="${esc(x.txt)}">${avatar(perfil(x.u))}<span>${esc(perfil(x.u)?.nombre.split(" ")[0] || "")}
          <em>${x.clase === "leida" ? "✓✓ " + esc(fechaHora(x.visto)) : x.clase === "cambio" ? "✓ vio antes del cambio" : x.clase === "recibida" ? "recibida " + esc(fechaHora(x.recibido)) : "sin recibir"}</em></span></span>`).join("")}</div></div>`).join("")
      || vacio("📬", st.filtro === "pendientes" ? "Todo leído: nadie tiene tareas sin ver." : "No hay tareas con ese filtro.");
  };
  const cargar = async () => {
    const [r1, r2] = await Promise.all([sb.rpc("estado_equipo"), sb.from("lecturas").select("tarea_id,usuario_id,visto").limit(20000)]);
    if (E.vista !== "seguimiento") return;
    (r1.data || []).forEach((x) => (est[x.usuario_id] = x));
    if (r2.error) { $("#seg-lista").innerHTML = `<p class="msg">${esc(errorTexto(r2.error))} · ¿Ya se aplicó la migración v3-14?</p>`; }
    else { lecturas = new Map(r2.data.map((x) => [`${x.tarea_id}:${x.usuario_id}`, x])); pintarLista(); }
    pintarPersonas();
  };
  E.repintarSeguimiento = () => { if (E.vista === "seguimiento") pintarPersonas(); };
  E.recargarLecturas = () => { if (E.vista === "seguimiento") { clearTimeout(E.recargarLecturas.t); E.recargarLecturas.t = setTimeout(cargar, 700); } };
  $("#seg-filtro").onclick = (e) => { const b = e.target.closest("[data-f]"); if (!b) return; st.filtro = b.dataset.f; $$("#seg-filtro .pill").forEach((x) => x.classList.toggle("activo", x === b)); pintarLista(); };
  $("#seg-persona").onchange = (e) => { st.persona = e.target.value; pintarLista(); };
  $("#seg-mias").onchange = (e) => { st.mias = e.target.checked; pintarLista(); };
  pintarPersonas();
  cargar();
}

const DESC_ROL = { admin: "Todo: usuarios, proyectos y tareas", miembro: "Sus tareas y proyectos; crea y asigna", invitado: "Solo ve, comenta y marca lo suyo" };
const pillsRol = (sel = "miembro", bloqueado = false) => `<div class="seg-rol-app">${Object.entries(ROLES).map(([k, v]) =>
  `<label class="opcion-card"><input type="radio" name="rol" value="${k}" ${k === sel ? "checked" : ""} ${bloqueado ? "disabled" : ""}/><span><strong>${v}</strong><small>${DESC_ROL[k]}</small></span></label>`).join("")}</div>`;
const opcionesRol = (sel = "miembro") => Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${v}</option>`).join("");
const listaProyectosCheck = (marcados = new Set()) => E.proyectos.filter((p) => !p.archivado).map((p) =>
  `<label class="check-inline"><input type="checkbox" name="proy" value="${p.id}" ${marcados.has(p.id) ? "checked" : ""}/> <span class="punto" style="background:${esc(p.color)}"></span>${esc(p.nombre)}</label>`).join("") || `<span class="ayuda">No hay proyectos.</span>`;
function modalUsuario() {
  abrirModal(cabezaModal("Nuevo usuario") + `
    <form id="form-usuario" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required placeholder="Ej.: Daniel Vásquez" /></label>
      <label>Rol</label>${pillsRol()}
      <label>Correo<input name="email" type="email" required placeholder="correo@empresa.com" autocomplete="off" /></label>
      <label>Contraseña temporal <span class="ayuda">(mínimo 6; compártela con la persona y pídele que la cambie en su perfil)</span>
        <input name="clave" type="text" required minlength="6" autocomplete="off" /></label>
      ${seccionD("proyectos", "🏗️ Agregar a proyectos", `<p class="ayuda">Opcional. Entra como miembro en los que marques.</p><div class="lista-check">${listaProyectosCheck()}</div>`, { resumen: "Ninguno" })}
      <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Crear usuario</button></div></div>
    </form>`);
  setTimeout(() => $("#form-usuario [name=nombre]")?.focus(), 50);
  $("#form-usuario").addEventListener("change", (e) => { if (e.target.name !== "proy") return;
    const n = $$("[name=proy]:checked", e.target.form).length; resumenSec("proyectos", n ? `${n} ${n === 1 ? "proyecto" : "proyectos"}` : "Ninguno"); });
  $("#form-usuario").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector(".primario");
    btn.disabled = true; btn.textContent = "Creando…";
    try {
      await llamarUsuarios("crear", { nombre: f.nombre.value.trim(), email: f.email.value.trim(), clave: f.clave.value, rol: f.rol.value,
        proyectos: $$("[name=proy]:checked", f).map((x) => x.value) });
      aviso(`✓ Usuario creado: ${f.email.value.trim()}`);
      cerrarModal(); recargar();
    } catch (err) { aviso(errorTexto(err), true); btn.disabled = false; btn.textContent = "Crear usuario"; }
  });
}
function modalGestionar(id) {
  const p = perfil(id); if (!p) return;
  const c = E.cuentas?.[id];
  const yo = id === E.yo.id;
  const filasProy = () => E.proyectos.filter((x) => !x.archivado).map((x) => {
    const m = E.miembros.find((y) => y.proyecto_id === x.id && y.usuario_id === id);
    const r = m ? (m.encargado ? "encargado" : "miembro") : "no";
    return `<div class="eq-fila ${r}" data-pid="${x.id}"><div class="eq-persona"><span class="punto grande" style="background:${esc(x.color)}"></span><div><strong>${esc(x.nombre)}</strong><small>${x.responsable_id === id ? "★ Responsable principal" : "&nbsp;"}</small></div></div>
      <div class="seg-rol">${Object.entries(ROL_EQ).map(([k, v]) => `<button type="button" data-rol-eq="${k}" class="${r === k ? "activo" : ""}" ${k === "encargado" && p.rol === "invitado" ? "disabled" : ""}>${v}</button>`).join("")}</div></div>`;
  }).join("") || `<p class="ayuda">No hay proyectos activos.</p>`;
  const resProys = () => {
    const ms = E.miembros.filter((m) => m.usuario_id === id && proyecto(m.proyecto_id) && !proyecto(m.proyecto_id).archivado), enc = ms.filter((m) => m.encargado).length;
    return ms.length ? `En ${ms.length} ${ms.length === 1 ? "proyecto" : "proyectos"}${enc ? ` · encargado en ${enc}` : ""}` : "En ninguno";
  };
  abrirModal(cabezaModal("👤 Usuario", `${p.nombre} · ${p.email}`) + `
    <div class="modal-cuerpo"><div class="submenus">
      ${seccionD("datos", "📝 Datos", `<form id="form-gestion" class="form-col">
        ${bloqueFoto(p)}
        <label>Nombre<input name="nombre" required value="${esc(p.nombre)}" /></label>
        <label>Rol ${yo ? `<span class="ayuda">(no puedes cambiar tu propio rol)</span>` : ""}</label>${pillsRol(p.rol, yo)}
        <label>Correo<input value="${esc(p.email)}" disabled /></label>
        <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
      </form>`, { abierta: true, resumen: ROLES[p.rol] })}
      ${seccionD("proyectos", "🏗️ Proyectos", `<p class="ayuda">Toca para cambiar su papel en cada proyecto. <strong>Se guarda al instante.</strong></p>
        <div class="lista-eq" id="g-proys">${filasProy()}</div>`, { resumen: resProys() })}
      ${seccionD("seguridad", "🔑 Acceso", `<div class="bloque-campo"><span class="bc-titulo">🔑 Nueva contraseña temporal</span>
          <div class="fila-agregar"><input id="g-clave" type="text" minlength="6" placeholder="Mínimo 6 caracteres" autocomplete="off" /><button type="button" class="btn primario chico" id="g-cambiar-clave">Cambiar</button></div>
          <p class="ayuda">Compártela con la persona y pídele que la cambie en su perfil.</p></div>
        <div class="lista-acciones">
          ${c && !c.confirmado ? `<button type="button" class="accion-fila" id="g-confirmar"><span>✉️</span><span><strong>Confirmar cuenta</strong><small>Su correo no está confirmado; esto le permite entrar ya.</small></span></button>` : ""}
          ${yo ? "" : `<button type="button" class="accion-fila peligro" id="g-eliminar"><span>🗑</span><span><strong>Eliminar a ${esc(p.nombre)}</strong><small>Sus tareas quedan sin asignar y sus comentarios se conservan sin autor.</small></span></button>`}
        </div>`, { resumen: c && !c.confirmado ? `<span class="rojo-t">Correo sin confirmar</span>` : "Contraseña y cuenta" })}
    </div></div>`);
  activarBloqueFoto($("#form-gestion"));
  $("#g-proys").onclick = async (e) => {
    const b = e.target.closest("[data-rol-eq]"); if (!b || b.disabled || b.classList.contains("activo")) return;
    const fila = b.closest(".eq-fila"); fila.classList.add("guardando");
    const ok = await ponerRolEquipo(fila.dataset.pid, id, b.dataset.rolEq);
    $("#g-proys").innerHTML = filasProy(); resumenSec("proyectos", resProys()); if (ok) render();
  };
  $("#form-gestion").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const cambios = { nombre: f.nombre.value.trim() };
      if (!yo) cambios.rol = f.querySelector("[name=rol]:checked")?.value || p.rol;
      const r = await sb.from("perfiles").update(cambios).eq("id", id);
      if (r.error) throw r.error;
      aviso("Cambios guardados"); cerrarModal(); recargar();
    } catch (err) { aviso(errorTexto(err), true); }
  });
  $("#g-cambiar-clave").onclick = async () => {
    const clave = $("#g-clave").value;
    if (clave.length < 6) return aviso("La contraseña debe tener al menos 6 caracteres", true);
    try { await llamarUsuarios("clave", { id, clave }); aviso("🔑 Contraseña cambiada. Compártela con la persona."); $("#g-clave").value = ""; }
    catch (err) { aviso(errorTexto(err), true); }
  };
  $("#g-confirmar")?.addEventListener("click", async () => {
    try { await llamarUsuarios("confirmar", { id }); aviso("✓ Cuenta confirmada; ya puede entrar"); cerrarModal(); render(); }
    catch (err) { aviso(errorTexto(err), true); }
  });
  $("#g-eliminar")?.addEventListener("click", async () => {
    if (!confirm(`¿Eliminar la cuenta de ${p.nombre} (${p.email})? No se puede deshacer.${DRIVE_ON ? "\n\nSi subió archivos a Google Drive desde la app, primero se copian a tu Drive (carpeta «Tareas / Respaldo de " + p.nombre + "»)." : ""}`)) return;
    try { const j = await llamarUsuarios("eliminar", { id });
      aviso(j.respaldo?.copiados ? `Usuario eliminado · ${j.respaldo.copiados} ${j.respaldo.copiados === 1 ? "archivo copiado" : "archivos copiados"} a tu Google Drive («Tareas / Respaldo de ${p.nombre}»)` : "Usuario eliminado");
      cerrarModal(); recargar(); }
    catch (err) { aviso(errorTexto(err), true); }
  });
}

// =====================================================================
//  ENTRADA RÁPIDA (lenguaje natural, sin IA)
// =====================================================================
function proximoDia(nombre) {
  const objetivo = DIAS.indexOf(norm(nombre).replace(/s$/, ""));
  if (objetivo < 0) return null;
  const h = hoy(), hd = fecha(h).getDay();
  return sumarDias(h, (objetivo - hd + 7) % 7);
}
function parsear(texto) {
  let s = ` ${texto} `;
  const r = { etiquetas: [] };
  const quitar = (m) => { s = s.replace(m, " "); };
  let m = s.match(/\s[pP]([1-4])(?=\s)/); if (m) { r.prioridad = +m[1]; quitar(m[0]); }
  r.asignados = []; r.personas = [];
  s = s.replace(/\s\+([^\s#@+]+)/g, (todo, nom) => {
    const q = norm(nom);
    const per = E.perfiles.filter((p) => p.rol !== "invitado").find((p) => norm(p.nombre).split(/\s+/).some((w) => w.startsWith(q)) || norm(p.nombre).replace(/\s+/g, "").startsWith(q));
    if (!per) return todo;
    if (!r.asignados.includes(per.id)) { r.asignados.push(per.id); r.personas.push(per.nombre); }
    return " ";
  });
  m = s.match(/\s#([^\s#@]+)/);
  if (m) { const q = norm(m[1]); const p = E.proyectos.find((p) => norm(p.nombre).replace(/\s+/g, "").startsWith(q)); if (p) { r.proyecto_id = p.id; r.proyecto = p.nombre; quitar(m[0]); } }
  s = s.replace(/\s@([^\s#@]+)/g, (_, e) => { r.etiquetas.push(e); return " "; });
  m = s.match(/\s(?:todos los|cada)\s+(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?)(?=\s)/i);
  if (m) { r.repetir = "semanal"; r.fecha = proximoDia(m[1]); quitar(m[0]); }
  m = s.match(/\s(?:de lunes a viernes|d[ií]as h[aá]biles|entre semana)(?=\s)/i);
  if (m) { r.repetir = "diaria"; r.repetir_dias = "12345"; quitar(m[0]); }
  m = s.match(/\scada\s+(\d{1,3})\s+(d[ií]as?|semanas?|mes(?:es)?|a[ñn]os?)(?=\s)/i);
  if (m && +m[1] > 0) { r.repetir = { d: "diaria", s: "semanal", m: "mensual", a: "anual" }[norm(m[2])[0]]; r.repetir_cada = Math.min(366, +m[1]); quitar(m[0]); }
  if (!r.repetir) for (const [re, v] of [[/\s(cada d[ií]a|diario|diariamente|todos los d[ií]as)(?=\s)/i, "diaria"], [/\s(cada semana|semanal|semanalmente)(?=\s)/i, "semanal"],
    [/\s(cada mes|mensual|mensualmente)(?=\s)/i, "mensual"], [/\s(cada a[ñn]o|anual|anualmente)(?=\s)/i, "anual"]]) {
    m = s.match(re); if (m) { r.repetir = v; quitar(m[0]); break; }
  }
  m = s.match(/\spor\s+(\d+(?:[.,]\d+)?)\s*(min|minutos?|h|hrs?|horas?)(?=\s)/i);
  if (m) { const n = parseFloat(m[1].replace(",", ".")); r.duracion_min = Math.round(/^m/i.test(m[2]) ? n : n * 60); quitar(m[0]); }
  m = s.match(/\s(?:a las\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.\s?m\.|p\.\s?m\.)(?=\s)/i) || s.match(/\s(?:a las\s+)?(\d{1,2}):(\d{2})(?=\s)/i);
  if (m) {
    let hh = +m[1]; const mm = +(m[2] || 0); const ap = (m[3] || "").toLowerCase();
    if (ap.startsWith("p") && hh < 12) hh += 12; if (ap.startsWith("a") && hh === 12) hh = 0;
    if (hh < 24 && mm < 60) { r.hora = `${pad(hh)}:${pad(mm)}`; quitar(m[0]); }
  }
  if (!r.fecha) {
    const fechas = [
      [/\spasado ma[ñn]ana(?=\s)/i, () => sumarDias(hoy(), 2)], [/\sma[ñn]ana(?=\s)/i, () => sumarDias(hoy(), 1)], [/\shoy(?=\s)/i, () => hoy()],
      [/\sen\s+(\d+)\s+d[ií]as(?=\s)/i, (x) => sumarDias(hoy(), +x[1])],
      [/\s(?:el\s+)?(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)(?=\s)/i, (x) => proximoDia(x[1])],
      [/\s(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?=\s)/, (x) => {
        const d = +x[1], mes = +x[2]; let y = x[3] ? +x[3] : new Date().getFullYear(); if (y < 100) y += 2000;
        if (d < 1 || d > 31 || mes < 1 || mes > 12) return null;
        let iso = `${y}-${pad(mes)}-${pad(d)}`; if (!x[3] && iso < hoy()) iso = `${y + 1}-${pad(mes)}-${pad(d)}`; return iso;
      }]];
    for (const [re, f] of fechas) { m = s.match(re); if (m) { const v = f(m); if (v) { r.fecha = v; quitar(m[0]); } break; } }
  }
  if ((r.hora || r.repetir) && !r.fecha) r.fecha = hoy();
  r.titulo = s.replace(/\s+/g, " ").trim();
  return r;
}
function previaRapida() {
  const r = parsear($("#rapida-texto").value);
  if (!$("#rapida-previa")) return;
  const chips = [];
  if (r.fecha) chips.push(`📅 ${formatoFecha(r.fecha)}${r.hora ? " " + r.hora : ""}`);
  else if (r.hora) chips.push(`🕒 ${r.hora}`);
  if (r.duracion_min) chips.push(`⏱ ${fmtDur(r.duracion_min)}`);
  if (r.prioridad) chips.push(PRIORIDADES[r.prioridad]);
  if (r.proyecto) chips.push(`📁 ${r.proyecto}`);
  if (r.personas.length) chips.push(`👤 ${r.personas.join(", ")}`);
  if (r.repetir) chips.push(`🔁 ${textoRepeticion({ repetir: r.repetir, repetir_cada: r.repetir_cada, repetir_dias: r.repetir_dias })}`);
  r.etiquetas.forEach((e) => chips.push(`@${e}`));
  $("#rapida-previa").innerHTML = chips.map((c) => `<span class="chip-p">${esc(c)}</span>`).join("");
}
// Buscador global: escribir busca en todo; desde los resultados se puede crear la tarea
let vistaAntesDeBuscar = "hoy";
$("#rapida-texto").addEventListener("input", (e) => {
  E.busqueda = e.target.value;
  $("#rapida-limpiar").classList.toggle("oculto", !E.busqueda);
  if (E.busqueda.trim()) {
    if (E.vista !== "buscar") { vistaAntesDeBuscar = location.hash.slice(1) || "hoy"; location.hash = "buscar"; }
    else render();
  } else if (E.vista === "buscar") location.hash = vistaAntesDeBuscar;
});
// Dictado por voz: lo dicho se escribe en el buscador y se ofrece «Crear tarea»
(() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, btn = $("#rapida-mic");
  if (!btn) return;
  if (!SR) { btn.remove(); return; }
  let rec = null;
  btn.onclick = () => {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "es-419"; rec.interimResults = true; rec.continuous = false;
    const i = $("#rapida-texto");
    btn.classList.add("escuchando"); $("#rapida").classList.add("despierta");
    rec.onresult = (e) => { i.value = [...e.results].map((r) => r[0].transcript).join(" "); i.dispatchEvent(new Event("input")); };
    rec.onerror = (e) => { if (e.error === "not-allowed") aviso("Permite el micrófono para dictar tareas", true); else if (e.error !== "no-speech" && e.error !== "aborted") aviso("No se pudo usar el dictado: " + e.error, true); };
    rec.onend = () => { btn.classList.remove("escuchando"); rec = null; };
    try { rec.start(); } catch { btn.classList.remove("escuchando"); rec = null; }
  };
})();
$("#rapida-limpiar").onclick = () => { const i = $("#rapida-texto"); i.value = ""; i.dispatchEvent(new Event("input")); };
$("#rapida").addEventListener("submit", (e) => { e.preventDefault(); $("#rapida-texto").blur(); });
async function crearRapida() {
  const inp = $("#rapida-texto"), r = parsear(inp.value);
  if (!r.titulo) return;
  const pid = r.proyecto_id || (E.vista === "proyecto" ? E.proyectoId : null);
  const datos = {
    titulo: r.titulo, prioridad: r.prioridad || 4, proyecto_id: pid, fecha_limite: r.fecha || (E.vista === "hoy" ? hoy() : E.vista === "calendario" ? E.calDia : null),
    hora: r.hora || null, duracion_min: r.duracion_min || null, repetir: r.repetir || "no", repetir_cada: r.repetir_cada || 1, ...(r.repetir_dias ? { repetir_dias: r.repetir_dias } : {}), creado_por: E.yo.id,
    asignado_a: r.asignados[0] || (!["yo", "todos"].includes(filtro()) && perfil(filtro()) ? filtro() : E.yo.id),
  };
  if (!navigator.onLine) {
    datos.id = crypto.randomUUID?.() || ([1e7] + -1e3 + -4e3 + -8e3 + -1e11).replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
    await escribir({ tabla: "tareas", tipo: "insert", datos });
    E.tareas.push({ ...datos, estado: "pendiente", creado: new Date().toISOString() });
    aviso(`✓ Agregada sin conexión: ${r.titulo} · se enviará al volver la señal`);
    inp.value = ""; E.busqueda = ""; $("#rapida-limpiar").classList.add("oculto"); location.hash = vistaAntesDeBuscar; render(); return;
  }
  const { data, error } = await sb.from("tareas").insert(datos).select().single();
  if (error) return aviso(errorTexto(error), true);
  if (r.etiquetas.length) await ponerEtiquetasPorNombre(data.id, r.etiquetas);
  if (r.asignados.length > 1) {
    const q = await sb.from("tarea_asignados").insert(r.asignados.slice(1).map((u) => ({ tarea_id: data.id, usuario_id: u })));
    if (q.error) aviso("No se pudieron agregar todas las personas: " + errorTexto(q.error), true);
  }
  aviso(`✓ Agregada: ${r.titulo}${r.personas.length ? " · asignada a " + r.personas.join(", ") : ""}`);
  inp.value = ""; E.busqueda = ""; $("#rapida-limpiar").classList.add("oculto");
  await cargarTodo(); location.hash = vistaAntesDeBuscar; render();
}
async function ponerEtiquetasPorNombre(tid, nombres) {
  for (const n of nombres) {
    let x = E.etiquetas.find((y) => norm(y.nombre) === norm(n));
    if (!x) {
      const { data, error } = await sb.from("etiquetas").insert({ nombre: n.toLowerCase(), color: colorDe(n) }).select().single();
      if (error) { aviso(errorTexto(error), true); continue; }
      x = data; E.etiquetas.push(x);
    }
    await sb.from("tarea_etiquetas").insert({ tarea_id: tid, etiqueta_id: x.id });
  }
}

// =====================================================================
//  CLICS Y ARRASTRE EN EL CONTENIDO
// =====================================================================
// Agregar actividad en línea (dentro del proyecto)
$("#contenido").addEventListener("submit", async (e) => {
  const f = e.target.closest(".agregar-inline"); if (!f) return;
  e.preventDefault();
  const titulo = f.t.value.trim(); if (!titulo) return;
  const datos = { titulo, proyecto_id: f.dataset.proy, seccion_id: f.dataset.addEtapa || null, prioridad: 4, creado_por: E.yo.id, asignado_a: E.yo.id };
  f.t.value = ""; f.t.focus();
  const { data, error } = await sb.from("tareas").insert(datos).select().single();
  if (error) return aviso(errorTexto(error), true);
  E.tareas.push(data); aviso("✓ Agregada · tócala para asignar o ponerle fecha");
  const foco = f.dataset.addEtapa; render();
  $(`.agregar-inline[data-add-etapa="${foco}"] input`)?.focus();
});
// Deslizar: → completar · ← muestra «Mañana» y «Eliminar»
let suprimirClic = false;
function cerrarBandejas(excepto) {
  $$(".tarea.abierta").forEach((f) => { if (f === excepto) return; f.style.transition = "transform .25s"; f.style.transform = ""; f.classList.remove("abierta"); setTimeout(() => { f.style.transition = ""; f.classList.remove("moviendo"); }, 260); });
}
(() => {
  const c = $("#contenido");
  let fila = null, x0 = 0, y0 = 0, dx = 0, activo = false;
  c.addEventListener("touchstart", (e) => {
    if (document.body.classList.contains("modo-sel")) return;
    const f = e.target.closest(".tarea"); if (!f || e.target.closest("button,a,input,select,textarea") || f.closest(".lista-act")) return;
    fila = f; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; activo = false;
  }, { passive: true });
  c.addEventListener("touchmove", (e) => {
    if (!fila) return;
    const x = e.touches[0].clientX, y = e.touches[0].clientY; dx = x - x0;
    if (!activo) { if (Math.abs(y - y0) > 10 && Math.abs(y - y0) > Math.abs(dx)) { fila = null; return; } if (Math.abs(dx) < 14) return; activo = true; }
    const base = fila.classList.contains("abierta") ? -176 : 0;
    const v = Math.max(-240, Math.min(140, base + dx));
    fila.style.transform = `translateX(${v}px)`; fila.classList.add("moviendo");
    fila.classList.toggle("desliza-der", v > 0); fila.classList.toggle("listo", v > 90);
  }, { passive: true });
  c.addEventListener("touchend", () => {
    if (!fila) return;
    const f = fila, d = dx, fue = activo, estaba = f.classList.contains("abierta"); fila = null;
    if (!fue) return;
    suprimirClic = true; setTimeout(() => (suprimirClic = false), 400);
    const t = tarea(f.dataset.id);
    const total = (estaba ? -176 : 0) + d;
    f.style.transition = "transform .3s cubic-bezier(.34,1.3,.6,1)";
    setTimeout(() => { f.style.transition = ""; f.classList.remove("desliza-der", "listo"); if (!f.classList.contains("abierta")) f.classList.remove("moviendo"); }, 320);
    if (!t || !puedeEditar(t)) { f.style.transform = ""; f.classList.remove("abierta"); return; }
    if (total > 90) { f.style.transform = ""; f.classList.remove("abierta"); navigator.vibrate?.(15); return archivarConDeshacer(t.id); }
    if (total < -70) { cerrarBandejas(f); f.classList.add("abierta"); f.style.transform = "translateX(-176px)"; navigator.vibrate?.(8); return; }
    f.style.transform = ""; f.classList.remove("abierta");
  });
})();
$("#contenido").addEventListener("click", async (e) => {
  if (suprimirClic) return;
  const q = (s) => e.target.closest(s);
  const accD = q("[data-desliza]");
  const avs = q("[data-av]");
  if (avs) { e.stopPropagation(); return popEstado(avs.dataset.av, avs); }
  const mas = q("[data-mas]");
  if (mas) { e.stopPropagation(); const fila = mas.closest(".tarea");
    $$(".tarea.info-abierta").forEach((x) => x !== fila && x.classList.remove("info-abierta"));   // v3.65: solo una abierta a la vez
    fila?.classList.toggle("info-abierta"); return; }
  if (accD) { e.stopPropagation(); const id = accD.closest(".tarea").dataset.id; cerrarBandejas();
    return accD.dataset.desliza === "eliminar" ? eliminarConDeshacer(id) : posponer([id], 1); }
  if ($(".tarea.abierta")) { cerrarBandejas(); return; }
  const ch = q("[data-chat]");
  if (ch) { e.stopPropagation(); return abrirChat(tarea(ch.dataset.chat)); }
  let el;
  if ((el = q("[data-equipo]"))) { e.preventDefault(); e.stopPropagation(); return hojaEquipo(el.dataset.equipo); }
  if ((el = q("[data-etapa]"))) { e.stopPropagation(); return hojaEtapa(el.dataset.etapa, el.dataset.tab || "actividades"); }
  if ((el = q("[data-ver-completados]"))) { const [pid, sid] = el.dataset.verCompletados.split("|"); E.fc = { ...E.fc, proyecto: pid, etapa: sid || "", tipo: "todo", periodo: "todo" }; location.hash = "completadas"; return; }
  if ((el = q("[data-fc]"))) { E.fc = { ...E.fc, [el.dataset.fc]: el.dataset.v }; return render(); }
  if ((el = q("[data-restaurar]"))) { e.stopPropagation(); return archivarConDeshacer(el.dataset.restaurar, false); }
  if ((el = q("[data-lista]"))) { E.lista = el.dataset.lista; return render(); }
  if ((el = q("[data-abrir-filtros]"))) return hojaFiltros();
  if ((el = q("[data-quitar-filtro]"))) { const k = el.dataset.quitarFiltro; if (k === "persona") E.persona = "yo"; else if (k === "agrupar") ponerAgrupar("fecha"); else if (k === "orden") { ponerOrdenLista("entrega"); ponerLejanasPrimero(false); } else E.extras.delete(k); guardarExtras(); return render(); }
  if ((el = q("[data-cerrar-etapa]"))) { e.stopPropagation(); return alternarCierreEtapa(el.dataset.cerrarEtapa); }
  if ((el = q("[data-reporte]"))) return abrirReporte(el.dataset.reporte);
  if ((el = q("[data-hoy-agrupar]"))) { try { localStorage.setItem("hoy-agrupar", el.dataset.hoyAgrupar); } catch {} return render(); }
  if ((el = q("[data-resumen-dia]"))) return modalResumenDia();
  if ((el = q("[data-resumen-semana]"))) return modalResumenSemana();
  if ((el = q("[data-crear-sug]"))) return crearDesdeSugerencia(el.dataset.crearSug);
  if ((el = q("[data-descartar-sug]"))) return marcarSugerencia(el.dataset.descartarSug, "descartada");
  if ((el = q("[data-restaurar-sug]"))) return marcarSugerencia(el.dataset.restaurarSug, "nueva");
  if ((el = q("[data-posponer-vencidas]"))) {
    return elegirVencidas(+el.dataset.posponerVencidas);
  }
  if ((el = q("[data-editar-proy]"))) { e.preventDefault(); e.stopPropagation(); return modalProyecto(proyecto(el.dataset.editarProy), el.dataset.tab || "general"); }
  if ((el = q("[data-check]"))) { e.stopPropagation(); return avanzarEstado(el.dataset.check); }
  if ((el = q("[data-gestionar]")) && !q("[data-ver]")) return modalGestionar(el.dataset.gestionar);
  if ((el = q("[data-ver]"))) { E.persona = el.dataset.ver; E.lista = "todas"; location.hash = "inicio"; return render(); }
  if ((el = q("[data-accion]"))) {
    const a = el.dataset.accion;
    if (a === "avisos") return activarAvisos();
    if (a === "nuevo-filtro") return modalFiltro();
    if (a === "nueva-etiqueta") return modalEtiqueta();
  }
  if ((el = q("[data-editar-filtro]"))) return modalFiltro(E.filtros.find((f) => f.id === el.dataset.editarFiltro));
  if ((el = q("[data-editar-etq]"))) { e.stopPropagation(); return modalEtiqueta(etiqueta(el.dataset.editarEtq)); }
  if ((el = q("[data-ver-etq]"))) { location.hash = "f/e-" + el.dataset.verEtq; return; }
  if ((el = q("[data-modo-proy]"))) { E.modoProy = el.dataset.modoProy; return render(); }
  if ((el = q("[data-filtro-gp]"))) { E.filtroGestion = el.dataset.filtroGp; return render(); }
  if ((el = q("[data-gp]"))) return accionProyecto(el.dataset.gp, el.dataset.pid);
  if ((el = q("[data-borrar-plantilla]"))) {
    if (!confirm("¿Eliminar esta plantilla?")) return;
    const { error } = await sb.from("plantillas").delete().eq("id", el.dataset.borrarPlantilla);
    return error ? aviso(errorTexto(error), true) : recargar();
  }
  if ((el = q("[data-respaldo]"))) {
    const nombre = el.dataset.respaldo;
    if (!nombre.endsWith(".gz")) {
      const { data, error } = await sb.storage.from("respaldos").createSignedUrl(nombre, 300, { download: true });
      return error ? aviso(errorTexto(error), true) : window.open(data.signedUrl, "_blank");
    }
    // v3.32: los respaldos vienen comprimidos; se descomprimen aquí y se baja el .json de siempre
    try {
      const { data, error } = await sb.storage.from("respaldos").download(nombre);
      if (error) throw error;
      const txt = await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).blob();
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([txt], { type: "application/json" }));
      a.download = nombre.replace(/\.gz$/, ""); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (err) { aviso("No se pudo descargar el respaldo: " + errorTexto(err), true); }
    return;
  }
  if ((el = q("[data-abrir-tarea]"))) return modalTarea(tarea(el.dataset.abrirTarea));
  if ((el = q("[data-pest]"))) { E.pestañaProy = el.dataset.pest; return render(); }
  if ((el = q("[data-cal-modo]"))) { E.calModo = el.dataset.calModo; if (E.calModo === "mes") E.calMes = (E.calDia || hoy()).slice(0, 7); return render(); }
  if ((el = q("[data-mes]"))) {
    const n = +el.dataset.mes;
    if (n === 0) { E.calMes = hoy().slice(0, 7); E.calDia = hoy(); }
    else { const [y, m] = E.calMes.split("-").map(Number); E.calMes = isoLocal(new Date(y, m - 1 + n, 1)).slice(0, 7); }
    return render();
  }
  if ((el = q("[data-semana]"))) { const n = +el.dataset.semana; E.calDia = n === 0 ? hoy() : sumarDias(E.calDia || hoy(), 7 * n); E.calSemana = lunesDe(E.calDia); E.calMes = E.calDia.slice(0, 7); return render(); }
  if ((el = q("[data-nueva-fecha]"))) return modalTarea(null, { fecha_limite: el.dataset.nuevaFecha });
  if ((el = q("[data-nueva-seccion]"))) return modalTarea(null, { proyecto_id: E.proyectoId, seccion_id: el.dataset.nuevaSeccion || null });
  if ((el = q("[data-g]"))) {
    const [tipo, id] = el.dataset.g.split(":");
    if (tipo === "proyecto") location.hash = "p/" + id; else if (tipo === "tarea") modalTarea(tarea(id));
    return;
  }
  if ((el = q(".chip[data-id], .bloque[data-id], .tarjeta-t[data-id]"))) { e.stopPropagation(); return modalTarea(tarea(el.dataset.id)); }
  if ((el = q("[data-sem-dia]")) && !esInvitado()) {
    const rect = el.getBoundingClientRect(), min = Math.round((((e.clientY - rect.top) / ALTO) * 60 + HORA_INI * 60) / 30) * 30;
    return modalTarea(null, { fecha_limite: el.dataset.semDia, hora: `${pad(Math.floor(min / 60))}:${pad(min % 60)}`, duracion_min: 60 });
  }
  if ((el = q("[data-dia]"))) { E.calDia = el.dataset.dia; E.calMes = E.calDia.slice(0, 7); E.calSemana = lunesDe(E.calDia); return render(); }
  if ((el = q(".tarea"))) modalTarea(tarea(el.dataset.id));
});
$("#contenido").addEventListener("change", async (e) => {
  const ep = e.target.closest("[data-estado-proy]");
  if (ep) {
    const { error } = await sb.from("proyectos").update({ estado: ep.value }).eq("id", ep.dataset.estadoProy);
    if (error) aviso(errorTexto(error), true); else aviso("Estado: " + ESTADOS_PROY[ep.value]);
    return recargar();
  }
  const sel = e.target.closest("[data-rol]");
  if (!sel) return;
  const { error } = await sb.from("perfiles").update({ rol: sel.value }).eq("id", sel.dataset.rol);
  if (error) aviso(errorTexto(error), true); else aviso("Rol actualizado");
  recargar();
});
// Arrastrar tarjetas del tablero entre columnas
$("#contenido").addEventListener("dragstart", (e) => { const c = e.target.closest(".tarjeta-t"); if (c) { e.dataTransfer.setData("text/plain", c.dataset.id); c.classList.add("arrastrando"); } });
$("#contenido").addEventListener("dragend", (e) => e.target.closest(".tarjeta-t")?.classList.remove("arrastrando"));
$("#contenido").addEventListener("dragover", (e) => { const col = e.target.closest(".columna"); if (col) { e.preventDefault(); $$(".columna.sobre").forEach((c) => c !== col && c.classList.remove("sobre")); col.classList.add("sobre"); } });
$("#contenido").addEventListener("dragleave", (e) => { const col = e.target.closest(".columna"); if (col && !col.contains(e.relatedTarget)) col.classList.remove("sobre"); });
$("#contenido").addEventListener("drop", async (e) => {
  const col = e.target.closest(".columna"); if (!col) return;
  e.preventDefault(); col.classList.remove("sobre");
  const t = tarea(e.dataTransfer.getData("text/plain")), sid = col.dataset.col || null;
  if (!t || (t.seccion_id || null) === sid) return;
  t.seccion_id = sid; render();
  const { error } = await sb.from("tareas").update({ seccion_id: sid }).eq("id", t.id);
  if (error) { aviso(errorTexto(error), true); recargar(); } else aviso("Movida a " + (seccion(sid)?.nombre || "Sin fase"));
});

// v3.34: botón rápido de estado · 1 toque: en progreso · 2 toques: completada (si ya está hecha, la reabre)
async function avanzarEstado(id) {
  const t = tarea(id); if (!t) return;
  if (hecha(t) || t.estado === "en_progreso") return alternarCompleta(id);
  const antes = t.estado; t.estado = "en_progreso"; render();
  try {
    const r = await escribir({ tabla: "tareas", tipo: "update", ids: [id], datos: { estado: "en_progreso" } });
    aviso("▶ En progreso · toca otra vez para completarla" + (r.enCola ? " · se enviará al volver la señal" : ""));
  } catch (err) { t.estado = antes; render(); aviso(errorTexto(err), true); }
}
async function alternarCompleta(id) {
  const t = tarea(id);
  if (!t) return;
  const antes = t.estado;
  t.estado = hecha(t) ? "pendiente" : "completada";
  t.completada_en = hecha(t) ? new Date().toISOString() : null;
  render();
  let res;
  try { res = await escribir({ tabla: "tareas", tipo: "update", ids: [id], datos: { estado: t.estado } }); }
  catch (error) { t.estado = antes; render(); return aviso(errorTexto(error), true); }
  aviso((hecha(t) ? (t.repetir !== "no" && !res.enCola ? "✓ Completada · se programó la siguiente 🔁" : "✓ Tarea completada") : "Tarea reabierta") + (res.enCola ? " · se enviará al volver la señal" : ""));
  // Al reabrir, la base quita la repetición que se había programado: se recarga para verlo
  if (!res.enCola && (t.repetir !== "no" || !hecha(t))) recargar();
}

// =====================================================================
//  RECORDATORIOS PUSH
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
$("#banner-avisos").addEventListener("click", (e) => { if (e.target.closest("[data-accion=avisos]")) activarAvisos(); });
const esInstalada = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const versionIOS = () => { const m = navigator.userAgent.match(/OS (\d+)_(\d+)/); return m ? [+m[1], +m[2]] : []; };
// Las notificaciones deben estar siempre activas: si hay permiso se suscribe sola;
// si no, queda un aviso fijo arriba hasta activarlas.
function bannerAvisos(estado) {
  const b = $("#banner-avisos"); if (!b) return;
  const ios = /iPhone|iPad/.test(navigator.userAgent);
  const textos = {
    pedir: ["🔔 Activa las notificaciones", "Te avisamos al instante cuando te asignen una tarea, cuando cambien algo de tus tareas (fecha, hora, etapa…), cuando las terminen y cuando comenten.", "Activar"],
    bloqueado: ["🔕 Notificaciones bloqueadas", ios ? "Actívalas en Ajustes del iPhone → Notificaciones → Tareas." : "Actívalas desde el candado 🔒 junto a la dirección del navegador → Notificaciones → Permitir.", ""],
    instalar: ["📲 Instala la app para recibir avisos", "En iPhone: botón Compartir → «Agregar a pantalla de inicio» y abre Tareas desde ese ícono.", ""],
    ios_viejo: ["🔕 Tu iPhone no permite avisos todavía", `Tienes iOS ${versionIOS().join(".")}. Los avisos de apps web necesitan iOS 16.4 o más nuevo: Ajustes → General → Actualización de software.`, ""],
    sin_push: ["🔕 Este iPhone no está dejando activar avisos", `Revisa Ajustes → Apps → Safari → Avanzado → Funciones (Feature Flags): activa «Notifications» y «Push API». Luego cierra y abre la app. <span class="diag">Detalle: iOS ${versionIOS().join(".") || "?"} · instalada ${esInstalada() ? "sí" : "no"} · SW ${"serviceWorker" in navigator ? "sí" : "no"} · Push ${"PushManager" in window ? "sí" : "no"} · Notif ${"Notification" in window ? "sí" : "no"}</span>`, ""],
  };
  const t = textos[estado];
  b.classList.toggle("oculto", !t);
  if (!t) return;
  b.innerHTML = `<div><strong>${t[0]}</strong><small>${t[1]}</small></div>${t[2] ? `<button class="btn primario chico" data-accion="avisos">${t[2]}</button>` : ""}`;
}
async function revisarAvisos() {
  const btn = $("#btn-avisos");
  if (!pushSoportado() || !CONFIG.VAPID_PUBLIC_KEY) {
    if (btn) btn.textContent = "🔕 Avisos no disponibles aquí";
    if (!/iPhone|iPad/.test(navigator.userAgent)) return bannerAvisos(null);
    const [ma, mi] = versionIOS();
    if (ma && (ma < 16 || (ma === 16 && mi < 4))) return bannerAvisos("ios_viejo");
    return bannerAvisos(esInstalada() ? "sin_push" : "instalar");
  }
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (Notification.permission === "granted" && !sub) {
    try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(CONFIG.VAPID_PUBLIC_KEY) }); } catch {}
  }
  if (Notification.permission === "granted" && sub) {
    if (btn) { btn.textContent = "🔔 Notificaciones activas"; btn.classList.add("activo"); }
    guardarSuscripcion(sub); bannerAvisos(null);
  } else {
    if (btn) { btn.textContent = Notification.permission === "denied" ? "🔕 Avisos bloqueados" : "🔕 Activar notificaciones"; btn.classList.remove("activo"); }
    bannerAvisos(Notification.permission === "denied" ? "bloqueado" : "pedir");
  }
}
async function activarAvisos() {
  if (!pushSoportado()) {
    const ios = /iPhone|iPad/.test(navigator.userAgent);
    return aviso(ios ? "En iPhone/iPad: primero agrega la app a la pantalla de inicio (Compartir → Agregar a inicio) y ábrela desde ahí." : "Este navegador no permite avisos. Usa Chrome, Edge o Firefox.", true);
  }
  if ($("#btn-avisos")?.classList.contains("activo")) {
    const reg = await navigator.serviceWorker.ready;
    reg.showNotification("🔔 Prueba de recordatorio", { body: "Así te llegarán los avisos de tus tareas.", icon: "icon-192.png", badge: "icon-192.png" });
    return aviso("Te envié una notificación de prueba");
  }
  const permiso = await Notification.requestPermission();
  if (permiso !== "granted") return aviso("Permiso denegado. Actívalo en la configuración del navegador (ícono 🔒 junto a la dirección).", true);
  try {
    const reg = await navigator.serviceWorker.ready;
    // v3.95: si el servicio de avisos de Google falla («push service error»), se limpia y se reintenta 2 veces antes de rendirse
    const suscribir = () => reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(CONFIG.VAPID_PUBLIC_KEY) });
    let sub = await reg.pushManager.getSubscription();
    for (let intento = 0; !sub; intento++) {
      try { sub = await suscribir(); }
      catch (e) {
        if (intento >= 2 || !/push service|AbortError|registration failed/i.test(`${e?.name} ${e?.message}`)) throw e;
        try { await (await reg.pushManager.getSubscription())?.unsubscribe(); } catch {}
        await new Promise((r) => setTimeout(r, 1500 * (intento + 1)));
      }
    }
    const error = await guardarSuscripcion(sub);
    if (error) throw error;
    aviso("🔔 Notificaciones activadas en este dispositivo");
    reg.showNotification("🔔 Notificaciones activadas", { body: "Te avisaremos de asignaciones, tareas y etapas terminadas, comentarios y recordatorios.", icon: "icon-192.png" });
  } catch (err) {
    const servicio = /push service|registration failed/i.test(`${err?.name} ${err?.message}`);
    aviso(servicio && /Android/i.test(navigator.userAgent)
      ? "Este teléfono no logra conectarse con el servicio de avisos de Google. Prueba: cambiar de Wi-Fi a datos (o al revés), actualizar «Servicios de Google Play» y quitar el ahorro de batería a Chrome. Luego toca otra vez «Activar notificaciones»."
      : "No se pudo activar: " + errorTexto(err) + (navigator.brave ? " (En Brave: Configuración → Privacidad → activa «Usar servicios de Google para mensajes push»)" : ""), true);
  }
  revisarAvisos();
  if (E.vista === "panel") render();
}

// =====================================================================
//  MODALES
// =====================================================================
const modal = $("#modal");
let modalTareaId = null;
// Hilos de comentarios: { tarea_id } o { proyecto_id, seccion_id } (seccion_id null = proyecto general).
// Puede haber dos a la vez (la página del proyecto y una ventana encima): cada caja trabaja solo con lo suyo.
const claveHilo = (r) => r ? (r.tarea_id ? "t:" + r.tarea_id : `p:${r.proyecto_id}:${r.seccion_id || ""}${r.todos ? ":todos" : ""}`) : "";
const formComentarioHTML = (ph = "Escribe un comentario o avance…") => `<form class="nuevo-comentario" autocomplete="off">
      <textarea name="texto" placeholder="${ph}" style="min-height:60px" aria-label="Comentario"></textarea>
      <div class="previa oculto"></div>
      <div class="acciones"><label class="adjuntar">📎 Adjuntar foto o archivo<input type="file" name="archivo" /></label><button class="btn primario chico" type="submit">Enviar</button></div>
    </form>`;
const listaComentariosHTML = (estilo = "") => `<div class="lista-comentarios" ${estilo}><div class="spinner chico"></div></div>`;
// Conecta la caja de comentarios que está dentro de «raiz» (por defecto, la ventana abierta)
function activarHilo(ref, raiz = $("#modal-cuerpo")) {
  const lista = $(".lista-comentarios", raiz), fc = $("form.nuevo-comentario", raiz);
  if (lista) { lista.dataset.hilo = claveHilo(ref); lista.hilo = ref; cargarHilo(ref, lista); }
  if (!fc || fc.hilo) return;
  fc.hilo = ref;
  fc.archivo.addEventListener("change", () => mostrarPrevia(fc));
  fc.addEventListener("submit", (e) => { e.preventDefault(); enviarComentario(ref, fc, lista); });
}
function mostrarPrevia(fc) {
  const file = fc.archivo.files[0], pv = $(".previa", fc); if (!pv) return;
  if (!file) { pv.classList.add("oculto"); pv.innerHTML = ""; return; }
  pv.classList.remove("oculto");
  pv.innerHTML = (file.type.startsWith("image/") ? `<img class="vista-previa" src="${URL.createObjectURL(file)}" alt="" />` : `<span class="archivo">📄 ${esc(file.name)} <small>${fmtTam(file.size)}</small></span>`)
    + `<button type="button" class="btn-icono quitar-adjunto" title="Quitar el adjunto" aria-label="Quitar el adjunto">✕</button>`;
}
// v3.45: con cualquier ventana abierta, la pantalla de atrás queda quieta (en iPhone se arrastraba al deslizar)
(() => {
  let y = 0;
  const revisar = () => {
    const abierta = [...document.querySelectorAll("dialog")].some((d) => d.open);
    const b = document.body;
    if (abierta && !b.classList.contains("fondo-quieto")) { y = scrollY; b.style.top = -y + "px"; b.classList.add("fondo-quieto"); }
    else if (!abierta && b.classList.contains("fondo-quieto")) { b.classList.remove("fondo-quieto"); b.style.top = ""; scrollTo(0, y); }
  };
  new MutationObserver(revisar).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
})();
function abrirModal(html) { $("#modal-cuerpo").innerHTML = html; if (!modal.open) modal.showModal(); }
function cerrarModal() { modal.close(); }
// El evento "close" llega después; si ya se abrió otro modal, no se borra
modal.addEventListener("close", () => { if (!modal.open) { modalTareaId = null; $("#modal-cuerpo").innerHTML = ""; } setTimeout(() => { try { pintarFranjaPendientes(); if ($(".et-nueva") && !modal.open && !document.body.matches(".modo-sel, .modo-orden")) render(); } catch {} }, 250); });
modal.addEventListener("click", (e) => { if (e.target === modal) cerrarModal(); });
const PALETA = ["#ffb300", "#f97316", "#ef4444", "#ec4899", "#8b5cf6", "#3b82f6", "#06b6d4", "#10b981", "#84cc16", "#64748b"];
const selectorColor = (valor = "#ffb300") => `<div class="colores">${PALETA.map((c) => `<label class="color-op" style="--c:${c}"><input type="radio" name="color_op" value="${c}" ${valor.toLowerCase() === c ? "checked" : ""}/><span></span></label>`).join("")}
  <label class="color-op libre" title="Otro color"><input type="color" name="color" value="${esc(valor)}" /></label></div>`;
const pillsRadio = (name, obj, sel) => `<div class="seg-estado">${Object.entries(obj).map(([k, v]) => `<label class="opcion-seg"><input type="radio" name="${name}" value="${k}" ${String(k) === String(sel) ? "checked" : ""}/><span>${v}</span></label>`).join("")}</div>`;
// Sincroniza las muestras de color con el selector libre en cualquier ventana
document.addEventListener("change", (e) => {
  const f = e.target.form; if (!f) return;
  if (e.target.name === "color_op" && f.color) f.color.value = e.target.value;
  if (e.target.name === "color" && e.target.type === "color") $$("[name=color_op]", f).forEach((x) => (x.checked = false));
});
const cabezaModal = (t, sub = "") => `<div class="modal-cabeza"><div class="mc-titulos"><h3>${t}</h3>${sub ? `<small>${esc(sub)}</small>` : ""}</div><button class="btn-icono" type="button" data-cerrar aria-label="Cerrar">✕</button></div>`;
// Submenús de las ventanas: un encabezado (con lo elegido a la derecha) que se despliega al tocarlo
const seccionD = (clave, titulo, cuerpo, { abierta = false, resumen = "" } = {}) =>
  `<details class="sd" data-sec="${clave}" ${abierta ? "open" : ""}><summary><span class="sd-t">${titulo}</span><span class="sd-r" data-resumen="${clave}">${resumen}</span></summary><div class="sd-c">${cuerpo}</div></details>`;
const resumenSec = (clave, html) => { const x = $(`#modal-cuerpo [data-resumen="${clave}"]`); if (x) x.innerHTML = html; };
// Abre un submenú y lo muestra (para abrir una ventana en una parte concreta o señalar un error)
function abrirSeccion(clave, el = null) {
  const d = $(`#modal-cuerpo details.sd[data-sec="${clave}"]`); if (!d) return;
  d.open = true;
  setTimeout(() => (el || d).scrollIntoView({ behavior: "smooth", block: el ? "center" : "start" }), 60);
}
const abrirPadre = (el) => { const d = el?.closest("details"); if (d) d.open = true; };
const propF = (etq, campo) => `<div class="prop"><span class="prop-l">${etq}</span><div class="prop-c">${campo}</div></div>`;
const btnLimpiar = (campo, txt) => `<button type="button" class="btn-icono limpiar-campo" data-limpiar="${campo}" title="${txt}" aria-label="${txt}">✕</button>`;
// Botones ✕ que vacían un campo (hora, fechas opcionales) en cualquier ventana
$("#modal-cuerpo").addEventListener("click", (e) => {
  const b = e.target.closest("[data-limpiar]"); if (!b) return;
  const campo = b.closest("form")?.elements[b.dataset.limpiar]; if (!campo) return;
  campo.value = ""; campo.dispatchEvent(new Event("change", { bubbles: true }));
});
$("#modal-cuerpo").addEventListener("click", (e) => { if (e.target.closest("[data-cerrar]")) cerrarModal(); });
$("#modal-cuerpo").addEventListener("click", (e) => {
  const men = e.target.closest("[data-abrir-mencion]"); if (men) { e.preventDefault(); return abrirMencion(men.dataset.abrirMencion); }
  const imp = e.target.closest("[data-imprimir-tarea]");
  if (imp) { imprimirTareas([imp.dataset.imprimirTarea], { formato: "detalle", chat: true, historial: true, constancia: true, filtros: "Tarea individual" }); return; }
  if (e.target.closest("[data-editar-tarea]")) {
    // v3.42: solo «✏️ Editar» habilita los cambios; el nombre se edita aquí junto con lo demás
    $("#modal-cuerpo").classList.remove("modo-ver");
    const i = $("#form-tarea [name=titulo]");
    if (i) { i.classList.remove("oculto"); $("#modal-cuerpo .mc-titulos")?.classList.add("editando"); ajustarAlto(i); }
    $("#modal-cuerpo .modal-cuerpo")?.scrollTo({ top: 0, behavior: "smooth" }); return;
  }
  if (!e.target.closest("[data-editar-titulo]")) return;
  const i = $("#form-tarea [name=titulo]"); if (!i) return;
  $("#modal-cuerpo").classList.remove("modo-ver");
  i.classList.remove("oculto"); $("#modal-cuerpo .mc-titulos")?.classList.add("editando"); ajustarAlto(i); i.focus(); i.select();
});
$("#modal-cuerpo").addEventListener("click", (e) => { if (e.target.closest("[data-posponer-modal]") && modalTareaId) { const id = modalTareaId; cerrarModal(); posponer([id], 1); } });

// ---------- Tarea ----------
function modalTarea(t = null, valores = {}) {
  if (!t && esInvitado()) return aviso("Los invitados no pueden crear tareas.", true);
  const nueva = !t;
  const editaTodo = esAdmin() || nueva || t.creado_por === E.yo.id || esEncargado(t.proyecto_id);
  const editaExtras = nueva || puedeEditar(t);
  const puedeBorrar = !nueva && (esAdmin() || t.creado_por === E.yo.id || esEncargado(t.proyecto_id));
  const puedeEstado = !nueva && puedeEditar(t);
  modalTareaId = t?.id || null;
  const def = t || {
    titulo: "", descripcion: "", prioridad: 4, repetir: "no", hora: null, duracion_min: null,
    proyecto_id: E.vista === "proyecto" ? E.proyectoId : null, seccion_id: null,
    fecha_limite: E.vista === "hoy" ? hoy() : E.vista === "calendario" ? E.calDia : null, fecha_inicio: null,
    asignado_a: !["yo", "todos"].includes(filtro()) && perfil(filtro()) ? filtro() : E.yo.id, ...valores,
  };
  // Etiquetas y recordatorios "en espera" para tareas nuevas
  const pend = { etiquetas: new Set(nueva ? (valores.etiquetas || []) : etiquetasDe(t.id).map((x) => x.id)), recs: nueva ? [] : null,
    personas: nueva ? [def.asignado_a, ...(valores.extras || [])].filter(Boolean) : asignadosDe(t) };

  const rd = normRep(def.repetir, def.repetir_cada);
  // «De lunes a viernes» (antes una unidad aparte) = días con L M M J V marcados
  let diasRep = normDias(def.repetir_dias);
  if (rd.repetir === "habil") { rd.repetir = "diaria"; diasRep = diasRep || "12345"; }
  const feriadosRep = def.repetir_feriados !== false;
  // Hasta v3.24 existía «después de N veces»: aquí se muestra como la fecha de la última vez
  let finRep = def.repetir_hasta || "";
  if (!finRep && def.repetir_veces && rd.repetir !== "no" && def.fecha_limite) {
    finRep = def.fecha_limite; let nom = def.repetir_base || null;
    for (let i = 1; i < Math.min(def.repetir_veces, 999); i++) { const s = siguienteRep(finRep, nom, rd.repetir, rd.cada, diasRep, feriadosRep); finRep = s.proxima; nom = s.nominal; }
  }
  const chipsDias = `<div class="dias-sem" role="group" aria-label="Días que cuentan">${LETRAS_DIA.map((l, i) =>
    `<button type="button" class="dia-chip ${!diasRep || diasRep.includes(String(i + 1)) ? "activo" : ""}" data-dia="${i + 1}" title="${NOMBRES_DIA[i]}" aria-pressed="${!diasRep || diasRep.includes(String(i + 1))}">${l}</button>`).join("")}</div>
    <div class="dias-atajos"><button type="button" class="pill chico" data-dias="1234567">Todos</button><button type="button" class="pill chico" data-dias="12345">Lun a vie</button><button type="button" class="pill chico" data-dias="123456">Lun a sáb</button></div>`;
  const optsProyecto = `<option value="">Sin proyecto</option>` + E.proyectos.filter((p) => !p.archivado || p.id === def.proyecto_id)
    .map((p) => `<option value="${p.id}" ${p.id === def.proyecto_id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("");
  const optsSeccion = (pid, sel) => !pid ? `<option value="">Primero elige el proyecto</option>`
    : !seccionesDe(pid).length ? `<option value="">Este proyecto no tiene etapas</option>`
    : `<option value="">Sin etapa</option>` + seccionesDe(pid).map((s) => `<option value="${s.id}" ${s.id === sel ? "selected" : ""}>${esc(s.nombre)}</option>`).join("");
  const optsDur = `<option value="">Sin duración</option>` + DURACIONES.map((m) => `<option value="${m}" ${m === def.duracion_min ? "selected" : ""}>${fmtDur(m)}</option>`).join("");
  // Lo que se lee a la derecha de cada submenú, aunque esté cerrado
  const resProy = (pid, sid) => pid && proyecto(pid) ? esc(proyecto(pid).nombre) + (sid && seccion(sid) ? ` › ${esc(seccion(sid).nombre)}` : "") : "Sin proyecto";
  const resHora = (h, d) => h ? horaCorta(h) + (+d ? ` · ${fmtDur(+d)}` : "") : +d ? `Dura ${fmtDur(+d)}` : "Sin hora";
  const resRep = (rep, cada, hasta, dias) => rep === "no" ? "No se repite" : esc(textoRepeticion({ repetir: rep, repetir_cada: cada, repetir_dias: dias }, false)) + (hasta ? ` · hasta el ${fechaCorta(hasta)}` : "");
  const resDesde = (d) => d ? `Desde el ${fechaCompleta(d)}` : "Siempre visible";
  const resEtq = () => esc([...pend.etiquetas].map((id) => etiqueta(id)?.nombre).filter(Boolean).map((n) => "@" + n).join(", ")) || "Ninguna";
  const cuenta = (n, uno, varios, cero) => n ? `${n} ${n === 1 ? uno : varios}` : cero;
  const nRecs = () => (nueva ? pend.recs.length : recordatoriosDe(t.id).length);

  const formulario = editaTodo ? `
    <form id="form-tarea" class="modal-cuerpo" style="padding:0" novalidate>
      <textarea name="titulo" rows="1" class="titulo-grande ${nueva ? "" : "oculto"}" required placeholder="¿Qué hay que hacer?" aria-label="Título">${esc(def.titulo)}</textarea>
      <textarea name="descripcion" class="desc-suave" placeholder="Agrega detalles (opcional)" aria-label="Descripción">${esc(def.descripcion)}</textarea>
      <div class="props">
        ${propF("Fecha límite", `<div class="atajos-fecha">${[["Hoy", hoy()], ["Mañana", sumarDias(hoy(), 1)], ["Próx. lunes", sumarDias(hoy(), ((8 - new Date().getDay()) % 7) || 7)], ["Sin fecha", ""]]
            .map(([v, d]) => `<button type="button" class="pill" data-fecha-rapida="${d}">${v}</button>`).join("")}
            <input type="date" name="fecha_limite" class="fecha-chica" value="${def.fecha_limite || ""}" aria-label="Otra fecha" /></div>`)}
        ${propF("Responsables", `<div class="selector-chips personas" id="sel-personas"></div>
          ${nueva ? `<small class="ayuda">La primera que elijas (★) es la responsable principal.</small><div id="sugerencia"></div>` : ""}`)}
      </div>
      <div class="submenus">
        ${seccionD("prioridad", "🚩 Prioridad", `<div class="seg-prioridad">${Object.entries(PRIORIDADES).map(([k, v]) =>
          `<label class="opcion-seg p${k}" title="${v}"><input type="radio" name="prioridad" value="${k}" ${String(k) === String(def.prioridad) ? "checked" : ""}/><span>${v.split(" · ")[1]}</span></label>`).join("")}</div>`, { resumen: (PRIORIDADES[def.prioridad] || "").split(" · ")[1] || "" })}
        ${seccionD("proyecto", "📁 Proyecto", `<div class="props">
          ${propF("Proyecto", `<select name="proyecto_id" aria-label="Proyecto">${optsProyecto}</select>`)}
          ${propF("Etapa", `<select name="seccion_id" id="campo-fase" aria-label="Etapa" ${def.proyecto_id && seccionesDe(def.proyecto_id).length ? "" : "disabled"}>${optsSeccion(def.proyecto_id, def.seccion_id)}</select>`)}
        </div>`, { resumen: resProy(def.proyecto_id, def.seccion_id) })}
        ${seccionD("hora", "🕒 Hora y duración", `<div class="props">
          ${propF("Hora", `<div class="campo-limpiar"><input type="time" name="hora" value="${horaCorta(def.hora)}" aria-label="Hora" />${btnLimpiar("hora", "Quitar la hora")}</div>`)}
          ${propF("Duración", `<select name="duracion_min" aria-label="Cuánto dura">${optsDur}</select>`)}
          ${propF("Google", `<label class="check-inline"><input type="checkbox" name="gcal" ${def.gcal === false ? "" : "checked"} /> 📆 Ver en Google Calendar</label>
            <small class="ayuda">Aparece en el calendario «Tareas» de quienes conectaron su Google. Si lo mueven allá, se mueve aquí.</small>`)}
        </div>`, { resumen: resHora(def.hora, def.duracion_min) })}
        ${seccionD("repeticion", "🔁 Repetición", `<div class="props">
          ${propF("Comienza", `<input type="date" name="rep_comienza" class="fecha-chica" value="${def.fecha_limite || ""}" aria-label="Cuándo comienza" />
            <small class="ayuda">La primera vez. Es la misma «Fecha límite» de arriba.</small>`)}
          ${propF("Cada cuánto", `<div class="rep-cada"><input type="number" name="repetir_cada" min="1" max="366" inputmode="numeric" class="num-chico" value="${rd.repetir === "no" ? "" : rd.cada}" placeholder="—" aria-label="Cada cuántos" />
            <select name="repetir" aria-label="Días, semanas, meses o años" data-plural="${rd.cada > 1 ? 1 : 0}">${optsUnidad(rd.repetir, rd.cada)}</select></div>
            <small class="ayuda">Ej.: 1 día (diariamente) · 2 días · 3 días · 2 semanas · 1 mes · 1 año.</small>`)}
          ${propF("Días que cuentan", `${chipsDias}<input type="hidden" name="repetir_dias" value="${diasRep || "1234567"}" />
            <label class="check-inline"><input type="checkbox" name="repetir_feriados" ${feriadosRep ? "checked" : ""} /> Saltar feriados del equipo
              <span class="ayuda" id="rep-feriados-info"></span></label>
            <small class="ayuda" id="rep-dias-ayuda"></small>`)}
          ${propF("Termina", `<div class="campo-limpiar"><input type="date" name="repetir_hasta" class="fecha-chica" value="${finRep}" aria-label="Cuándo termina" />${btnLimpiar("repetir_hasta", "Sin fecha de finalización")}</div>
            <small class="ayuda">En blanco = sin fecha de finalización. Si pones una fecha, la serie termina ese día.</small>`)}
        </div>
        <p class="rep-resumen" id="rep-resumen"></p>`, { resumen: resRep(rd.repetir, rd.cada, finRep, diasRep) })}
        ${seccionD("recordatorios", "⏰ Recordatorios", cuerpoRecordatorios(), { resumen: cuenta(nRecs(), "recordatorio", "recordatorios", "Ninguno") })}
        ${seccionD("etiquetas", "🏷️ Etiquetas", cuerpoEtiquetas(), { resumen: resEtq() })}
        ${seccionD("desde", "👁 Mostrar desde", `<div class="props">
          ${propF("Desde el", `<div class="campo-limpiar"><input type="date" name="fecha_inicio" class="fecha-chica" value="${def.fecha_inicio || ""}" aria-label="Mostrar desde" />${btnLimpiar("fecha_inicio", "Quitar")}</div>
            <small class="ayuda">Opcional. Antes de ese día la tarea no aparece en «Hoy»; queda en «Empiezan más adelante». En blanco = se ve desde ya.</small>`)}
        </div>`, { resumen: resDesde(def.fecha_inicio) })}
      </div>
      <div class="modal-pie">
        ${puedeBorrar ? `<button type="button" class="btn peligro" id="borrar-tarea">Eliminar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nueva ? "Crear tarea" : "Guardar"}</button></div>
      </div>
    </form>` : `
    <div class="solo-lectura">
      <div style="font-size:1.05rem;color:var(--texto)"><strong>${esc(t.titulo)}</strong></div>
      ${t.descripcion ? `<p style="white-space:pre-wrap;margin:.2rem 0 .4rem">${esc(t.descripcion)}</p>` : ""}
      <div>📁 <strong>${esc(proyecto(t.proyecto_id)?.nombre || "Bandeja")}</strong>${seccion(t.seccion_id) ? " › " + esc(seccion(t.seccion_id).nombre) : ""} · ${PRIORIDADES[t.prioridad]}</div>
      <div>📅 <strong>${t.fecha_limite ? formatoFecha(t.fecha_limite) : "Sin fecha"}${t.hora ? " " + horaCorta(t.hora) : ""}</strong>${t.duracion_min ? ` · ⏱ ${fmtDur(t.duracion_min)}` : ""}</div>
      ${t.fecha_inicio ? `<div>👁 Se muestra desde: <strong>${formatoFecha(t.fecha_inicio)}</strong></div>` : ""}
      ${t.repetir !== "no" ? `<div>🔁 ${esc(textoRepeticion(t))}</div>` : ""}
      ${t.parent_id && tarea(t.parent_id) ? `<div>↳ Subtarea de <a data-abrir-padre="${t.parent_id}">${esc(tarea(t.parent_id).titulo)}</a></div>` : ""}
      <div>Asignada a <strong>${esc(asignadosDe(t).map((id) => perfil(id)?.nombre).filter(Boolean).join(", ") || "—")}</strong> por <strong>${esc(perfil(t.creado_por)?.nombre || "—")}</strong></div>
    </div>
    ${editaExtras ? `<div class="submenus">${seccionD("etiquetas", "🏷️ Etiquetas", cuerpoEtiquetas(), { resumen: resEtq() })}
      ${seccionD("recordatorios", "⏰ Recordatorios", cuerpoRecordatorios(), { resumen: cuenta(nRecs(), "recordatorio", "recordatorios", "Ninguno") })}</div>`
      : `<div class="tarea-meta">${etiquetasDe(t.id).map(chipEtq).join("")}</div>`}`;

  function cuerpoEtiquetas() {
    return `<div class="selector-chips" id="sel-etq">
      ${E.etiquetas.map((x) => `<button type="button" data-etq="${x.id}" class="${pend.etiquetas.has(x.id) ? "activo" : ""}"><span class="punto" style="background:${esc(x.color)}"></span>${esc(x.nombre)}</button>`).join("") || `<span class="ayuda" id="sin-etq">Aún no hay etiquetas.</span>`}</div>
      ${esInvitado() ? "" : `<div class="fila-agregar"><input id="nueva-etq" placeholder="Nueva etiqueta…" aria-label="Nueva etiqueta" /><button type="button" class="btn chico" id="crear-etq">＋ Crear</button></div>`}`;
  }
  function cuerpoRecordatorios() {
    return `<small class="ayuda">Llegan como aviso al teléfono de las personas asignadas.</small>
      <div class="recs" id="lista-recs"></div>
      <div class="fila-agregar"><input type="datetime-local" id="rec-en" aria-label="Fecha y hora del recordatorio" /><button type="button" class="btn chico" id="rec-agregar">＋ Agregar</button></div>
      <div class="selector-chips" id="rec-atajos"></div>`;
  }

  const accionesRapidas = nueva ? "" : `<div class="acciones-tarea">
      ${!esInvitado() && !t.parent_id ? `<button type="button" class="btn chico" id="duplicar-tarea">📄 Duplicar</button>` : ""}
      ${!editaTodo && !hecha(t) && puedePosponer(t) ? `<button type="button" class="btn chico" data-posponer-modal>→ Pasar para mañana</button>` : ""}
    </div>`;
  const estado = puedeEstado ? `<div><label style="margin-bottom:.35rem">Estado</label><div class="estados">
      ${Object.entries(ESTADOS).map(([k, v]) => `<button type="button" data-estado="${k}" class="${t.estado === k ? "activo" : ""}">${v}</button>`).join("")}
    </div></div>` : (!nueva ? `<div class="suave">Estado: <strong>${ESTADOS[t.estado]}</strong></div>` : "");
  const subtareas = nueva || t.parent_id ? "" : seccionD("subtareas", "☑ Subtareas", `<div id="lista-subs"></div>
    ${esInvitado() ? "" : `<form class="fila-agregar" id="form-sub"><input name="titulo" placeholder="Agregar subtarea…" aria-label="Nueva subtarea" /><button class="btn chico">＋</button></form>`}`,
    { abierta: subtareasDe(t.id).length > 0 });
  const lanzadorChat = nueva ? "" : lanzadorChatHTML(t);
  const historial = nueva ? "" : seccionD("historial", "🕘 Actividad", `<div id="lecturas-tarea" class="lecturas-tarea"></div><div id="lista-hist"><div class="spinner chico"></div></div>`, { resumen: "Quién la vio y qué cambió" });

  $("#modal-cuerpo").classList.remove("modo-ver");
  abrirModal(cabezaModal(nueva ? "Nueva tarea" : `<span class="mt-grande">${esc(t.titulo)}</span>`, nueva ? "" : `${t.parent_id ? "Subtarea" : "Tarea"} · ${proyecto(t.proyecto_id)?.nombre || "📥 Bandeja"}${t.freedcamp_id ? " · 🔗 Freedcamp" : ""}`) + `<div class="modal-cuerpo">${lanzadorChat}${accionesRapidas}${estado}${formulario}${!nueva ? `<div class="submenus">${subtareas}${historial}</div>` : ""}</div>`);
  // v3.39: la tarea se abre para VER; la configuración solo con «✏️ Editar» (o tocando el título)
  if (!nueva && editaTodo && !valores.editar && $("#form-tarea")) {
    $("#modal-cuerpo").classList.add("modo-ver");
    $("#form-tarea").insertAdjacentHTML("beforebegin", vistaTareaHTML(t));
  }
  $("#foto-avance")?.addEventListener("change", async (e) => {
    const f = e.target.files[0]; if (!f) return;
    aviso("Subiendo foto…");
    try { await guardarComentario({ tarea_id: t.id }, "📷 Foto de avance", f); aviso("📷 Foto agregada al chat de la tarea"); cargarHilo({ tarea_id: t.id }); marcarChatVisto(t.id); pintarLanzadorChat(t.id); }
    catch (err) { aviso(errorTexto(err), true); }
  });
  $("#duplicar-tarea")?.addEventListener("click", () => modalTarea(null, {
    titulo: t.titulo + " (copia)", descripcion: t.descripcion, prioridad: t.prioridad, proyecto_id: t.proyecto_id, seccion_id: t.seccion_id,
    fecha_limite: t.fecha_limite, hora: t.hora, duracion_min: t.duracion_min, repetir: t.repetir, repetir_cada: t.repetir_cada, repetir_hasta: t.repetir_hasta, repetir_veces: t.repetir_veces, repetir_dias: t.repetir_dias, repetir_feriados: t.repetir_feriados, asignado_a: asignadosDe(t)[0] || E.yo.id,
    extras: asignadosDe(t).slice(1), etiquetas: etiquetasDe(t.id).map((x) => x.id) }));
  if (nueva) setTimeout(() => $("#form-tarea [name=titulo]")?.focus(), 50);

  // --- Etiquetas ---
  const pintarEtq = () => { $$("#sel-etq [data-etq]").forEach((b) => b.classList.toggle("activo", pend.etiquetas.has(b.dataset.etq))); resumenSec("etiquetas", resEtq()); };
  $("#sel-etq")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-etq]"); if (!b) return;
    const id = b.dataset.etq, puesto = pend.etiquetas.has(id);
    puesto ? pend.etiquetas.delete(id) : pend.etiquetas.add(id); pintarEtq();
    if (nueva) return;
    const r = puesto ? await sb.from("tarea_etiquetas").delete().eq("tarea_id", t.id).eq("etiqueta_id", id) : await sb.from("tarea_etiquetas").insert({ tarea_id: t.id, etiqueta_id: id });
    if (r.error) { aviso(errorTexto(r.error), true); puesto ? pend.etiquetas.add(id) : pend.etiquetas.delete(id); pintarEtq(); }
    else { E.tareaEtiquetas = puesto ? E.tareaEtiquetas.filter((x) => !(x.tarea_id === t.id && x.etiqueta_id === id)) : [...E.tareaEtiquetas, { tarea_id: t.id, etiqueta_id: id }]; render(); }
  });
  $("#crear-etq")?.addEventListener("click", async () => {
    const n = $("#nueva-etq").value.trim().replace(/^@/, ""); if (!n) return;
    const { data, error } = await sb.from("etiquetas").insert({ nombre: n.toLowerCase(), color: colorDe(n) }).select().single();
    if (error) return aviso(errorTexto(error).replace(/duplicate key.*/, "Esa etiqueta ya existe"), true);
    E.etiquetas.push(data);
    $("#sin-etq")?.remove();
    $("#sel-etq").insertAdjacentHTML("beforeend", `<button type="button" data-etq="${data.id}"><span class="punto" style="background:${esc(data.color)}"></span>${esc(data.nombre)}</button>`);
    $("#nueva-etq").value = "";
    $(`#sel-etq [data-etq="${data.id}"]`).click();
  });
  $("#nueva-etq")?.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#crear-etq").click(); } });

  // --- Recordatorios ---
  const recsActuales = () => (nueva ? pend.recs : recordatoriosDe(t.id).map((r) => ({ id: r.id, en: r.en })));
  const pintarRecs = () => {
    const l = $("#lista-recs"); if (!l) return;
    const rs = recsActuales().sort((a, b) => a.en.localeCompare(b.en));
    resumenSec("recordatorios", cuenta(rs.length, "recordatorio", "recordatorios", "Ninguno"));
    l.innerHTML = rs.map((r, i) => `<span class="rec-chip" style="${new Date(r.en) < new Date() ? "opacity:.5" : ""}">⏰ ${fechaHora(r.en)}<button type="button" data-quitar-rec="${r.id || i}" title="Quitar">✕</button></span>`).join("") || `<span class="suave">Sin recordatorios.</span>`;
    // atajos según la fecha/hora del formulario o de la tarea
    const f = $("#form-tarea"), fl = f ? f.fecha_limite.value : t?.fecha_limite, hr = f ? f.hora.value : horaCorta(t?.hora);
    const at = $("#rec-atajos"); if (!at) return;
    if (!fl) { at.innerHTML = `<span class="ayuda">Pon una fecha límite para ver atajos (a la hora, 30 min antes, 1 día antes…).</span>`; return; }
    const base = new Date(`${fl}T${hr || "08:00"}`);
    const lista = hr ? [["A la hora", 0], ["10 min antes", 10], ["30 min antes", 30], ["1 h antes", 60], ["1 día antes", 1440]] : [["El día a las 8:00", 0], ["1 día antes 8:00", 1440], ["2 días antes", 2880]];
    at.innerHTML = lista.map(([n, m]) => `<button type="button" data-rec-atajo="${new Date(base - m * 60000).toISOString()}">${n}</button>`).join("");
  };
  const agregarRec = async (iso) => {
    if (!iso) return;
    if (nueva) { pend.recs.push({ en: iso }); return pintarRecs(); }
    const { data, error } = await sb.from("recordatorios").insert({ tarea_id: t.id, en: iso }).select().single();
    if (error) return aviso(errorTexto(error), true);
    E.recordatorios.push(data); pintarRecs(); render();
    aviso(new Date(iso) < new Date() ? "La hora ya pasó: el aviso se envía de inmediato" : "⏰ Recordatorio agregado");
  };
  $("#rec-agregar")?.addEventListener("click", () => { const v = $("#rec-en").value; if (v) { agregarRec(new Date(v).toISOString()); $("#rec-en").value = ""; } });
  $("#rec-atajos")?.addEventListener("click", (e) => { const b = e.target.closest("[data-rec-atajo]"); if (b) agregarRec(b.dataset.recAtajo); });
  $("#lista-recs")?.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-quitar-rec]"); if (!b) return;
    if (nueva) { pend.recs.splice(+b.dataset.quitarRec, 1); return pintarRecs(); }
    const { error } = await sb.from("recordatorios").delete().eq("id", b.dataset.quitarRec);
    if (error) return aviso(errorTexto(error), true);
    E.recordatorios = E.recordatorios.filter((r) => r.id !== b.dataset.quitarRec); pintarRecs(); render();
  });
  pintarRecs();

  // --- Personas asignadas (la primera elegida es la responsable principal) ---
  const pintarPersonas = () => {
    const cont = $("#sel-personas"); if (!cont) return;
    const lista = E.perfiles.filter((p) => p.rol !== "invitado" || pend.personas.includes(p.id));
    cont.innerHTML = lista.map((p) => {
      const i = pend.personas.indexOf(p.id);
      return `<button type="button" data-persona="${p.id}" class="${i >= 0 ? "activo" : ""}" title="${i === 0 ? "Responsable principal" : ""}">
        ${avatar(p)} ${esc(p.nombre)}${p.id === E.yo.id ? " (yo)" : ""}${i === 0 && pend.personas.length > 1 ? " ★" : ""}</button>`;
    }).join("") + (pend.personas.length ? "" : `<span class="ayuda">Sin asignar</span>`);
  };
  // Sugerencia: quien tiene menos pendientes esta semana (entre el equipo del proyecto) y ha hecho tareas parecidas
  const sugerir = () => {
    const cont = $("#sugerencia"), f = $("#form-tarea"); if (!cont || !f) return;
    const pid = f.proyecto_id.value, palabras = norm(f.titulo.value).split(/\s+/).filter((w) => w.length > 3);
    let cand = (pid ? miembrosDe(pid) : E.perfiles).filter((p) => p.rol !== "invitado" && !pend.personas.includes(p.id));
    if (!cand.length) return (cont.innerHTML = "");
    const lim = sumarDias(hoy(), 7);
    const puntaje = (p) => {
      const carga = E.tareas.filter((t) => !hecha(t) && asignadaA(t, p.id) && (!t.fecha_limite || t.fecha_limite <= lim)).length;
      const parecidas = palabras.length ? E.tareas.filter((t) => hecha(t) && asignadaA(t, p.id) && palabras.some((w) => norm(t.titulo).includes(w))).length : 0;
      return { p, carga, parecidas, s: carga - parecidas * 2 };
    };
    const mejor = cand.map(puntaje).sort((a, b) => a.s - b.s)[0];
    cont.innerHTML = `<button type="button" class="sugerido" data-sugerido="${mejor.p.id}">💡 Sugerido: ${avatar(mejor.p)} <strong>${esc(mejor.p.nombre.split(" ")[0])}</strong>
      <small>${mejor.parecidas ? `ha hecho ${mejor.parecidas} parecidas · ` : ""}${mejor.carga} ${mejor.carga === 1 ? "pendiente" : "pendientes"} esta semana</small></button>`;
  };
  $("#sugerencia")?.addEventListener("click", (e) => { const b = e.target.closest("[data-sugerido]"); if (!b) return; pend.personas.push(b.dataset.sugerido); pintarPersonas?.(); sugerir(); });
  $("#form-tarea")?.titulo.addEventListener("input", () => { clearTimeout(sugerir.t); sugerir.t = setTimeout(sugerir, 400); });
  $("#form-tarea")?.proyecto_id.addEventListener("change", sugerir);
  setTimeout(sugerir, 0);
  $("#sel-personas")?.addEventListener("click", () => setTimeout(sugerir, 0));
  $("#sel-personas")?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-persona]"); if (!b) return;
    const id = b.dataset.persona, i = pend.personas.indexOf(id);
    i >= 0 ? pend.personas.splice(i, 1) : pend.personas.push(id);
    pintarPersonas();
  });
  pintarPersonas();
  const guardarPersonas = async (tid) => {
    const antes = new Set(nueva ? [] : extrasDe(tid)), ahora = new Set(pend.personas.slice(1));
    const quitar = [...antes].filter((x) => !ahora.has(x)), poner = [...ahora].filter((x) => !antes.has(x));
    if (quitar.length) { const q = await sb.from("tarea_asignados").delete().eq("tarea_id", tid).in("usuario_id", quitar); if (q.error) throw q.error; }
    if (poner.length) { const q = await sb.from("tarea_asignados").insert(poner.map((u) => ({ tarea_id: tid, usuario_id: u }))); if (q.error) throw q.error; }
  };

  // --- Formulario principal ---
  const ft = $("#form-tarea");
  const avisar = (el) => el?.dispatchEvent(new Event("change", { bubbles: true }));
  // 📁 Proyecto: la etapa siempre está a la vista; sin proyecto o sin etapas queda desactivada
  const pintarProy = () => ft && resumenSec("proyecto", resProy(ft.proyecto_id.value, ft.seccion_id.value));
  ft?.proyecto_id.addEventListener("change", () => {
    const pid = ft.proyecto_id.value;
    ft.seccion_id.innerHTML = optsSeccion(pid, null);
    ft.seccion_id.disabled = !pid || !seccionesDe(pid).length;
    pintarProy();
  });
  ft?.seccion_id.addEventListener("change", pintarProy);
  // 🕒 Hora y duración
  const pintarHora = () => ft && resumenSec("hora", resHora(ft.hora.value, ft.duracion_min.value));
  ft?.hora.addEventListener("change", () => { pintarHora(); pintarRecs(); });
  ft?.duracion_min.addEventListener("change", pintarHora);
  // 👁 Mostrar desde
  ft?.fecha_inicio.addEventListener("change", () => resumenSec("desde", resDesde(ft.fecha_inicio.value)));
  // Fecha límite (con atajos). «Comienza» de la repetición es la misma fecha
  const pintarAtajos = () => $$("[data-fecha-rapida]").forEach((b) => b.classList.toggle("activo", ft && b.dataset.fechaRapida === ft.fecha_limite.value));
  ft?.addEventListener("click", (e) => { const b = e.target.closest("[data-fecha-rapida]"); if (!b) return;
    ft.fecha_limite.value = b.dataset.fechaRapida; if (!b.dataset.fechaRapida) { ft.hora.value = ""; pintarHora(); }
    avisar(ft.fecha_limite); });
  ft?.fecha_limite.addEventListener("change", () => {
    if (ft.rep_comienza.value !== ft.fecha_limite.value) ft.rep_comienza.value = ft.fecha_limite.value;
    pintarAtajos(); pintarRecs(); pintarRep();
  });
  ft?.rep_comienza.addEventListener("change", () => {
    if (ft.fecha_limite.value !== ft.rep_comienza.value) { ft.fecha_limite.value = ft.rep_comienza.value; avisar(ft.fecha_limite); }
  });
  pintarAtajos();
  // 🔁 Repetición: Comienza · Cada cuánto · Termina (los tres siempre a la vista)
  const pintarRep = () => {
    if (!ft?.repetir_cada) return;
    const rep = ft.repetir.value, n = Math.min(366, Math.max(1, +ft.repetir_cada.value || 1));
    const desde = ft.fecha_limite.value, hasta = ft.repetir_hasta.value;
    const diasTxt = ft.repetir_dias.value, dias = normDias(diasTxt), sinFer = ft.repetir_feriados.checked;
    const plural = n > 1 ? "1" : "0";  // «día» o «días» según el número
    if (ft.repetir.dataset.plural !== plural) { ft.repetir.innerHTML = optsUnidad(rep, n); ft.repetir.dataset.plural = plural; }
    $$(".dia-chip", ft).forEach((b) => { const on = diasTxt.includes(b.dataset.dia); b.classList.toggle("activo", on); b.setAttribute("aria-pressed", on); });
    $$("[data-dias]", ft).forEach((b) => b.classList.toggle("activo", (normDias(b.dataset.dias) || "") === (dias || "") && diasTxt !== ""));
    const proximosFer = (E.feriados || []).filter((x) => x.fecha >= hoy()).length;
    $("#rep-feriados-info").textContent = proximosFer ? `(${proximosFer} ${proximosFer === 1 ? "feriado registrado" : "feriados registrados"})` : "(aún no hay feriados registrados)";
    $("#rep-dias-ayuda").textContent = rep === "diaria" ? "Solo cuentan los días marcados. Ej.: «cada 2 días» de lunes a viernes: del viernes pasa al martes."
      : "Si una fecha cae en un día sin marcar o en feriado, pasa al siguiente día marcado.";
    resumenSec("repeticion", resRep(rep, n, hasta, dias));
    const r = $("#rep-resumen");
    if (rep === "no") { r.innerHTML = `No se repite. Para repetirla, llena <b>Cada cuánto</b> (ej.: 2 días).`; return; }
    if (!diasTxt) { r.innerHTML = `⚠️ Marca al menos un día en <b>Días que cuentan</b>.`; return; }
    if (!desde) { r.innerHTML = `⚠️ Elige <b>cuándo comienza</b> (la primera vez).`; return; }
    if (hasta && hasta < desde) { r.innerHTML = `⚠️ <b>Termina</b> es antes de <b>Comienza</b>. Corrige una de las dos fechas.`; return; }
    const s = hasta ? serieRep(desde, rep, n, hasta, dias, sinFer) : null;
    const prox = siguienteRep(desde, null, rep, n, dias, sinFer).proxima;
    const primeraNo = !diaCuenta(desde, dias, sinFer);
    r.innerHTML = `🔁 <b>${esc(textoRepeticion({ repetir: rep, repetir_cada: n, repetir_dias: dias }, false))}</b>, desde el ${esc(fechaCompleta(desde))}`
      + (s ? ` hasta el ${esc(fechaCompleta(hasta))}: <b>${s.n >= 1000 ? "más de 999 veces" : s.n === 1 ? "solo 1 vez" : s.n + " veces"}</b>${s.n > 1 && s.ultima !== hasta ? ` (la última, el ${esc(fechaCompleta(s.ultima))})` : ""}.`
           : `, <b>sin fecha de finalización</b>.`)
      + (!s || s.n > 1 ? `<br>La siguiente sería: <b>${esc(fecha(prox).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "short" }))}</b>.` : "")
      + (primeraNo ? `<br>⚠️ La primera vez (${esc(formatoFecha(desde))}) cae en ${feriadosSet.has(desde) && sinFer ? "un feriado" : "un día sin marcar"}; si así está bien, déjala.` : "")
      + `<br><small>Cada vez que la marques como hecha, aparece la siguiente.</small>`;
  };
  // Días que cuentan: tocar un día lo prende o lo apaga; los atajos marcan varios a la vez
  ft?.addEventListener("click", (e) => {
    const b = e.target.closest(".dia-chip"), a = e.target.closest("[data-dias]");
    if (!b && !a) return;
    let v = ft.repetir_dias.value;
    if (a) v = a.dataset.dias;
    else v = v.includes(b.dataset.dia) ? v.replace(b.dataset.dia, "") : [...v + b.dataset.dia].sort().join("");
    ft.repetir_dias.value = v;
    if (ft.repetir.value === "no") { ft.repetir.value = "diaria"; ft.repetir_cada.value = ft.repetir_cada.value || 1; arrancarRep(); }
    pintarRep();
  });
  ft?.repetir_feriados.addEventListener("change", pintarRep);
  // Si eligen «cada cuánto» y aún no hay fecha, comienza hoy (se ve en el resumen y se puede cambiar)
  const arrancarRep = () => { if (!ft.fecha_limite.value) { ft.fecha_limite.value = hoy(); avisar(ft.fecha_limite); } };
  ft?.repetir_cada.addEventListener("input", () => {
    if (ft.repetir_cada.value && ft.repetir.value === "no") { ft.repetir.value = "diaria"; arrancarRep(); }
    pintarRep();
  });
  ft?.repetir_cada.addEventListener("change", () => {  // al salir del campo: número válido (1 a 366)
    if (ft.repetir.value !== "no") ft.repetir_cada.value = Math.min(366, Math.max(1, Math.round(+ft.repetir_cada.value) || 1));
    pintarRep();
  });
  ft?.repetir.addEventListener("change", () => {
    if (ft.repetir.value === "no") ft.repetir_cada.value = "";
    else { if (!ft.repetir_cada.value) ft.repetir_cada.value = 1; arrancarRep(); }
    pintarRep();
  });
  ft?.repetir_hasta.addEventListener("change", pintarRep);
  pintarRep();
  ft?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector("[type=submit]");
    const rep = f.repetir.value;
    const datos = {
      titulo: f.titulo.value.trim(), descripcion: f.descripcion.value.trim(),
      proyecto_id: f.proyecto_id.value || null, seccion_id: f.proyecto_id.value ? f.seccion_id.value || null : null,
      asignado_a: pend.personas[0] || null,
      fecha_limite: f.fecha_limite.value || null, hora: f.hora.value || null, duracion_min: +f.duracion_min.value || null,
      ...(f.gcal ? { gcal: f.gcal.checked } : {}),
      fecha_inicio: f.fecha_inicio.value || null, repetir: rep, prioridad: +f.prioridad.value,
      repetir_cada: rep === "no" ? 1 : Math.min(366, Math.max(1, Math.round(+f.repetir_cada.value) || 1)),
      repetir_hasta: rep !== "no" ? f.repetir_hasta.value || null : null,  // en blanco = sin fecha de finalización
      repetir_veces: null,  // «después de N veces» ya no se usa: el fin es una fecha
      repetir_dias: rep === "no" ? null : normDias(f.repetir_dias.value),
      repetir_feriados: f.repetir_feriados.checked,
      ...(nueva && valores.parent_id ? { parent_id: valores.parent_id } : {}),
    };
    // Señala el campo con problema y abre su submenú
    $$(".campo-error", f).forEach((x) => x.classList.remove("campo-error"));
    const fallo = (msg, campo, sec = null) => {
      campo.classList.add("campo-error");
      if (sec) abrirSeccion(sec, campo); else campo.scrollIntoView({ behavior: "smooth", block: "center" });
      aviso(msg, true);
    };
    if (!datos.titulo) return fallo("Escribe qué hay que hacer.", f.titulo);
    if (rep !== "no" && !datos.fecha_limite) return fallo("Para que se repita, elige cuándo comienza (la primera vez).", f.rep_comienza, "repeticion");
    if (rep !== "no" && !f.repetir_dias.value) return fallo("Marca al menos un día en «Días que cuentan».", $(".dias-sem", f), "repeticion");
    // Si cambió la fecha o la repetición, la próxima se calcula desde la fecha nueva
    if (!nueva && (datos.fecha_limite !== t.fecha_limite || rep !== t.repetir || datos.repetir_cada !== (t.repetir_cada || 1) || datos.repetir_dias !== (t.repetir_dias || null))) datos.repetir_base = null;
    if (datos.repetir_hasta && datos.fecha_limite && datos.repetir_hasta < datos.fecha_limite) return fallo("«Termina» no puede ser antes de «Comienza». Revisa las fechas de la repetición.", f.repetir_hasta, "repeticion");
    if (datos.fecha_inicio && datos.fecha_limite && datos.fecha_inicio > datos.fecha_limite) return fallo("«Mostrar desde» no puede ser después de la fecha límite.", f.fecha_inicio, "desde");
    if (!confirmarFechaLejana(f, datos.fecha_limite, datos.fecha_inicio)) return;
    btn.disabled = true; btn.textContent = "Guardando…";
    const r = nueva ? await sb.from("tareas").insert({ ...datos, creado_por: E.yo.id }).select().single() : await sb.from("tareas").update(datos).eq("id", t.id).select().single();
    if (r.error) { btn.disabled = false; btn.textContent = nueva ? "Crear tarea" : "Guardar"; return aviso(errorTexto(r.error), true); }
    // Lo principal ya quedó guardado: la ventana se cierra y lo demás (personas, etiquetas, recordatorios) termina por detrás
    const i = E.tareas.findIndex((x) => x.id === r.data.id);
    if (i >= 0) E.tareas[i] = r.data; else E.tareas.push(r.data);
    cerrarModal(); render();
    aviso(nueva ? "✓ Tarea creada" : "✓ Cambios guardados");
    const fallo2 = (que) => ({ error }) => error && aviso(`La tarea se guardó, pero no ${que}: ${errorTexto(error)}`, true);
    const resto = [guardarPersonas(r.data.id).catch((error) => fallo2("se pudieron asignar todas las personas")({ error }))];
    if (nueva) {
      if (pend.etiquetas.size) resto.push(sb.from("tarea_etiquetas").insert([...pend.etiquetas].map((id) => ({ tarea_id: r.data.id, etiqueta_id: id }))).then(fallo2("se guardaron las etiquetas")));
      if (pend.recs.length) resto.push(sb.from("recordatorios").insert(pend.recs.map((x) => ({ tarea_id: r.data.id, en: x.en }))).then(fallo2("se guardaron los recordatorios")));
      // Venía de «Posibles tareas»: queda marcada como creada
      if (valores.sugerencia_id) resto.push(sb.from("sugerencias").update({ estado: "creada", tarea_id: r.data.id }).eq("id", valores.sugerencia_id).then(() => cargarIntegraciones()));
    }
    await Promise.all(resto);
    recargar();
  });

  $("#borrar-tarea")?.addEventListener("click", async () => {
    const subs = subtareasDe(t.id).length;
    if (!confirm(`¿Eliminar esta tarea${subs ? ` y sus ${subs} subtareas` : ""} con sus comentarios? No se puede deshacer.`)) return;
    const { data: archivos } = await sb.from("comentarios").select("foto_path").eq("tarea_id", t.id).not("foto_path", "is", null);
    if (archivos?.length) await sb.storage.from("fotos").remove(archivos.map((x) => x.foto_path));
    const { error } = await sb.from("tareas").delete().eq("id", t.id);
    if (error) return aviso(errorTexto(error), true);
    aviso("Tarea eliminada"); cerrarModal(); recargar();
  });

  $$(".estados button").forEach((b) => b.addEventListener("click", async () => {
    const { error } = await sb.from("tareas").update({ estado: b.dataset.estado }).eq("id", t.id);
    if (error) return aviso(errorTexto(error), true);
    t.estado = b.dataset.estado;
    $$(".estados button").forEach((x) => x.classList.toggle("activo", x === b));
    aviso("Estado: " + ESTADOS[t.estado] + (t.estado === "completada" && t.repetir !== "no" ? " · siguiente programada 🔁" : ""));
    recargar();
  }));
  $("[data-abrir-padre]")?.addEventListener("click", () => modalTarea(tarea(t.parent_id)));

  if (!nueva) {
    // Subtareas
    const pintarSubs = () => {
      const l = $("#lista-subs"); if (!l) return;
      const subs = subtareasDe(t.id);
      resumenSec("subtareas", subs.length ? `${subs.filter(hecha).length} de ${subs.length} hechas` : "Ninguna");
      l.innerHTML = subs.map((s) => {
        const puede = puedeEditar(s);
        return `<div class="subtarea ${hecha(s) ? "completa" : ""}"><button type="button" class="check p${s.prioridad} ${hecha(s) ? "hecho" : ""}" ${puede ? `data-sub-check="${s.id}"` : "disabled"}>✓</button>
          <span data-sub-abrir="${s.id}">${esc(s.titulo)}</span>${s.asignado_a && s.asignado_a !== t.asignado_a ? avatar(perfil(s.asignado_a)) : ""}</div>`;
      }).join("") || `<p class="suave" style="margin:.2rem 0">Divide esta tarea en pasos más pequeños.</p>`;
    };
    pintarSubs();
    $("#lista-subs")?.addEventListener("click", async (e) => {
      const c = e.target.closest("[data-sub-check]");
      if (c) {
        const s = tarea(c.dataset.subCheck); const nuevo = hecha(s) ? "pendiente" : "completada";
        const { error } = await sb.from("tareas").update({ estado: nuevo }).eq("id", s.id);
        if (error) return aviso(errorTexto(error), true);
        s.estado = nuevo; s.completada_en = nuevo === "completada" ? new Date().toISOString() : null; pintarSubs(); render(); return;
      }
      const a = e.target.closest("[data-sub-abrir]"); if (a) modalTarea(tarea(a.dataset.subAbrir));
    });
    $("#form-sub")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const titulo = e.target.titulo.value.trim(); if (!titulo) return;
      const datos = { titulo, parent_id: t.id, proyecto_id: t.proyecto_id, seccion_id: t.seccion_id, prioridad: 4, creado_por: E.yo.id,
        asignado_a: t.asignado_a || E.yo.id };
      const { data, error } = await sb.from("tareas").insert(datos).select().single();
      if (error) return aviso(errorTexto(error), true);
      E.tareas.push(data); e.target.reset(); pintarSubs(); render();
    });
    // Chat: último mensaje en la barra de arriba
    pintarLanzadorChat(t.id);
    // Lectura: abrir la tarea la marca como leída; el admin y quien la creó ven quién ya la vio
    marcarChatVisto(t.id);
    if (esAdmin() || t.creado_por === E.yo.id) pintarLecturasTarea(t);
    // Historial
    $('#modal-cuerpo details.sd[data-sec="historial"]').addEventListener("toggle", async (e) => {
      if (!e.target.open) return;
      const { data, error } = await sb.from("actividad").select("*").eq("tarea_id", t.id).order("creado", { ascending: false }).limit(40);
      $("#lista-hist").innerHTML = error ? esc(errorTexto(error)) : (data.map((a) => filaActividad(a, false).replace("<small>", `<small>${fechaCorta(isoLocal(new Date(a.creado)))} · `)).join("") || `<p class="suave">Sin movimientos.</p>`);
    });
  }
}

// Quién ya vio esta tarea (para el admin y para quien la creó)
async function pintarLecturasTarea(t) {
  const cont = $("#lecturas-tarea"); if (!cont) return;
  const personas = asignadosDe(t).filter((u) => u !== E.yo.id); if (!personas.length) return;
  const { data, error } = await sb.from("lecturas").select("usuario_id,visto").eq("tarea_id", t.id);
  if (error || !data || !document.contains(cont)) return;
  const m = new Map(data.map((x) => [`${t.id}:${x.usuario_id}`, x]));
  cont.innerHTML = `<span class="lt-titulo">👁 Lectura:</span> ` + personas.map((u) => { const e = estadoLectura(t, u, m);
    return `<span class="lectura ${e.clase}" title="${esc(e.txt)}">${esc(perfil(u)?.nombre.split(" ")[0] || "")} <em>${e.clase === "leida" ? "✓✓ " + esc(fechaHora(e.visto)) : e.clase === "cambio" ? "✓ vio antes del cambio" : "sin leer"}</em></span>`; }).join("");
}
// Enlaces firmados de fotos: se reutilizan mientras sirvan, así el navegador no vuelve a bajar la misma imagen
const urlsFirmadas = new Map();  // ruta → { url, vence }
async function firmarFotos(rutas) {
  const ahora = Date.now(), faltan = [...new Set(rutas)].filter((r) => !(urlsFirmadas.get(r)?.vence > ahora + 300000));
  if (faltan.length) {
    const { data } = await sb.storage.from("fotos").createSignedUrls(faltan, 3600);
    (data || []).forEach((f) => { if (f.signedUrl) urlsFirmadas.set(f.path, { url: f.signedUrl, vence: ahora + 3500000 }); });
  }
  return Object.fromEntries(rutas.map((r) => [r, urlsFirmadas.get(r)?.url]));
}
let pedidosHilo = 0;
// Pinta los comentarios de «ref» en su caja (o en todas las cajas abiertas de ese hilo)
async function cargarHilo(ref, lista = null) {
  if (!ref) return;
  const listas = lista ? [lista] : $$(`.lista-comentarios[data-hilo="${claveHilo(ref)}"]`);
  if (!listas.length) return;
  const n = ++pedidosHilo; listas.forEach((l) => (l.pedido = n));
  let q = sb.from("comentarios").select("*");
  if (ref.tarea_id) q = q.eq("tarea_id", ref.tarea_id);
  else { q = q.eq("proyecto_id", ref.proyecto_id).is("tarea_id", null); q = ref.seccion_id ? q.eq("seccion_id", ref.seccion_id) : ref.todos ? q : q.is("seccion_id", null); }
  const { data, error } = await q.order("creado", { ascending: !!ref.tarea_id });
  const vivas = () => listas.filter((l) => l.pedido === n && document.contains(l));
  if (error) { vivas().forEach((l) => (l.innerHTML = `<p class="msg">${esc(errorTexto(error))}</p>`)); return; }
  const urls = await firmarFotos(data.filter((c) => c.foto_path).map((c) => c.foto_path));
  const html = data.length ? data.map((c) => {
    const a = autorDe(c), u = urls[c.foto_path];
    const esImg = c.foto_path && (!c.archivo_tipo || c.archivo_tipo.startsWith("image/"));
    const borrar = c.autor_id === E.yo.id || esAdmin() ? `<a data-borrar-com="${c.id}" data-ruta="${esc(c.foto_path || "")}" style="margin-left:auto;color:var(--texto-2)">Eliminar</a>` : "";
    return `<div class="comentario">${avatar(a)}<div class="c-cuerpo">
      <div class="c-cab"><strong style="color:var(--texto)">${esc(a?.nombre || "—")}</strong>${fechaHora(c.creado)}${ref.todos && c.seccion_id && seccion(c.seccion_id) ? ` · <span class="chip-mini">📂 ${esc(seccion(c.seccion_id).nombre)}</span>` : ""}${borrar}</div>
      ${c.texto ? `<p>${esc(c.texto)}</p>` : ""}
      ${u && esImg ? `<img src="${u}" alt="Foto adjunta" loading="lazy" data-abrir="${u}" />` : ""}
      ${u && !esImg ? `<a class="archivo" href="${u}" target="_blank" rel="noopener">📄 ${esc(c.archivo_nombre || "archivo")} <small>${fmtTam(c.archivo_tamano)}</small></a>` : ""}
    </div></div>`;
  }).join("") : `<p class="suave">${ref.tarea_id ? "Sin comentarios todavía." : "Aún no hay comentarios. Escribe avances, acuerdos o problemas y adjunta fotos."}</p>`;
  for (const l of vivas()) {
    if (l.classList.contains("chat-lista")) { pintarChat(l, data, urls); continue; }
    l.innerHTML = html;
    if (l.closest("#modal-cuerpo")) resumenSec("comentarios", data.length ? `${data.length} ${data.length === 1 ? "comentario" : "comentarios"}` : "Ninguno");
  }
}
// Fotos, «Eliminar» y quitar un adjunto: funcionan igual en la página y en las ventanas
document.addEventListener("click", async (e) => {
  const q = e.target.closest(".quitar-adjunto");
  if (q) { const fc = q.closest("form.nuevo-comentario"); fc.archivo.value = ""; mostrarPrevia(fc); return; }
  const img = e.target.closest(".lista-comentarios [data-abrir]");
  if (img) return window.open(img.dataset.abrir, "_blank");
  const b = e.target.closest(".lista-comentarios [data-borrar-com]");
  if (!b || !confirm("¿Eliminar este comentario?")) return;
  const lista = b.closest(".lista-comentarios");
  if (b.dataset.ruta) await sb.storage.from("fotos").remove([b.dataset.ruta]);
  const { error } = await sb.from("comentarios").delete().eq("id", b.dataset.borrarCom);
  if (error) return aviso(errorTexto(error), true);
  cargarHilo(lista.hilo, lista);
});
// Fotos: JPG liviano (máx. 1280 px desde v3.32, antes 1600). Capturas, planos y BMP: PNG nítido (máx. 2400 px). Si no se puede, va el original.
async function comprimirImagen(file) {
  // v3.58: todo se guarda como JPG (más liviano). Fotos hasta 1280 px; capturas y planos (PNG/BMP) hasta 1800 px para que se lean
  const plano = /^image\/(png|bmp|x-ms-bmp)$/.test(file.type), max = plano ? 1800 : 1280;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);   // fondo blanco para PNG transparentes
    x.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", plano ? 0.8 : 0.72));
    if (!blob) return null;
    if (file.type === "image/jpeg" && k === 1 && blob.size >= file.size) return null;  // ya estaba bien
    return blob;
  } catch { return null; }
}
// Sube con XMLHttpRequest para mostrar el % y no quedarse «pegado» si la señal se cae
async function subirArchivo(bucket, ruta, blob, nombre, alProgreso) {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) throw new Error("Tu sesión venció. Cierra y vuelve a entrar para subir archivos.");
  const fd = new FormData();
  fd.append("cacheControl", "3600");
  fd.append("", blob, nombre);
  let sinRespuesta = false;  // la conexión no respondió: se intenta una vez por la vía normal de Supabase
  await new Promise((ok, mal) => {
    const x = new XMLHttpRequest();
    x.open("POST", `${CONFIG.SUPABASE_URL}/storage/v1/object/${bucket}/${ruta.split("/").map(encodeURIComponent).join("/")}`);
    x.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    x.setRequestHeader("apikey", CONFIG.SUPABASE_ANON_KEY);
    x.setRequestHeader("x-upsert", "false");
    x.timeout = 180000;
    x.upload.onprogress = (e) => { if (e.lengthComputable) alProgreso?.(Math.min(99, Math.round((e.loaded / e.total) * 100))); };
    x.onload = () => {
      if (x.status >= 200 && x.status < 300) return ok();
      let m = ""; try { const j = JSON.parse(x.responseText); m = j.message || j.error || ""; } catch {}
      mal(new Error(/exceed|size/i.test(m) ? "El archivo pesa más de lo permitido (5 MB). Compártelo como enlace de Google Drive u OneDrive." : `No se pudo subir el archivo${m ? ": " + m : ""} (error ${x.status}).`));
    };
    x.onerror = () => { sinRespuesta = true; ok(); };
    x.ontimeout = () => mal(new Error("La subida tardó más de 3 minutos y se canceló. Revisa tu señal e intenta de nuevo."));
    x.send(fd);
  });
  if (!sinRespuesta) return;
  const { error } = await sb.storage.from(bucket).upload(ruta, blob, { contentType: blob.type || undefined });
  if (error) throw new Error(esErrorRed(error) ? "No se pudo subir el archivo: se cortó la conexión. Revisa tu señal e intenta de nuevo." : errorTexto(error));
}
async function guardarComentario(ref, texto, archivo, alProgreso, extra = {}) {
  if (DRIVE_ON && archivo && ref.tarea_id && E.drive?.drive) {
    try { return await guardarEnDrive(ref, texto, archivo, alProgreso, extra); }
    catch (e) { reportarError("drive_subir", `${e?.message || e} · ${archivo.type || "?"} · ${Math.round((archivo.size || 0) / 1024)} KB`); throw e; }
  }
  if (archivo && archivo.size > 25 * 1048576) throw new Error("El archivo pesa más de 25 MB. Compártelo como enlace de Google Drive u OneDrive (clip ＋ → Enlace).");
  const fila = { ...(ref.tarea_id ? { tarea_id: ref.tarea_id } : { proyecto_id: ref.proyecto_id, seccion_id: ref.seccion_id || null }), autor_id: E.yo.id, texto, ...extra };
  const carpeta = ref.tarea_id || ref.proyecto_id;
  if (archivo) {
    const esImg = /^image\/(jpeg|png|webp|heic|heif|bmp|x-ms-bmp)$/.test(archivo.type);
    const reducida = esImg ? await comprimirImagen(archivo) : null;
    const blob = reducida || archivo;
    if (blob.size > 5 * 1048576) throw new Error("El archivo pesa más de 5 MB (máximo). Compártelo como enlace de Google Drive u OneDrive: clip ＋ → «Enlace de Google Drive, Docs u OneDrive».");
    const ext = reducida ? (reducida.type === "image/png" ? "png" : "jpg") : "";
    const nombre = reducida ? `${reducida.type === "image/png" ? "imagen" : "foto"}.${ext}` : archivo.name.replace(/[^\w.\-]+/g, "_").slice(-80);
    fila.foto_path = `${carpeta}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${nombre}`;
    const tipo = reducida ? reducida.type : archivo.type || "application/octet-stream";
    await subirArchivo("fotos", fila.foto_path, blob, nombre, alProgreso);
    Object.assign(fila, { archivo_nombre: tipo.startsWith("image/") ? null : archivo.name, archivo_tipo: tipo, archivo_tamano: blob.size });
  }
  const { data, error } = await sb.from("comentarios").insert(fila).select().single();
  if (error) { if (fila.foto_path) sb.storage.from("fotos").remove([fila.foto_path]); throw error; }
  return data;
}
async function enviarComentario(ref, f, lista) {
  const texto = f.texto.value.trim(), archivo = f.archivo.files[0];
  if (!texto && !archivo) { aviso("Escribe un comentario o adjunta un archivo.", true); f.texto.focus(); return; }
  if (f.dataset.enviando) return;  // ya se está enviando: un segundo toque no duplica
  f.dataset.enviando = "1";
  const btn = f.querySelector("[type=submit]");
  btn.disabled = true; btn.textContent = archivo ? "Subiendo 0%" : "Enviando…";
  try {
    await guardarComentario(ref, texto, archivo, (pct) => (btn.textContent = `Subiendo ${pct}%`));
    f.reset(); mostrarPrevia(f);
    cargarHilo(ref, lista && document.contains(lista) ? lista : null);
    if (archivo) aviso("📎 Archivo subido");
  } catch (err) { aviso(errorTexto(err), true); }
  finally { delete f.dataset.enviando; btn.disabled = false; btn.textContent = "Enviar"; }
}

// =====================================================================
//  CHAT DE LA TAREA: los comentarios como una conversación, fluida como WhatsApp
// =====================================================================
// Se abre con el botón 💬 de cada tarea, con la barra «Chat de la tarea» de su ventana o tocando el aviso de un comentario.
// · Abre al instante (los mensajes ya vistos quedan guardados) y luego se actualiza solo.
// · Lo que escribes aparece de inmediato (🕓 → ✓), el teclado no se cierra y puedes mandar varios seguidos.
// · Los mensajes de los demás llegan en vivo, con «… está escribiendo» y punto verde de quién está en línea.
// Punto rojo de «nuevo»: hay mensajes posteriores a la última vez que abriste la tarea o su chat (se lleva desde la v3.26).
const CORTE_CHAT = Date.parse("2026-12-08T23:20:00Z");
const chatNuevo = (t) => { const c = t && conteosMap.get(t.id); if (!c?.ultimo) return false;
  const u = Date.parse(c.ultimo), v = E.misLecturas.get(t.id); return u > CORTE_CHAT && (!v || u > Date.parse(v)); };
function botonChat(t) {
  const n = conteosMap.get(t.id)?.comentarios || 0, nuevo = chatNuevo(t);
  return `<button type="button" class="btn-chat ${n ? "con" : ""} ${nuevo ? "nuevo" : ""}" data-chat="${t.id}" title="Chat de la tarea"
    aria-label="Chat de la tarea${n ? ` (${n} ${n === 1 ? "mensaje" : "mensajes"})` : ""}${nuevo ? ", con mensajes nuevos" : ""}"><svg class="ico-chat" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8.5L6 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"/></svg>${n ? `<span class="n ${n > 9 ? "largo" : ""}">${n > 99 ? "99+" : n}</span>` : ""}</button>`;
}
const pintarPuntosChat = (id) => { const t = tarea(id); if (!t) return; const nuevo = chatNuevo(t);
  $$(`[data-chat="${id}"], [data-chat-abrir="${id}"]`).forEach((b) => b.classList.toggle("nuevo", nuevo)); };
// Abrir la tarea o su chat la marca como vista (también cuenta como «leída» en Seguimiento)
async function marcarChatVisto(id) {
  if (!id || !E.yo) return;
  try { marcarVistoLocal(id); } catch {}
  const c = conteosMap.get(id);
  if (c?.ultimo) { E.misLecturas.set(id, c.ultimo); pintarPuntosChat(id); }
  // v3.97: los mensajes de este chat dejan de contar al instante (la franja, el botón de chats y la burbuja del ícono se actualizan ya)
  const ahora = new Date().toISOString();
  if (!(E.misLecturas.get(id) >= ahora)) E.misLecturas.set(id, ahora);
  const x = sinLeer.porTarea.get(id);
  if (x) { const porTarea = new Map(sinLeer.porTarea); porTarea.delete(id); sinLeer = { total: Math.max(0, sinLeer.total - x.n), porTarea };
    pintarBotonChats(false); ponerInsignia(sinLeer.total); pintarFranjaPendientes(); if (bandejaDlg.open) pintarBandeja(); }
  // v3.71: se marca vista al instante en este teléfono (sin esperar al servidor) y se quitan los avisos
  const clave = `${id}:${E.yo.id}`, previa = E.lecturas?.get(clave);
  if (E.lecturas && (!previa || previa.visto < new Date().toISOString())) { E.lecturas.set(clave, { tarea_id: id, usuario_id: E.yo.id, visto: new Date().toISOString() }); refrescarAvisosLectura(id); }
  const { error } = await sb.rpc("marcar_leida", { tarea: id });
  if (error) { guardarLecturaPendiente(id); contarSinLeer(); return; }
  quitarLecturaPendiente(id);
  const { data } = await sb.from("lecturas").select("visto").eq("tarea_id", id).eq("usuario_id", E.yo.id).maybeSingle();
  if (data?.visto) { const x = { tarea_id: id, usuario_id: E.yo.id, visto: data.visto };
    E.misLecturas.set(id, data.visto); E.lecturas?.set(clave, x); pintarPuntosChat(id); lecturaCambio(x); }
  contarSinLeer(); refrescarAvisosLectura(id);
}
// Si no hubo señal al abrirla, se vuelve a enviar sola después
const leerLecturasPend = () => { try { return JSON.parse(localStorage.getItem("lecturas-pend:" + (E.yo?.id || "")) || "[]"); } catch { return []; } };
const guardarLecturaPendiente = (id) => { try { localStorage.setItem("lecturas-pend:" + E.yo.id, JSON.stringify([...new Set([...leerLecturasPend(), id])].slice(-200))); } catch {} };
const quitarLecturaPendiente = (id) => { const l = leerLecturasPend(); if (l.includes(id)) try { localStorage.setItem("lecturas-pend:" + E.yo.id, JSON.stringify(l.filter((x) => x !== id))); } catch {} };
async function enviarLecturasPendientes() {
  if (!E.yo || !navigator.onLine) return;
  for (const id of leerLecturasPend()) { if (!tarea(id)) { quitarLecturaPendiente(id); continue; } const { error } = await sb.rpc("marcar_leida", { tarea: id }); if (error) break; quitarLecturaPendiente(id); }
}
addEventListener("online", () => setTimeout(enviarLecturasPendientes, 1500));
document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(enviarLecturasPendientes, 2000); });
// Quita la tarea de «Recién agregadas» y del aviso de arriba en cuanto se abre
function refrescarAvisosLectura(id) {
  try { pintarFranjaPendientes(); } catch {}
  navigator.serviceWorker?.getRegistration?.().then((r) => r?.getNotifications?.()).then((ns) => (ns || []).filter((n) => n.tag === id || (n.data?.url || "").includes(id)).forEach((n) => n.close())).catch(() => {});
  if (E.vista === "inicio" && !modal.open && !document.body.matches(".modo-sel, .modo-orden") && document.querySelector(`.tarea[data-id="${id}"] .et-nueva`)) render();
}
// Barra de la ventana de la tarea: muestra el último mensaje y abre el chat
function lanzadorChatHTML(t) {
  const n = conteosMap.get(t.id)?.comentarios || 0;
  return `<button type="button" class="chat-lanzador ${chatNuevo(t) ? "nuevo" : ""}" data-chat-abrir="${t.id}">
    <span class="cl-ico" aria-hidden="true">💬</span>
    <span class="cl-txt"><b>Chat de la tarea${n ? ` · ${n}` : ""}</b><small id="chat-ultimo">${n ? "Cargando el último mensaje…" : "Escribe el primer mensaje: avances, dudas o fotos"}</small></span>
    <span class="cl-ir" aria-hidden="true">›</span></button>`;
}
async function pintarLanzadorChat(id) {
  const { data } = await sb.from("comentarios").select("texto,autor_id,autor_externo,creado,foto_path").eq("tarea_id", id).order("creado", { ascending: false }).limit(1);
  const el = $(`#modal-cuerpo .chat-lanzador[data-chat-abrir="${id}"] #chat-ultimo`), c = data?.[0];
  if (!el || !c) return;
  const quien = c.autor_id === E.yo.id ? "Tú" : nombreAutor(c).split(" ")[0];
  el.textContent = `${quien}: ${c.texto || "📎 archivo"} · ${haceCuanto(c.creado)}`;
}
const conEnlaces = (s) => conMenciones(esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => { const d = tipoDoc(u);
  return d ? `<a class="doc-nube doc-${d[2]}" href="${u}" target="_blank" rel="noopener"><span class="dn-ico">${d[0]}</span><span class="dn-txt"><b>${d[1]}</b><small>Abrir en ${d[0] === "G" ? "Google" : "OneDrive"} ↗</small></span></a>`
    : `<a href="${u}" target="_blank" rel="noopener">${u}</a>`; }));
const etiquetaDia = (iso) => { const h = hoy(); return iso === h ? "Hoy" : iso === sumarDias(h, -1) ? "Ayer" : mayus(fecha(iso).toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })); };
const horaMsg = (ts) => new Date(ts).toLocaleTimeString("es", { hour: "2-digit", minute: "2-digit" });
const urlsDe = (lista) => Object.fromEntries(lista.filter((c) => c.foto_path).map((c) => [c.foto_path, urlsFirmadas.get(c.foto_path)?.url]));
// Íconos del chat (trazos de Lucide, licencia ISC)
const svgChat = (d, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICO_CHAT = {
  atras: svgChat('<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>'),
  tarea: svgChat('<rect width="8" height="4" x="8" y="2" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="m9 14 2 2 4-4"/>'),
  clip: svgChat('<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'),
  camara: svgChat('<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>'),
  enviar: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3.714 3.048a.498.498 0 0 0-.683.627l2.843 7.627a2 2 0 0 1 0 1.396l-2.842 7.627a.498.498 0 0 0 .682.627l18-8.5a.5.5 0 0 0 0-.904z"/></svg>',
  abajo: svgChat('<path d="m6 9 6 6 6-6"/>'),
  visto: svgChat('<path d="M20 6 9 17l-5-5"/>', "tick"),
  doble: svgChat('<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>', "tick doble"),
  reloj: svgChat('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', "tick"),
  subir: svgChat('<path d="M12 13v8"/><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="m8 17 4-4 4 4"/>'),
  girando: svgChat('<path d="M21 12a9 9 0 1 1-6.219-8.56"/>', "gira"),
  listo: svgChat('<circle cx="12" cy="12" r="9"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'),
  alerta: svgChat('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16h.01"/>'),
  enlace: svgChat('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
};
const extArchivo = (n) => (String(n || "").match(/\.([a-z0-9]{1,5})$/i)?.[1] || "").toLowerCase();
const COLOR_TIPO = { pdf: "#e5484d", doc: "#2b6cb0", docx: "#2b6cb0", xls: "#16a34a", xlsx: "#16a34a", csv: "#16a34a", ppt: "#ea580c", pptx: "#ea580c", zip: "#a16207", rar: "#a16207", dwg: "#7c3aed", dxf: "#7c3aed" };
const htmlArchivo = (u, nombre, tam, sub) => { const e = extArchivo(nombre);
  return `<${u ? `a href="${u}" target="_blank" rel="noopener"` : "span"} class="archivo"><span class="arch-ico" style="--tipo:${COLOR_TIPO[e] || "#64748b"}">${esc((e || "doc").slice(0, 4).toUpperCase())}</span>`
    + `<span class="arch-txt"><b>${esc(nombre || "archivo")}</b><small>${sub || [fmtTam(tam), e.toUpperCase()].filter(Boolean).join(" · ")}</small></span></${u ? "a" : "span"}>`; };
const firmaChat = (lista, urls) => lista.map((c) => c.id + ":" + (c.fc_estado || "") + (c.foto_path ? ":" + (urls[c.foto_path] || "") : "")).join(",");
const claveAutor = (c) => c?.autor_id || "fc:" + (c?.autor_externo || "");
// ¿Este mensaje se puede publicar en Freedcamp? (tarea enlazada; quien lo escribió o un administrador)
const puedeFreedcamp = (c, mio) => !c._estado && c.origen !== "freedcamp" && !!tarea(c.tarea_id)?.freedcamp_id && (mio || esAdmin()) && c.fc_estado !== "pendiente" && c.fc_estado !== "enviado";
// v4.2.6 · Estatus de Freedcamp: una sola línea debajo del mensaje, con el mismo lugar y tamaño en todos los casos
function lineaFreedcamp(c, puede) {
  if (c.origen === "freedcamp" || c._estado) return "";
  const linea = (clase, ico, txt, extra = "", ayuda = "") => `<div class="fc-linea ${clase}"${ayuda ? ` title="${esc(ayuda)}"` : ""}>${ico}<span>${txt}</span>${extra}</div>`;
  if (c.fc_estado === "pendiente") return linea("va", ICO_CHAT.girando, "Subiendo a Freedcamp");
  if (c.fc_estado === "enviado") return c.fc_error ? linea("ojo", ICO_CHAT.alerta, "En Freedcamp, sin el archivo", "", c.fc_error) : linea("ok", ICO_CHAT.listo, "En Freedcamp");
  if (c.fc_estado === "error") return linea(c.freedcamp_id ? "mal falta" : "mal", ICO_CHAT.alerta, `${c.freedcamp_id ? "Llegó el texto, falta el archivo" : "No se pudo subir"}${c.fc_error ? `<small>${esc(c.fc_error.replace(/^Falta el archivo: /, ""))}</small>` : ""}`,
    puede ? `<button type="button" data-fc-enviar="${esc(c.id)}">${c.freedcamp_id ? "Subir archivo" : "Reintentar"}</button>` : "");
  return puede ? `<button type="button" class="fc-linea subir" data-fc-enviar="${esc(c.id)}">${ICO_CHAT.subir}<span>Subir a Freedcamp</span></button>` : "";
}
// Un mensaje (con su separador de día si cambia); «ant» es el mensaje de arriba
function htmlMensaje(c, ant, urls) {
  const d = isoLocal(new Date(c.creado)), dAnt = ant ? isoLocal(new Date(ant.creado)) : "";
  const mio = c.autor_id === E.yo.id, a = autorDe(c), u = c._local || urls[c.foto_path];
  const seguido = !!ant && claveAutor(ant) === claveAutor(c) && d === dAnt && Date.parse(c.creado) - Date.parse(ant.creado) < 600000;
  const sep = d !== dAnt ? `<div class="chat-dia"><span>${esc(etiquetaDia(d))}</span></div>` : "";
  const esImg = c._local ? true : c.foto_path && (!c.archivo_tipo || c.archivo_tipo.startsWith("image/"));
  const puede = !c._estado && (mio || esAdmin());
  const marca = c._estado === "enviando" ? `<span class="marca" title="Enviando" aria-label="Enviando">${ICO_CHAT.reloj}</span>`
    : mio ? marcaEntrega(c) : "";
  const foto = !!u && esImg, aFc = puedeFreedcamp(c, mio);
  const clases = ["burbuja", c.texto && "con-texto", foto && "con-foto", foto && !c.texto && "solo-foto"].filter(Boolean).join(" ");
  return sep + `<div class="cmsg ${mio ? "mio" : ""} ${seguido ? "seguido" : ""} ${c._estado || ""}" data-id="${esc(c.id)}" ${puede ? "data-puede" : ""}>
    ${mio ? "" : avatar(a)}
    <div class="cmsg-cuerpo"><div class="${clases}">${!mio && !seguido ? `<div class="quien" style="--c:${colorDe(claveAutor(c))}">${esc(a?.nombre || "—")}${c.origen === "freedcamp" ? ` <span class="fc-tag">Freedcamp</span>` : ""}</div>` : ""}
      ${c.responde_a ? htmlCita(c.responde_a) : ""}
      ${foto ? `<img src="${u}" alt="Foto" ${c._local ? "" : `loading="lazy"`} data-ver="${u}" />` : ""}
      ${u && !esImg ? ((c.archivo_tipo || "").startsWith("audio/") ? `<audio class="nota-voz" controls preload="metadata" src="${u}"></audio>` : htmlArchivo(u, c.archivo_nombre, c.archivo_tamano)) : ""}
      ${c._archivo ? htmlArchivo("", c._archivo, 0, "Subiendo…") : ""}
      ${c.drive_id ? htmlDriveMsg(c, foto) : ""}
      ${c.foto_path && !u ? `<span class="suave">📎 Archivo no disponible</span>` : ""}
      ${c.texto ? `<p>${conEnlaces(c.texto)}</p>` : ""}
      <span class="hora">${c._estado === "enviando" && (c._local || c._archivo) ? `<b class="avance">0%</b>` : ""}${horaMsg(c.creado)}${marca}</span>
    </div><div class="reacc" data-r="${esc(c.id)}"></div>${lineaFreedcamp(c, aFc)}${puede ? `<div class="cmsg-acciones">${mio && !c._estado ? `<small class="cmsg-info" data-info="${esc(c.id)}">${esc(infoEntrega(c))}</small>` : ""}<button type="button" class="chat-borrar" data-borrar-com="${c.id}" data-ruta="${esc(c.foto_path || "")}">Eliminar</button></div>` : ""}</div></div>`;
}
// v3.32 · Palomitas como WhatsApp: ✓ enviado · ✓✓ gris entregado · ✓✓ azul leído (por todas las personas de la tarea)
// Entregado = le llegó el aviso al teléfono, tenía la app abierta después del mensaje o está en línea
let estadoChat = { tarea: null, personas: [] };
function entregaDe(c) {
  const t0 = Date.parse(c.creado);
  const otros = estadoChat.tarea === c.tarea_id ? estadoChat.personas.filter((p) => p.usuario_id !== c.autor_id && perfil(p.usuario_id)) : [];
  const leyo = (p) => !!p.leido && Date.parse(p.leido) >= t0;
  const llego = (p) => leyo(p) || (!!p.entregado && Date.parse(p.entregado) >= t0) || E.enLinea.has(p.usuario_id);
  return { otros, leyo, llego };
}
function marcaEntrega(c) {
  const { otros, leyo, llego } = entregaDe(c);
  if (otros.length && otros.every(leyo)) return `<span class="marca leido" title="Leído" aria-label="Leído">${ICO_CHAT.doble}</span>`;
  if (otros.length && otros.every(llego)) return `<span class="marca" title="Entregado" aria-label="Entregado">${ICO_CHAT.doble}</span>`;
  return `<span class="marca" title="Enviado" aria-label="Enviado">${ICO_CHAT.visto}</span>`;
}
// Detalle al tocar tu mensaje (como «Info» de WhatsApp)
function infoEntrega(c) {
  const { otros, leyo, llego } = entregaDe(c), nombre = (p) => perfil(p.usuario_id).nombre.split(" ")[0];
  if (!otros.length) return "✓ Enviado";
  const l = otros.filter(leyo), e = otros.filter((p) => llego(p) && !leyo(p)), n = otros.filter((p) => !llego(p));
  return [l.length && `✓✓ Leído: ${l.map((p) => `${nombre(p)} ${cuandoCorto(p.leido)}`).join(", ")}`,
    e.length && `✓✓ Entregado: ${e.map(nombre).join(", ")}`, n.length && `✓ Sin entregar: ${n.map(nombre).join(", ")}`].filter(Boolean).join(" · ");
}
function repintarMarcas() {
  if (!chatRef) return;
  for (const c of confirmados()) {
    if (c.autor_id !== E.yo.id) continue;
    const el = chatLista.querySelector(`.cmsg[data-id="${c.id}"]`); if (!el) continue;
    const m = el.querySelector(".hora .marca"); if (m) m.outerHTML = marcaEntrega(c);
    const i = el.querySelector(`[data-info="${c.id}"]`); if (i) i.textContent = infoEntrega(c);
  }
}
async function cargarEstadoChat(id) {
  if (!id) return;
  const { data, error } = await sb.rpc("estado_chat", { tarea: id });
  if (error || !chatRef || chatRef.tarea_id !== id) return;   // base sin v3.16: queda ✓ «Enviado»
  estadoChat = { tarea: id, personas: data || [] };
  repintarMarcas();
}
// Con el chat abierto se revisa cada 30 segundos (avisos que llegaron, quién lo abrió)
setInterval(() => { if (chatDlg.open && chatRef?.tarea_id && !document.hidden) cargarEstadoChat(chatRef.tarea_id); }, 30000);
const htmlChat = (lista, urls) => !lista.length
  ? `<div class="chat-vacio"><span aria-hidden="true">💬</span><p><b>Aún no hay mensajes.</b><br>Escribe avances, dudas o acuerdos, o manda una foto del trabajo.</p></div>`
  : lista.map((c, i) => htmlMensaje(c, lista[i - 1], urls)).join("");

// ---------- La ventana del chat (se crea una sola vez) ----------
document.body.insertAdjacentHTML("beforeend", `<dialog id="chat" class="chat" aria-labelledby="chat-titulo">
  <div class="chat-cab">
    <button type="button" class="chat-cerrar" data-chat-cerrar aria-label="Cerrar el chat">${ICO_CHAT.atras}</button>
    <span class="chat-avatar" id="chat-avatar" aria-hidden="true">${ICO_CHAT.tarea}</span>
    <button type="button" class="chat-tarea" id="chat-tarea" title="Ver la tarea completa"><strong id="chat-titulo"></strong><span class="chat-sub-fila"><i class="chat-vivo" id="chat-vivo" aria-hidden="true"></i><small id="chat-sub"></small></span></button>
    <span id="chat-personas"></span>
  </div>
  <div class="chat-fc oculto" id="chat-fc"></div>
  <div class="chat-cuerpo">
    <div class="lista-comentarios chat-lista" id="chat-lista" aria-live="polite"></div>
    <button type="button" class="chat-bajar oculto" id="chat-bajar" aria-label="Ir al último mensaje">${ICO_CHAT.abajo}<span></span></button>
  </div>
  <form class="nuevo-comentario chat-redactar" id="chat-form" autocomplete="off" novalidate>
    <div class="previa oculto"></div>
    <div class="chat-barra">
      <div class="chat-caja">
        <button type="button" class="chat-adjuntar chat-mas" id="chat-mas" title="Adjuntar, escanear o enlazar un documento" aria-label="Adjuntar, escanear o enlazar un documento">${ICO_CHAT.clip}</button><input type="file" name="archivo" hidden aria-label="Adjuntar archivo o foto" />
        <textarea name="texto" rows="1" placeholder="Mensaje" aria-label="Mensaje"></textarea>
        <label class="chat-adjuntar chat-camara" title="Tomar una foto">${ICO_CHAT.camara}<input type="file" name="camara" accept="image/*" capture="environment" aria-label="Tomar una foto" /></label>
      </div>
      <button type="submit" class="chat-enviar" aria-label="Enviar">${ICO_CHAT.enviar}</button>
    </div>
  </form>
  <div class="chat-visor oculto" id="chat-visor" role="dialog" aria-label="Foto"><img alt="Foto" /><button type="button" class="btn-icono" aria-label="Cerrar la foto">✕</button></div>
</dialog>`);
$("#chat").dataset.estilo = apariencia().chat;
const chatDlg = $("#chat"), chatForm = $("#chat-form"), chatLista = $("#chat-lista"), chatBajar = $("#chat-bajar"), chatVisor = $("#chat-visor");
let chatRef = null, chatDatos = [], adjuntoChat = null, nuevosAbajo = 0;
const chatCache = new Map();   // tarea → mensajes ya cargados (para abrir al instante)
const borradores = new Map();  // lo que dejaste escrito en cada chat
const tecladoFisico = () => matchMedia("(pointer: fine)").matches;
const crecerTexto = (ta) => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 140) + "px"; };
const confirmados = () => chatDatos.filter((c) => !c._estado);

function textoSubChat(t) {
  return [proyecto(t.proyecto_id)?.nombre || "Bandeja", t.fecha_limite && formatoFecha(t.fecha_limite), hecha(t) ? "Completada" : ESTADOS[t.estado]].filter(Boolean).join(" · ");
}
// Quién participa (sin ti), con punto verde si está en línea
function pintarPersonasChat() {
  const t = chatRef && tarea(chatRef.tarea_id); if (!t) return;
  const ids = [...new Set([...asignadosDe(t), t.creado_por])].filter((u) => u && u !== E.yo.id).slice(0, 4);
  $("#chat-personas").innerHTML = ids.map((u) => { const p = perfil(u), vivo = E.enLinea.has(u);
    return p ? `<span class="cp ${vivo ? "en-linea" : ""}" title="${esc(p.nombre)}${vivo ? " · en línea" : ""}">${avatar(p)}</span>` : ""; }).join("");
}
// «… está escribiendo»: se avisa por el canal del equipo (como mucho cada 2,5 s) y dura 4 s
const escribiendo = new Map();
let ultimoAvisoEscribiendo = 0;
function avisarEscribiendo() {
  if (!chatRef || !canalPresencia?.send || Date.now() - ultimoAvisoEscribiendo < 2500) return;
  ultimoAvisoEscribiendo = Date.now();
  try { canalPresencia.send({ type: "broadcast", event: "escribiendo", payload: { tarea: chatRef.tarea_id, usuario: E.yo.id } })?.catch?.(() => {}); } catch {}
}
function mostrarEscribiendo(p) {
  if (!p || !chatRef || p.tarea !== chatRef.tarea_id || p.usuario === E.yo?.id) return;
  clearTimeout(escribiendo.get(p.usuario));
  escribiendo.set(p.usuario, setTimeout(() => { escribiendo.delete(p.usuario); pintarSubChat(); }, 4000));
  pintarSubChat();
}
function pintarSubChat() {
  const t = chatRef && tarea(chatRef.tarea_id), sub = $("#chat-sub"); if (!t) return;
  const quienes = [...escribiendo.keys()].map((u) => (perfil(u)?.nombre || "Alguien").split(" ")[0]);
  sub.classList.toggle("escribiendo", quienes.length > 0);
  sub.textContent = quienes.length ? `${quienes.join(" y ")} ${quienes.length > 1 ? "están" : "está"} escribiendo…` : textoSubChat(t);
}

function abrirChat(t) {
  if (!t) return aviso("No se encontró la tarea (puede que ya no la tengas asignada).", true);
  if (chatRef?.tarea_id && chatRef.tarea_id !== t.id) borradores.set(chatRef.tarea_id, chatForm.texto.value);
  chatRef = { tarea_id: t.id };
  escribiendo.forEach((x) => clearTimeout(x)); escribiendo.clear();
  $("#chat-titulo").textContent = t.titulo;
  $("#chat-avatar").style.setProperty("--pc", proyecto(t.proyecto_id)?.color || "#2563eb");
  pintarFranjaFreedcamp(t);
  pintarSubChat(); pintarPersonasChat();
  chatLista.hilo = chatRef; chatLista.dataset.hilo = claveHilo(chatRef);
  // Abre al instante con lo que ya se había cargado; luego se actualiza solo
  const cache = chatCache.get(t.id);
  chatDatos = cache ? [...cache] : [];
  const urls = urlsDe(chatDatos);
  chatLista.innerHTML = cache ? htmlChat(chatDatos, urls) : `<div class="spinner chico"></div>`;
  chatLista.dataset.firma = cache ? firmaChat(chatDatos, urls) : ""; chatLista.dataset.cargado = cache ? "1" : "";
  chatForm.texto.value = borradores.get(t.id) || ""; ponerAdjunto(null);
  chatDlg.style.transform = ""; chatDlg.classList.remove("arrastrando");
  if (!chatDlg.open) {
    chatDlg.showModal(); pistaSalirChat();
    // En la computadora se puede escribir de una vez; en el celular no se abre el teclado solo
    if (tecladoFisico()) chatForm.texto.focus({ preventScroll: true }); else document.activeElement?.blur?.();
  }
  crecerTexto(chatForm.texto); ajustarChat(); bajarChat();
  if (estadoChat.tarea !== t.id) estadoChat = { tarea: t.id, personas: [] };
  cargarHilo(chatRef, chatLista);
  marcarChatVisto(t.id);
  cargarEstadoChat(t.id);
  if (tecladoFisico()) setTimeout(() => chatForm.texto.focus(), 60);
}
// Lo que trae el servidor (al abrir, al volver a la app o si algo cambió)
function pintarChat(l, data, urls) {
  if (l !== chatLista || !chatRef) return;
  chatCache.set(chatRef.tarea_id, data);
  const pend = chatDatos.filter((c) => c._estado), firma = firmaChat(data, urls);
  if (l.dataset.firma === firma && !pend.length && l.dataset.cargado) return;  // nada cambió: no se repinta
  const abajo = !l.dataset.cargado || l.dataset.abajo !== "0";
  chatDatos = [...data, ...pend];
  l.innerHTML = htmlChat(chatDatos, urls);
  l.dataset.firma = firma; l.dataset.cargado = "1";
  if (abajo) bajarChat();
}
// Un mensaje nuevo (de otra persona en vivo, o el mío ya guardado) se agrega sin recargar todo
async function chatAgregar(c) {
  if (!chatRef || c.tarea_id !== chatRef.tarea_id || chatDatos.some((x) => x.id === c.id)) return;
  if (c.foto_path && !urlsFirmadas.get(c.foto_path)) await firmarFotos([c.foto_path]);
  if (!chatRef || c.tarea_id !== chatRef.tarea_id || chatDatos.some((x) => x.id === c.id)) return;
  if (escribiendo.has(c.autor_id)) { clearTimeout(escribiendo.get(c.autor_id)); escribiendo.delete(c.autor_id); pintarSubChat(); }
  // Si es mío y todavía está «enviando…», ese globo se cambia por el guardado
  if (c.autor_id === E.yo.id) {
    const p = chatDatos.find((x) => x._estado === "enviando" && x.texto === (c.texto || "") && !!(x._local || x._archivo) === !!c.foto_path);
    if (p) { p._hecho = c; chatDatos = chatDatos.filter((x) => x !== p); chatLista.querySelector(`.cmsg[data-id="${p.id}"]`)?.remove(); }
  }
  const conf = confirmados(), pend = chatDatos.filter((x) => x._estado), abajo = chatLista.dataset.abajo !== "0";
  $(".chat-vacio", chatLista)?.remove();
  const html = htmlMensaje(c, conf[conf.length - 1], urlsDe([c]));
  const antes = pend.length ? chatLista.querySelector(`.cmsg[data-id="${pend[0].id}"]`) : null;
  antes ? antes.insertAdjacentHTML("beforebegin", html) : chatLista.insertAdjacentHTML("beforeend", html);
  chatDatos = [...conf, c, ...pend];
  chatCache.set(chatRef.tarea_id, confirmados());
  chatLista.dataset.firma = firmaChat(confirmados(), urlsDe(confirmados()));
  if (abajo || c.autor_id === E.yo.id) bajarChat(true); else { nuevosAbajo++; pintarBajar(); }
  // Mi mensaje: unos segundos después ya salió el aviso → se revisa si llegó (✓✓)
  if (c.autor_id === E.yo.id) { const id = c.tarea_id; setTimeout(() => cargarEstadoChat(id), 7000); }
}
// Un mensaje borrado (aquí o en otro teléfono) desaparece al instante
function chatQuitar(id) {
  if (!chatRef || !id || !chatDatos.some((x) => x.id === id)) return;
  chatDatos = chatDatos.filter((x) => x.id !== id);
  chatCache.set(chatRef.tarea_id, confirmados());
  const urls = urlsDe(chatDatos);
  chatLista.innerHTML = htmlChat(chatDatos, urls); chatLista.dataset.firma = firmaChat(confirmados(), urls);
}
function bajarChat(suave = false) {
  chatLista.scrollTo({ top: chatLista.scrollHeight, behavior: suave ? "smooth" : "auto" });
  chatLista.dataset.abajo = "1"; nuevosAbajo = 0; pintarBajar();
  $$("img", chatLista).forEach((im) => { if (!im.complete) im.addEventListener("load", () => { if (chatLista.dataset.abajo === "1") chatLista.scrollTop = chatLista.scrollHeight; }, { once: true }); });
}
function pintarBajar() {
  const ver = chatLista.dataset.abajo === "0";
  chatBajar.classList.toggle("oculto", !ver);
  chatBajar.querySelector("span").textContent = ver && nuevosAbajo ? nuevosAbajo : "";
}
// En el celular el chat ocupa la pantalla visible: así la caja de escribir queda sobre el teclado
let altoVisible = { ancho: 0, max: 0 };   // lo más alto que se ha visto la pantalla en esta orientación
function ajustarChat() {
  const vv = window.visualViewport; if (!chatDlg.open) return;
  if (!vv || innerWidth > 860) { chatDlg.style.removeProperty("--alto-chat"); chatDlg.style.removeProperty("--arriba-chat"); chatDlg.classList.remove("con-teclado"); return; }
  chatDlg.style.setProperty("--alto-chat", vv.height + "px"); chatDlg.style.setProperty("--arriba-chat", vv.offsetTop + "px");
  // v4.2.3: con el teclado abierto sobra el espacio que se guarda abajo para la raya de inicio del iPhone
  if (altoVisible.ancho !== innerWidth) altoVisible = { ancho: innerWidth, max: 0 };
  altoVisible.max = Math.max(altoVisible.max, innerHeight, vv.height);
  chatDlg.classList.toggle("con-teclado", altoVisible.max - vv.height > 120);
  if (chatLista.dataset.abajo !== "0") chatLista.scrollTop = chatLista.scrollHeight;
}
window.visualViewport?.addEventListener("resize", ajustarChat);
window.visualViewport?.addEventListener("scroll", ajustarChat);
chatLista.addEventListener("scroll", () => {
  const abajo = chatLista.scrollHeight - chatLista.scrollTop - chatLista.clientHeight < 80;
  chatLista.dataset.abajo = abajo ? "1" : "0"; if (abajo) nuevosAbajo = 0; pintarBajar();
}, { passive: true });
chatBajar.addEventListener("click", () => bajarChat(true));
// Tocar una foto la abre grande dentro del chat; tocar un mensaje propio muestra «Eliminar»
chatLista.addEventListener("click", (e) => {
  const img = e.target.closest("img[data-ver]");
  if (img) { e.stopPropagation(); $("img", chatVisor).src = img.dataset.ver; chatVisor.classList.remove("oculto"); return; }
  const fcb = e.target.closest("[data-fc-enviar]");
  if (fcb) { e.stopPropagation(); return publicarEnFreedcamp(fcb.dataset.fcEnviar); }
  const men = e.target.closest("[data-abrir-mencion]"); if (men) { e.preventDefault(); e.stopPropagation(); return abrirMencion(men.dataset.abrirMencion); }
  if (e.target.closest("a,button")) return;
  const m = e.target.closest(".cmsg[data-puede]");
  $$(".cmsg.sel", chatLista).forEach((x) => x !== m && x.classList.remove("sel"));
  m?.classList.toggle("sel");
  if (m?.classList.contains("sel")) $(".cmsg-acciones", m)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});
const cerrarVisor = () => { chatVisor.classList.add("oculto"); $("img", chatVisor).removeAttribute("src"); };
chatVisor.addEventListener("click", cerrarVisor);
chatDlg.addEventListener("cancel", (e) => { if (!chatVisor.classList.contains("oculto")) { e.preventDefault(); cerrarVisor(); } });
chatDlg.addEventListener("click", (e) => { if (e.target === chatDlg || e.target.closest("[data-chat-cerrar]")) chatDlg.close(); });
chatDlg.addEventListener("close", () => {
  if (chatRef?.tarea_id) borradores.set(chatRef.tarea_id, chatForm.texto.value);
  chatRef = null; chatLista.hilo = null; chatLista.dataset.hilo = ""; cerrarVisor();
  escribiendo.forEach((x) => clearTimeout(x)); escribiendo.clear();
});
$("#chat-tarea").addEventListener("click", () => {
  const id = chatRef?.tarea_id; chatDlg.close();
  if (id && !(modal.open && modalTareaId === id)) modalTarea(tarea(id));
});
// Adjuntos: 📎 (archivo o galería) y 📷 (cámara); se ven arriba de la caja antes de enviar
function ponerAdjunto(file) {
  adjuntoChat = file || null;
  chatForm.archivo.value = ""; chatForm.camara.value = "";
  const pv = $(".previa", chatForm);
  if (!adjuntoChat) { pv.classList.add("oculto"); pv.innerHTML = ""; }
  else {
    pv.classList.remove("oculto");
    pv.innerHTML = (adjuntoChat.type.startsWith("image/") ? `<img class="vista-previa" src="${URL.createObjectURL(adjuntoChat)}" alt="" />` : htmlArchivo("", adjuntoChat.name, adjuntoChat.size))
      + `<button type="button" class="btn-icono chat-quitar" title="Quitar" aria-label="Quitar el adjunto">✕</button>`;
  }
  chatForm.classList.toggle("con-adjunto", !!adjuntoChat);
}
chatForm.archivo.addEventListener("change", () => ponerAdjunto(chatForm.archivo.files[0]));
// v3.88 · Pegar una imagen copiada (captura de pantalla, foto copiada) directo en el chat: Ctrl+V / ⌘V o «Pegar» en el teléfono
function nombrarCaptura(f) {
  const d = new Date(), z = (n) => String(n).padStart(2, "0"), ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
  return new File([f], `captura-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${ext}`, { type: f.type || "image/png" });
}
function imagenPegada(e) {
  const it = [...(e.clipboardData?.items || [])].find((x) => x.kind === "file" && x.type.startsWith("image/"));
  const f = it?.getAsFile() || [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
  return f ? nombrarCaptura(f) : null;
}
document.addEventListener("paste", (e) => {
  const f = imagenPegada(e); if (!f) return;
  // 1) Chat de la tarea (abierto)
  if (chatDlg.open) { e.preventDefault(); ponerAdjunto(f); navigator.vibrate?.(8); aviso("📋 Imagen pegada"); return; }
  // 2) Comentarios dentro de la ficha de la tarea o de un proyecto
  const fc = document.activeElement?.closest?.("form.nuevo-comentario");
  if (fc?.archivo) { e.preventDefault(); const dt = new DataTransfer(); dt.items.add(f); fc.archivo.files = dt.files; mostrarPrevia(fc); aviso("📋 Imagen pegada"); }
});
// Desde el menú 📎 (útil en el teléfono, donde no siempre aparece «Pegar» con una imagen)
async function pegarImagenBoton() {
  try {
    if (!navigator.clipboard?.read) throw new Error("no");
    for (const item of await navigator.clipboard.read()) {
      const tipo = item.types.find((t) => t.startsWith("image/"));
      if (tipo) { ponerAdjunto(nombrarCaptura(await item.getType(tipo))); navigator.vibrate?.(8); return; }
    }
    aviso("No hay ninguna imagen copiada. Copia una foto o haz una captura y vuelve a intentar", true);
  } catch (err) {
    aviso(err?.name === "NotAllowedError" ? "El teléfono no dio permiso para leer lo copiado. Mantén el dedo en el cuadro de mensaje y toca «Pegar»" : "Tu navegador no deja leer imágenes copiadas desde aquí. Mantén el dedo en el cuadro de mensaje y toca «Pegar»", true);
  }
}
$("#chat-mas").addEventListener("click", (e) => { e.preventDefault(); menuAdjuntar(e.currentTarget); });
iniciarMencionesChat();
chatForm.camara.addEventListener("change", () => ponerAdjunto(chatForm.camara.files[0]));
chatForm.addEventListener("click", (e) => { if (e.target.closest(".chat-quitar")) { e.stopPropagation(); ponerAdjunto(null); } });
chatForm.texto.addEventListener("input", () => {
  crecerTexto(chatForm.texto);
  chatForm.classList.toggle("con-texto", chatForm.texto.value.trim() !== "");
  if (chatForm.texto.value) avisarEscribiendo();
});
// Con teclado de computadora: Enter envía y Mayús+Enter hace un salto de línea
chatForm.texto.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && tecladoFisico()) { e.preventDefault(); enviarChat(); }
});
chatForm.addEventListener("submit", (e) => { e.preventDefault(); enviarChat(); });
// El botón ➤ no le quita el foco a la caja: el teclado del celular se queda abierto, como en WhatsApp
const btnEnviar = $(".chat-enviar", chatForm);
btnEnviar.addEventListener("mousedown", (e) => e.preventDefault());
btnEnviar.addEventListener("touchend", (e) => { e.preventDefault(); enviarChat(); });
async function enviarChat() {
  const f = chatForm, ref = chatRef; if (!ref) return;
  const texto = f.texto.value.trim(), archivo = adjuntoChat;
  if (!texto && !archivo) { f.texto.focus(); return; }
  const esImg = !!archivo && archivo.type.startsWith("image/");
  const responde = respuestaChat?.id && !String(respuestaChat.id).startsWith("tmp-") ? respuestaChat.id : null; ponerRespuesta(null);
  const temp = { id: "tmp-" + Date.now() + Math.random().toString(36).slice(2, 6), tarea_id: ref.tarea_id, autor_id: E.yo.id, texto, creado: new Date().toISOString(), responde_a: responde, archivo_tipo: archivo?.type,
    _estado: "enviando", _local: esImg ? URL.createObjectURL(archivo) : null, _archivo: archivo && !esImg ? archivo.name : null };
  // La caja se limpia al instante y el mensaje aparece de una vez (🕓 mientras se guarda)
  f.texto.value = ""; crecerTexto(f.texto); f.classList.remove("con-texto"); ponerAdjunto(null); borradores.delete(ref.tarea_id);
  $(".chat-vacio", chatLista)?.remove();
  chatLista.insertAdjacentHTML("beforeend", htmlMensaje(temp, chatDatos[chatDatos.length - 1], {}));
  chatDatos.push(temp); bajarChat(true);
  const nodo = () => chatLista.querySelector(`.cmsg[data-id="${temp.id}"]`);
  try {
    const fila = await guardarComentario(ref, texto, archivo, (pct) => { const a = nodo()?.querySelector(".avance"); if (a) a.textContent = pct + "%"; }, responde ? { responde_a: responde } : {});
    if (fila?.foto_path && temp._local) urlsFirmadas.set(fila.foto_path, { url: temp._local, vence: Date.now() + 3000000 });  // la foto ya está en el teléfono
    if (fila?.foto_path && archivo) setTimeout(() => guardarTextoDeArchivo(fila.id, archivo), 300);   // v3.43: texto buscable
    if (!temp._hecho) { chatDatos = chatDatos.filter((x) => x !== temp); nodo()?.remove(); }
    if (fila && chatRef?.tarea_id === ref.tarea_id) await chatAgregar(fila);
    else if (chatRef?.tarea_id === ref.tarea_id) cargarHilo(ref, chatLista);
    marcarChatVisto(ref.tarea_id);
    pintarLanzadorChat(ref.tarea_id);
  } catch (err) {
    chatDatos = chatDatos.filter((x) => x !== temp); nodo()?.remove();
    if (chatRef?.tarea_id === ref.tarea_id && !f.texto.value && texto) { f.texto.value = texto; crecerTexto(f.texto); f.classList.add("con-texto"); }
    if (chatRef?.tarea_id === ref.tarea_id && archivo && !adjuntoChat) ponerAdjunto(archivo);
    aviso(esErrorRed(err) ? "No se pudo enviar: revisa tu señal e intenta de nuevo." : errorTexto(err), true);
  }
}
// =====================================================================
//  v3.49 · Chat como punto fuerte: punto «en vivo», responder citando, reacciones y notas de voz
// =====================================================================
function pintarVivo() {
  const p = $("#chat-vivo"); if (!p) return;
  const vivo = estadoCanal === "SUBSCRIBED" && navigator.onLine;
  p.classList.toggle("ok", vivo);
  p.title = vivo ? "En vivo: los mensajes llegan al instante" : "Reconectando… (los mensajes llegan igual en unos segundos)";
}
addEventListener("offline", pintarVivo); addEventListener("online", pintarVivo);

// ---------- Citas: «responder» a un mensaje ----------
let respuestaChat = null;
const resumenMsg = (c) => c ? (c.texto ? c.texto.replace(/#\[([^\]]+)\]\(t:[^)]+\)/g, "#$1").slice(0, 120)
  : (c.archivo_tipo || "").startsWith("audio/") ? "🎤 Nota de voz" : c.foto_path && (!c.archivo_tipo || c.archivo_tipo.startsWith("image/")) ? "📷 Foto" : c.archivo_nombre ? "📎 " + c.archivo_nombre : "Mensaje") : "Mensaje anterior";
function htmlCita(id) {
  const o = chatDatos.find((x) => x.id === id);
  const a = o ? autorDe(o) : null;
  return `<div class="cita" data-ir="${esc(id)}" style="--c:${o ? colorDe(claveAutor(o)) : "#94a3b8"}"><b>${esc(o ? (o.autor_id === E.yo.id ? "Tú" : a?.nombre || "—") : "Mensaje")}</b><span>${esc(resumenMsg(o))}</span></div>`;
}
chatForm.insertAdjacentHTML("afterbegin", `<div class="chat-respuesta oculto" id="chat-respuesta"></div>`);
function ponerRespuesta(c) {
  respuestaChat = c || null;
  const b = $("#chat-respuesta");
  b.classList.toggle("oculto", !c);
  b.innerHTML = c ? `<div class="cr-txt" style="--c:${colorDe(claveAutor(c))}"><b>↩ Respondiendo a ${esc(c.autor_id === E.yo.id ? "ti" : (autorDe(c)?.nombre || "—").split(" ")[0])}</b><span>${esc(resumenMsg(c))}</span></div><button type="button" class="btn-icono" data-quitar-respuesta aria-label="No responder">✕</button>` : "";
  if (c) chatForm.texto.focus();
}
chatForm.addEventListener("click", (e) => { if (e.target.closest("[data-quitar-respuesta]")) ponerRespuesta(null); });
chatDlg.addEventListener("close", () => { ponerRespuesta(null); cancelarGrabacion(); });

// ---------- Reacciones ----------
const EMOJIS = ["👍", "❤️", "✅", "😂", "🙏", "😮"];
const reacc = new Map();   // comentario → [{ usuario_id, emoji }]
function htmlReacc(id) {
  const xs = reacc.get(id) || []; if (!xs.length) return "";
  const g = new Map(); xs.forEach((x) => g.set(x.emoji, [...(g.get(x.emoji) || []), x.usuario_id]));
  return [...g].map(([em, us]) => `<button type="button" class="reac ${us.includes(E.yo.id) ? "mia" : ""}" data-reac="${em}" data-cid="${esc(id)}" title="${esc(us.map((u) => u === E.yo.id ? "Tú" : (perfil(u)?.nombre || "—").split(" ")[0]).join(", "))}">${em}${us.length > 1 ? ` <b>${us.length}</b>` : ""}</button>`).join("");
}
function pintarReacc(id) {
  const caja = chatLista.querySelector(`.reacc[data-r="${CSS.escape(id)}"]`); if (!caja) return;
  caja.innerHTML = htmlReacc(id); caja.closest(".cmsg")?.classList.toggle("con-reacc", !!(reacc.get(id) || []).length);
}
async function cargarReacciones(ids) {
  ids = ids.filter((id) => id && !String(id).startsWith("tmp-")); if (!ids.length) return;
  const { data, error } = await sb.from("reacciones").select("comentario_id,usuario_id,emoji").in("comentario_id", ids.slice(-300));
  if (error) return;
  ids.forEach((id) => reacc.set(id, []));
  (data || []).forEach((r) => reacc.get(r.comentario_id)?.push(r));
  ids.forEach(pintarReacc);
}
// Cada vez que el chat se pinta (abrir, mensaje nuevo), se ponen las reacciones guardadas y se piden las actuales
new MutationObserver(() => {
  const ids = [...chatLista.querySelectorAll(".reacc[data-r]")].map((x) => x.dataset.r);
  ids.forEach(pintarReacc);
  clearTimeout(cargarReacciones.t); cargarReacciones.t = setTimeout(() => cargarReacciones(ids), 250);
}).observe(chatLista, { childList: true });
async function reaccionar(id, emoji) {
  const xs = reacc.get(id) || [], mia = xs.find((x) => x.usuario_id === E.yo.id);
  const quitar = mia?.emoji === emoji;
  reacc.set(id, [...xs.filter((x) => x.usuario_id !== E.yo.id), ...(quitar ? [] : [{ usuario_id: E.yo.id, emoji }])]);
  pintarReacc(id);
  if (navigator.vibrate) navigator.vibrate(10);
  const { error } = quitar
    ? await sb.from("reacciones").delete().eq("comentario_id", id).eq("usuario_id", E.yo.id)
    : await sb.from("reacciones").upsert({ comentario_id: id, usuario_id: E.yo.id, emoji }, { onConflict: "comentario_id,usuario_id" });
  if (error) { reacc.set(id, xs); pintarReacc(id); aviso(errorTexto(error), true); }
}

// ---------- Tocar un mensaje: reacciones rápidas, responder y copiar ----------
function menuMensaje(m) {
  $$(".cmsg-rapido", chatLista).forEach((x) => x.remove());
  if (!m || !m.classList.contains("sel")) return;
  const id = m.dataset.id; if (!id || id.startsWith("tmp-")) return;
  const mia = (reacc.get(id) || []).find((x) => x.usuario_id === E.yo.id)?.emoji;
  $(".cmsg-cuerpo", m).insertAdjacentHTML("afterbegin", `<div class="cmsg-rapido" role="toolbar" aria-label="Reaccionar o responder">
    ${EMOJIS.map((em) => `<button type="button" class="${mia === em ? "mia" : ""}" data-reac="${em}" data-cid="${esc(id)}" aria-label="Reaccionar ${em}">${em}</button>`).join("")}
    <span class="sep"></span><button type="button" data-responder="${esc(id)}" aria-label="Responder">↩</button><button type="button" data-copiar="${esc(id)}" aria-label="Copiar">⧉</button></div>`);
}
chatLista.addEventListener("click", (e) => {
  const r = e.target.closest("[data-reac]");
  if (r) { e.stopPropagation(); reaccionar(r.dataset.cid, r.dataset.reac); const m = r.closest(".cmsg"); if (r.closest(".cmsg-rapido")) { m?.classList.remove("sel"); menuMensaje(null); } return; }
  const resp = e.target.closest("[data-responder]");
  if (resp) { e.stopPropagation(); const c = chatDatos.find((x) => x.id === resp.dataset.responder); resp.closest(".cmsg")?.classList.remove("sel"); menuMensaje(null); return ponerRespuesta(c); }
  const cp = e.target.closest("[data-copiar]");
  if (cp) { e.stopPropagation(); const c = chatDatos.find((x) => x.id === cp.dataset.copiar); navigator.clipboard?.writeText(c?.texto || "").then(() => aviso("Copiado")).catch(() => {}); cp.closest(".cmsg")?.classList.remove("sel"); menuMensaje(null); return; }
  const ir = e.target.closest("[data-ir]");
  if (ir) { e.stopPropagation(); const o = chatLista.querySelector(`.cmsg[data-id="${CSS.escape(ir.dataset.ir)}"]`);
    if (!o) return aviso("Ese mensaje ya no está en la conversación", true);
    o.scrollIntoView({ block: "center", behavior: "smooth" }); o.classList.remove("brillo"); void o.offsetWidth; o.classList.add("brillo"); return; }
  if (e.target.closest("a,button,img,audio")) return;
  // Cualquier mensaje (también de los demás) se puede seleccionar para reaccionar o responder
  const m = e.target.closest(".cmsg");
  if (!m || m.dataset.puede !== undefined) { setTimeout(() => menuMensaje(chatLista.querySelector(".cmsg.sel")), 0); return; }
  e.stopImmediatePropagation();
  $$(".cmsg.sel", chatLista).forEach((x) => x !== m && x.classList.remove("sel"));
  m.classList.toggle("sel"); menuMensaje(m);
}, true);
// Deslizar un mensaje a la derecha también responde (como WhatsApp)
(() => {
  let m = null, x0 = 0, y0 = 0, dx = 0;
  chatLista.addEventListener("touchstart", (e) => { m = e.target.closest(".cmsg"); x0 = e.touches[0].clientX; if (!m || m.dataset.id?.startsWith("tmp-") || x0 <= 32) { m = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; }, { passive: true });
  chatLista.addEventListener("touchmove", (e) => {
    if (!m) return; dx = e.touches[0].clientX - x0;
    if (Math.abs(e.touches[0].clientY - y0) > 24) { m.style.transform = ""; m = null; return; }
    if (dx > 0) { m.style.transform = `translateX(${Math.min(dx, 70)}px)`; m.style.transition = "none"; }
  }, { passive: true });
  chatLista.addEventListener("touchend", () => {
    if (!m) return; m.style.transition = ""; m.style.transform = "";
    if (dx > 60) { const c = chatDatos.find((x) => x.id === m.dataset.id); if (c) { if (navigator.vibrate) navigator.vibrate(12); ponerRespuesta(c); } }
    m = null;
  });
})();

// ---------- Notas de voz ----------
chatForm.querySelector(".chat-barra").insertAdjacentHTML("beforeend", `<button type="button" class="chat-mic" id="chat-mic" aria-label="Grabar nota de voz" title="Nota de voz"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/></svg></button>
  <div class="chat-grabando oculto" id="chat-grabando"><button type="button" class="cg-cancelar" data-grab="cancelar" aria-label="Cancelar">🗑</button><span class="cg-punto"></span><span class="cg-tiempo">0:00</span><span class="cg-txt">Grabando…</span><button type="button" class="chat-enviar cg-enviar" data-grab="enviar" aria-label="Enviar nota de voz">${ICO_CHAT.enviar}</button></div>`);
let grab = null;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
async function empezarGrabacion() {
  if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) return aviso("Este teléfono no permite grabar aquí", true);
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const tipo = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported?.(t)) || "";
    const rec = new MediaRecorder(stream, tipo ? { mimeType: tipo, audioBitsPerSecond: 48000 } : undefined);
    grab = { rec, stream, partes: [], t0: Date.now(), tipo: rec.mimeType || tipo || "audio/mp4" };
    rec.ondataavailable = (e) => e.data?.size && grab?.partes.push(e.data);
    rec.start(500);
    chatForm.classList.add("grabando"); $("#chat-grabando").classList.remove("oculto");
    if (navigator.vibrate) navigator.vibrate(15);
    grab.reloj = setInterval(() => {
      const s = (Date.now() - grab.t0) / 1000; $(".cg-tiempo", chatForm).textContent = mmss(s);
      if (s >= 300) terminarGrabacion(true);   // máximo 5 minutos
    }, 250);
  } catch (err) { aviso(err?.name === "NotAllowedError" ? "Permite el micrófono para grabar notas de voz" : "No se pudo usar el micrófono", true); }
}
function cancelarGrabacion() {
  if (!grab) return;
  clearInterval(grab.reloj); try { grab.rec.state !== "inactive" && grab.rec.stop(); } catch {}
  grab.stream.getTracks().forEach((t) => t.stop()); grab = null;
  chatForm.classList.remove("grabando"); $("#chat-grabando")?.classList.add("oculto");
}
function terminarGrabacion(enviar) {
  if (!grab) return;
  const g = grab, seg = (Date.now() - g.t0) / 1000;
  g.rec.onstop = () => {
    g.stream.getTracks().forEach((t) => t.stop());
    if (!enviar || seg < 1) return seg < 1 && enviar ? aviso("Mantén la grabación al menos 1 segundo", true) : null;
    const tipo = g.tipo.split(";")[0], ext = tipo.includes("mp4") ? "m4a" : tipo.includes("ogg") ? "ogg" : "webm";
    const archivo = new File(g.partes, `Nota de voz ${mmss(seg)}.${ext}`, { type: tipo });
    ponerAdjunto(archivo); enviarChat();
  };
  clearInterval(g.reloj); try { g.rec.stop(); } catch {}
  grab = null; chatForm.classList.remove("grabando"); $("#chat-grabando").classList.add("oculto");
}
$("#chat-mic").addEventListener("click", empezarGrabacion);
$("#chat-grabando").addEventListener("click", (e) => { const b = e.target.closest("[data-grab]"); if (!b) return; b.dataset.grab === "enviar" ? terminarGrabacion(true) : cancelarGrabacion(); });

// =====================================================================
//  v3.49 · Notas tipo post-it (hasta 100 por persona): tablero y notas flotantes que se mueven por la pantalla
// =====================================================================
const COLORES_NOTA = { amarillo: "#fde68a", rosa: "#fbcfe8", verde: "#bbf7d0", azul: "#bfdbfe", naranja: "#fed7aa", morado: "#ddd6fe" };
E.notas = (() => { try { return JSON.parse(localStorage.getItem("notas-cache") || "[]"); } catch { return []; } })();
const guardarCacheNotas = () => { try { localStorage.setItem("notas-cache", JSON.stringify(E.notas)); } catch {} };
const nota = (id) => E.notas.find((n) => n.id === id);
$("#filtro-persona").insertAdjacentHTML("afterend", `<button type="button" class="btn-notas en-barra" id="btn-notas" aria-label="Notas" title="Notas"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3.5h14a1.5 1.5 0 0 1 1.5 1.5v9.5L14.5 20.5H5A1.5 1.5 0 0 1 3.5 19V5A1.5 1.5 0 0 1 5 3.5Z"/><path d="M14.5 20.5v-4.5a1.5 1.5 0 0 1 1.5-1.5h4.5M7.5 8.5h9M7.5 12h6"/></svg></button>`);
document.body.insertAdjacentHTML("beforeend", `<dialog id="notas-dlg" class="notas-dlg" aria-labelledby="notas-titulo">
  <div class="nd-cab"><button type="button" class="chat-cerrar" data-nd-cerrar aria-label="Cerrar">${ICO_CHAT.atras}</button>
    <div class="nd-tit"><strong id="notas-titulo">Mis notas</strong><small id="notas-cuenta"></small></div>
    <div class="nota-mas-caja"><button type="button" class="btn primario chico" id="nota-mas" aria-haspopup="menu" aria-expanded="false">＋ Nota</button>
      <div class="nota-menu" id="nota-menu" role="menu" hidden><button type="button" role="menuitem" id="nota-nueva"><b>📝 Nota rápida</b><small>Solo para ti</small></button><button type="button" role="menuitem" class="no-invitado" id="nota-visita"><b>📋 Nota de visita</b><small>Se guarda como tarea para el equipo</small></button></div></div></div>
  <div class="nd-buscar"><input type="search" id="notas-buscar" placeholder="Buscar en mis notas…" aria-label="Buscar en mis notas" /></div>
  <div class="nd-tablero" id="notas-tablero"></div>
  <p class="ayuda nd-ayuda">📌 = nota flotante: queda sobre la pantalla, la mueves arrastrando su borde de arriba y se vuelve transparente cuando no la usas. Solo tú ves tus notas.</p>
</dialog><div id="notas-flotantes" class="notas-flotantes" aria-live="polite"></div>`);
const notasDlg = $("#notas-dlg");
async function cargarNotas() {
  if (!E.yo) return;
  const { data, error } = await sb.from("notas").select("*").order("actualizado", { ascending: false });
  if (error) return;
  // Lo que se está escribiendo en este momento no se pisa
  const editando = document.activeElement?.closest?.("[data-nota]")?.dataset.nota;
  E.notas = (data || []).map((n) => (n.id === editando ? { ...n, texto: nota(editando)?.texto ?? n.texto } : n));
  guardarCacheNotas(); pintarNotas(); pintarFlotantes();
}
function htmlPostit(n, i) {
  return `<div class="postit" data-nota="${n.id}" style="--nc:${COLORES_NOTA[n.color] || COLORES_NOTA.amarillo};--giro:${[-1.6, 1.2, -0.6, 1.8, -1.1, 0.7][i % 6]}deg">
    <textarea data-nota-texto placeholder="Escribe aquí…" maxlength="2000" aria-label="Texto de la nota">${esc(n.texto)}</textarea>
    <div class="pi-pie"><div class="pi-colores">${Object.entries(COLORES_NOTA).map(([k, c]) => `<button type="button" class="${n.color === k ? "activo" : ""}" style="background:${c}" data-nota-color="${k}" aria-label="Color ${k}"></button>`).join("")}</div>
      <button type="button" class="pi-btn ${n.flotante ? "activo" : ""}" data-nota-flotar aria-label="${n.flotante ? "Quitar de la pantalla" : "Dejar flotando en la pantalla"}" title="${n.flotante ? "Flotando en la pantalla" : "Dejar flotando"}">📌</button>
      <button type="button" class="pi-btn" data-nota-borrar aria-label="Borrar nota">🗑</button></div>
    <small class="pi-fecha">${esc(fechaHora(n.actualizado || n.creado))}</small></div>`;
}
function pintarNotas() {
  if (!notasDlg.open) return;
  const q = norm($("#notas-buscar").value || "");
  const lista = aplicarOrden(E.notas.filter((n) => !q || norm(n.texto).includes(q)), new Map(E.notas.filter((n) => n.pos != null).map((n) => [n.id, n.pos])));
  $("#notas-cuenta").textContent = `${E.notas.length} de 100`;
  $("#nota-nueva").disabled = E.notas.length >= 100;
  const enfocada = document.activeElement?.closest?.(".postit")?.dataset.nota;
  if (enfocada || $("#notas-tablero").classList.contains("ordenando")) return;   // no se repinta mientras escribes u ordenas
  $("#notas-tablero").innerHTML = lista.length ? lista.map(htmlPostit).join("")
    : `<div class="chat-vacio"><span aria-hidden="true">🗒️</span><p><b>${q ? "No hay notas con ese texto." : "Todavía no tienes notas."}</b><br>${q ? "" : "Toca «＋ Nota» para crear la primera."}</p></div>`;
}
function abrirNotas() { notasDlg.showModal(); $("#notas-buscar").value = ""; pintarNotas(); cargarNotas(); }
$("#btn-notas").addEventListener("click", abrirNotas);
$("#nota-visita").addEventListener("click", () => { notasDlg.close(); modalNotaVisita(); });
notasDlg.addEventListener("click", (e) => { if (e.target === notasDlg || e.target.closest("[data-nd-cerrar]")) notasDlg.close(); });
$("#notas-buscar").addEventListener("input", pintarNotas);
// v3.80: «＋ Nota» abre un menú con las dos plantillas
$("#nota-mas").addEventListener("click", (e) => { e.stopPropagation(); const m = $("#nota-menu"); m.hidden = !m.hidden; e.currentTarget.setAttribute("aria-expanded", !m.hidden); });
notasDlg.addEventListener("click", (e) => { if (!e.target.closest(".nota-mas-caja")) { $("#nota-menu").hidden = true; $("#nota-mas").setAttribute("aria-expanded", "false"); } });
$("#nota-menu").addEventListener("click", () => { setTimeout(() => { $("#nota-menu").hidden = true; $("#nota-mas").setAttribute("aria-expanded", "false"); }, 0); });
$("#nota-nueva").addEventListener("click", async () => {
  if (E.notas.length >= 100) return aviso("Llegaste al máximo de 100 notas. Borra alguna para crear otra.", true);
  const colores = Object.keys(COLORES_NOTA), color = colores[E.notas.length % colores.length];
  const { data, error } = await sb.from("notas").insert({ texto: "", color }).select().single();
  if (error) return aviso(errorTexto(error), true);
  E.notas.unshift(data); guardarCacheNotas(); $("#notas-buscar").value = ""; pintarNotas();
  $(`#notas-tablero [data-nota="${data.id}"] textarea`)?.focus();
});
// Guardado: el texto se guarda solo al dejar de escribir
function cambiarNota(id, cambios, ya = false) {
  const n = nota(id); if (!n) return;
  Object.assign(n, cambios, { actualizado: new Date().toISOString() }); guardarCacheNotas();
  n._pend = { ...(n._pend || {}), ...cambios };
  clearTimeout(n._t);
  n._t = setTimeout(async () => {
    const p = n._pend; n._pend = null;
    const { error } = await sb.from("notas").update({ ...p, actualizado: n.actualizado }).eq("id", id);
    if (error) aviso("No se guardó la nota: " + errorTexto(error), true);
  }, ya ? 0 : 700);
}
function manejarNota(e) {
  const caja = e.target.closest("[data-nota]"); if (!caja) return;
  const id = caja.dataset.nota, n = nota(id); if (!n) return;
  const c = e.target.closest("[data-nota-color]");
  if (c) { cambiarNota(id, { color: c.dataset.notaColor }, true); caja.style.setProperty("--nc", COLORES_NOTA[c.dataset.notaColor]); $$("[data-nota-color]", caja).forEach((b) => b.classList.toggle("activo", b === c)); pintarFlotantes(); return; }
  if (e.target.closest("[data-nota-flotar]")) {
    const fl = !n.flotante, i = E.notas.filter((x) => x.flotante).length;
    cambiarNota(id, fl ? { flotante: true, x: n.x ?? Math.min(.6, .08 + (i % 5) * .1), y: n.y ?? Math.min(.6, .18 + (i % 5) * .08) } : { flotante: false }, true);
    pintarFlotantes(); document.activeElement?.blur?.(); pintarNotas();
    return aviso(fl ? "📌 La nota queda flotando en la pantalla" : "Nota quitada de la pantalla");
  }
  if (e.target.closest("[data-nota-borrar]")) {
    if (n.texto.trim() && !confirm("¿Borrar esta nota?")) return;
    E.notas = E.notas.filter((x) => x.id !== id); guardarCacheNotas(); document.activeElement?.blur?.(); pintarNotas(); pintarFlotantes();
    sb.from("notas").delete().eq("id", id).then(({ error }) => error && aviso(errorTexto(error), true));
  }
}
notasDlg.addEventListener("click", manejarNota);
notasDlg.addEventListener("input", (e) => { const t = e.target.closest("[data-nota-texto]"); if (t) { cambiarNota(t.closest("[data-nota]").dataset.nota, { texto: t.value }); pintarFlotantes(true); } });
notasDlg.addEventListener("focusout", () => setTimeout(() => { if (!document.activeElement?.closest?.(".postit")) pintarNotas(); }, 200));
notasDlg.addEventListener("close", pintarFlotantes);

// ---------- Notas flotantes: transparentes cuando no se usan, sólidas al tocarlas; se mueven y se cierran ----------
const capaNotas = $("#notas-flotantes");
function pintarFlotantes(soloTexto = false) {
  const fl = E.yo ? E.notas.filter((n) => n.flotante) : [];
  if (soloTexto === true) { fl.forEach((n) => { const t = capaNotas.querySelector(`[data-nota="${n.id}"] textarea`); if (t && t !== document.activeElement) t.value = n.texto; }); return; }
  const enfocada = document.activeElement?.closest?.(".nota-flot")?.dataset.nota;
  for (const el of [...capaNotas.children]) if (!fl.some((n) => n.id === el.dataset.nota)) el.remove();
  fl.forEach((n) => {
    let el = capaNotas.querySelector(`[data-nota="${n.id}"]`);
    if (!el) {
      capaNotas.insertAdjacentHTML("beforeend", `<div class="nota-flot" data-nota="${n.id}"><div class="nf-agarre" data-nf-mover><span class="nf-puntos" aria-hidden="true">⋮⋮</span><button type="button" data-nf-cerrar aria-label="Quitar de la pantalla">✕</button></div><textarea data-nota-texto placeholder="Escribe aquí…" maxlength="2000" aria-label="Nota flotante"></textarea></div>`);
      el = capaNotas.lastElementChild;
    }
    el.style.setProperty("--nc", COLORES_NOTA[n.color] || COLORES_NOTA.amarillo);
    if (n.id !== enfocada) { $("textarea", el).value = n.texto; ubicarFlotante(el, n); }
  });
}
function ubicarFlotante(el, n) {
  const w = el.offsetWidth || 240, h = el.offsetHeight || 210;
  el.style.left = Math.round(Math.max(4, Math.min(innerWidth - w - 4, (n.x ?? .1) * innerWidth))) + "px";
  el.style.top = Math.round(Math.max(4, Math.min(innerHeight - h - 4, (n.y ?? .2) * innerHeight))) + "px";
}
addEventListener("resize", () => E.notas.filter((n) => n.flotante).forEach((n) => { const el = capaNotas.querySelector(`[data-nota="${n.id}"]`); if (el) ubicarFlotante(el, n); }));
// Se vuelve sólida al tocarla y transparente 3 s después de soltarla (si no se está escribiendo)
function activarFlotante(el) {
  $$(".nota-flot.activa", capaNotas).forEach((x) => x !== el && x.classList.remove("activa"));
  el.classList.add("activa"); el.style.zIndex = ++activarFlotante.z;   // queda encima de las demás (sin moverla en la página, así no se pierde el toque)
  clearTimeout(el._t);
}
activarFlotante.z = 1;
function dormirFlotante(el) { clearTimeout(el._t); el._t = setTimeout(() => { if (!el.contains(document.activeElement)) el.classList.remove("activa"); }, 3000); }
capaNotas.addEventListener("pointerdown", (e) => {
  const el = e.target.closest(".nota-flot"); if (!el) return;
  activarFlotante(el);
  if (e.target.closest("[data-nf-cerrar]")) return;
  const asa = e.target.closest("[data-nf-mover]"); if (!asa) return;
  e.preventDefault();
  const r = el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
  el.classList.add("moviendo"); asa.setPointerCapture?.(e.pointerId);
  const mover = (ev) => { el.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, ev.clientX - dx)) + "px"; el.style.top = Math.max(4, Math.min(innerHeight - r.height - 4, ev.clientY - dy)) + "px"; };
  const soltar = () => {
    asa.removeEventListener("pointermove", mover); asa.removeEventListener("pointerup", soltar); asa.removeEventListener("pointercancel", soltar);
    el.classList.remove("moviendo");
    cambiarNota(el.dataset.nota, { x: parseFloat(el.style.left) / innerWidth, y: parseFloat(el.style.top) / innerHeight });
    dormirFlotante(el);
  };
  asa.addEventListener("pointermove", mover); asa.addEventListener("pointerup", soltar); asa.addEventListener("pointercancel", soltar);
});
capaNotas.addEventListener("pointerup", (e) => { const el = e.target.closest(".nota-flot"); if (el && !e.target.closest("[data-nf-mover]")) dormirFlotante(el); });
capaNotas.addEventListener("click", (e) => {
  const x = e.target.closest("[data-nf-cerrar]"); if (!x) return;
  cambiarNota(x.closest(".nota-flot").dataset.nota, { flotante: false }, true); pintarFlotantes(); pintarNotas();
});
capaNotas.addEventListener("input", (e) => { const t = e.target.closest("[data-nota-texto]"); if (t) cambiarNota(t.closest("[data-nota]").dataset.nota, { texto: t.value }); });
capaNotas.addEventListener("focusout", (e) => { const el = e.target.closest(".nota-flot"); if (el) dormirFlotante(el); });

// Salir deslizando hacia la derecha desde cualquier parte (como el «atrás» del iPhone o WhatsApp).
// Solo cuenta si el dedo va claramente a la derecha: subir o bajar entre los mensajes funciona igual que siempre.
function deslizarParaCerrar(chatDlg) {
  let x0 = 0, y0 = 0, t0 = 0, dx = 0, decidido = true, arrastrando = false;
  const ancho = () => chatDlg.getBoundingClientRect().width || innerWidth;
  chatDlg.addEventListener("touchstart", (e) => {
    arrastrando = false; decidido = true;
    if (e.touches.length !== 1 || !chatVisor.classList.contains("oculto") || e.target.closest("textarea, input")) return;
    if (e.target.closest(".cmsg") && e.touches[0].clientX > 32) return;   // v3.49: deslizar un mensaje = responder
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; t0 = Date.now(); dx = 0; decidido = false;
  }, { passive: true });
  chatDlg.addEventListener("touchmove", (e) => {
    if (decidido && !arrastrando) return;
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (!decidido) {
      if (Math.abs(mx) < 10 && Math.abs(my) < 10) return;
      decidido = true;
      arrastrando = mx > 0 && Math.abs(mx) > Math.abs(my) * 1.3;
      if (!arrastrando) return;
      chatDlg.classList.add("arrastrando");
    }
    e.preventDefault();
    dx = Math.max(0, mx);
    chatDlg.style.transform = `translateX(${dx}px)`;
  }, { passive: false });
  const soltar = () => {
    if (!arrastrando) return;
    arrastrando = false; chatDlg.classList.remove("arrastrando");
    const rapido = dx / Math.max(1, Date.now() - t0) > 0.5 && dx > 40;
    if (dx > ancho() * 0.28 || rapido) {
      chatDlg.style.transform = `translateX(${ancho()}px)`;
      setTimeout(() => { chatDlg.close(); chatDlg.style.transform = ""; }, 170);
    } else chatDlg.style.transform = "";
  };
  chatDlg.addEventListener("touchend", soltar);
  chatDlg.addEventListener("touchcancel", soltar);
}
deslizarParaCerrar(chatDlg);
// Tarea enlazada con Freedcamp: los cambios de la tarea se copian solos; los mensajes, solo los que se marquen
function pintarFranjaFreedcamp(t) {
  const f = $("#chat-fc"), si = !!t?.freedcamp_id;
  f.classList.toggle("oculto", !si);
  if (si) f.innerHTML = `<span title="Toca «↗ Subir a Freedcamp» debajo del mensaje para publicarlo allá">${ICO_CHAT.enlace}Enlazada con <b>Freedcamp</b></span>${t.freedcamp_url ? `<a href="${esc(t.freedcamp_url)}" target="_blank" rel="noopener">Abrir</a>` : ""}`;
}
async function publicarEnFreedcamp(id) {
  const c = chatDatos.find((x) => x.id === id); if (!c) return;
  if (!confirm("¿Publicar este mensaje en Freedcamp?\n\nLo verán todas las personas que tengan acceso a ese proyecto en Freedcamp.")) return;
  const antes = { fc_estado: c.fc_estado, fc_error: c.fc_error };
  c.fc_estado = "pendiente"; c.fc_error = null; repintarMensaje(c);
  const { error } = await sb.rpc("enviar_a_freedcamp", { comentario: id });
  if (error) { Object.assign(c, antes); repintarMensaje(c); return aviso(errorTexto(error), true); }
  aviso("↗ Publicando en Freedcamp… aparece allá en menos de un minuto");
}
// Mientras algo va hacia Freedcamp, el estatus se revisa solo (aunque se haya cortado la conexión en vivo)
setInterval(() => { if (chatDlg.open && chatRef && !document.hidden && navigator.onLine && chatDatos.some((c) => c.fc_estado === "pendiente")) cargarHilo(chatRef, chatLista); }, 8000);
// Vuelve a dibujar un solo mensaje (sin repintar todo el chat)
function repintarMensaje(c) {
  const i = chatDatos.indexOf(c), n = chatLista.querySelector(`.cmsg[data-id="${c.id}"]`);
  if (i < 0 || !n) return;
  const tmp = document.createElement("div"); tmp.innerHTML = htmlMensaje(c, chatDatos[i - 1], urlsDe([c]));
  const nuevo = tmp.querySelector(".cmsg"); if (nuevo) { nuevo.classList.toggle("sel", n.classList.contains("sel")); n.replaceWith(nuevo); }
}
// Las primeras 2 veces en el celular se recuerda cómo salir rápido
function pistaSalirChat() {
  if (tecladoFisico()) return;
  let n = 0; try { n = +localStorage.getItem("pista-chat") || 0; localStorage.setItem("pista-chat", n + 1); } catch {}
  if (n < 2) setTimeout(() => { if (chatDlg.open) aviso("👉 Para salir del chat, deslízalo hacia la derecha"); }, 900);
}
// Al volver a la app (el teléfono estuvo bloqueado) el chat abierto se pone al día
document.addEventListener("visibilitychange", () => { if (!document.hidden && chatDlg.open && chatRef) cargarHilo(chatRef, chatLista); });
// Barras «Chat de la tarea» y resultados de búsqueda: abren el chat desde cualquier ventana
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-chat-abrir]"); if (!b) return;
  e.preventDefault(); abrirChat(tarea(b.dataset.chatAbrir));
});

// =====================================================================
//  CHATS SIN LEER: un solo botón flotante (se puede mover) + burbuja roja en el ícono de la app
// =====================================================================
// Mensajes sin leer = mensajes de otras personas después de la última vez que abriste esa tarea o su chat.
let sinLeer = { total: 0, porTarea: new Map() };   // tarea → { n, ultimo }
let contandoSinLeer = null, avisoEntrada = false;
function contarSinLeer() {
  clearTimeout(contarSinLeer.t);
  contarSinLeer.t = setTimeout(async () => {
    if (!E.yo) return;
    if (contandoSinLeer) { contarSinLeer.otra = true; return; }   // v3.97: si ya estaba contando, se vuelve a contar al terminar (antes se perdía)
    contandoSinLeer = (async () => {
      const tareas = E.tareas.filter((t) => chatNuevo(t)).slice(0, 300);
      const porTarea = new Map();
      if (tareas.length) {
        const desdeDe = (t) => Math.max(CORTE_CHAT, Date.parse(E.misLecturas.get(t.id) || 0) || 0);
        const desde = new Date(Math.min(...tareas.map(desdeDe))).toISOString();
        // Los de Freedcamp sin cuenta en la app no tienen autor: también cuentan como no leídos
        const { data, error } = await sb.from("comentarios").select("id,tarea_id,autor_id,autor_externo,texto,creado,foto_path")
          .in("tarea_id", tareas.map((t) => t.id)).gt("creado", desde).or(`autor_id.is.null,autor_id.neq.${E.yo.id}`).order("creado", { ascending: false }).limit(2000);
        if (error) return;
        const limite = new Map(tareas.map((t) => [t.id, desdeDe(t)]));
        for (const c of data || []) {
          if (Date.parse(c.creado) <= limite.get(c.tarea_id)) continue;
          const x = porTarea.get(c.tarea_id) || { n: 0, ultimo: c };
          x.n++; porTarea.set(c.tarea_id, x);
        }
      }
      const antes = sinLeer.total;
      sinLeer = { total: [...porTarea.values()].reduce((a, x) => a + x.n, 0), porTarea };
      pintarBotonChats(!avisoEntrada || sinLeer.total > antes);
      avisoEntrada = true;
      ponerInsignia(sinLeer.total);
      pintarFranjaPendientes();
      if (bandejaDlg.open) pintarBandeja();
    })();
    try { await contandoSinLeer; } finally { contandoSinLeer = null; if (contarSinLeer.otra) { contarSinLeer.otra = false; contarSinLeer(); } }
  }, 400);
}
// ---------- v3.32 · Franja de pendientes: no tiene «cerrar»; se quita sola al leer los mensajes y abrir las tareas ----------
// (en el teléfono, el «🔔 Recordatorio» se repite cada 5 minutos mientras haya pendientes)
$("#estado-red").insertAdjacentHTML("afterend", `<div id="franja-pendientes" class="franja-pendientes oculto" role="alert"></div>`);
// v3.98: lo que abriste en este teléfono se quita al instante de «Novedades» (aunque el reloj del servidor vaya adelantado)
const vistoLocal = (() => { try { return new Map(Object.entries(JSON.parse(localStorage.getItem("visto-local") || "{}"))); } catch { return new Map(); } })();
function marcarVistoLocal(id) {
  const t = tarea(id); if (!t) return;
  vistoLocal.set(id, t.cambiado || t.creado);
  try { localStorage.setItem("visto-local", JSON.stringify(Object.fromEntries([...vistoLocal].slice(-300)))); } catch {}
}
function tareasSinAbrir() {
  if (!E.yo) return [];
  // v3.72: «sin abrir» = no la has abierto (aunque ya te llegó). Las que creas tú solo cuentan si otra persona las cambió
  return E.tareas.filter((t) => { if (!asignadaA(t, E.yo.id) || hecha(t) || t.archivada || !(Date.parse(t.cambiado || t.creado) > CORTE_CHAT)) return false;
      if (vistoLocal.get(t.id) && vistoLocal.get(t.id) === (t.cambiado || t.creado)) return false;   // v3.98: ya la abriste en este teléfono y no ha cambiado desde entonces
      const c = estadoLectura(t, E.yo.id, E.lecturas).clase;
      return c === "cambio" || (["sin-leer", "recibida"].includes(c) && t.creado_por !== E.yo.id); })
    .sort((a, b) => Date.parse(b.cambiado || b.creado) - Date.parse(a.cambiado || a.creado));
}
function puntosSinLeerAlDia() {
  if (E.vista !== "inicio" || !document.querySelector(".filtros.v374") || modal.open || document.body.matches(".modo-sel, .modo-orden")) return;
  const firma = [...idsSinLeer()].sort().join();
  if (E.firmaSL !== undefined && firma !== E.firmaSL) render();
}
function pintarFranjaPendientes() {
  queueMicrotask(() => { try { puntosSinLeerAlDia(); } catch {} });
  const f = $("#franja-pendientes"); if (!f || !E.yo || !E.iniciado) return;
  // v3.98: «Novedades» = una tarjeta arriba en Inicio con cada cosa nueva por separado; al tocar una, se abre y se quita
  const sa = tareasSinAbrir(), p = posiblesNuevas().length;
  const chats = [...(sinLeer.porTarea || new Map()).entries()].filter(([id]) => tarea(id));
  const items = [
    ...sa.map((t) => ({ tipo: "tarea", id: t.id, cuando: t.cambiado || t.creado, t })),
    ...chats.map(([id, x]) => ({ tipo: "chat", id, cuando: x.ultimo?.creado, t: tarea(id), x })),
  ].sort((a, b) => Date.parse(b.cuando || 0) - Date.parse(a.cuando || 0));
  if (p) items.push({ tipo: "posibles", id: "posibles", cuando: "" });
  const total = items.length;
  if (!total && f.dataset.antes) cerrarAvisosPendientes();
  f.classList.toggle("oculto", !total || E.vista !== "inicio");
  if (!total) { f.dataset.antes = ""; f.innerHTML = ""; return; }
  const plegada = localStorage.getItem("nov-plegada") === "1", todas = f.dataset.todas === "1";
  const firma = `${plegada}|${todas}|${items.map((x) => x.tipo + x.id + (x.x?.n || "") + x.cuando).join(",")}`; if (f.dataset.antes === firma) return; f.dataset.antes = firma;
  const cuandoTxt = (iso) => { if (!iso) return ""; const d = new Date(iso); return isoLocal(d) === hoy() ? horaMsg(iso) : isoLocal(d) === sumarDias(hoy(), -1) ? "Ayer" : fechaCorta(isoLocal(d)); };
  const fila = (it) => {
    if (it.tipo === "posibles") return `<button type="button" class="nov-item" data-nov="posibles"><span class="nov-ico" aria-hidden="true">📥</span><span class="nov-txt"><b>${p} ${p === 1 ? "tarea externa" : "tareas externas"} por revisar</b><small>De Freedcamp</small></span><span class="nov-ir" aria-hidden="true">›</span></button>`;
    const t = it.t, proy = proyecto(t.proyecto_id)?.nombre;
    if (it.tipo === "chat") { const c = it.x.ultimo, quien = nombreAutor(c).split(" ")[0];
      const dice = c.texto || (/\.(jpe?g|png|gif|webp|heic)$/i.test(c.foto_path || "") ? "📷 Foto" : "📎 Archivo");
      return `<button type="button" class="nov-item" data-nov="chat" data-id="${t.id}"><span class="nov-ico chat" aria-hidden="true">💬</span><span class="nov-txt"><b>${esc(t.titulo)}</b><small>${esc(quien)}: ${esc(dice)}</small></span><span class="nov-der"><time>${esc(cuandoTxt(c.creado))}</time>${it.x.n > 1 ? `<span class="nov-n">${it.x.n > 99 ? "99+" : it.x.n}</span>` : `<span class="nov-punto"></span>`}</span></button>`; }
    const cambio = estadoLectura(t, E.yo.id, E.lecturas).clase === "cambio", de = perfil(t.creado_por)?.nombre?.split(" ")[0];
    return `<button type="button" class="nov-item" data-nov="tarea" data-id="${t.id}"><span class="nov-ico ${cambio ? "cambio" : "nueva"}" aria-hidden="true">${cambio ? "✏️" : "✨"}</span><span class="nov-txt"><b>${esc(t.titulo)}</b><small>${[cambio ? "Con cambios" : "Tarea nueva", de && t.creado_por !== E.yo.id && `de ${esc(de)}`, proy && esc(proy)].filter(Boolean).join(" · ")}</small></span><span class="nov-der"><time>${esc(cuandoTxt(it.cuando))}</time><span class="nov-punto"></span></span></button>`;
  };
  const MAX = 5, vis = todas ? items : items.slice(0, MAX);
  f.innerHTML = `<button type="button" class="nov-cab" data-nov="plegar" aria-expanded="${!plegada}"><span class="nov-tit">Novedades</span><span class="nov-total">${total}</span><span class="nov-ayuda">${plegada ? "Toca para ver" : "Toca cada una para verla"}</span><span class="flecha-pl" aria-hidden="true"></span></button>
    ${plegada ? "" : `<div class="nov-lista">${vis.map(fila).join("")}${items.length > MAX ? `<button type="button" class="nov-mas" data-nov="mas">${todas ? "Ver menos" : `Ver ${items.length - MAX} más`}</button>` : ""}</div>`}`;
  f.classList.toggle("plegada", plegada);
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-mas-persona]"); if (!b) return; e.preventDefault(); e.stopImmediatePropagation(); b.closest(".persona").classList.toggle("abierta"); }, true);
// v3.54: «Duplicar» va junto a Imprimir y Editar (ya no ocupa una fila sola)
document.addEventListener("click", (e) => { if (e.target.closest("[data-duplicar-vt]")) $("#duplicar-tarea")?.click(); });
$("#franja-pendientes").addEventListener("click", (e) => {
  // v3.98: cada novedad se abre por separado y se quita de la tarjeta al instante
  const b = e.target.closest("[data-nov]"); if (!b) return;
  const f = $("#franja-pendientes"), q = b.dataset.nov;
  if (q === "plegar") { localStorage.setItem("nov-plegada", localStorage.getItem("nov-plegada") === "1" ? "0" : "1"); f.dataset.antes = ""; return pintarFranjaPendientes(); }
  if (q === "mas") { f.dataset.todas = f.dataset.todas === "1" ? "" : "1"; f.dataset.antes = ""; return pintarFranjaPendientes(); }
  if (q === "posibles") { location.hash = "posibles"; return; }
  const t = tarea(b.dataset.id);
  b.classList.add("saliendo");
  if (!t) { aviso("Esa tarea ya no está disponible"); f.dataset.antes = ""; return pintarFranjaPendientes(); }
  if (q === "chat") abrirChat(t); else { marcarVistoLocal(t.id); modalTarea(t); }
  f.dataset.antes = ""; setTimeout(pintarFranjaPendientes, 180);
});
// El aviso «🔔 Recordatorio» abre aquí: primero los mensajes sin leer; si no hay, la tarea sin abrir más reciente
function abrirPendientes(intento = 0) {
  if (sinLeer.total) return abrirBandeja();
  const t = tareasSinAbrir()[0]; if (t) return modalTarea(t);
  if (intento < 4) setTimeout(() => abrirPendientes(intento + 1), 900);   // al abrir desde el aviso, los conteos tardan un momento
}
// Ya no queda nada pendiente: se quita del teléfono el «Recordatorio» que haya quedado
async function cerrarAvisosPendientes() {
  try { const r = await navigator.serviceWorker?.getRegistration?.();
    (await r?.getNotifications?.())?.filter((x) => x.tag === "pendientes" || (x.title || "").startsWith("🔔 Recordatorio:")).forEach((x) => x.close()); } catch {}
}
// Burbuja roja con el número en el ícono de la app (iPhone con avisos activos, Android y computadora con la app instalada)
async function ponerInsignia(n) {
  document.title = n ? `(${n}) Tareas` : "Tareas";
  try { if (n) await navigator.setAppBadge?.(n); else await navigator.clearAppBadge?.(); } catch {}
  try { const c = await caches.open("tareas-insignia"); await c.put("n", new Response(String(n))); } catch {}  // el aviso de un comentario suma desde aquí
}

// ---------- Botón flotante 💬: cada quien lo pone donde le quede mejor (se arrastra y se queda ahí) ----------
$("#filtro-persona").insertAdjacentHTML("afterend", `<button type="button" class="fab-chats en-barra" id="fab-chats" aria-label="Chats"><svg class="ico-chat" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8.5L6 21v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2Z"/></svg><span class="n"></span></button>`);
$("#fab-chats").before($("#btn-notas"));   // v3.49: notas a la par del botón de mensajes
// v3.50: gestión exterior, nota de visita e imprimir también van arriba, a la par de las notas
$("#btn-notas").insertAdjacentHTML("beforebegin", `<button type="button" class="btn-herr en-barra herramienta solo-admin" id="btn-imprimir" aria-label="Imprimir tareas" title="Imprimir tareas"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3.5h10V8M7 17H4.5A1.5 1.5 0 0 1 3 15.5v-6A1.5 1.5 0 0 1 4.5 8h15A1.5 1.5 0 0 1 21 9.5v6a1.5 1.5 0 0 1-1.5 1.5H17"/><path d="M7 14h10v6.5H7z"/></svg></button>
  <button type="button" class="btn-herr en-barra herramienta" id="btn-gestion" aria-label="Tareas de gestión exterior" title="Tareas de gestión exterior"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13.5 6.5 5h11l2.5 8.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19Z"/><path d="M4 13.5h4.5l1.2 2.2h4.6l1.2-2.2H20M12 3.5v6.5M9.5 7.5 12 10l2.5-2.5"/></svg><span class="n"></span></button>`);
// v3.51: un nombre pequeño debajo de cada ícono (no estorba y se entiende qué es)
[["#btn-gestion", "Externas"], ["#btn-imprimir", "Imprimir"], ["#btn-notas", "Notas"], ["#fab-chats", "Chats"]].forEach(([q, t]) => $(q)?.setAttribute("data-etq", t));
$("#btn-gestion").addEventListener("click", () => (location.hash = "posibles"));
// v3.62: la nota de visita se abre desde el panel de Notas (botón «📋 Visita»)
$("#btn-imprimir").addEventListener("click", () => modalImprimir());
const fabChats = $("#fab-chats");
const leerPosFab = () => { try { return JSON.parse(localStorage.getItem("pos-chats") || "null"); } catch { return null; } };
function ubicarFab() {
  const pos = leerPosFab(), w = fabChats.offsetWidth || 60, h = fabChats.offsetHeight || 60;
  if (!pos) { fabChats.style.left = fabChats.style.top = ""; return; }   // sin mover: el lugar de siempre (abajo a la derecha)
  const x = Math.min(Math.max(pos.x * innerWidth - w / 2, 6), innerWidth - w - 6);
  const y = Math.min(Math.max(pos.y * innerHeight - h / 2, 70), innerHeight - h - 6);
  fabChats.style.left = x + "px"; fabChats.style.top = y + "px";
}
function pintarBotonChats(pulso = false) {
  const n = sinLeer.porTarea?.size || (sinLeer.total ? 1 : 0);   // v3.43: chats sin contestar (no mensajes)
  fabChats.classList.toggle("con", n > 0);
  $(".n", fabChats).textContent = n > 99 ? "99+" : n || "";
  fabChats.setAttribute("aria-label", n ? `Chats: ${n} ${n === 1 ? "chat sin contestar" : "chats sin contestar"}` : "Chats");
  if (pulso && n) { fabChats.classList.remove("pulso"); void fabChats.offsetWidth; fabChats.classList.add("pulso"); }
}
// v3.38: el botón de chats vive fijo en la barra de arriba (ya no se arrastra)
fabChats.addEventListener("click", abrirBandeja);
try { localStorage.removeItem("pos-chats"); } catch {}

// ---------- Lista de chats: los que tienen mensajes sin leer arriba, luego los recientes ----------
document.body.insertAdjacentHTML("beforeend", `<dialog id="bandeja-chats" class="chat bandeja-chats" aria-labelledby="bc-titulo">
  <div class="chat-cab">
    <button type="button" class="chat-cerrar" data-bc-cerrar aria-label="Cerrar">${ICO_CHAT.atras}</button>
    <div class="bc-tit"><strong id="bc-titulo">Chats</strong><small id="bc-sub"></small></div>
    <button type="button" class="btn texto chico" id="bc-leer-todo">Marcar todo leído</button>
  </div>
  <div class="bc-lista" id="bc-lista"></div>
</dialog>`);
const bandejaDlg = $("#bandeja-chats");
bandejaDlg.dataset.estilo = apariencia().chat;
deslizarParaCerrar(bandejaDlg);
bandejaDlg.addEventListener("click", (e) => { if (e.target === bandejaDlg || e.target.closest("[data-bc-cerrar]")) bandejaDlg.close(); });
let recientesChats = [];
async function abrirBandeja() {
  bandejaDlg.style.transform = "";
  if (!bandejaDlg.open) { bandejaDlg.showModal(); if (!tecladoFisico()) document.activeElement?.blur?.(); }
  pintarBandeja();
  // Recientes: chats con movimiento en los últimos 14 días (con su último mensaje)
  const hace14 = Date.now() - 14 * 864e5;
  const ids = (E.conteos || []).filter((c) => c.ultimo && Date.parse(c.ultimo) > hace14 && tarea(c.tarea_id))
    .sort((a, b) => Date.parse(b.ultimo) - Date.parse(a.ultimo)).slice(0, 25).map((c) => c.tarea_id);
  contarSinLeer();
  if (!ids.length) { recientesChats = []; return pintarBandeja(); }
  const { data } = await sb.from("comentarios").select("tarea_id,autor_id,autor_externo,texto,creado,foto_path").in("tarea_id", ids).order("creado", { ascending: false }).limit(300);
  const ult = new Map(); (data || []).forEach((c) => { if (!ult.has(c.tarea_id)) ult.set(c.tarea_id, c); });
  recientesChats = ids.map((id) => ({ id, ultimo: ult.get(id) || null }));  // si su último mensaje no vino, igual se lista
  if (bandejaDlg.open) pintarBandeja();
}
function filaBandeja(id, c, n) {
  const t = tarea(id), k = conteosMap.get(id), fecha = c?.creado || k?.ultimo; if (!t || !fecha) return "";
  const quien = c?.autor_id === E.yo.id ? "Tú" : nombreAutor(c).split(" ")[0];
  const queDice = !c ? `${k?.comentarios || 0} ${k?.comentarios === 1 ? "mensaje" : "mensajes"}`
    : `${quien}: ${c.texto || (/\.(jpe?g|png|gif|webp|heic)$/i.test(c.foto_path || "") ? "📷 Foto" : "📎 Archivo")}`;
  const d = new Date(fecha), cuando = isoLocal(d) === hoy() ? horaMsg(fecha) : isoLocal(d) === sumarDias(hoy(), -1) ? "Ayer" : fechaCorta(isoLocal(d));
  return `<button type="button" class="bc-fila ${n ? "nuevo" : ""}" data-chat-abrir="${id}">
    <span class="chat-avatar" style="--pc:${esc(proyecto(t.proyecto_id)?.color || "#2563eb")}" aria-hidden="true">${ICO_CHAT.tarea}</span>
    <span class="bc-txt"><b>${esc(t.titulo)}</b><small>${esc(queDice)}</small><span class="bc-proy">${esc(proyecto(t.proyecto_id)?.nombre || "📥 Bandeja")}</span></span>
    <span class="bc-der"><time>${esc(cuando)}</time>${n ? `<span class="bc-n">${n > 99 ? "99+" : n}</span>` : ""}</span></button>`;
}
function pintarBandeja() {
  const nuevos = [...sinLeer.porTarea.entries()].sort((a, b) => Date.parse(b[1].ultimo.creado) - Date.parse(a[1].ultimo.creado));
  const otros = recientesChats.filter((x) => !sinLeer.porTarea.has(x.id));
  $("#bc-sub").textContent = sinLeer.total ? `${sinLeer.total} sin leer en ${nuevos.length} ${nuevos.length === 1 ? "tarea" : "tareas"}` : "Todo leído";
  $("#bc-leer-todo").classList.toggle("oculto", !nuevos.length || !esAdmin());   // v3.32: los demás tienen que abrirlos
  $("#bc-lista").innerHTML = (nuevos.length ? `<h4 class="bc-grupo">Sin leer</h4>${nuevos.map(([id, x]) => filaBandeja(id, x.ultimo, x.n)).join("")}` : `<div class="chat-vacio"><span aria-hidden="true">✅</span><p><b>No tienes mensajes sin leer.</b></p></div>`)
    + (otros.length ? `<h4 class="bc-grupo">Recientes</h4>${otros.map((x) => filaBandeja(x.id, x.ultimo, 0)).join("")}` : "");
}
$("#bc-leer-todo").addEventListener("click", async () => {
  const ids = [...sinLeer.porTarea.keys()];
  await Promise.all(ids.map((id) => sb.rpc("marcar_leida", { tarea: id })));
  const { data } = await sb.from("lecturas").select("tarea_id,visto").eq("usuario_id", E.yo.id).in("tarea_id", ids);
  (data || []).forEach((x) => { E.misLecturas.set(x.tarea_id, x.visto); pintarPuntosChat(x.tarea_id); });
  contarSinLeer(); aviso("✓ Todo marcado como leído");
});
// Al cerrar un chat que se abrió desde la lista, se vuelve a la lista ya al día
chatDlg.addEventListener("close", () => { if (bandejaDlg.open) contarSinLeer(); });

// ---------- Proyecto (admin): datos, miembros, fases y plantillas ----------
// ---------- Equipo del proyecto (se cambia con un toque) ----------
const ROL_EQ = { no: "Fuera", miembro: "Miembro", encargado: "Encargado" };
function rolesEquipo(pid) {
  const m = {};
  E.perfiles.forEach((x) => (m[x.id] = "no"));
  E.miembros.filter((x) => x.proyecto_id === pid).forEach((x) => (m[x.usuario_id] = x.encargado ? "encargado" : "miembro"));
  return m;
}
function filasEquipo(roles, respId) {
  const orden = [...E.perfiles].sort((a, b) => (roles[a.id] === "no") - (roles[b.id] === "no") || a.nombre.localeCompare(b.nombre));
  return orden.map((x) => {
    const r = roles[x.id] || "no";
    return `<div class="eq-fila ${r}" data-uid="${x.id}">
      <div class="eq-persona">${avatar(x)}<div><strong>${esc(x.nombre)}</strong>
        <small>${[x.id === respId && "★ Responsable principal", x.rol !== "miembro" && ROLES[x.rol]].filter(Boolean).join(" · ") || "&nbsp;"}</small></div></div>
      <div class="seg-rol" role="group" aria-label="Rol en el proyecto">${Object.entries(ROL_EQ).map(([k, v]) =>
        `<button type="button" data-rol-eq="${k}" class="${r === k ? "activo" : ""}" ${k === "encargado" && x.rol === "invitado" ? "disabled title=\"Los invitados no pueden ser encargados\"" : ""}>${v}</button>`).join("")}</div>
    </div>`;
  }).join("");
}
async function ponerRolEquipo(pid, uid, val) {
  const actual = E.miembros.find((m) => m.proyecto_id === pid && m.usuario_id === uid);
  let q;
  if (val === "no") { if (!actual) return true; q = await sb.from("proyecto_miembros").delete().eq("proyecto_id", pid).eq("usuario_id", uid); }
  else if (actual) q = await sb.from("proyecto_miembros").update({ encargado: val === "encargado" }).eq("proyecto_id", pid).eq("usuario_id", uid);
  else q = await sb.from("proyecto_miembros").insert({ proyecto_id: pid, usuario_id: uid, encargado: val === "encargado" });
  if (q.error) { aviso(errorTexto(q.error), true); return false; }
  E.miembros = E.miembros.filter((m) => !(m.proyecto_id === pid && m.usuario_id === uid));
  if (val !== "no") E.miembros.push({ proyecto_id: pid, usuario_id: uid, encargado: val === "encargado" });
  const nombre = perfil(uid)?.nombre?.split(" ")[0] || "";
  aviso(val === "no" ? `${nombre} salió del proyecto` : `${nombre}: ${ROL_EQ[val]}`);
  return true;
}
// Conecta las filas: al instante (proyecto existente) o en memoria (proyecto nuevo)
function activarEquipo(cont, pid, roles, respId) {
  cont.innerHTML = filasEquipo(roles, respId);
  cont.onclick = async (e) => {
    const b = e.target.closest("[data-rol-eq]"); if (!b || b.disabled || b.classList.contains("activo")) return;
    const uid = b.closest(".eq-fila").dataset.uid, val = b.dataset.rolEq;
    if (pid) { b.closest(".eq-fila").classList.add("guardando"); if (!(await ponerRolEquipo(pid, uid, val))) return (cont.innerHTML = filasEquipo(roles, respId)); }
    roles[uid] = val;
    const fila = b.closest(".eq-fila"); fila.className = `eq-fila ${val}`;
    fila.querySelectorAll("[data-rol-eq]").forEach((x) => x.classList.toggle("activo", x === b));
    cont.dispatchEvent(new CustomEvent("cambio-equipo"));
    if (pid) render();
  };
}
// «3 personas · 1 encargado» (para el encabezado del submenú Equipo)
const resumenEquipo = (roles) => {
  const v = Object.values(roles), n = v.filter((x) => x && x !== "no").length, enc = v.filter((x) => x === "encargado").length;
  return n ? `${n} ${n === 1 ? "persona" : "personas"}${enc ? ` · ${enc} ${enc === 1 ? "encargado" : "encargados"}` : ""}` : "Nadie todavía";
};
// ---------- Etapa (fase): actividades, comentarios, datos y cierre ----------
const etapaCerrada = (s) => !!s?.completada_en;
function avanceEtapa(sid) {
  const ts = raiz(E.tareas.filter((t) => t.seccion_id === sid));
  const h = ts.filter(hecha).length;
  return { total: ts.length, hechas: h, pendientes: ts.length - h, pct: ts.length ? Math.round((h / ts.length) * 100) : 0 };
}
function hojaEtapa(sid, tabIni = "actividades") {
  const s = seccion(sid); if (!s) return;
  const p = proyecto(s.proyecto_id); if (!p) return;
  const ed = esEncargado(p.id);
  const cerrada = etapaCerrada(s);
  abrirModal(cabezaModal(`📂 ${esc(s.nombre)}`, p.nombre) + `
    <div class="modal-cuerpo">
      <div class="etapa-estado ${cerrada ? "cerrada" : ""}">
        <div class="ee-info">
          <strong>${cerrada ? "✅ Etapa completada" : "🟡 Etapa en curso"}</strong>
          <small>${cerrada ? `Cerrada el ${fechaHora(s.completada_en)}${perfil(s.completada_por) ? " por " + esc(perfil(s.completada_por).nombre) : ""}`
            : (s.fecha_inicio || s.fecha_fin ? `📅 ${fechaCorta(s.fecha_inicio) || "…"} → ${fechaCorta(s.fecha_fin) || "…"}` : "Sin fechas")}</small>
          <div id="et-avance"></div>
        </div>
        ${ed ? `<button type="button" class="btn ${cerrada ? "" : "primario"}" id="et-cerrar">${cerrada ? "↺ Reabrir" : "✓ Cerrar etapa"}</button>` : ""}
      </div>
      <div class="submenus">
      ${seccionD("actividades", "☑ Actividades", `${esInvitado() || cerrada ? "" : `<form class="fila-agregar" id="et-nueva"><input name="titulo" placeholder="＋ Nueva actividad…" autocomplete="off" aria-label="Nueva actividad" /><button class="btn primario chico">Agregar</button></form>`}
        <div class="lista-act" id="et-lista"></div>
        <p class="ayuda">Toca una actividad para asignarla, ponerle fecha o comentarla. Marca el círculo cuando esté hecha.</p>`, { abierta: tabIni === "actividades" })}
      ${seccionD("comentarios", "💬 Comentarios", `${listaComentariosHTML()}
        ${formComentarioHTML("Escribe un avance, acuerdo o problema de esta etapa…")}`, { abierta: tabIni === "comentarios" })}
      ${ed ? seccionD("datos", "📝 Datos de la etapa", `<form id="et-datos" class="form-col">
        <label>Nombre de la etapa<input name="nombre" required value="${esc(s.nombre)}" /></label>
        <div class="fila"><label>Empieza<input type="date" name="fecha_inicio" value="${s.fecha_inicio || ""}" /></label>
          <label>Termina<input type="date" name="fecha_fin" value="${s.fecha_fin || ""}" /></label></div>
        <label>Notas / alcance de la etapa<textarea name="descripcion" placeholder="Qué incluye, criterios para darla por terminada…">${esc(s.descripcion || "")}</textarea></label>
        <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
      </form>`, { abierta: tabIni === "datos", resumen: s.fecha_inicio || s.fecha_fin ? `${fechaCorta(s.fecha_inicio) || "…"} → ${fechaCorta(s.fecha_fin) || "…"}` : "Nombre, fechas y notas" }) : ""}
      </div>
    </div>`);
  if (tabIni !== "actividades") abrirSeccion(tabIni);
  const pintar = () => {
    const l = raiz(E.tareas.filter((t) => t.seccion_id === sid && visible(t))).sort((a, b) => hecha(a) - hecha(b) || (a.fecha_limite || "9").localeCompare(b.fecha_limite || "9"));
    const a = avanceEtapa(sid);
    $("#et-avance").innerHTML = l.length ? `${barra(a.pct, p.color)}<small>${a.hechas} de ${a.total} actividades hechas (${a.pct}%)</small>` : "";
    resumenSec("actividades", l.length ? `${a.hechas} de ${a.total} hechas` : "Ninguna");
    $("#et-lista").innerHTML = l.map((t) => `<div class="act-fila ${hecha(t) ? "hecha" : ""} ${claseEstado(t)}">
        <button type="button" class="check p${t.prioridad} ${hecha(t) ? "hecho" : ""}" ${puedeEditar(t) ? `data-act-check="${t.id}"` : "disabled"} aria-label="Marcar">✓</button>
        <button type="button" class="act-txt" data-act-abrir="${t.id}"><span>${esc(t.titulo)}</span>
          <small>${[t.fecha_limite && `📅 ${formatoFecha(t.fecha_limite)}`, subtareasDe(t.id).length && `☑ ${subtareasDe(t.id).filter(hecha).length}/${subtareasDe(t.id).length}`, !asignadosDe(t).length && "Sin asignar", ...marcasCom(t)].filter(Boolean).join(" · ")}</small></button>
        ${avatares(t, 2)}</div>`).join("") || `<p class="suave" style="text-align:center;padding:1rem 0">Aún no hay actividades en esta etapa.</p>`;
  };
  pintar();
  activarHilo({ proyecto_id: p.id, seccion_id: sid });
  $("#et-lista").onclick = async (e) => {
    const ck = e.target.closest("[data-act-check]");
    if (ck) { await alternarCompleta(ck.dataset.actCheck); return pintar(); }
    const ab = e.target.closest("[data-act-abrir]");
    if (ab) modalTarea(tarea(ab.dataset.actAbrir));
  };
  $("#et-nueva")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const titulo = e.target.titulo.value.trim(); if (!titulo) return;
    const { data, error } = await sb.from("tareas").insert({ titulo, proyecto_id: p.id, seccion_id: sid, prioridad: 4, creado_por: E.yo.id, asignado_a: null }).select().single();
    if (error) return aviso(errorTexto(error), true);
    E.tareas.push(data); e.target.reset(); e.target.titulo.focus(); pintar(); render();
  });
  $("#et-cerrar")?.addEventListener("click", async () => { if (await alternarCierreEtapa(sid)) hojaEtapa(sid); });
  $("#et-datos")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const d = { nombre: f.nombre.value.trim(), fecha_inicio: f.fecha_inicio.value || null, fecha_fin: f.fecha_fin.value || null, descripcion: f.descripcion.value.trim() };
    if (d.fecha_inicio && d.fecha_fin && d.fecha_inicio > d.fecha_fin) { f.fecha_fin.classList.add("campo-error"); return aviso("La etapa termina antes de empezar. Revisa el año de las fechas.", true); }
    const { error } = await sb.from("secciones").update(d).eq("id", sid);
    if (error) return aviso(errorTexto(error), true);
    Object.assign(s, d); aviso("Etapa actualizada"); render(); hojaEtapa(sid, "datos");
  });
}

function hojaEquipo(pid) {
  const p = proyecto(pid); if (!p) return;
  abrirModal(cabezaModal(`👥 Equipo`, p.nombre) + `
    <div class="modal-cuerpo">
      <p class="ayuda"><strong>Miembro:</strong> ve el proyecto y sus tareas. <strong>Encargado:</strong> además lo configura (datos, fases, equipo y todas las tareas). Los cambios se guardan al instante.</p>
      <div class="lista-eq" id="eq-lista"></div>
      <div class="modal-pie"><button type="button" class="btn" data-editar-proy-m="general">⚙️ Más ajustes</button><div class="der"><button type="button" class="btn primario" data-cerrar>Listo</button></div></div>
    </div>`);
  activarEquipo($("#eq-lista"), pid, rolesEquipo(pid), p.responsable_id);
  $("[data-editar-proy-m]").onclick = () => modalProyecto(p, "general");
}

function modalProyecto(p = null, tabIni = "general") {
  const nuevo = !p;
  const rolesNuevo = {};
  const fases = p ? seccionesDe(p.id) : [];
  const filaFase = (s = {}) => `<div class="fase-fila" data-fase-id="${s.id || ""}">
      <input name="f_nombre" placeholder="Nombre de la fase (ej. Obra civil)" value="${esc(s.nombre || "")}" />
      <label class="mini">Empieza<input type="date" name="f_inicio" value="${s.fecha_inicio || ""}" /></label>
      <label class="mini">Termina<input type="date" name="f_fin" value="${s.fecha_fin || ""}" /></label>
      <button type="button" class="btn-icono" data-quitar-fase title="Quitar fase" aria-label="Quitar fase">🗑</button></div>`;
  const rolesP = p ? rolesEquipo(p.id) : rolesNuevo;
  const resFases = () => { const n = $$("#fases .fase-fila", $("#modal-cuerpo")).filter((el) => el.querySelector("[name=f_nombre]").value.trim()).length;
    return n ? `${n} ${n === 1 ? "fase" : "fases"}` : "Sin fases"; };
  const resGeneral = () => esc([ESTADOS_PROY[p?.estado || "activo"], p?.cliente, p?.fecha_inicio || p?.fecha_fin ? `${fechaCorta(p.fecha_inicio) || "…"} → ${fechaCorta(p.fecha_fin) || "…"}` : ""].filter(Boolean).join(" · "));
  abrirModal(cabezaModal(nuevo ? "Nuevo proyecto" : "⚙️ Configurar proyecto", nuevo ? "" : p.nombre) + `
    <form id="form-proyecto" class="modal-cuerpo" novalidate>
      <div class="submenus">
      ${seccionD("general", "📝 Datos generales", `
        ${nuevo && E.plantillas.filter((x) => x.datos?.tipo !== "mantenimiento").length ? `<label>📑 Crear desde plantilla<select name="plantilla"><option value="">— Proyecto en blanco —</option>${E.plantillas.filter((x) => x.datos?.tipo !== "mantenimiento").map((x) => `<option value="${x.id}">${esc(x.nombre)}</option>`).join("")}</select></label>` : ""}
        <label>Nombre del proyecto<input name="nombre" required value="${esc(p?.nombre)}" placeholder="Ej.: Remodelación local 27" /></label>
        <div class="fila">
          <label>Cliente<input name="cliente" value="${esc(p?.cliente)}" placeholder="Opcional" /></label>
          <label>Ubicación<input name="ubicacion" value="${esc(p?.ubicacion)}" placeholder="Opcional" /></label>
        </div>
        <label>Estado</label>
        <div class="seg-estado" role="radiogroup">${Object.entries(ESTADOS_PROY).map(([k, v]) => `<label class="opcion-seg"><input type="radio" name="estado" value="${k}" ${k === (p?.estado || "activo") ? "checked" : ""}/><span>${v}</span></label>`).join("")}</div>
        <div class="fila">
          <label>Fecha de inicio<input type="date" name="fecha_inicio" value="${p?.fecha_inicio || ""}" /></label>
          <label>Fecha de fin<input type="date" name="fecha_fin" value="${p?.fecha_fin || ""}" /></label>
        </div>
        <label>Responsable principal<select name="responsable_id"><option value="">— Ninguno —</option>${E.perfiles.map((x) => `<option value="${x.id}" ${x.id === p?.responsable_id ? "selected" : ""}>${esc(x.nombre)}</option>`).join("")}</select></label>
        <label>Descripción<textarea name="descripcion" placeholder="Opcional: alcance, notas, contactos…">${esc(p?.descripcion)}</textarea></label>
        <label>Color del proyecto</label>
        ${selectorColor(p?.color || "#ffb300")}`, { abierta: tabIni === "general", resumen: nuevo ? "Nombre, cliente, fechas" : resGeneral() })}
      ${seccionD("equipo", "👥 Equipo", `<p class="ayuda"><strong>Miembro:</strong> ve el proyecto y sus tareas. <strong>Encargado:</strong> además lo configura (datos, fases, equipo y todas las tareas).${nuevo ? "" : " <strong>Los cambios del equipo se guardan al instante.</strong>"}</p>
        <div class="lista-eq" id="eq-modal"></div>`, { abierta: tabIni === "equipo", resumen: resumenEquipo(rolesP) })}
      ${seccionD("fases", "📂 Fases o etapas", `<p class="ayuda">Las fases ordenan el proyecto (ej. Obra civil → Eléctrico → Acabados). Cada una puede tener fechas.</p>
        <div id="fases">${fases.map(filaFase).join("")}</div>
        <button type="button" class="btn agregar-linea" id="agregar-fase">＋ Agregar fase</button>`, { abierta: tabIni === "fases", resumen: fases.length ? `${fases.length} ${fases.length === 1 ? "fase" : "fases"}` : "Sin fases" })}
      ${nuevo ? "" : seccionD("mas", "⋯ Más opciones", `<label class="interruptor"><input type="checkbox" name="archivado" ${p.archivado ? "checked" : ""}/><span class="sw"></span><span><strong>Archivado</strong><small>Lo oculta de las listas sin borrar nada.</small></span></label>
        ${esAdmin() ? `<div class="lista-acciones">
          <button type="button" class="accion-fila" id="duplicar-proyecto"><span>📄</span><span><strong>Duplicar proyecto</strong><small>Copia fases, equipo y tareas (sin asignar).</small></span></button>
          <button type="button" class="accion-fila" id="guardar-plantilla"><span>📑</span><span><strong>Guardar como plantilla</strong><small>Para crear proyectos parecidos más rápido.</small></span></button>
          <button type="button" class="accion-fila peligro" id="borrar-proyecto"><span>🗑</span><span><strong>Eliminar proyecto</strong><small>Borra el proyecto y todas sus tareas. No se puede deshacer.</small></span></button>
        </div>` : ""}`, { abierta: tabIni === "mas", resumen: p.archivado ? "Archivado" : esAdmin() ? "Archivar, duplicar, plantilla" : "Archivar" })}
      </div>
      <p class="ayuda" id="info-plantilla"></p>
      <div class="modal-pie">
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button>
        <button class="btn primario" type="submit">${nuevo ? "Crear proyecto" : "Guardar"}</button></div>
      </div>
    </form>`);
  const f = $("#form-proyecto");
  if (tabIni !== "general") abrirSeccion(tabIni);
  if (tabIni === "general" && nuevo) setTimeout(() => f.nombre.focus(), 50);
  activarEquipo($("#eq-modal"), p?.id || null, rolesP, p?.responsable_id);
  $("#eq-modal").addEventListener("cambio-equipo", () => resumenSec("equipo", resumenEquipo(rolesP)));
  $("#agregar-fase").onclick = () => { $("#fases").insertAdjacentHTML("beforeend", filaFase()); $("#fases .fase-fila:last-child input").focus(); };
  $("#fases").addEventListener("click", (e) => { const b = e.target.closest("[data-quitar-fase]"); if (b) { b.closest(".fase-fila").remove(); resumenSec("fases", resFases()); } });
  $("#fases").addEventListener("change", () => resumenSec("fases", resFases()));
  f.archivado?.addEventListener("change", () => resumenSec("mas", f.archivado.checked ? "Archivado" : "Activo en las listas"));
  $("#duplicar-proyecto")?.addEventListener("click", () => { cerrarModal(); duplicarProyecto(p); });

  // Plantilla: al elegirla precarga fases y datos (fechas relativas al inicio)
  const plantillaElegida = () => E.plantillas.find((x) => x.id === f.plantilla?.value);
  const precargar = () => {
    const pl = plantillaElegida(); if (!pl) { $("#info-plantilla").textContent = ""; return; }
    const base = f.fecha_inicio.value || hoy(); const d = pl.datos;
    if (!f.nombre.value) f.nombre.value = pl.nombre;
    if (d.color) f.color.value = d.color;
    if (d.descripcion && !f.descripcion.value) f.descripcion.value = d.descripcion;
    // Aprende de proyectos anteriores: duración real promedio de etapas con el mismo nombre ya completadas
    let ajustadas = 0, cursor = 0;
    const fasesCalc = (d.fases || []).map((x) => {
      const reales = E.secciones.filter((s) => norm(s.nombre) === norm(x.nombre) && s.completada_en && s.fecha_inicio)
        .map((s) => difDias(s.fecha_inicio, isoLocal(new Date(s.completada_en)))).filter((n) => n >= 0 && n < 730);
      let ini = x.ini, fin = x.fin;
      if (reales.length) {
        const prom = Math.round(reales.reduce((a, b) => a + b, 0) / reales.length);
        ini = Math.max(x.ini ?? cursor, cursor); fin = ini + prom; ajustadas++;
      }
      if (fin != null) cursor = Math.max(cursor, fin);
      return { nombre: x.nombre, ini, fin };
    });
    $("#fases").innerHTML = fasesCalc.map((x) => filaFase({ nombre: x.nombre, fecha_inicio: x.ini != null ? sumarDias(base, x.ini) : "", fecha_fin: x.fin != null ? sumarDias(base, x.fin) : "" })).join("");
    const durTotal = ajustadas ? Math.max(cursor, d.duracion ?? 0) : d.duracion;
    if (durTotal != null && !f.fecha_fin.value) f.fecha_fin.value = sumarDias(base, durTotal);
    $("#info-plantilla").textContent = `Se crearán ${(d.tareas || []).length} tareas (sin asignar) con fechas calculadas desde la fecha de inicio.`
      + (ajustadas ? ` 📈 ${ajustadas} ${ajustadas === 1 ? "etapa ajustada" : "etapas ajustadas"} con la duración real de proyectos anteriores.` : "");
    resumenSec("fases", resFases());
  };
  f.plantilla?.addEventListener("change", precargar);
  f.fecha_inicio.addEventListener("change", () => plantillaElegida() && precargar());

  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = f.querySelector("[type=submit]");
    const datos = {
      nombre: f.nombre.value.trim(), descripcion: f.descripcion.value.trim(), color: f.color.value,
      cliente: f.cliente.value.trim(), ubicacion: f.ubicacion.value.trim(),
      responsable_id: f.responsable_id.value || null, estado: f.querySelector("[name=estado]:checked")?.value || "activo",
      fecha_inicio: f.fecha_inicio.value || null, fecha_fin: f.fecha_fin.value || null,
    };
    $$(".campo-error", f).forEach((el) => el.classList.remove("campo-error"));
    const marcar = (...els) => { abrirPadre(els[0]); els.forEach((el) => el.classList.add("campo-error")); setTimeout(() => els[0].scrollIntoView({ behavior: "smooth", block: "center" }), 60); };
    if (!datos.nombre) { marcar(f.nombre); return aviso("Escribe el nombre del proyecto.", true); }
    if (datos.fecha_inicio && datos.fecha_fin && datos.fecha_inicio > datos.fecha_fin) { marcar(f.fecha_inicio, f.fecha_fin); return aviso("La fecha de inicio del proyecto es posterior a la de fin. Corrígela para poder guardar.", true); }
    const faseMala = $$(".fase-fila", f).map((el) => ({ el, n: el.querySelector("[name=f_nombre]").value.trim(), a: el.querySelector("[name=f_inicio]").value, b: el.querySelector("[name=f_fin]").value }))
      .find((x) => x.n && x.a && x.b && x.a > x.b);
    if (faseMala) { marcar(faseMala.el.querySelector("[name=f_inicio]"), faseMala.el.querySelector("[name=f_fin]")); return aviso(`No se guardó: la fase «${faseMala.n}» termina antes de empezar. Revisa el año de sus fechas (marcadas en rojo).`, true); }
    if (!nuevo) datos.archivado = f.archivado.checked;
    const pl = nuevo ? plantillaElegida() : null;
    if (pl && !datos.fecha_inicio) datos.fecha_inicio = hoy();
    btn.disabled = true;
    try {
      const r = nuevo ? await sb.from("proyectos").insert({ ...datos, creado_por: E.yo.id }).select().single()
                      : await sb.from("proyectos").update(datos).eq("id", p.id).select().single();
      if (r.error) throw r.error;
      const pid = r.data.id;
      if (nuevo) {
        const ins = Object.entries(rolesNuevo).filter(([, v]) => v !== "no").map(([u, v]) => ({ proyecto_id: pid, usuario_id: u, encargado: v === "encargado" }));
        if (ins.length) { const q = await sb.from("proyecto_miembros").insert(ins); if (q.error) throw q.error; }
      }
      const filas = $$(".fase-fila", f).map((el, i) => ({ id: el.dataset.faseId || null, nombre: el.querySelector("[name=f_nombre]").value.trim(),
        fecha_inicio: el.querySelector("[name=f_inicio]").value || null, fecha_fin: el.querySelector("[name=f_fin]").value || null, orden: i })).filter((x) => x.nombre);
      const faseMal = filas.find((x) => x.fecha_inicio && x.fecha_fin && x.fecha_inicio > x.fecha_fin);
      if (faseMal) throw new Error(`La fase «${faseMal.nombre}» termina antes de empezar. Revisa el año de sus fechas.`);
      const quedan = new Set(filas.filter((x) => x.id).map((x) => x.id));
      const borrar = fases.filter((s) => !quedan.has(s.id)).map((s) => s.id);
      if (borrar.length) { const q = await sb.from("secciones").delete().in("id", borrar); if (q.error) throw q.error; }
      const idsFase = [];
      for (const x of filas) {
        const { id, ...resto } = x;
        const q = id ? await sb.from("secciones").update(resto).eq("id", id).select().single() : await sb.from("secciones").insert({ ...resto, proyecto_id: pid }).select().single();
        if (q.error) throw q.error;
        idsFase.push(q.data.id);
      }
      if (pl) await aplicarPlantilla(pl, pid, datos.fecha_inicio, idsFase);
      cerrarModal(); await cargarTodo();
      aviso(nuevo ? (pl ? "Proyecto creado desde la plantilla" : "Proyecto creado") : "Proyecto actualizado");
      location.hash = "p/" + pid; render();
    } catch (err) { aviso(errorTexto(err), true); }
    finally { btn.disabled = false; }
  });

  $("#borrar-proyecto")?.addEventListener("click", async () => {
    const n = E.tareas.filter((t) => t.proyecto_id === p.id).length;
    if (!confirm(`¿Eliminar «${p.nombre}» y sus ${n} tareas? No se puede deshacer.\n\nSugerencia: si solo quieres ocultarlo, márcalo como Archivado o Terminado.`)) return;
    const { error } = await sb.from("proyectos").delete().eq("id", p.id);
    if (error) return aviso(errorTexto(error), true);
    cerrarModal(); await cargarTodo(); location.hash = "proyectos";
  });
  $("#guardar-plantilla")?.addEventListener("click", async () => {
    const nombre = prompt("Nombre de la plantilla:", p.nombre);
    if (!nombre) return;
    const { error } = await sb.from("plantillas").insert({ nombre, descripcion: p.descripcion || "", datos: crearPlantilla(p) });
    if (error) return aviso(errorTexto(error), true);
    aviso("📑 Plantilla guardada"); recargar();
  });
}
function crearPlantilla(p) {
  const ts = E.tareas.filter((t) => t.proyecto_id === p.id);
  const fechas = [p.fecha_inicio, ...ts.flatMap((t) => [t.fecha_inicio, t.fecha_limite])].filter(Boolean).sort();
  const base = p.fecha_inicio || fechas[0] || hoy();
  const off = (d) => (d ? difDias(base, d) : null);
  const fases = seccionesDe(p.id);
  const idx = (sid) => { const i = fases.findIndex((s) => s.id === sid); return i < 0 ? null : i; };
  return {
    color: p.color, descripcion: p.descripcion || "", duracion: p.fecha_fin ? off(p.fecha_fin) : null,
    fases: fases.map((s) => ({ nombre: s.nombre, ini: off(s.fecha_inicio), fin: off(s.fecha_fin) })),
    tareas: raiz(ts).map((t) => ({ titulo: t.titulo, descripcion: t.descripcion || "", prioridad: t.prioridad, fase: idx(t.seccion_id),
      ini: off(t.fecha_inicio), lim: off(t.fecha_limite), hora: t.hora, duracion_min: t.duracion_min, repetir: t.repetir, repetir_cada: t.repetir_cada || 1,
      repetir_dias: t.repetir_dias || null, repetir_feriados: t.repetir_feriados !== false,
      etiquetas: etiquetasDe(t.id).map((x) => x.id), subs: subtareasDe(t.id).map((s) => ({ titulo: s.titulo, prioridad: s.prioridad })) })),
  };
}
async function aplicarPlantilla(pl, pid, base, idsFase) {
  for (const x of pl.datos.tareas || []) {
    const { data, error } = await sb.from("tareas").insert({
      proyecto_id: pid, seccion_id: x.fase != null ? idsFase[x.fase] || null : null, titulo: x.titulo, descripcion: x.descripcion, prioridad: x.prioridad || 4,
      fecha_inicio: x.ini != null ? sumarDias(base, x.ini) : null, fecha_limite: x.lim != null ? sumarDias(base, x.lim) : null,
      hora: x.hora || null, duracion_min: x.duracion_min || null, repetir: x.lim != null ? x.repetir || "no" : "no", repetir_cada: x.repetir_cada || 1,
      repetir_dias: x.repetir_dias || null, repetir_feriados: x.repetir_feriados !== false, creado_por: E.yo.id, asignado_a: null,
    }).select().single();
    if (error) throw error;
    const etqs = (x.etiquetas || []).filter((id) => etiqueta(id));
    if (etqs.length) await sb.from("tarea_etiquetas").insert(etqs.map((id) => ({ tarea_id: data.id, etiqueta_id: id })));
    if (x.subs?.length) await sb.from("tareas").insert(x.subs.map((s) => ({ proyecto_id: pid, seccion_id: data.seccion_id, parent_id: data.id, titulo: s.titulo, prioridad: s.prioridad || 4, creado_por: E.yo.id, asignado_a: null })));
  }
}

// ---------- Filtro guardado ----------
function modalFiltro(f = null) {
  const c = { persona: "yo", fecha: "cualquiera", estado: "pendientes", proyectos: [], etiquetas: [], prioridades: [], texto: "", ...(f?.config || {}) };
  const chips = (lista, sel, attr) => lista.map(([v, txt, color]) => `<button type="button" data-${attr}="${v}" class="${sel.includes(v) ? "activo" : ""}">${color ? `<span class="punto" style="background:${esc(color)}"></span>` : ""}${esc(txt)}</button>`).join("");
  const FECHAS_F = { cualquiera: "Cualquiera", vencidas: "Vencidas", hoy: "Hoy", "7dias": "Próx. 7 días", con_fecha: "Con fecha", sin_fecha: "Sin fecha" };
  const ESTADOS_F = { pendientes: "Pendientes", completadas: "Completadas", todas: "Todas" };
  abrirModal(cabezaModal(f ? "Editar filtro" : "Nuevo filtro") + `
    <form id="form-filtro" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required value="${esc(f?.nombre || "")}" placeholder="Ej.: Urgentes de la semana" /></label>
      <label>Color</label>${selectorColor(f?.color || "#ffb300")}
      <div class="submenus">
      ${seccionD("texto", "🔎 Texto", `<label>Contiene el texto<input name="texto" value="${esc(c.texto)}" placeholder="Opcional" /></label>`)}
      ${seccionD("cuando", "📅 Fecha y estado", `<label>Fecha</label>${pillsRadio("fecha", FECHAS_F, c.fecha)}
        <label>Estado</label>${pillsRadio("estado", ESTADOS_F, c.estado)}`)}
      ${seccionD("quien", "👤 De quién y prioridad", `<label>De quién<select name="persona"><option value="yo">Mis tareas</option>${esAdmin() ? `<option value="todos" ${c.persona === "todos" ? "selected" : ""}>Todo el equipo</option>` + E.perfiles.filter((p) => p.id !== E.yo.id).map((p) => `<option value="${p.id}" ${c.persona === p.id ? "selected" : ""}>${esc(p.nombre)}</option>`).join("") : ""}</select></label>
        <div><label>Prioridad</label><div class="selector-chips" data-grupo="prioridades">${chips(Object.entries(PRIORIDADES).map(([k, v]) => [+k, v]), c.prioridades, "v")}</div></div>`)}
      ${seccionD("donde", "📁 Proyectos y etiquetas", `<div><label>Proyectos</label><div class="selector-chips" data-grupo="proyectos">${chips([["bandeja", "Bandeja"], ...E.proyectos.map((p) => [p.id, p.nombre, p.color])], c.proyectos, "v")}</div></div>
        <div><label>Etiquetas <span class="ayuda">(cualquiera de ellas)</span></label><div class="selector-chips" data-grupo="etiquetas">${chips(E.etiquetas.map((x) => [x.id, "@" + x.nombre, x.color]), c.etiquetas, "v") || `<span class="ayuda">No hay etiquetas.</span>`}</div></div>`)}
      </div>
      <div class="modal-pie">${f ? `<button type="button" class="btn peligro" id="borrar-filtro">Eliminar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
    </form>`);
  const sel = { prioridades: new Set(c.prioridades), proyectos: new Set(c.proyectos), etiquetas: new Set(c.etiquetas) };
  const fm = $("#form-filtro");
  // Lo elegido en cada submenú, a la vista aunque esté cerrado
  const pintarRes = () => {
    resumenSec("texto", fm.texto.value.trim() ? `«${esc(fm.texto.value.trim())}»` : "Cualquier texto");
    resumenSec("cuando", `${FECHAS_F[fm.fecha.value] || ""} · ${ESTADOS_F[fm.estado.value] || ""}`);
    resumenSec("quien", esc(fm.persona.selectedOptions[0]?.textContent || "") + (sel.prioridades.size ? ` · ${[...sel.prioridades].sort().map((x) => "P" + x).join(", ")}` : ""));
    const np = sel.proyectos.size, ne = sel.etiquetas.size;
    resumenSec("donde", np || ne ? [np && `${np} ${np === 1 ? "proyecto" : "proyectos"}`, ne && `${ne} ${ne === 1 ? "etiqueta" : "etiquetas"}`].filter(Boolean).join(" · ") : "Todos");
  };
  pintarRes();
  fm.addEventListener("input", pintarRes);
  fm.addEventListener("change", pintarRes);
  fm.addEventListener("click", (e) => {
    const b = e.target.closest("[data-v]"); if (!b) return;
    const g = b.closest("[data-grupo]").dataset.grupo, v = g === "prioridades" ? +b.dataset.v : b.dataset.v;
    sel[g].has(v) ? sel[g].delete(v) : sel[g].add(v); b.classList.toggle("activo");
    pintarRes();
  });
  $("#form-filtro").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fm = e.target;
    const fila = { nombre: fm.nombre.value.trim(), color: fm.color.value, config: { texto: fm.texto.value.trim(), fecha: fm.fecha.value, estado: fm.estado.value, persona: fm.persona.value,
      prioridades: [...sel.prioridades], proyectos: [...sel.proyectos], etiquetas: [...sel.etiquetas] } };
    const r = f ? await sb.from("filtros").update(fila).eq("id", f.id).select().single() : await sb.from("filtros").insert(fila).select().single();
    if (r.error) return aviso(errorTexto(r.error), true);
    cerrarModal(); await cargarTodo(); location.hash = "f/" + r.data.id; render();
  });
  $("#borrar-filtro")?.addEventListener("click", async () => {
    if (!confirm("¿Eliminar este filtro?")) return;
    await sb.from("filtros").delete().eq("id", f.id); cerrarModal(); await cargarTodo(); location.hash = "filtros";
  });
}

// ---------- Etiqueta ----------
function modalEtiqueta(x = null) {
  abrirModal(cabezaModal(x ? "Editar etiqueta" : "Nueva etiqueta") + `
    <form id="form-etq" class="modal-cuerpo">
      <label>Nombre<input name="nombre" required value="${esc(x?.nombre || "")}" placeholder="ej. seguridad" /></label>
      <label>Color</label>${selectorColor(x?.color && x.color.startsWith("#") ? x.color : "#64748b")}
      <div class="modal-pie">${x ? `<button type="button" class="btn peligro" id="borrar-etq">Eliminar</button>` : ""}
        <div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
    </form>`);
  $("#form-etq").addEventListener("submit", async (e) => {
    e.preventDefault();
    const fila = { nombre: e.target.nombre.value.trim().replace(/^@/, "").toLowerCase(), color: e.target.color.value };
    const r = x ? await sb.from("etiquetas").update(fila).eq("id", x.id) : await sb.from("etiquetas").insert(fila);
    if (r.error) return aviso(errorTexto(r.error).replace(/duplicate key.*/, "Esa etiqueta ya existe"), true);
    cerrarModal(); recargar();
  });
  $("#borrar-etq")?.addEventListener("click", async () => {
    if (!confirm(`¿Eliminar la etiqueta «${x.nombre}»? Se quitará de todas las tareas.`)) return;
    const { error } = await sb.from("etiquetas").delete().eq("id", x.id);
    if (error) return aviso(errorTexto(error), true);
    cerrarModal(); recargar();
  });
}

// ---------- v3.90 · Google Calendar en ambos sentidos ----------
E.gcal = null;   // { listo, conectado, email, error }
// =====================================================================
//  v3.99 · GOOGLE DRIVE (por ahora solo en la copia de prueba)
//  · Lo que se adjunta en el chat se sube al Drive de quien lo manda: «Tareas / <proyecto>».
//  · La app solo ve lo que ella sube o lo que la persona elige (permiso drive.file).
//  · El servidor lo comparte (solo lectura) con quien creó la tarea, sus asignados y los miembros del proyecto.
//  · En la app queda una miniatura liviana de las fotos; el original se abre en Drive.
// =====================================================================
// Si algo de Drive falla en el teléfono de alguien, queda anotado para poder revisarlo
const reportarError = (origen, e) => { try { sb.rpc("registrar_error", { origen_: origen, detalle_: `${String(e?.message || e).slice(0, 400)} · ${dispositivoCorto()} · v${VERSION_APP}` }).then(() => {}, () => {}); } catch {} };
async function llamarDrive(accion, cuerpo = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch(`${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=${accion}`, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: CONFIG.SUPABASE_ANON_KEY }, body: JSON.stringify(cuerpo) });
  const j = await r.json().catch(() => ({ error: "Respuesta inválida del servidor" }));
  if (!r.ok || j.error) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
async function cargarDrive() {
  if (!DRIVE_ON || !E.yo) return;
  try { const { data } = await sb.rpc("drive_estado"); const x = (data || [])[0] || {};
    E.drive = { conectado: !!x.conectado, drive: !!x.drive, email: x.email || "", error: x.error || "" }; }
  catch { E.drive = { conectado: false, drive: false }; }
  const c = $("#drive-caja"); if (c) c.innerHTML = htmlDrive();
}
function htmlDrive() {
  const d = E.drive;
  if (!d) return `<p class="ayuda">Revisando…</p>`;
  if (d.drive) return `<div class="gcal-ok"><span class="gcal-ico">✓</span><div><b>Conectado</b>${d.email ? `<small>${esc(d.email)}</small>` : ""}</div></div>
    <p class="ayuda">Lo que adjuntas en el chat se guarda en <b>tu</b> Google Drive, en la carpeta <b>«Tareas»</b> (una carpeta por proyecto), y se comparte solo con las personas de esa tarea.</p>`;
  return `${d.error ? `<p class="aviso-linea">⚠️ ${esc(d.error)}</p>` : ""}
    <p class="ayuda">Guarda los archivos del chat en tu Google Drive y compártelos solo con las personas de cada tarea. La app solo ve los archivos que ella sube o los que tú eliges.</p>
    <button type="button" class="btn primario" data-drive="conectar">📁 Conectar Google Drive</button>
    <small class="ayuda">Google te pedirá permiso: marca <b>todas las casillas</b> (incluida la de Drive). Si dice «Google no verificó esta app», toca <b>Configuración avanzada</b> → <b>Ir a Tareas</b>.</small>`;
}
document.addEventListener("click", (e) => { if (e.target.closest('[data-drive="conectar"]')) conectarDrive(); });
async function conectarDrive() {
  const { data, error } = await sb.rpc("gcal_iniciar");
  if (error || !data) return aviso(errorTexto(error || { message: "No se pudo iniciar" }), true);
  location.href = `${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=gcal_inicio&s=${encodeURIComponent(data)}&drive=1${PRUEBA ? "&vuelta=prueba" : ""}`;
}
// Pase corto (lo da el servidor) para subir directo a tu Drive, dentro de la carpeta del proyecto
const pasesDrive = new Map();
async function paseDrive(tid) {
  const p = pasesDrive.get(tid); if (p && p.vence > Date.now()) return p;
  const j = await llamarDrive("drive_token", { tarea_id: tid });
  if (!j.conectado) { E.drive = { ...(E.drive || {}), drive: false, error: j.error || "" }; throw new Error(j.error || "Conecta tu Google Drive en Mi perfil"); }
  const x = { ...j, vence: Date.now() + 40 * 60000 }; pasesDrive.set(tid, x); return x;
}
function subirADrive(pase, archivo, alProgreso) {
  return new Promise((ok, mal) => {
    const lim = "tareas" + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: archivo.name || "archivo", ...(pase.carpeta ? { parents: [pase.carpeta] } : {}) });
    const cuerpo = new Blob([`--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${lim}\r\nContent-Type: ${archivo.type || "application/octet-stream"}\r\n\r\n`, archivo, `\r\n--${lim}--`]);
    const x = new XMLHttpRequest();
    x.open("POST", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,size,webViewLink");
    x.setRequestHeader("Authorization", `Bearer ${pase.token}`);
    x.setRequestHeader("Content-Type", `multipart/related; boundary=${lim}`);
    x.upload.onprogress = (ev) => { if (ev.lengthComputable && alProgreso) alProgreso(Math.min(99, Math.round(ev.loaded / ev.total * 100))); };
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch {}
      if (x.status >= 200 && x.status < 300 && j.id) ok(j);
      else { if (x.status === 401) pasesDrive.clear(); mal(new Error(j.error?.message ? `Google Drive: ${j.error.message}` : "Google Drive no aceptó el archivo")); } };
    x.onerror = () => mal(new Error("No se pudo subir a Google Drive: revisa tu señal"));
    x.send(cuerpo);
  });
}
async function miniatura(file, max = 480) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return await new Promise((r) => c.toBlob(r, "image/jpeg", 0.72));
}
async function registrarDrive(id, origen) {
  try { const r = await llamarDrive("drive_registrar", { comentario_id: id, origen });
    if (r.errores?.length) aviso(`⚠️ Google Drive no pudo compartirlo con: ${r.errores.join(", ")}`, true);
    return r; }
  catch (e) { reportarError("drive_compartir", e); aviso("📁 " + errorTexto(e), true); return null; }
}
async function guardarEnDrive(ref, texto, archivo, alProgreso, extra = {}) {
  const pase = await paseDrive(ref.tarea_id);
  const f = await subirADrive(pase, archivo, alProgreso);
  const fila = { tarea_id: ref.tarea_id, autor_id: E.yo.id, texto, ...extra, drive_id: f.id, drive_enlace: f.webViewLink || null,
    archivo_nombre: archivo.name || f.name, archivo_tipo: archivo.type || f.mimeType || "application/octet-stream", archivo_tamano: archivo.size };
  // Fotos: en la app queda solo una miniatura liviana; el original vive en Drive
  if (/^image\//.test(archivo.type)) {
    try { const mini = await miniatura(archivo);
      if (mini) { fila.foto_path = `${ref.tarea_id}/${Date.now()}-${Math.random().toString(36).slice(2, 7)}-mini.jpg`; await subirArchivo("fotos", fila.foto_path, mini, "mini.jpg"); fila.archivo_nombre = null; fila.archivo_tipo = "image/jpeg"; } }
    catch { delete fila.foto_path; }
  }
  const { data, error } = await sb.from("comentarios").insert(fila).select().single();
  if (error) throw error;
  registrarDrive(data.id, "subido");
  return data;
}
// Tarjeta del archivo en el chat (si es foto, solo el botón para ver el original)
function htmlDriveMsg(c, conFoto) {
  const url = c.drive_enlace || `https://drive.google.com/file/d/${encodeURIComponent(c.drive_id)}/view`;
  if (conFoto) return `<a class="drive-original" href="${esc(url)}" target="_blank" rel="noopener">📁 Ver original en Drive ↗</a>`;
  const tam = c.archivo_tamano ? ` · ${c.archivo_tamano > 1048576 ? (c.archivo_tamano / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(c.archivo_tamano / 1024)) + " KB"}` : "";
  return `<a class="drive-archivo" href="${esc(url)}" target="_blank" rel="noopener"><span class="arch-ico" style="--tipo:${COLOR_TIPO[extArchivo(c.archivo_nombre)] || "#64748b"}" aria-hidden="true">${esc((extArchivo(c.archivo_nombre) || "doc").slice(0, 4).toUpperCase())}</span><span class="da-txt"><b>${esc(c.archivo_nombre || "Archivo")}</b><small>Google Drive${tam} · Abrir ↗</small></span></a>`;
}
// Selector de Google (Picker): elegir algo que ya está en tu Drive
let pickerListo = null;
const cargarPicker = () => (pickerListo ||= new Promise((ok, mal) => {
  const s = document.createElement("script"); s.src = "https://apis.google.com/js/api.js";
  s.onload = () => window.gapi.load("picker", { callback: ok, onerror: () => mal(new Error("No se pudo abrir el selector de Google")) });
  s.onerror = () => { pickerListo = null; mal(new Error("No se pudo cargar Google: revisa tu señal")); };
  document.head.append(s);
}));
// v4.1 · Dos formas de elegir, según el navegador:
//  · Dentro de la app (ventana de Google): solo en Chrome, que le deja usar tu sesión de Google.
//  · En página completa de Google: iPhone/iPad, Edge, Safari, Firefox, Samsung… Ahí la ventana de dentro pedía
//    «Iniciar sesión» y se quedaba pegada, porque esos navegadores no le pasan tu sesión de Google a una página metida en otra.
const UA_DRIVE = navigator.userAgent;
const IOS_DRIVE = /iPhone|iPad|iPod/.test(UA_DRIVE) || (/Macintosh/.test(UA_DRIVE) && navigator.maxTouchPoints > 1);
const CHROME_PURO = /Chrome\/\d/.test(UA_DRIVE) && !/Edg|OPR\/|SamsungBrowser|YaBrowser|Vivaldi|DuckDuckGo|Firefox|; wv\)/.test(UA_DRIVE) && !navigator.brave;
const DRIVE_EN_PAGINA = IOS_DRIVE || !CHROME_PURO;
async function elegirDeDrivePagina(ref) {
  if (!ref?.tarea_id) return;
  aviso("📁 Abriendo tu Google Drive…");
  const { data, error } = await sb.rpc("gcal_iniciar");
  if (error || !data) return aviso(errorTexto(error || { message: "No se pudo abrir tu Google Drive" }), true);
  location.href = `${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=gcal_inicio&s=${encodeURIComponent(data)}&elegir=${encodeURIComponent(ref.tarea_id)}${PRUEBA ? "&vuelta=prueba" : ""}`;
}
// Al volver de la página de Google: agrega al chat los archivos elegidos
async function driveElegido(tid, ids, error) {
  for (let i = 0; i < 40 && (!E.yo || !tarea(tid)); i++) await new Promise((r) => setTimeout(r, 250));   // espera a que carguen los datos
  if (!E.yo) return;
  const t = tarea(tid);
  if (t) abrirChat(t);
  if (error) return aviso("📁 " + error, true);
  if (!ids.length) return aviso("No elegiste ningún archivo");
  if (!t) return aviso("No se encontró la tarea", true);
  aviso(`📁 Agregando ${ids.length === 1 ? "el archivo" : `${ids.length} archivos`} al chat…`);
  let n = 0;
  try {
    const pase = await paseDrive(tid);
    for (const id of ids) {
      try {
        const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,mimeType,size,webViewLink&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${pase.token}` } });
        if (!r.ok) throw new Error(r.status === 404 ? "Ese archivo está en otra cuenta de Google" : `Google Drive respondió ${r.status}`);
        const f = await r.json();
        const { data, error: e2 } = await sb.from("comentarios").insert({ tarea_id: tid, autor_id: E.yo.id, texto: "",
          drive_id: f.id, drive_enlace: f.webViewLink || null, archivo_nombre: f.name || "Archivo",
          archivo_tipo: f.mimeType || null, archivo_tamano: f.size ? Number(f.size) : null }).select().single();
        if (e2) throw e2;
        if (chatRef?.tarea_id === tid) await chatAgregar(data);
        await registrarDrive(data.id, "elegido"); n++;
      } catch (e) { reportarError("drive_elegir", e); aviso("📁 " + errorTexto(e), true); }
    }
  } catch (e) { reportarError("drive_elegir", e); return aviso("📁 " + errorTexto(e), true); }
  if (n) { aviso(`📁 ${n === 1 ? "Archivo agregado" : `${n} archivos agregados`} al chat`); marcarChatVisto(tid); pintarLanzadorChat(tid); }
}
async function elegirDeDrive(ref) {
  if (!ref?.tarea_id) return;
  if (!E.drive?.drive) return conectarDrive();
  if (DRIVE_EN_PAGINA) return elegirDeDrivePagina(ref);
  aviso("📁 Abriendo tu Google Drive…");
  try {
    const [pase] = await Promise.all([paseDrive(ref.tarea_id), cargarPicker()]);
    if (!pase.picker_key) return aviso("Falta la clave del selector de Google en el servidor", true);
    const G = window.google.picker, t = tarea(ref.tarea_id);
    // v4: las ventanas de la app (tarea, lista de chats, chat) quedan «encima de todo» y tapaban el selector de Google.
    // Se cierran mientras eliges y se vuelven a abrir igual al terminar. El selector no se mueve: trae una ventana
    // interna de Google que se reinicia (queda en blanco) si se cambia de lugar.
    const tareaAbierta = modal.open ? modalTareaId : null, bandejaAbierta = bandejaDlg.open, chatAbierto = chatDlg.open;
    if (chatAbierto) chatDlg.close(); if (bandejaAbierta) bandejaDlg.close(); if (modal.open) modal.close();
    document.querySelectorAll("dialog[open]").forEach((d) => d.close());
    let yaVolvio = false, alterno = null;
    const volver = () => { if (yaVolvio) return; yaVolvio = true; alterno?.remove();
      if (tareaAbierta && tarea(tareaAbierta)) modalTarea(tarea(tareaAbierta));
      if (bandejaAbierta) abrirBandeja();
      if (chatAbierto && t) abrirChat(t); };
    const ancho = Math.min(1051, innerWidth - 16), alto = Math.min(650, innerHeight - 84);
    let listo = false;
    const picker = new G.PickerBuilder()
      .addView(new G.DocsView().setIncludeFolders(true).setSelectFolderEnabled(false).setMode(innerWidth < 600 ? G.DocsViewMode.LIST : G.DocsViewMode.GRID))
      .addView(new G.DocsUploadView().setParent(pase.carpeta))
      .enableFeature(G.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(pase.token).setDeveloperKey(pase.picker_key).setAppId(pase.app_id)
      .setLocale("es").setTitle("Elige archivos de tu Google Drive").setSize(ancho, alto)
      .setCallback(async (d) => {
        const accion = d[G.Response.ACTION];
        if (accion === G.Action.LOADED) { listo = true; return; }
        if (accion === G.Action.CANCEL) return volver();
        if (accion !== G.Action.PICKED) return;
        const docs = d[G.Response.DOCUMENTS] || [];
        volver();
        for (const doc of docs) {
          try {
            const { data, error } = await sb.from("comentarios").insert({ tarea_id: ref.tarea_id, autor_id: E.yo.id, texto: "",
              drive_id: doc[G.Document.ID], drive_enlace: doc[G.Document.URL] || null, archivo_nombre: doc[G.Document.NAME] || "Archivo",
              archivo_tipo: doc[G.Document.MIME_TYPE] || null, archivo_tamano: doc.sizeBytes ? Number(doc.sizeBytes) : null }).select().single();
            if (error) throw error;
            if (chatRef?.tarea_id === ref.tarea_id) await chatAgregar(data);
            await registrarDrive(data.id, "elegido");
          } catch (e) { reportarError("drive_elegir", e); aviso(errorTexto(e), true); }
        }
        aviso(`📁 ${docs.length === 1 ? "Archivo agregado" : `${docs.length} archivos agregados`} al chat`);
        marcarChatVisto(ref.tarea_id); pintarLanzadorChat(ref.tarea_id);
      }).build();
    picker.setVisible(true);
    // Si este Chrome también bloquea la sesión de Google (modo incógnito, cookies bloqueadas), queda una salida a la página completa
    alterno = document.createElement("button"); alterno.type = "button"; alterno.className = "drive-alterno";
    alterno.textContent = "¿No carga o pide iniciar sesión? Toca aquí";
    alterno.onclick = () => { try { picker.setVisible(false); picker.dispose?.(); } catch { /* ya cerrado */ } yaVolvio = true; alterno.remove(); elegirDeDrivePagina(ref); };
    document.body.appendChild(alterno);
    // Si en 12 s no apareció, se avisa y queda anotado para revisarlo
    setTimeout(() => { if (!listo && !document.querySelector(".picker-dialog")) { reportarError("drive_elegir", "el selector no apareció"); aviso("No se pudo abrir tu Google Drive. Intenta otra vez.", true); volver(); } }, 12000);
  } catch (e) { reportarError("drive_elegir", e); aviso("📁 " + errorTexto(e), true); }
}
// Administrador: quién tiene Google Drive conectado y quién perdió la conexión
async function pintarDriveEquipo() {
  const caja = $("#drive-equipo"); if (!caja) return;
  const { data, error } = await sb.rpc("drive_estado_equipo");
  if (error || !$("#drive-equipo")) return;
  const filas = (data || []).map((x) => ({ ...x, p: perfil(x.usuario_id) })).filter((x) => x.p).sort((a, b) => Number(!!b.error) - Number(!!a.error) || a.p.nombre.localeCompare(b.p.nombre));
  const perdidos = filas.filter((x) => x.error && !x.drive);
  caja.innerHTML = `<h3 class="de-tit">📁 Google Drive del equipo</h3>
    ${perdidos.length ? `<p class="aviso-linea">⚠️ ${perdidos.length === 1 ? `${esc(perdidos[0].p.nombre)} perdió` : `${perdidos.length} personas perdieron`} la conexión con Google: sus archivos no se pueden compartir ni respaldar hasta que vuelvan a conectar.</p>` : ""}
    ${filas.map((x) => `<div class="de-fila">${avatar(x.p)}<span class="de-nombre">${esc(x.p.nombre)}</span>
      <span class="de-estado ${x.drive ? "ok" : x.error ? "mal" : ""}">${x.drive ? "✓ Conectado" : x.error ? "⚠️ Perdió la conexión" : "Sin conectar"}</span>
      <small class="de-n">${x.archivos ? `${x.archivos} ${x.archivos === 1 ? "archivo" : "archivos"}` : ""}</small></div>`).join("")}`;
}
// =====================================================================
//  v4 · NOVEDADES DE LA VERSIÓN: ventana que sale una sola vez por versión (al iniciar sesión o al
//  abrir la app ya actualizada). También es el log de cambios: solo muestra la última versión.
// =====================================================================
function htmlNovedades() {
  const conDrive = !!E.drive?.drive;
  const cambios = [["📁", "Google Drive en el chat", "lo que adjuntes en una tarea se guarda en tu propio Google Drive."],
    ["🗂️", "Elegir de mi Drive", "en 📎 puedes mandar un archivo que ya tengas en tu Drive."],
    ["✨", "Diseño nuevo", "la barra de arriba y la lateral ahora son una sola pieza, con efecto de vidrio."],
    ["🔍", "Búsqueda más visible", "se ilumina cuando la señalas."],
    ...(esAdmin() ? [["📊", "Panel de actividad del equipo", "en Equipo e Inicio (solo administradores)."]] : [])];
  return cabezaModal(`🎉 Novedades de la versión ${VERSION_APP}`, "Puedes volver a verlas en el menú → Novedades de la versión") + `<div class="modal-cuerpo novedades">
    <section><h4>Lo nuevo de esta versión</h4><ol class="nv-lista">${cambios.map(([i, t, d]) => `<li><span aria-hidden="true">${i}</span><div><b>${t}:</b> ${d}</div></li>`).join("")}</ol></section>
    <section><h4>Ventajas de usar Google Drive</h4><ul>
      <li>Puedes subir <b>archivos más grandes</b>, sin el límite de antes.</li>
      <li>Tus archivos quedan <b>ordenados por proyecto</b> en la carpeta «Tareas».</li>
      <li>Los encuentras <b>desde cualquier lugar</b>: en la app, en Drive del celular o en la computadora.</li>
      <li><b>Respaldados por Google</b>, sin depender del espacio de la app.</li>
      <li>La app queda <b>más rápida</b>: solo guarda una vista previa liviana de las fotos.</li>
      <li><b>Comparte solo</b>: cada archivo le llega a quien debe, sin que tengas que hacer nada.</li></ul></section>
    <section><h4>Cómo conectarlo (una sola vez, 2 minutos)</h4><ol>
      <li>Toca tu foto → <b>Mi perfil</b> → <b>Google Drive</b> → <b>Conectar Google Drive</b>.</li>
      <li>Elige tu cuenta de Google (de preferencia la del trabajo).</li>
      <li>Va a salir <b>«Google no verificó esta app»</b>. Es normal, porque es la app interna de la empresa: toca el enlace <b>«Configuración avanzada»</b> (abajo a la izquierda) y luego el enlace que aparece abajo, <b>«Ir a Tareas (no seguro)»</b>.</li>
      <li><b>Marca todas las casillas</b> y toca <b>Continuar</b>.</li></ol></section>
    <section><h4>Privacidad</h4><ul>
      <li>La app <b>solo ve los archivos que subes desde la app</b> o que eliges tú. No ve el resto de tu Drive.</li>
      <li>Cada archivo se comparte <b>solo para ver</b> con las personas de esa tarea: quien la creó, los asignados y los miembros del proyecto. Nadie más.</li>
      <li>Si cambian las personas de la tarea, el acceso se ajusta solo.</li></ul></section>
    <section><h4>Descargas</h4><ul>
      <li>Las personas de la tarea <b>pueden abrir, descargar e imprimir</b> documentos y fotos, pero <b>no pueden editarlos ni borrarlos</b>.</li>
      <li>Las fotos se ven en miniatura en el chat. Con <b>«Ver original en Drive»</b> se abren y se descargan en calidad completa.</li>
      <li>Para abrirlos hay que entrar con la cuenta de Google con la que se te compartió.</li></ul></section>
    <div class="nv-botones">${DRIVE_ON && !conDrive ? `<button type="button" class="btn primario" data-nov-drive>📁 Conectar Google Drive ahora</button>` : ""}<button type="button" class="btn" data-nov-ok>Entendido</button></div>
  </div>`;
}
const NOVEDADES_DE = "4.0";   // versión cuyas novedades se muestran una sola vez (no se repiten con arreglos menores)
function mostrarNovedades(forzar = false) {
  if (!E.yo) return;
  const clave = `novedades-vistas:${E.yo.id}`;
  if (!forzar) {
    try { if (localStorage.getItem(clave) === NOVEDADES_DE) return; } catch { return; }
    if (modal.open || document.querySelector("dialog[open]")) return setTimeout(() => mostrarNovedades(), 5000);   // no interrumpe lo que esté haciendo
  }
  try { localStorage.setItem(clave, NOVEDADES_DE); } catch {}
  abrirModal(htmlNovedades());
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-nov-ok]")) cerrarModal();
  else if (e.target.closest("[data-nov-drive]")) { cerrarModal(); conectarDrive(); }
  else if (e.target.closest("[data-ver-novedades]")) { e.preventDefault(); $("#lateral")?.classList.remove("abierto"); $("#velo")?.classList.remove("visible"); mostrarNovedades(true); }
});
if (V4) $("#btn-actualizar")?.insertAdjacentHTML("beforebegin", `<button type="button" class="btn texto" data-ver-novedades>📝 Novedades de la versión</button>`);

// =====================================================================
//  v4.2 · AVISOS GENERALES: instrucciones de una sola vía para todos los equipos (o los que se elijan).
//  · Solo quien está en avisos_publicadores (Wilfredo) los crea. Nadie responde.
//  · Cada persona los ve en una ventana al entrar (una sola vez) y después en el menú → Avisos.
//  · Quien publica ve quién lo leyó y quién falta. La imagen va a SU Google Drive (pública por enlace), no a la base.
// =====================================================================
const AV = { lista: [], puede: null, panel: null, cargado: 0 };
const imgAviso = (id) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w1200`;
const textoAviso = (t) => esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>').replace(/\n/g, "<br>");
async function cargarAvisos() {
  if (!E.yo) return;
  const [a, p] = await Promise.all([sb.rpc("mis_avisos"), AV.puede === null ? sb.rpc("puede_publicar_avisos") : Promise.resolve({ data: AV.puede })]);
  if (!a.error) AV.lista = a.data || [];
  if (!p.error) AV.puede = !!p.data;
  AV.cargado = Date.now(); pintarBotonAvisos();
}
function pintarBotonAvisos() {
  const n = AV.lista.filter((x) => !x.visto).length, b = document.querySelector("[data-ver-avisos] .av-n");
  if (b) { b.textContent = n || ""; b.hidden = !n; }
}
function htmlUnAviso(a) {
  const enlaceImg = a.imagen_id ? `https://drive.google.com/file/d/${encodeURIComponent(a.imagen_id)}/view` : "";
  return `<article class="av-item${a.visto ? "" : " nuevo"}">
    <h4>${a.visto ? "" : `<span class="av-punto" aria-label="Nuevo"></span>`}${esc(a.titulo)}</h4>
    ${a.texto ? `<div class="av-texto">${textoAviso(a.texto)}</div>` : ""}
    ${a.imagen_id ? `<a class="av-img" href="${enlaceImg}" target="_blank" rel="noopener"><img src="${imgAviso(a.imagen_id)}" alt="Imagen del aviso" loading="lazy" onerror="this.parentNode.classList.add('sin-img')"><span>🖼️ Ver imagen</span></a>` : ""}
    ${a.enlace ? `<a class="btn av-enlace" href="${esc(a.enlace)}" target="_blank" rel="noopener">🔗 ${esc(a.enlace_texto || "Abrir enlace")}</a>` : ""}
    <small class="av-fecha">${fechaHora(a.creado)}${a.vence ? ` · vigente hasta ${fechaHora(a.vence)}` : ""}</small>
  </article>`;
}
function marcarAvisosVistos(lista) {
  for (const a of lista) { if (a.visto) continue; a.visto = new Date().toISOString(); sb.rpc("marcar_aviso_visto", { aviso_: a.id }).then(() => {}, () => {}); }
  pintarBotonAvisos();
}
// Al entrar: solo los que no ha visto. Desde el menú: todos los vigentes.
function mostrarAvisos(forzar = false) {
  if (!E.yo) return;
  const nuevos = AV.lista.filter((x) => !x.visto);
  const lista = forzar ? AV.lista : nuevos;
  if (!forzar) {
    if (!lista.length) return;
    if (modal.open || document.querySelector("dialog[open]")) return setTimeout(() => mostrarAvisos(), 5000);   // no interrumpe
  }
  const sub = forzar ? (AV.lista.length ? `${AV.lista.length} vigente${AV.lista.length === 1 ? "" : "s"}` : "") : (lista.length === 1 ? "1 aviso nuevo" : `${lista.length} avisos nuevos`);
  abrirModal(cabezaModal("📣 Avisos", sub) + `<div class="modal-cuerpo avisos">
    ${lista.length ? lista.map(htmlUnAviso).join("") : `<p class="av-vacio">No hay avisos por ahora.</p>`}
    <div class="nv-botones">${AV.puede ? `<button type="button" class="btn" data-av-admin>⚙️ Crear y ver lecturas</button>` : ""}<button type="button" class="btn primario" data-nov-ok>Entendido</button></div>
  </div>`);
  marcarAvisosVistos(lista);
}
// ---- Panel de quien publica ----
async function abrirPanelAvisos() {
  if (!AV.puede) return;
  abrirModal(cabezaModal("📣 Administrar avisos", "Cargando…") + `<div class="modal-cuerpo"><p class="av-vacio">Cargando…</p></div>`);
  const { data, error } = await sb.rpc("avisos_panel");
  if (error) return aviso(errorTexto(error), true);
  AV.panel = data; pintarPanelAvisos();
}
function pintarPanelAvisos() {
  const d = AV.panel || { equipos: [], avisos: [] };
  const total = d.equipos.reduce((n, e) => n + Number(e.personas || 0), 0);
  const nombreEq = (ids) => !ids?.length ? "Todos los equipos" : ids.map((i) => d.equipos.find((e) => e.id === i)?.nombre || "Equipo").join(", ");
  const conDrive = !!E.drive?.drive;
  abrirModal(cabezaModal("📣 Administrar avisos", `Llegan a ${total} personas de ${d.equipos.length} equipos`) + `<div class="modal-cuerpo av-panel">
    <details class="av-nuevo" ${d.avisos.length ? "" : "open"}><summary>➕ Nuevo aviso</summary>
      <form id="form-aviso" class="av-form">
        <label>Título<input name="titulo" maxlength="120" required placeholder="Ej.: Conecten su Google Drive"></label>
        <label>Instrucciones<textarea name="texto" rows="5" maxlength="4000" placeholder="Escribe aquí lo que todos deben saber o hacer"></textarea></label>
        <fieldset class="av-eq"><legend>¿A quién?</legend>
          <label class="av-chk"><input type="checkbox" name="todos" checked> <b>Todos los equipos</b> (${total})</label>
          ${d.equipos.map((e) => `<label class="av-chk"><input type="checkbox" name="eq" value="${e.id}" disabled> ${esc(e.nombre)} (${e.personas})</label>`).join("")}
        </fieldset>
        <div class="av-dos">
          <label>Enlace (opcional)<input name="enlace" type="url" inputmode="url" placeholder="https://…"></label>
          <label>Texto del botón<input name="enlace_texto" maxlength="80" placeholder="Abrir enlace"></label>
        </div>
        <div class="av-dos">
          <label>Imagen (opcional)<input name="imagen" type="file" accept="image/*" ${conDrive ? "" : "disabled"}>
            <small>${conDrive ? "Se guarda en tu Google Drive, no en la app." : "Conecta tu Google Drive para poder agregar imagen."}</small></label>
          <label>Vigente hasta (opcional)<input name="vence" type="date" min="${new Date().toLocaleDateString("en-CA")}"><small>Después de ese día deja de mostrarse.</small></label>
        </div>
        <div class="nv-botones"><button type="submit" class="btn primario">📣 Publicar aviso</button></div>
      </form>
    </details>
    <h4 class="av-sub">Avisos publicados</h4>
    ${d.avisos.length ? d.avisos.map((a) => {
      const vistos = a.vistos || [], faltan = a.faltan || [], dest = vistos.length + faltan.length;
      const estado = !a.activo ? `<span class="av-estado quitado">Quitado</span>` : a.vigente ? `<span class="av-estado vigente">Vigente</span>` : `<span class="av-estado vencido">Vencido</span>`;
      const pct = dest ? Math.round(vistos.length / dest * 100) : 0;
      return `<article class="av-adm">
        <div class="av-adm-cab"><b>${esc(a.titulo)}</b>${estado}</div>
        <small>${fechaHora(a.creado)} · ${esc(nombreEq(a.equipos))}${a.vence ? ` · hasta ${fechaHora(a.vence)}` : ""}</small>
        <div class="av-barra" title="${pct}%"><span style="width:${pct}%"></span></div>
        <details><summary>Visto por <b>${vistos.length} de ${dest}</b>${faltan.length ? ` · faltan ${faltan.length}` : " · ✓ todos"}</summary>
          ${vistos.length ? `<p class="av-nombres"><b>Lo vieron:</b> ${vistos.map((v) => `${esc(v.nombre)} <small>(${fechaHora(v.visto)})</small>`).join(", ")}</p>` : ""}
          ${faltan.length ? `<p class="av-nombres"><b>Faltan:</b> ${faltan.map(esc).join(", ")}</p>` : ""}
          <div class="av-adm-ver">${htmlUnAviso({ ...a, visto: true })}</div>
        </details>
        ${a.vigente ? `<button type="button" class="btn texto av-quitar" data-av-quitar="${a.id}">Quitar aviso</button>` : ""}
      </article>`; }).join("") : `<p class="av-vacio">Todavía no has publicado avisos.</p>`}
  </div>`);
}
async function publicarAviso(f) {
  const btn = f.querySelector('[type="submit"]'); btn.disabled = true; const txt = btn.textContent;
  try {
    const todos = f.todos.checked, equipos = todos ? null : [...f.querySelectorAll('[name="eq"]:checked')].map((x) => x.value);
    if (!todos && !equipos.length) throw new Error("Elige al menos un equipo");
    const enlace = f.enlace.value.trim();
    if (enlace && !/^https?:\/\//i.test(enlace)) throw new Error("El enlace debe empezar con https://");
    const vence = f.vence.value ? new Date(`${f.vence.value}T23:59:59`).toISOString() : null;
    let imagen = null;
    const arch = f.imagen.files?.[0];
    if (arch) {
      if (!/^image\//.test(arch.type)) throw new Error("La imagen debe ser una foto o captura");
      btn.textContent = "Subiendo imagen a tu Drive…";
      const pase = await paseDrive(undefined);
      const j = await subirADrive({ ...pase, carpeta: null }, arch);
      // Pública por enlace (solo ver), para que todos la vean sin compartirla una por una
      const r = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(j.id)}/permissions`, { method: "POST",
        headers: { Authorization: `Bearer ${pase.token}`, "Content-Type": "application/json" }, body: JSON.stringify({ type: "anyone", role: "reader" }) });
      if (!r.ok) throw new Error("Google Drive no dejó compartir la imagen");
      imagen = j.id;
    }
    btn.textContent = "Publicando…";
    const { error } = await sb.rpc("publicar_aviso", { titulo_: f.titulo.value.trim(), texto_: f.texto.value.trim(), enlace_: enlace || null,
      enlace_texto_: f.enlace_texto.value.trim() || null, imagen_id_: imagen, equipos_: equipos, vence_: vence });
    if (error) throw error;
    aviso("📣 Aviso publicado: les saldrá al abrir la app");
    await cargarAvisos(); await abrirPanelAvisos();
  } catch (e) { reportarError("aviso_publicar", e); aviso(errorTexto(e), true); btn.disabled = false; btn.textContent = txt; }
}
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-ver-avisos]")) { e.preventDefault(); $("#lateral")?.classList.remove("abierto"); $("#velo")?.classList.remove("visible");
    if (Date.now() - AV.cargado > 60000) await cargarAvisos().catch(() => {}); mostrarAvisos(true); }
  else if (e.target.closest("[data-av-admin]")) abrirPanelAvisos();
  else if (e.target.closest("[data-av-quitar]")) {
    const id = e.target.closest("[data-av-quitar]").dataset.avQuitar;
    if (!confirm("¿Quitar este aviso? Ya no le saldrá a nadie.")) return;
    const { error } = await sb.rpc("quitar_aviso", { aviso_: id });
    if (error) return aviso(errorTexto(error), true);
    aviso("Aviso quitado"); await cargarAvisos(); abrirPanelAvisos();
  }
});
document.addEventListener("change", (e) => {
  if (e.target.matches('#form-aviso [name="todos"]')) document.querySelectorAll('#form-aviso [name="eq"]').forEach((x) => { x.disabled = e.target.checked; if (e.target.checked) x.checked = false; });
});
document.addEventListener("submit", (e) => { if (e.target.id === "form-aviso") { e.preventDefault(); publicarAviso(e.target); } });
document.addEventListener("visibilitychange", () => { if (!document.hidden && V4 && E.yo && Date.now() - AV.cargado > 10 * 60000) cargarAvisos().then(() => mostrarAvisos()).catch(() => {}); });
if (V4) $("#btn-actualizar")?.insertAdjacentHTML("beforebegin", `<button type="button" class="btn texto" data-ver-avisos>📣 Avisos <span class="av-n" hidden></span></button>`);

// =====================================================================
//  v4 · ACTIVIDAD DEL EQUIPO (solo administradores; por ahora en la copia de prueba)
//  · Panel compacto en Equipo: totales siempre a la vista; gráficas y detalle en un desplegable.
//  · Tarjeta delgada en Inicio: reparto de la interacción; las barras por persona, al desplegar.
//  · Interacción = mensajes + acciones (sin contar el mensaje dos veces) + tareas abiertas.
// =====================================================================
const COLORES_ACT = ["#2563eb", "#0f766e", "#b45309", "#7c3aed", "#be185d", "#4d7c0f", "#475569", "#0e7490", "#a16207", "#9333ea"];
const ACT = { vista: localStorage.getItem("act-vista") || "equipo", periodo: localStorage.getItem("act-periodo") || "hoy",
  abierto: localStorage.getItem("act-abierto") === "1", iniAbierto: localStorage.getItem("act-ini-abierto") === "1",
  iniDia: localStorage.getItem("act-ini-dia") || "hoy", datos: {}, cargando: {} };
const PERIODOS_ACT = { hoy: "Hoy", ayer: "Ayer", "7": "7 días", "30": "30 días" };
// Botón llamativo para abrir/cerrar las gráficas: ícono de barras + texto + flecha
const ICO_BARRAS = `<svg class="pd-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>`;
const ICO_FLECHA = (abierto) => `<svg class="pd-flecha ${abierto ? "arriba" : ""}" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
const botonGraficas = (attr, abierto, txtAbrir, txtCerrar) => `<button type="button" class="pa-desplegar ${abierto ? "abierto" : ""}" ${attr} aria-expanded="${abierto}">${ICO_BARRAS}<span>${abierto ? txtCerrar : txtAbrir}</span>${ICO_FLECHA(abierto)}</button>`;
function rangoAct(p) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const dia = 864e5;
  if (p === "ayer") return [new Date(+d0 - dia), d0];
  if (p === "7") return [new Date(+d0 - 6 * dia), new Date(+d0 + dia)];
  if (p === "30") return [new Date(+d0 - 29 * dia), new Date(+d0 + dia)];
  return [d0, new Date(+d0 + dia)];
}
async function cargarActividad(p) {
  const c = ACT.datos[p]; if (c && Date.now() - c.cuando < 60000) return c.d;
  if (ACT.cargando[p]) return ACT.cargando[p];
  ACT.cargando[p] = (async () => {
    const [desde, hasta] = rangoAct(p);
    const { data, error } = await sb.rpc("actividad_equipo", { desde: desde.toISOString(), hasta: hasta.toISOString() });
    if (error) throw error;
    ACT.datos[p] = { d: data, cuando: Date.now() }; return data;
  })().finally(() => { delete ACT.cargando[p]; });
  return ACT.cargando[p];
}
// Personas con color fijo, su % de interacción y orden de mayor a menor
function personasAct(d) {
  const ps = (d?.personas || []).map((x, i) => ({ ...x, color: COLORES_ACT[i % COLORES_ACT.length], corto: String(perfil(x.id)?.nombre || x.nombre || "").split(" ")[0] }));
  const total = ps.reduce((a, x) => a + (x.movimiento || 0), 0);
  ps.forEach((x) => (x.pct = total ? Math.round((x.movimiento || 0) / total * 100) : 0));
  return ps.sort((a, b) => b.movimiento - a.movimiento || a.nombre.localeCompare(b.nombre));
}
function pintarActividad(p, idCaja, fn) {
  const c = ACT.datos[p];
  if (c && Date.now() - c.cuando < 60000) return fn(c.d);
  cargarActividad(p).then(() => { const caja = document.getElementById(idCaja); if (caja) caja.innerHTML = idCaja === "panel-actividad" ? htmlPanelActividad() : htmlTarjetaInteraccion(); })
    .catch((e) => { const caja = document.getElementById(idCaja); if (caja) caja.innerHTML = `<p class="ayuda">No se pudo leer la actividad: ${esc(errorTexto(e))}</p>`; });
  return c ? fn(c.d) : `<p class="ayuda act-cargando">Cargando actividad…</p>`;
}
const cuandoAct = (iso) => { if (!iso) return "—"; const d = new Date(iso), h = horaMsg(iso);
  return isoLocal(d) === hoy() ? `Hoy ${h}` : isoLocal(d) === sumarDias(hoy(), -1) ? `Ayer ${h}` : `${fechaCorta(isoLocal(d))} ${h}`; };
function htmlPanelActividad() {
  return pintarActividad(ACT.periodo, "panel-actividad", (d) => {
    const ps = personasAct(d), yo = ACT.vista === "yo", mio = ps.find((x) => x.id === E.yo.id);
    const base = yo ? (mio ? [mio] : []) : ps, suma = (k) => base.reduce((a, x) => a + (x[k] || 0), 0), sumaT = (k) => ps.reduce((a, x) => a + (x[k] || 0), 0);
    const pctDe = (k) => { const t = sumaT(k); return t ? Math.round(suma(k) / t * 100) : 0; };
    const activos = ps.filter((x) => x.ingresos || x.movimiento).length;
    const horas = Array.from({ length: 18 }, (_, i) => i + 6).map((h) => ({ h, n: (d?.horas || []).filter((x) => x.h === h && (!yo || x.u === E.yo.id)).reduce((a, x) => a + x.n, 0) }));
    const max = Math.max(1, ...horas.map((x) => x.n)), pico = horas.find((x) => x.n === max && x.n > 0);
    const kpis = [["Ingresos", suma("ingresos"), yo ? `${pctDe("ingresos")}% del equipo` : `${activos} de ${ps.length} activos`, "#2563eb"],
      ["Mensajes", suma("mensajes"), yo ? `${pctDe("mensajes")}% del equipo` : "en chats", "#1d7a43"],
      ["Acciones", suma("acciones"), `${suma("completadas")} completadas`, "#d97706"],
      ["Tareas abiertas", suma("abiertas"), yo ? `${pctDe("abiertas")}% del equipo` : "veces", "#7c3aed"]];
    const disp = d?.dispositivos || {}, tel = disp.telefono || 0, pc = disp.computadora || 0, td = tel + pc;
    // Media luna: la parte azul es teléfono
    const ang = td ? Math.PI * (tel / td) : Math.PI / 2, x = 75 - 63 * Math.cos(ang), y = 72 - 63 * Math.sin(ang);
    const media = td ? `<svg width="150" height="80" viewBox="0 0 150 80" role="img" aria-label="${tel} ingresos desde teléfono y ${pc} desde computadora">
        <path d="M 12 72 A 63 63 0 0 1 138 72" fill="none" stroke="#f59e0b" stroke-width="12" stroke-linecap="round"/>
        ${tel ? `<path d="M 12 72 A 63 63 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" fill="none" stroke="#2563eb" stroke-width="12" stroke-linecap="round"/>` : ""}
        <text x="75" y="60" text-anchor="middle" font-size="20" font-weight="800" fill="currentColor">${td}</text><text x="75" y="74" text-anchor="middle" font-size="9" fill="currentColor" opacity=".6">ingresos</text></svg>
      <div class="pa-leyenda"><span><i style="background:#2563eb"></i><b>${tel}</b> teléfono</span><span><i style="background:#f59e0b"></i><b>${pc}</b> computadora</span></div>`
      : `<p class="ayuda" style="text-align:center">Se empieza a medir desde hoy: cada ingreso queda anotado con su dispositivo.</p>`;
    const vMax = Math.max(0, ...ps.map((x) => parseFloat(x.version) || 0));   // la versión más nueva que usa el equipo
    const alerta = (x) => !x.avisos ? "Sin avisos" : x.version && parseFloat(x.version) < vMax - 0.02 ? "Versión vieja" : "";
    return `<div class="pa-cab">
        <svg class="pa-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18M7 15l4-4 3 3 5-6"/></svg>
        <h3>Actividad</h3><span class="pa-sub">${PERIODOS_ACT[ACT.periodo]} · ${activos} de ${ps.length} activos${pico ? ` · pico ${pico.h}:00–${pico.h + 1}:00` : ""}</span>
        <div class="pa-controles">
          <div class="pa-seg"><button type="button" data-act-vista="equipo" class="${yo ? "" : "on oscuro"}">Equipo</button><button type="button" data-act-vista="yo" class="${yo ? "on oscuro" : ""}">Yo</button></div>
          <div class="pa-seg">${[["hoy", "Hoy"], ["ayer", "Ayer"], ["7", "7 días"], ["30", "30 días"]].map(([k, t]) => `<button type="button" data-act-periodo="${k}" class="${ACT.periodo === k ? "on" : ""}">${t}</button>`).join("")}</div>
          ${botonGraficas("data-act-abrir", ACT.abierto, "Ver gráficas", "Ocultar gráficas")}
        </div></div>
      <div class="pa-kpis">${kpis.map(([t, v, n, c]) => `<div class="pa-kpi"><span class="pa-linea" style="background:${c}"></span><div><small>${t}</small><b>${v}</b> <em>${esc(n)}</em></div></div>`).join("")}</div>
      ${ACT.abierto ? `<div class="pa-graficas">
        <div class="pa-horas"><small>Movimiento por hora</small>
          <div class="pa-barras">${horas.map((x) => `<div><span>${x.n || ""}</span><i style="height:${Math.max(x.n ? 2 : 0, Math.round(x.n / max * 46))}px;${pico && x.h === pico.h ? "background:#2563eb" : ""}"></i></div>`).join("")}</div>
          <div class="pa-ejes">${horas.map((x) => `<span>${x.h}</span>`).join("")}</div></div>
        <div class="pa-disp"><small>Ingresos por dispositivo</small>${media}</div>
      </div>
      <div class="pa-tabla-caja"><table class="pa-tabla"><thead><tr><th>Persona</th><th>Interacción</th><th class="num">Ingresos</th><th class="num">Mensajes</th><th class="num">Acciones</th><th class="num">Tareas</th><th>Último</th><th>Alerta</th></tr></thead>
        <tbody>${ps.map((x) => `<tr class="${yo && x.id !== E.yo.id ? "tenue" : ""}"><th scope="row">${esc(perfil(x.id)?.nombre || x.nombre)}</th>
          <td><div class="pa-bar"><span><i style="width:${ps[0]?.pct ? Math.round(x.pct / ps[0].pct * 100) : 0}%;background:${x.color}"></i></span><b>${x.pct}%</b></div></td>
          <td class="num">${x.ingresos}</td><td class="num">${x.mensajes}</td><td class="num">${x.acciones}</td><td class="num">${x.abiertas}</td>
          <td>${cuandoAct(x.ultimo)}</td><td class="pa-alerta">${alerta(x)}</td></tr>`).join("")}</tbody></table></div>
      ${d?.fuente_ingresos === "sesiones" ? `<p class="ayuda">«Ingresos» de este periodo se calculó con las sesiones; desde hoy se anota cada ingreso exacto.</p>` : ""}` : ""}`;
  });
}
function htmlTarjetaInteraccion() {
  return pintarActividad(ACT.iniDia, "tarjeta-interaccion", (d) => {
    const ps = personasAct(d), activos = ps.filter((x) => x.ingresos || x.movimiento).length, hay = ps.some((x) => x.movimiento);
    return `<div class="ti-fila">
        <b class="ti-tit">Interacción del equipo</b><span class="ti-sub">${activos} de ${ps.length} activos</span>
        <div class="ti-barra" role="img" aria-label="Reparto de la interacción por persona">${hay ? ps.filter((x) => x.pct).map((x) => `<i style="flex:${x.pct};background:${x.color}" title="${esc(x.corto)} ${x.pct}%"></i>`).join("") : `<i style="flex:1;background:var(--borde)"></i>`}</div>
        <div class="pa-seg chico"><button type="button" data-ini-dia="hoy" class="${ACT.iniDia === "hoy" ? "on" : ""}">Hoy</button><button type="button" data-ini-dia="ayer" class="${ACT.iniDia === "ayer" ? "on" : ""}">Ayer</button></div>
        ${botonGraficas("data-ini-abrir", ACT.iniAbierto, "Ver barras", "Ocultar")}
      </div>
      ${ACT.iniAbierto ? `<div class="ti-lista">${ps.map((x) => `<div class="ti-p"><span class="ti-n">${esc(x.corto)}</span><span class="pa-bar"><span><i style="width:${ps[0]?.pct ? Math.round(x.pct / ps[0].pct * 100) : 0}%;background:${x.color}"></i></span><b>${x.pct}%</b></span></div>`).join("")}</div>
        <a class="ti-ir" href="#equipo">Ver detalle en Equipo ›</a>` : ""}`;
  });
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-act-vista],[data-act-periodo],[data-act-abrir],[data-ini-dia],[data-ini-abrir]"); if (!b) return;
  const g = (k, v) => { ACT[k] = v; try { localStorage.setItem({ vista: "act-vista", periodo: "act-periodo", abierto: "act-abierto", iniAbierto: "act-ini-abierto", iniDia: "act-ini-dia" }[k], v === true ? "1" : v === false ? "0" : v); } catch {} };
  if (b.dataset.actVista) g("vista", b.dataset.actVista);
  else if (b.dataset.actPeriodo) g("periodo", b.dataset.actPeriodo);
  else if (b.hasAttribute("data-act-abrir")) g("abierto", !ACT.abierto);
  else if (b.dataset.iniDia) g("iniDia", b.dataset.iniDia);
  else if (b.hasAttribute("data-ini-abrir")) g("iniAbierto", !ACT.iniAbierto);
  const pa = $("#panel-actividad"); if (pa) pa.innerHTML = htmlPanelActividad();
  const ti = $("#tarjeta-interaccion"); if (ti) ti.innerHTML = htmlTarjetaInteraccion();
});
async function cargarGcal() {
  try {
    const [l, e] = await Promise.all([
      fetch(`${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=gcal_listo`).then((r) => r.json()).catch(() => ({ listo: false })),
      sb.rpc("gcal_estado"),
    ]);
    const x = (e.data || [])[0] || {};
    E.gcal = { listo: !!l.listo, conectado: !!x.conectado, email: x.email || "", error: x.error || "" };
  } catch { E.gcal = { listo: false, conectado: false }; }
  const c = $("#gcal-caja"); if (c) c.innerHTML = htmlGcal();
  if (E.vista === "inicio" && $("#gcal-invita") === null && invitarGcal()) render();
}
function htmlGcal() {
  const g = E.gcal;
  if (!g) return `<p class="ayuda">Revisando…</p>`;
  if (!g.listo) return `<p class="ayuda">La conexión con Google Calendar aún no está activada. ${esAdmin() ? "Falta terminar la configuración en Google Cloud." : "El administrador la está preparando."}</p>`;
  if (g.conectado) return `<div class="gcal-ok"><span class="gcal-ico">✓</span><div><b>Conectado</b>${g.email ? `<small>${esc(g.email)}</small>` : ""}</div></div>
    <p class="ayuda">Tus tareas con fecha están en el calendario <b>«Tareas»</b> de tu Google. Si mueves o cambias el nombre de una allá, cambia aquí en 1–2 minutos; si la borras allá, se marca como hecha.</p>
    <button type="button" class="btn texto" data-gcal="desconectar">Desconectar</button>`;
  return `${g.error ? `<p class="aviso-linea">⚠️ ${esc(g.error)}</p>` : ""}
    <p class="ayuda">Tus tareas aparecen en un calendario <b>«Tareas»</b> de tu Google y los cambios van y vienen solos. Se hace una sola vez.</p>
    <button type="button" class="btn primario btn-gcal" data-gcal="conectar"><svg class="ico-gcal" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="3" fill="#fff" stroke="#1a73e8" stroke-width="1.6"/><path d="M3 9h18" stroke="#1a73e8" stroke-width="1.6"/><rect x="3" y="4.5" width="18" height="4.5" rx="2" fill="#1a73e8"/><text x="12" y="18.2" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1a73e8" font-family="system-ui,sans-serif">31</text></svg> Conectar Google Calendar</button>
    <small class="ayuda">Si Google muestra «Google no verificó esta app», toca <b>Configuración avanzada</b> → <b>Ir a Tareas</b>. Es la app de tu empresa.</small>`;
}
async function conectarGcal() {
  const { data, error } = await sb.rpc("gcal_iniciar");
  if (error || !data) return aviso(errorTexto(error || { message: "No se pudo iniciar" }), true);
  location.href = `${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=gcal_inicio&s=${encodeURIComponent(data)}`;
}
async function accionGcal(e) {
  const b = e.target.closest("[data-gcal]"); if (!b) return;
  if (b.dataset.gcal === "conectar") return conectarGcal();
  if (b.dataset.gcal === "desconectar") {
    if (!confirm("¿Desconectar Google Calendar? El calendario «Tareas» se queda en tu Google pero ya no se actualiza.")) return;
    const { error } = await sb.rpc("gcal_desconectar"); if (error) return aviso(errorTexto(error), true);
    aviso("Google Calendar desconectado"); cargarGcal();
  }
}
// Invitación (una sola vez) en el inicio para quien aún no conecta
const invitarGcal = () => E.gcal?.listo && !E.gcal.conectado && !esInvitado() && localStorage.getItem("gcal-invita") !== "no";
function tarjetaGcal() {
  if (!invitarGcal()) return "";
  return `<section class="grupo gcal-invita" id="gcal-invita"><div class="gi-fila"><svg class="ico-gcal" viewBox="0 0 24 24" width="36" height="36" aria-hidden="true"><rect x="3" y="4.5" width="18" height="16" rx="3" fill="#fff" stroke="#1a73e8" stroke-width="1.6"/><path d="M3 9h18" stroke="#1a73e8" stroke-width="1.6"/><rect x="3" y="4.5" width="18" height="4.5" rx="2" fill="#1a73e8"/><text x="12" y="18.2" text-anchor="middle" font-size="8.5" font-weight="700" fill="#1a73e8" font-family="system-ui,sans-serif">31</text></svg>
    <div><b>Ve tus tareas en Google Calendar</b><small>Se sincroniza sola en ambos sentidos. Un toque y listo.</small></div></div>
    <div class="gi-botones"><button type="button" class="btn texto" data-gcal-no>Ahora no</button><button type="button" class="btn primario chico" data-gcal-si>Conectar</button></div></section>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-gcal-si]")) conectarGcal();
  else if (e.target.closest("[data-gcal-no]")) { try { localStorage.setItem("gcal-invita", "no"); } catch {} $("#gcal-invita")?.remove(); aviso("Puedes conectarlo cuando quieras en Mi perfil → Google Calendar"); }
});

// ---------- Mi perfil: datos, apariencia, meta y calendario ----------
function modalMiPerfil() {
  const a = apariencia();
  const muestra = { sol: "linear-gradient(135deg,#ffe600,#ffb300)", oceano: "linear-gradient(135deg,#38bdf8,#6366f1)", coral: "linear-gradient(135deg,#ff8a5b,#ff3d77)" };
  const resAp = () => { const x = apariencia(); return `${TEMAS[x.tema] || ""} · ${MODOS[x.modo] || ""} · Fondo ${(FONDOS[x.fondo] || "").toLowerCase()} · Chat ${ESTILOS_CHAT[x.chat]}`; };
  abrirModal(cabezaModal("Mi perfil", `${E.yo.nombre} · ${E.yo.email}`) + `
    <div class="modal-cuerpo"><div class="submenus">
      ${seccionD("datos", "📝 Mis datos", `<form id="form-perfil" class="form-col">
        ${bloqueFoto(E.yo)}
        <label>Nombre<input name="nombre" required value="${esc(E.yo.nombre)}" /></label>
        <label>Meta diaria de tareas<div class="contador"><button type="button" data-meta="-1" aria-label="Menos">−</button><input name="meta" type="number" min="1" max="50" value="${E.yo.meta_diaria || 5}" /><button type="button" data-meta="1" aria-label="Más">＋</button></div></label>
        <label>Correo<input value="${esc(E.yo.email)}" disabled /></label>
        <label>Nueva contraseña (opcional)<input name="clave" type="password" minlength="6" autocomplete="new-password" placeholder="Dejar vacío para no cambiar" /></label>
        <div class="modal-pie"><div class="der"><button type="button" class="btn" data-cerrar>Cancelar</button><button class="btn primario">Guardar</button></div></div>
      </form>`, { abierta: !E.yo.foto_url, resumen: E.yo.foto_url ? `Foto, nombre, meta (${E.yo.meta_diaria || 5}/día)` : `<span class="falta-foto">📷 Falta tu foto</span>` })}
      ${seccionD("apariencia", "🎨 Apariencia", `<div class="seccion-modal"><h4>Tema</h4><div class="temas">${Object.entries(TEMAS).map(([k, v]) => `<button type="button" class="tema-op ${a.tema === k ? "activo" : ""}" data-tema="${k}"><i style="background:${muestra[k]}"></i>${v}</button>`).join("")}</div></div>
      <div class="fila apilar">
        <div><label style="margin-bottom:.35rem">Modo: claro, intermedio u oscuro</label><div class="segmentado" style="margin:0">${Object.entries(MODOS).map(([k, v]) => `<button type="button" data-modo="${k}" class="${a.modo === k ? "activo" : ""}">${v}</button>`).join("")}</div></div>
        <div><label style="margin-bottom:.35rem">Fondo de pantalla</label><div class="segmentado" style="margin:0">${Object.entries(FONDOS).map(([k, v]) => `<button type="button" data-fondo="${k}" class="${a.fondo === k ? "activo" : ""}">${v}</button>`).join("")}</div></div>
      </div>
      <div style="margin-top:.8rem"><label style="margin-bottom:.35rem">💬 Estilo del chat</label><div class="segmentado" style="margin:0">${Object.entries(ESTILOS_CHAT).map(([k, v]) => `<button type="button" data-chat-estilo="${k}" class="${a.chat === k ? "activo" : ""}">${v}</button>`).join("")}</div></div>
      <div style="margin-top:.8rem"><label style="margin-bottom:.35rem">🔠 Letra de los títulos de las tareas</label><label class="tam-letra"><span class="tl-a chica">A</span><input type="range" id="tam-titulo-2" min="0.7" max="1" step="0.05" value="${a.titulo || 1}" aria-label="Tamaño de la letra de las tareas" /><span class="tl-a">A</span></label></div>
      <p class="ayuda">Los cambios de apariencia se aplican al instante en este dispositivo.</p>`, { resumen: resAp() })}
      ${DRIVE_ON ? seccionD("drive", "📁 Google Drive", `<div id="drive-caja">${htmlDrive()}</div>`, { resumen: E.drive?.drive ? "Conectado" : "Sin conectar" }) : ""}
      ${seccionD("calendario", "📆 Google Calendar", `<div id="gcal-caja">${htmlGcal()}</div>
        <details class="gcal-otra"><summary>Otra opción: solo ver (Outlook o Google sin conectar)</summary>
          <p class="ayuda">Un enlace que Google u Outlook leen cada varias horas. Solo muestra; los cambios no regresan a la app.</p>
          <div id="cal-feed"><button type="button" class="btn" id="cal-generar">Generar mi enlace privado</button></div></details>`, { resumen: E.gcal?.conectado ? "Conectado" : "Sin conectar" })}
    </div></div>`);
  const c = $("#modal-cuerpo");
  activarBloqueFoto($("#form-perfil"));
  $("#form-perfil").addEventListener("click", (e) => { const b = e.target.closest("[data-meta]"); if (!b) return; const i = $("#form-perfil").meta; i.value = Math.min(50, Math.max(1, (+i.value || 5) + +b.dataset.meta)); });
  c.addEventListener("click", (e) => {
    const t = e.target.closest("button[data-tema]"), m = e.target.closest("button[data-modo]"), fo = e.target.closest("button[data-fondo]"), ce = e.target.closest("button[data-chat-estilo]");
    if (t) { aplicarApariencia({ tema: t.dataset.tema }); $$(".tema-op", c).forEach((x) => x.classList.toggle("activo", x === t)); }
    if (m) { aplicarApariencia({ modo: m.dataset.modo }); $$("button[data-modo]", c).forEach((x) => x.classList.toggle("activo", x === m)); }
    if (fo) { aplicarApariencia({ fondo: fo.dataset.fondo }); $$("button[data-fondo]", c).forEach((x) => x.classList.toggle("activo", x === fo)); }
    if (ce) { aplicarApariencia({ chat: ce.dataset.chatEstilo }); $$("button[data-chat-estilo]", c).forEach((x) => x.classList.toggle("activo", x === ce)); }
    if (t || m || fo || ce) resumenSec("apariencia", resAp());
  });
  $("#form-perfil").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const { error } = await sb.from("perfiles").update({ nombre: f.nombre.value.trim(), meta_diaria: Math.max(1, +f.meta.value || 5) }).eq("id", E.yo.id);
    if (error) return aviso(errorTexto(error), true);
    if (f.clave.value) { const r = await sb.auth.updateUser({ password: f.clave.value }); if (r.error) return aviso(errorTexto(r.error), true); }
    aviso("Perfil actualizado"); cerrarModal(); recargar();
  });
  const mostrarFeed = async (renovar = false) => {
    if (renovar) await sb.from("calendario_tokens").delete().eq("usuario_id", E.yo.id);
    let { data } = await sb.from("calendario_tokens").select("token").eq("usuario_id", E.yo.id).maybeSingle();
    if (!data) { const r = await sb.from("calendario_tokens").insert({ usuario_id: E.yo.id }).select("token").single(); if (r.error) return aviso(errorTexto(r.error), true); data = r.data; }
    const url = `${CONFIG.SUPABASE_URL}/functions/v1/${CONFIG.FUNCION_SERVIDOR}?accion=ics&t=${data.token}`;
    $("#cal-feed").innerHTML = `<div class="copiar"><input readonly value="${esc(url)}" id="cal-url" /><button type="button" class="btn chico" id="cal-copiar">Copiar</button></div>
      <p class="ayuda" style="margin-top:.5rem"><strong>Google Calendar (en computadora):</strong> Otros calendarios → ＋ → «Desde URL» → pega el enlace. Se actualiza solo (Google tarda unas horas).<br>
      <strong>Outlook:</strong> Agregar calendario → Suscribirse desde la web. Es un enlace privado: no lo compartas.</p>
      <button type="button" class="btn texto" id="cal-renovar">↻ Cambiar enlace (el anterior deja de funcionar)</button>`;
    $("#cal-copiar").onclick = async () => { try { await navigator.clipboard.writeText(url); aviso("Enlace copiado"); } catch { $("#cal-url").select(); } };
    $("#cal-renovar").onclick = () => confirm("¿Cambiar el enlace? Tendrás que volver a suscribirte.") && mostrarFeed(true);
  };
  $("#cal-generar").onclick = () => mostrarFeed();
  $("#gcal-caja").addEventListener("click", accionGcal);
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
const VERSION_APP = "4.2.7";
// Versión nueva instalada: se borran los datos guardados de la anterior.
// La sesión, el tema y los cambios sin enviar se conservan (nadie tiene que volver a entrar).
try {
  if (localStorage.getItem("version-app") !== VERSION_APP) { localStorage.removeItem("cache-datos"); localStorage.setItem("version-app", VERSION_APP); }
} catch { /* sin almacenamiento */ }
// Actualizar la app: borra archivos y datos guardados en el teléfono (no la sesión, los avisos
// ni los cambios sin enviar) y abre la última versión desde internet.
let actualizando = false;
async function actualizarApp(version) {
  if (!navigator.onLine) return aviso("Necesitas internet para actualizar la app.", true);
  actualizando = true;
  aviso("🔄 Actualizando la app…");
  try { await enviarBorradosPend(); await vaciarCola(); } catch { /* se reintenta al abrir */ }
  try { localStorage.removeItem("cache-datos"); localStorage.removeItem("version-app"); } catch {}
  try { if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k); } catch {}
  try { const reg = await navigator.serviceWorker?.getRegistration(); await reg?.update(); } catch {}
  location.replace(location.pathname + "?v=" + encodeURIComponent(version || Date.now()) + location.hash);
}
$("#btn-actualizar").onclick = () => actualizarApp();
$("#version-app").textContent = "v" + VERSION_APP;
if ("serviceWorker" in navigator && !PRUEBA) {
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then((r) => r.update()).catch(() => {});
  // Busca versión nueva al abrir, al volver a la app y cada 10 min; si la hay, se actualiza sola
  const revisarVersion = async () => {
    if (actualizando) return;
    try {
      const html = await (await fetch("index.html?nc=" + Date.now(), { cache: "no-store" })).text();
      const v = html.match(/app\.js\?v=([\w.]+)/)?.[1];
      if (v && v.localeCompare(VERSION_APP, undefined, { numeric: true }) > 0) {
        if (modal.open || chatDlg.open) return aviso("Hay una versión nueva: se actualizará al cerrar esta ventana");
        actualizarApp(v);
      }
    } catch { /* sin conexión */ }
  };
  setTimeout(revisarVersion, 3000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) revisarVersion(); });
  setInterval(revisarVersion, 600000);
  modal.addEventListener("close", () => setTimeout(revisarVersion, 300));
  chatDlg.addEventListener("close", () => setTimeout(revisarVersion, 300));
  let recargado = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!recargado && !modal.open && !chatDlg.open && !actualizando) { recargado = true; location.reload(); } });
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => aplicarApariencia());
// v3.65 · La información rápida («N ⌄») se cierra sola al tocar en cualquier otro lugar
document.addEventListener("click", (e) => { if (e.target.closest?.("[data-mas], .tarea-extra")) return;
  $$(".tarea.info-abierta").forEach((x) => x.classList.remove("info-abierta")); }, true);
// ---------- v3.64: tamaño de los títulos, sin zoom y jalar para actualizar ----------
$("#tam-titulo").value = apariencia().titulo || 1;
document.addEventListener("input", (e) => {
  if (e.target.id !== "tam-titulo" && e.target.id !== "tam-titulo-2") return;
  aplicarApariencia({ titulo: +e.target.value });
  ["#tam-titulo", "#tam-titulo-2"].forEach((q) => { const x = $(q); if (x && x !== e.target) x.value = e.target.value; });
});
// Sin zoom de dos dedos ni doble toque (iPhone ignora user-scalable en algunos casos)
["gesturestart", "gesturechange"].forEach((t) => document.addEventListener(t, (e) => e.preventDefault()));
document.addEventListener("touchmove", (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
// El doble toque lo bloquea el CSS (touch-action), así no se pierden toques rápidos en botones
// Jalar hacia abajo (estando arriba del todo) para traer lo nuevo
const jalar = document.createElement("div");
jalar.id = "jalar"; jalar.setAttribute("aria-hidden", "true"); jalar.innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/></svg>`;
document.body.append(jalar);
const JALAR_UMBRAL = 70;
let jy = null, jx = 0, jd = 0, jalando = false, actualizandoJalar = false;
const puedeJalar = (e) => !actualizandoJalar && !document.body.classList.contains("modo-sel") && scrollY <= 0 && E.yo && !document.querySelector("dialog[open]") && !$("#lateral").classList.contains("abierto") && !e.target.closest(".notas-flotantes, input, textarea, [contenteditable]");
document.addEventListener("touchstart", (e) => { jy = e.touches.length === 1 && puedeJalar(e) ? e.touches[0].clientY : null; jx = e.touches[0]?.clientX || 0; jd = 0; jalando = false; }, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (jy === null) return;
  if (document.body.matches(".modo-orden, .modo-sel")) { jy = null; return; }   // v3.70: ordenando, no se actualiza
  const dy = e.touches[0].clientY - jy, dx = Math.abs(e.touches[0].clientX - jx);
  if (!jalando && (dy < 8 || dx > dy)) { if (dy < 0 || dx > 12) jy = null; return; }
  if (scrollY > 0) { jy = null; return; }
  jalando = true; e.preventDefault();
  jd = Math.min(120, dy * .5);
  jalar.style.transform = `translate(-50%, ${jd}px) rotate(${jd * 3}deg)`;
  jalar.style.opacity = Math.min(1, jd / JALAR_UMBRAL);
  jalar.classList.toggle("listo", jd >= JALAR_UMBRAL);
}, { passive: false });
document.addEventListener("touchend", async () => {
  if (!jalando) { jy = null; return; }
  jalando = false; jy = null;
  if (jd < JALAR_UMBRAL) { jalar.style.transform = ""; jalar.style.opacity = ""; jalar.classList.remove("listo"); return; }
  actualizandoJalar = true; jalar.classList.add("girando"); jalar.style.transform = `translate(-50%, ${JALAR_UMBRAL}px)`;
  try { await recargar(); refrescoRapido(); if (typeof pintarFranjaPendientes === "function") pintarFranjaPendientes(); }
  catch { aviso("No se pudo actualizar. Revisa tu conexión.", true); }
  finally { jalar.classList.remove("girando", "listo"); jalar.style.transform = ""; jalar.style.opacity = ""; actualizandoJalar = false; }
});
// =====================================================================
//  v3.69 · Sostener 1 segundo: seleccionar varias, moverlas de fecha y ordenarlas a tu gusto
// =====================================================================
const claveOrden = () => "orden-tareas:" + (E.yo?.id || "");
E.orden = new Map();
function aplicarOrden(lista, mapa = E.orden) {
  if (!mapa?.size || lista.length < 2 || (E.sinOrdenManual && mapa === E.orden)) return lista;
  const idx = []; lista.forEach((t, i) => { if (mapa.has(t.id)) idx.push(i); });
  if (idx.length < 2) return lista;
  const ord = idx.map((i) => lista[i]).sort((a, b) => mapa.get(a.id) - mapa.get(b.id));
  const out = [...lista]; idx.forEach((i, k) => (out[i] = ord[k])); return out;
}
async function cargarOrden() {
  try { const c = JSON.parse(localStorage.getItem(claveOrden()) || "null"); if (c && !E.orden.size) E.orden = new Map(c); } catch {}
  cargarOrdenProy();
  const { data, error } = await sb.from("orden_tareas").select("tarea_id,pos").limit(20000);
  if (error || !data) return;
  const antes = JSON.stringify([...E.orden]);
  E.orden = new Map(data.map((x) => [x.tarea_id, x.pos]));
  try { localStorage.setItem(claveOrden(), JSON.stringify([...E.orden])); } catch {}
  if (antes !== JSON.stringify([...E.orden]) && !document.body.classList.contains("modo-sel")) render();
}
async function guardarOrden(ids) {
  const filas = ids.map((id, i) => ({ tarea_id: id, pos: i * 10 }));
  filas.forEach((x) => E.orden.set(x.tarea_id, x.pos));
  try { localStorage.setItem(claveOrden(), JSON.stringify([...E.orden])); } catch {}
  const { error } = await sb.from("orden_tareas").upsert(filas, { onConflict: "usuario_id,tarea_id" });
  if (error) aviso(esErrorRed(error) ? "📴 Sin señal: el orden quedó solo en este teléfono por ahora" : "No se pudo guardar el orden: " + errorTexto(error), true);
}
// ---- Modo selección ----
const SEL = new Set();
document.body.insertAdjacentHTML("beforeend", `<div id="barra-sel" class="barra-sel" role="toolbar" aria-label="Tareas seleccionadas">
  <div class="bs-fila"><button type="button" class="bs-x" data-sel-salir aria-label="Salir">✕</button><span class="bs-n" id="bs-n">1 seleccionada</span><button type="button" class="bs-todas" data-sel-todas>Todas</button></div>
  <div class="bs-fila bs-acc"><button type="button" class="bs-btn" data-sel-mover="0">📅 Hoy</button><button type="button" class="bs-btn" data-sel-mover="1">➡️ Mañana</button><label class="bs-btn bs-fecha">🗓 Otra fecha<input type="date" id="bs-fecha" /></label></div>
  <small class="bs-ayuda">Toca para elegir más · arrastra <b>⋮⋮</b> para ordenarlas a tu gusto</small></div>`);
const filasVisibles = () => $$("#contenido .tarea.fila-std");
function pintarSel() {
  filasVisibles().forEach((f) => f.classList.toggle("sel", SEL.has(f.dataset.id)));
  const n = SEL.size; $("#bs-n").textContent = `${n} ${n === 1 ? "seleccionada" : "seleccionadas"}`;
  $("[data-sel-todas]").textContent = n && n === filasVisibles().length ? "Ninguna" : "Todas";
  $$("#barra-sel [data-sel-mover], #barra-sel .bs-fecha").forEach((b) => b.classList.toggle("apagado", !n));
}
function entrarSel(id) {
  if (esInvitado()) return;
  cerrarBandejas(); $$(".tarea.info-abierta").forEach((x) => x.classList.remove("info-abierta"));
  SEL.clear(); if (id) SEL.add(id);
  document.body.classList.add("modo-sel"); navigator.vibrate?.(25); pintarSel();
}
function salirSel() { SEL.clear(); document.body.classList.remove("modo-sel"); filasVisibles().forEach((f) => f.classList.remove("sel")); }
addEventListener("hashchange", () => { if (document.body.classList.contains("modo-sel")) salirSel(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("modo-sel") && !modal.open) salirSel(); });
// Después de cada repintado, se conservan las marcas
new MutationObserver(() => { if (document.body.classList.contains("modo-sel")) pintarSel(); }).observe($("#contenido"), { childList: true });
// Sostener 1 segundo sobre una tarea
(() => {
  let t = null, x0 = 0, y0 = 0, fila = null;
  const cancelar = () => { clearTimeout(t); t = null; fila?.classList.remove("sosteniendo"); fila = null; };
  $("#contenido").addEventListener("pointerdown", (e) => {
    if (document.body.classList.contains("modo-sel") || e.button > 0) return;
    const f = e.target.closest(".tarea.fila-std"); if (!f || e.target.closest("[data-asa], .acciones-desliza")) return;
    fila = f; x0 = e.clientX; y0 = e.clientY;
    setTimeout(() => fila === f && f.classList.add("sosteniendo"), 250);
    t = setTimeout(() => { const id = f.dataset.id; cancelar(); suprimirClic = true; setTimeout(() => (suprimirClic = false), 500); entrarSel(id); }, 1000);
  });
  $("#contenido").addEventListener("pointermove", (e) => { if (t && Math.hypot(e.clientX - x0, e.clientY - y0) > 8) cancelar(); });
  ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => $("#contenido").addEventListener(ev, () => t && cancelar()));
  addEventListener("scroll", () => t && cancelar(), { passive: true });
  $("#contenido").addEventListener("contextmenu", (e) => { if (e.target.closest(".tarea")) e.preventDefault(); });
})();
// En modo selección, tocar una tarea la marca o desmarca (no la abre)
$("#contenido").addEventListener("click", (e) => {
  if (!document.body.classList.contains("modo-sel")) return;
  const f = e.target.closest(".tarea.fila-std"); if (!f && !e.target.closest(".grupo")) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!f || e.target.closest("[data-asa]") || suprimirClic) return;   // el toque que suelta la pulsación larga no desmarca
  SEL.has(f.dataset.id) ? SEL.delete(f.dataset.id) : SEL.add(f.dataset.id); navigator.vibrate?.(8); pintarSel();
}, true);
$("#barra-sel").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.matches("[data-sel-salir]")) return salirSel();
  if (b.matches("[data-sel-todas]")) { const todas = filasVisibles().map((f) => f.dataset.id); if (SEL.size === todas.length) SEL.clear(); else todas.forEach((id) => SEL.add(id)); return pintarSel(); }
  if (b.matches("[data-sel-mover]") && SEL.size) { const ids = [...SEL], no = ids.filter((id) => !puedePosponer(tarea(id) || {})).length; salirSel(); posponer(ids, +b.dataset.selMover);
    if (no) setTimeout(() => aviso(`${no} no se ${no === 1 ? "movió" : "movieron"}: no tienes permiso para cambiar su fecha`, true), 6200); }
});
$("#bs-fecha").addEventListener("click", (e) => { if (!SEL.size) e.preventDefault(); else try { e.target.showPicker?.(); } catch {} });
$("#bs-fecha").addEventListener("change", (e) => { const v = e.target.value; e.target.value = ""; if (!v || !SEL.size) return; const ids = [...SEL]; salirSel(); posponer(ids, 0, v); });
// Arrastrar ⋮⋮ para ordenar dentro de su grupo (el orden es solo tuyo) · movimiento fluido estilo iPhone
(() => {
  let fila = null, grupoEl = null, yIni = 0, topIni = 0, ultimoY = 0, rafScroll = 0, alto = 0;
  const filas = () => [...grupoEl.children].filter((x) => x.matches(".tarea.fila-std:not(.sub)"));
  // FLIP: las demás tareas se deslizan a su nuevo lugar en vez de saltar
  const animarHermanos = (antes) => filas().forEach((h) => { if (h === fila) return;
    const d = antes.get(h) - h.getBoundingClientRect().top; if (!d) return;
    h.style.transition = "none"; h.style.transform = `translateY(${d}px)`;
    requestAnimationFrame(() => { h.style.transition = "transform .28s cubic-bezier(.2,.9,.25,1)"; h.style.transform = ""; }); });
  const colocar = () => { fila.style.transform = `translateY(${topIni + (ultimoY - yIni) - fila.offsetTop}px) scale(1.035)`; };
  const mover = (y) => {
    ultimoY = y;
    const centro = topIni + (y - yIni) + alto / 2;
    const otros = filas().filter((h) => h !== fila);
    const destino = otros.find((h) => h.offsetTop + h.offsetHeight / 2 > centro);
    const yaEsta = destino ? fila.nextElementSibling === destino : otros.length && otros[otros.length - 1].nextElementSibling === fila;
    if (!yaEsta && otros.length) {
      const antes = new Map(otros.map((h) => [h, h.getBoundingClientRect().top]));
      destino ? grupoEl.insertBefore(fila, destino) : otros[otros.length - 1].after(fila);
      animarHermanos(antes); navigator.vibrate?.(4);
    }
    colocar();
  };
  const autoScroll = () => { if (!fila) return; const v = ultimoY < 120 ? -Math.ceil((120 - ultimoY) / 10) : ultimoY > innerHeight - 160 ? Math.ceil((ultimoY - innerHeight + 160) / 10) : 0;
    if (v) { const antes = scrollY; scrollBy(0, v); yIni -= scrollY - antes; mover(ultimoY); } rafScroll = requestAnimationFrame(autoScroll); };
  $("#contenido").addEventListener("pointerdown", (e) => {
    const a = e.target.closest("[data-asa]"); if (!a || !document.body.classList.contains("modo-sel")) return;
    e.preventDefault(); fila = a.closest(".tarea"); grupoEl = fila.parentElement;
    if (fila.classList.contains("sub")) { fila = null; return; }
    if (grupoEl.querySelector(":scope > .tarea.sub")) grupoEl.classList.add("sin-subs");   // las subtareas se esconden mientras se ordena
    yIni = ultimoY = e.clientY; topIni = fila.offsetTop; alto = fila.offsetHeight;
    fila.style.transition = "transform .16s ease, box-shadow .16s ease"; fila.classList.add("arrastrando"); colocar();
    setTimeout(() => fila && (fila.style.transition = "box-shadow .16s ease"), 160);
    a.setPointerCapture?.(e.pointerId); rafScroll = requestAnimationFrame(autoScroll); navigator.vibrate?.(12);
  });
  document.addEventListener("pointermove", (e) => { if (fila) { e.preventDefault(); mover(e.clientY); } }, { passive: false });
  const soltar = () => {
    if (!fila) return; cancelAnimationFrame(rafScroll);
    const f = fila, g = grupoEl; fila = null;
    f.style.transition = "transform .34s cubic-bezier(.3,1.35,.5,1), box-shadow .3s ease"; f.style.transform = "";
    f.classList.remove("arrastrando"); f.classList.add("soltando");
    setTimeout(() => { f.style.transition = ""; f.classList.remove("soltando"); }, 360);
    const ids = [...g.children].filter((x) => x.matches(".tarea.fila-std:not(.sub)")).map((x) => x.dataset.id);
    const previo = aplicarOrden(ids.map(tarea).filter(Boolean)).map((t) => t.id);
    if (ids.join() !== previo.join() || ids.some((id) => !E.orden.has(id))) guardarOrden(ids);
    if (g.classList.contains("sin-subs")) setTimeout(() => { g.classList.remove("sin-subs"); render(); }, 380);
  };
  ["pointerup", "pointercancel"].forEach((ev) => document.addEventListener(ev, soltar));
  // En el iPhone, mientras se arrastra no debe moverse la pantalla
  document.addEventListener("touchmove", (e) => { if (fila) e.preventDefault(); }, { passive: false });
})();
// =====================================================================
//  v3.70 · Sostener 1 s y arrastrar (como los íconos del iPhone): proyectos y notas
// =====================================================================
E.ordenProy = new Map();
async function cargarOrdenProy() {
  const k = "orden-proy:" + (E.yo?.id || "");
  try { const c = JSON.parse(localStorage.getItem(k) || "null"); if (c && !E.ordenProy.size) E.ordenProy = new Map(c); } catch {}
  const { data, error } = await sb.from("orden_proyectos").select("proyecto_id,pos").limit(5000);
  if (error || !data) return;
  const antes = JSON.stringify([...E.ordenProy]);
  E.ordenProy = new Map(data.map((x) => [x.proyecto_id, x.pos]));
  try { localStorage.setItem(k, JSON.stringify([...E.ordenProy])); } catch {}
  if (antes !== JSON.stringify([...E.ordenProy]) && E.vista === "proyectos" && !document.body.classList.contains("modo-orden")) render();
}
function ordenable(cfg) {
  let modo = null, lp = null, lpEl = null, x0 = 0, y0 = 0, drag = null, raf = 0;
  const items = (cont) => [...cont.children].filter((x) => x.matches(cfg.item));
  const listo = document.createElement("button");
  listo.type = "button"; listo.className = "btn-listo-orden"; listo.textContent = "✓ Listo"; listo.onclick = () => salir();
  const pos = (cont, x, y) => { const r = cont.getBoundingClientRect(); return [x - r.left - cont.clientLeft + cont.scrollLeft, y - r.top - cont.clientTop + cont.scrollTop]; };
  function entrar(cont) {
    modo = { cont, antes: items(cont).map(cfg.idDe).join() };
    document.activeElement?.blur?.();
    cont.classList.add("ordenando"); document.body.classList.add("modo-orden");
    (cfg.capa?.() || document.body).append(listo); requestAnimationFrame(() => listo.classList.add("visible"));
    navigator.vibrate?.(25);
  }
  function salir() {
    if (!modo) return; const { cont, antes } = modo; modo = null;
    cont.classList.remove("ordenando"); document.body.classList.remove("modo-orden");
    listo.classList.remove("visible"); setTimeout(() => !modo && listo.remove(), 260);
    const ids = items(cont).map(cfg.idDe); if (ids.join() !== antes) cfg.guardar(ids);
  }
  cfg.salir = salir;
  function iniciar(el, x, y) {
    const cont = el.parentElement, [px, py] = pos(cont, x, y);
    drag = { el, cont, gx: px - el.offsetLeft, gy: py - el.offsetTop, x, y };
    el.classList.add("arrastrando-o"); mover(x, y); navigator.vibrate?.(10);
    raf = requestAnimationFrame(autoScroll);
  }
  function mover(x, y) {
    if (!drag) return; drag.x = x; drag.y = y;
    const { el, cont } = drag, [px, py] = pos(cont, x, y);
    const blanco = items(cont).find((h) => h !== el && px >= h.offsetLeft && px <= h.offsetLeft + h.offsetWidth && py >= h.offsetTop && py <= h.offsetTop + h.offsetHeight);
    if (blanco) {
      const lista = items(cont), antes = new Map(lista.map((h) => [h, h.getBoundingClientRect()]));
      lista.indexOf(el) < lista.indexOf(blanco) ? blanco.after(el) : cont.insertBefore(el, blanco);
      lista.forEach((h) => { if (h === el) return; const a = antes.get(h), b = h.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top; if (!dx && !dy) return;
        h.style.transition = "none"; h.style.translate = `${dx}px ${dy}px`;
        requestAnimationFrame(() => { h.style.transition = "translate .3s cubic-bezier(.2,.9,.25,1)"; h.style.translate = ""; }); });
      navigator.vibrate?.(4);
    }
    el.style.translate = `${px - drag.gx - el.offsetLeft}px ${py - drag.gy - el.offsetTop}px`;
  }
  function autoScroll() {
    if (!drag) return;
    const sc = cfg.scroller?.() || null, r = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    const v = drag.y < r.top + 90 ? -Math.ceil((r.top + 90 - drag.y) / 9) : drag.y > r.bottom - 120 ? Math.ceil((drag.y - r.bottom + 120) / 9) : 0;
    if (v) { sc ? (sc.scrollTop += v) : scrollBy(0, v); mover(drag.x, drag.y); }
    raf = requestAnimationFrame(autoScroll);
  }
  function soltar() {
    clearTimeout(lp); lp = null; lpEl?.classList.remove("sosteniendo-o"); lpEl = null;
    if (!drag) return; cancelAnimationFrame(raf);
    const { el } = drag; drag = null;
    el.style.transition = "translate .34s cubic-bezier(.3,1.35,.5,1)"; el.style.translate = "";
    el.classList.remove("arrastrando-o"); el.classList.add("soltando-o");
    setTimeout(() => { el.style.transition = ""; el.classList.remove("soltando-o"); }, 360);
  }
  const raiz = cfg.raiz;
  raiz.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    const el = e.target.closest(cfg.item); if (!el || !raiz.contains(el)) { if (modo && !e.target.closest(".btn-listo-orden")) salir(); return; }
    if (modo) { if (el.parentElement === modo.cont) { e.preventDefault(); iniciar(el, e.clientX, e.clientY); } return; }
    if (e.target.closest(cfg.evitar || "button, input, select, a.btn")) return;
    lpEl = el; x0 = e.clientX; y0 = e.clientY;
    setTimeout(() => lpEl === el && el.classList.add("sosteniendo-o"), 250);
    lp = setTimeout(() => { lp = null; el.classList.remove("sosteniendo-o"); lpEl = null; entrar(el.parentElement); iniciar(el, x0, y0); }, 1000);
  });
  const moverPuntero = (x, y, e) => { if (lp && Math.hypot(x - x0, y - y0) > 8) { clearTimeout(lp); lp = null; lpEl?.classList.remove("sosteniendo-o"); lpEl = null; }
    if (drag) { e.cancelable && e.preventDefault(); mover(x, y); } };
  document.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") moverPuntero(e.clientX, e.clientY, e); });
  document.addEventListener("touchmove", (e) => { const t = e.touches[0]; if (t) moverPuntero(t.clientX, t.clientY, e); }, { passive: false });
  document.addEventListener("pointerup", (e) => { if (e.pointerType !== "touch") soltar(); });
  document.addEventListener("touchend", soltar); document.addEventListener("touchcancel", soltar);
  document.addEventListener("pointercancel", (e) => { if (e.pointerType !== "touch") soltar(); });
  raiz.addEventListener("click", (e) => { if (modo || e.target.closest(".soltando-o")) { if (e.target.closest(cfg.item) || modo) { e.preventDefault(); e.stopImmediatePropagation(); } } }, true);
  raiz.addEventListener("contextmenu", (e) => { if (e.target.closest(cfg.item)) e.preventDefault(); });
  addEventListener("scroll", () => { if (lp) { clearTimeout(lp); lp = null; lpEl?.classList.remove("sosteniendo-o"); lpEl = null; } }, { passive: true, capture: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modo) { e.preventDefault(); salir(); } });
  return cfg;
}
// Proyectos: tu propio orden de tarjetas
const ordenProyectos = ordenable({
  raiz: $("#contenido"), item: ".tarjeta-proy", evitar: "button, [data-equipo], [data-editar-proy]",
  idDe: (el) => el.dataset.proy,
  async guardar(ids) {
    const filas = ids.map((id, i) => ({ proyecto_id: id, pos: i * 10 }));
    filas.forEach((x) => E.ordenProy.set(x.proyecto_id, x.pos));
    try { localStorage.setItem("orden-proy:" + E.yo.id, JSON.stringify([...E.ordenProy])); } catch {}
    const { error } = await sb.from("orden_proyectos").upsert(filas, { onConflict: "usuario_id,proyecto_id" });
    aviso(error ? (esErrorRed(error) ? "📴 Sin señal: el orden quedó solo en este teléfono" : "No se pudo guardar el orden: " + errorTexto(error)) : "✓ Orden de proyectos guardado", !!error);
  },
});
addEventListener("hashchange", () => ordenProyectos.salir());
// Notas: ordénalas como quieras
const ordenNotas = ordenable({
  raiz: $("#notas-tablero"), item: ".postit", evitar: "button", capa: () => notasDlg, scroller: () => $("#notas-tablero"),
  idDe: (el) => el.dataset.nota,
  async guardar(ids) {
    ids.forEach((id, i) => { const n = nota(id); if (n) n.pos = i * 10; });
    guardarCacheNotas();
    const r = await Promise.all(ids.map((id, i) => sb.from("notas").update({ pos: i * 10 }).eq("id", id)));
    const error = r.find((x) => x.error)?.error;
    if (error) aviso(esErrorRed(error) ? "📴 Sin señal: el orden se guardará cuando vuelva la conexión" : "No se pudo guardar el orden: " + errorTexto(error), true);
  },
});
notasDlg.addEventListener("close", () => ordenNotas.salir());
iniciar();
