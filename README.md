# App de Tareas (Supabase + GitHub Pages)

**🔗 App publicada:** https://misfinanzas-latam.github.io/app-tareas/
**Base de datos:** proyecto Supabase `app-tareas` (ya configurado; `config.js` ya tiene la URL y la clave pública)

App sencilla para asignar tareas a tu equipo, organizada por proyectos, con comentarios y fotos.
Funciona en **teléfono, tablet y computadora** y se puede **instalar como app** desde el navegador.

## ¿Qué incluye?

| Función | Admin | Miembro |
|---|---|---|
| Ver tareas | Todas (filtra por persona) | Solo las suyas |
| Crear proyectos | ✅ | ❌ |
| Crear tareas y asignarlas | ✅ a cualquiera | ✅ solo para sí mismo |
| Editar título, fecha, prioridad | ✅ | Solo en tareas que él creó |
| Cambiar estado (pendiente / en progreso / completada) | ✅ | ✅ |
| Comentar y subir fotos | ✅ | ✅ en sus tareas |
| Cambiar roles del equipo | ✅ | ❌ |

Vistas: **Hoy** (incluye vencidas), **Próximos 7 días**, **Todas**, **Completadas**, **por Proyecto** y **Equipo**.
Los cambios se ven al instante en todos los dispositivos (tiempo real).

> 🔑 **El primer usuario que se registre queda como Admin.** Regístrate tú primero.

## Novedades v2
- **Panel de pendientes** (tipo widget): vencidas, hoy, mañana, semana y avance de proyectos.
- **Proyectos completos**: cliente, ubicación, responsable, fechas, estado (activo/pausado/terminado), **miembros** (ven todo el proyecto) y **fases**.
- **Cronograma (Gantt)** por proyecto y general.
- **Calendario mensual**.
- **Programación**: fecha de inicio futura (vista *Programadas*), **tareas repetitivas** (diaria, semanal, mensual, anual).
- **Recordatorios push** con hora exacta y **aviso al asignar** una tarea, en celular y computadora.
  Cada persona debe tocar **«🔔 Activar recordatorios»** en cada dispositivo.
  - Android/PC (Chrome, Edge, Firefox): funciona directo. En **Brave**: Configuración → Privacidad → activar «Usar servicios de Google para mensajes push».
  - iPhone/iPad: primero *Compartir → Agregar a inicio* y abrir la app desde ese ícono.
- **Accesos directos**: mantén presionado el ícono de la app instalada → Panel, Nueva tarea, Calendario, Hoy.

### Piezas en Supabase (v2)
- `migracion-v2.sql`: ejecutar después de `esquema.sql`.
- `funcion-enviar-notificaciones.ts`: Edge Function `enviar-notificaciones`, con secretos `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `CRON_SECRET`.
- Un cron (`pg_cron` + `pg_net`) llama a la función cada minuto.

## Novedades v3 (funciones tipo Todoist Pro, sin IA)
- **Diseño nuevo** con 3 temas (Sol, Océano, Coral), modo claro/oscuro/automático y 3 fondos (liso, burbujas, degradado). Se cambia en tu perfil (toca tu nombre abajo a la izquierda).
- **Agregar rápido** escribiendo: `Revisar extintores mañana 9am p1 #Proyecto @etiqueta por 30 min`, `cada lunes`, `15/12`, etc.
- **Subtareas**, **etiquetas**, **filtros guardados** y **buscador**.
- **Hora y duración** + **vista semanal** con bloques de tiempo.
- **Tablero (Kanban)** por proyecto: arrastra tarjetas entre fases.
- **Varios recordatorios** por tarea con atajos (a la hora, 30 min antes, 1 día antes…).
- **Historial de actividad** (por tarea y general).
- **Plantillas de proyecto** (guardar un proyecto y crear otros iguales).
- **Archivos adjuntos** de cualquier tipo hasta 10 MB por archivo.
- **Suscripción de calendario** (Google Calendar / Outlook) con enlace privado en tu perfil.
- **Rol Invitado** (solo ve/comenta sus proyectos y marca lo asignado).
- **Productividad**: meta diaria, racha y gráfico de 14 días.
- **Respaldos diarios** automáticos (admin → Equipo).

### Piezas en Supabase (v3)
- `migracion-v3.sql`: ejecutar después de `migracion-v2.sql`.
- Actualizar el código de la Edge Function con `funcion-enviar-notificaciones.ts` y desactivar **Verify JWT** (el enlace de calendario no lleva sesión; la función se protege con `x-cron-secret` y el token privado).
- Cron diario: `...functions/v1/<función>?accion=respaldo` con el encabezado `x-cron-secret`.
- Las migraciones siguientes (v3-1 a v3-11) ya están aplicadas en la base de datos del proyecto; todas se pueden volver a ejecutar sin problema.

## Novedades v3.22
- **Avisos al instante** (`migracion-v3-11.sql` + función de envío actualizada): cada cambio que afecta a una persona le llega en segundos —asignación, cambio de fecha/hora/nombre/prioridad/etapa/descripción, en progreso, reabrir, archivar, eliminar, quitarla de una tarea o de un proyecto, comentarios y tareas completadas—. Ya no se espera el minuto del cron ni los 2 minutos de agrupación.
- **Repeticiones sin copias sueltas**: si marcas y desmarcas una tarea repetitiva, la siguiente se quita sola; ya no se duplica.
- **Equipo** (admin): quién tiene avisos activos y qué versión de la app usa cada persona.
- **🔄 Actualizar app** (menú ☰): borra lo guardado en el dispositivo y abre la última versión, sin cerrar la sesión ni perder cambios sin enviar. La app también se actualiza sola al abrirla.
- Aviso al guardar fechas a más de un año (evita errores de año, como 2029).

## Novedades v3.23 · Conector de Freedcamp
- **📥 Posibles tareas** (menú ☰): tus tareas abiertas de Freedcamp aparecen con fecha, proyecto, descripción y enlace al original. Tú decides: **＋ Crear tarea** (eliges personas y proyecto) o **Descartar**. Nada se crea solo.
- Se conecta en *Posibles tareas → Conectar Freedcamp* pegando la **API key** y el **API secret** (llave *Secured* de Freedcamp → My Account → Integrations). La llave queda cifrada en Supabase Vault; la app no la vuelve a mostrar.
- El servidor revisa Freedcamp cada 15 minutos (tarea programada `sincronizar-integraciones`) y avisa al instante cuando llegan posibles tareas nuevas. También hay botón **🔄 Revisar ahora**.
- Piezas: `migracion-v3-12.sql` y la función del servidor (`?accion=sincronizar` / `?accion=sincronizar_mio`).

## Novedades v3.24 · Repeticiones a la medida
- **Repetir** ahora dice: No se repite · Diariamente · De lunes a viernes · Semanalmente · Mensualmente · Anualmente.
- **Cada N**: cada 2 días, cada 3 semanas, cada 2 meses, cada 2 años…
- **Termina**: nunca, en una fecha (último día) o después de N veces en total. Una frase resume cómo quedó («Cada 2 días hasta el 31 dic 2026»).
- Al escribir rápido también entiende «cada 2 días», «cada 3 meses» y «de lunes a viernes».
- Formularios con textos más claros (Fecha límite, Responsables, Dura 2 h, Empieza el…). Pieza: `migracion-v3-13.sql`.

## Novedades v3.25 · Ventanas con submenús
- **Nueva tarea / Tarea**: arriba quedan Fecha límite, Responsables y Prioridad. Lo demás va en submenús que se despliegan al tocarlos y muestran lo elegido aunque estén cerrados: 📁 Proyecto (proyecto y etapa) · 🕒 Hora y duración · 🔁 Repetición · ⏰ Recordatorios · 🏷️ Etiquetas · 👁 Mostrar desde. En una tarea existente también: ☑ Subtareas · 💬 Comentarios · 🕘 Historial.
- **🔁 Repetición** tiene tres campos fijos, siempre a la vista: **Comienza** (la primera vez; es la misma fecha límite) · **Cada cuánto** (número + días, días hábiles, semanas, meses o años) · **Termina** (en blanco = sin fecha de finalización; con fecha, la serie termina ese día). Un resumen dice cuántas veces caen y cuál es la última.
- «Después de N veces» desaparece: las tareas que lo tenían muestran la fecha de su última vez en **Termina**.
- Las demás ventanas también van por submenús en lugar de pestañas: Mi perfil, Usuario, Nuevo usuario, Proyecto, Etapa, Plan de mantenimiento (ahora con «Cada [n] [unidad]» por actividad y fecha de fin opcional), Filtro y Conectar Freedcamp.
- **Adjuntos y comentarios arreglados**: al abrir una tarea o etapa desde la pantalla del proyecto había dos cajas de comentarios con el mismo nombre interno; la de la ventana recargaba la página (`?texto=…&archivo=…`) y la del proyecto subía doble o se quedaba en «Subiendo…». Ahora cada caja trabaja con lo suyo, la caja del proyecto no se borra al redibujar la pantalla, el botón muestra el **% de subida** y hay tiempo límite con mensaje claro si se cae la señal. BMP y PNG se suben como PNG nítido (planos); fotos como JPG liviano.
- **Más rápido**: la ventana de la tarea se cierra apenas se guarda; personas, etiquetas y recordatorios terminan por detrás. Las recargas ya no se amontonan y las fotos de los comentarios no se vuelven a descargar cada vez.
- El buscador «dormido» ya no deja ver encimado el texto de abajo.
- Solo cambia la app (no hay migración).

## Novedades v3.30 · Chat con aspecto moderno y Equipo al día
- **Chat renovado**, con 3 estilos que cada quien elige en *Mi perfil → Apariencia → Estilo del chat*:
  - **WhatsApp** (el que viene de inicio): fondo beige con dibujos de obra, tus mensajes en verde claro, colita arriba y botón verde.
  - **iPhone**: fondo blanco, tus mensajes en azul y los de los demás en gris, con colita en el último de cada grupo.
  - **Moderno**: fondo liso muy suave, burbujas blancas y azules, sin dibujos.
- En los tres: burbujas planas sin bordes con la **hora y la ✓ adentro**, fotos de orilla a orilla, archivos como tarjeta con su tipo (PDF, XLSX…), encabezado con la «foto» de la tarea en el color de su proyecto y caja de escribir de una sola pieza con 📎 y 📷 adentro. Se ven bien en modo claro y oscuro.
- Al tocar un mensaje tuyo, «Eliminar» aparece debajo. En la computadora puedes escribir apenas se abre el chat.
- **Lista de chats** con filas limpias, como en WhatsApp.
- **Equipo:** «pendientes» ahora cuenta todas las tareas donde está la persona (también como acompañante, no solo como responsable), y «último ingreso» muestra la última vez que abrió la app (antes solo cambiaba al volver a poner la contraseña).

## Novedades v3.29 · Chats sin leer en un solo botón, burbuja en el ícono y salir deslizando
- **Botón flotante 💬** (azul, con número rojo de mensajes sin leer): abre la lista de chats, con los **sin leer** arriba (cuántos mensajes, el último y de quién) y luego los **recientes**. «Marcar todo leído» los deja al día. Al cerrar un chat se vuelve a la lista.
- **El botón se puede mover**: de inicio está junto al ＋ (abajo a la derecha); arrástralo a donde te quede mejor y se queda ahí (cada teléfono recuerda su lugar). Al entrar a la app late si tienes mensajes sin leer.
- **Burbuja roja en el ícono de la app** con la cantidad de mensajes sin leer (iPhone con avisos 🔔 activos, Android y computadora con la app instalada). Con la app cerrada, cada aviso de comentario suma 1; al abrirla se pone el número exacto. En la computadora también se ve en la pestaña: «(4) Tareas». Si lees los mensajes en otro equipo, la burbuja de este teléfono se corrige al abrir la app en él.
- **Desliza hacia la derecha para salir** del chat o de la lista de chats (como el «atrás» del iPhone o WhatsApp). Las primeras 2 veces aparece la pista. Siguen funcionando la flecha ←, el «atrás» de Android y Esc.
- Al final de las listas queda espacio para que la última tarea no quede debajo de los botones flotantes. Sin cambios en la base de datos.

## Novedades v3.28 · Chat de la tarea (fluido, como WhatsApp)
- **💬 grande en cada tarea de las listas**, al borde derecho (fácil con el pulgar): abre el chat sin entrar a la ventana completa. Muestra cuántos mensajes hay y un **punto rojo si hay mensajes nuevos** que no has visto.
- **Chat**: burbujas (las tuyas a la derecha en azul), separadas por día. Abre al instante, lo que escribes aparece de una vez (🕓 → ✓), el teclado no se cierra y puedes mandar varios seguidos. Los mensajes de los demás llegan en vivo, con «… está escribiendo» y punto verde de quién está en línea. Si estás leyendo arriba, ↓ avisa cuántos mensajes nuevos llegaron.
- **Fotos y archivos**: 📷 toma la foto directo (se esconde mientras escribes) y 📎 adjunta archivos o fotos de la galería; la foto aparece al instante con el % de subida y al tocarla se ve en grande dentro del chat.
- En la **ventana de la tarea**, arriba, la barra «Chat de la tarea» muestra el último mensaje y abre el chat (reemplaza la sección de comentarios del final). «📷 Foto de avance» también llega al chat.
- **Al tocar el aviso de un comentario** se abre directo el chat de esa tarea. Buscar → Comentarios también abre el chat. En computadora, Enter envía y Mayús+Enter hace un salto de línea.
- Abrir el chat cuenta como haber visto la tarea (Seguimiento). Sin cambios en la base de datos.

## Novedades v3.27 · Ícono azul
- **Ícono de la app en azul** (degradado #3b82f6 → #1d4ed8 con ✓ blanco), sin transparencias: `apple-touch-icon.png` (180), `icon-192.png` e `icon-512.png`. El color de la barra de Android (`theme_color`) también es azul.
- **El logo ✓ dentro de la app es siempre azul**: ya no cambia con el tema (Sol, Océano, Coral) ni con el modo oscuro.
- iPhone: el ícono se guarda al agregar la app a la pantalla de inicio. Para ver el nuevo hay que quitarla y volver a agregarla desde Safari (eso cierra la sesión y apaga los avisos en ese teléfono: hay que entrar y activar 🔔 de nuevo). Si el iPhone tiene los íconos en estilo Oscuro, Tintado o Transparente, iOS los transforma y una app web no puede evitarlo; para verlo siempre azul: mantener presionada la pantalla de inicio → Editar → Personalizar → Predeterminado.

## Novedades v3.26 · Colores por estado, días hábiles, feriados y seguimiento
- **Color completo de la tarea según cómo va**: 🔵 en proceso, 🔴 atrasada (con «Atrasada N días»), 🟢 terminada. Aplica en listas, tarjetas del tablero, actividades de las etapas y calendario.
- **💬 y 📎** con su número en cada tarea que tenga comentarios o archivos/fotos.
- **🔁 Repetición → «Días que cuentan»** (L M M J V S D, con atajos «Lun a vie» y «Lun a sáb») y **«Saltar feriados del equipo»**. En días, solo cuentan los días marcados (cada 2 días de lunes a viernes: viernes → martes). En semanas, meses y años, si cae en un día sin marcar o en feriado pasa al siguiente día marcado, sin correr las siguientes. El plan de mantenimiento también los tiene.
- **📅 Feriados y días no laborables** (Equipo): lista, agregar un día y botón para cargar los asuetos de El Salvador del año (Código de Trabajo, art. 190; Semana Santa calculada; 3 y 5 de agosto opcionales para San Salvador).
- **👁 Seguimiento** (solo admin, en el menú): quién está 🟢 en línea ahora, última conexión, dispositivo, versión y avisos; y **lectura de tareas**: quién abrió cada tarea asignada y si ya vio el último cambio. En la ventana de la tarea, el admin o quien la creó ve «👁 Lectura: Daniel ✓✓ 8 dic 15:20 · Esteban sin leer».
- Pieza de base de datos: `migracion-v3-14.sql` (columnas `repetir_dias`, `repetir_feriados`, `repetir_base`, `cambiado`; tablas `feriados` y `lecturas`; vista `conteo_comentarios`; funciones `siguiente_repeticion`, `marcar_leida`).

---

## Paso 1 — Preparar la base de datos (Supabase)

1. Entra a <https://supabase.com/dashboard> y abre tu proyecto.
2. Menú izquierdo → **SQL Editor** → **New query**.
3. Abre el archivo `esquema.sql`, copia **todo** y pégalo.
4. Presiona **Run**. Debe decir *Success*.
5. Menú → **Project Settings** → **API** (o **Data API / API Keys**). Copia:
   - **Project URL** (ej. `https://abcd1234.supabase.co`)
   - **anon / publishable key** (texto largo).
   - ⚠️ **No** copies la `service_role` / `secret` key: esa nunca va en la app.

## Paso 2 — Configurar la app

Abre `config.js` y pega los dos valores:

```js
SUPABASE_URL: "https://abcd1234.supabase.co",
SUPABASE_ANON_KEY: "eyJhbGciOi....",
APP_NAME: "Tareas",   // cámbialo si quieres otro nombre
```

## Paso 3 — Subir a GitHub

1. En <https://github.com/new> crea un repositorio (ej. `app-tareas`). Puede ser **público**
   (en el plan gratis, GitHub Pages solo funciona con repos públicos).
2. Botón **Add file → Upload files** → arrastra **todo el contenido** de esta carpeta
    → **Commit changes**.

> La anon key queda visible en el repo público. Es normal y seguro: está diseñada para ser pública,
> y lo que protege los datos son las reglas de seguridad del `esquema.sql`.

## Paso 4 — Publicar con GitHub Pages

1. En el repo: **Settings → Pages**.
2. *Source*: **Deploy from a branch** → Branch **main** → carpeta **/(root)** → **Save**.
3. En 1–2 minutos aparecerá tu enlace: `https://TU-USUARIO.github.io/app-tareas/`

## Paso 5 — Decirle a Supabase cuál es tu enlace

Para que funcionen los correos de confirmación y "olvidé mi contraseña":

1. Supabase → **Authentication → URL Configuration**.
2. **Site URL**: pega tu enlace de GitHub Pages.
3. **Redirect URLs**: agrega el mismo enlace → **Save**.

## Paso 6 — Usarla

1. Abre el enlace → **Regístrate** (tú primero → serás Admin).
2. Comparte el enlace con tu equipo para que se registren.
3. En **Equipo** verás a todos y podrás nombrar otros admins.

### Instalar en el teléfono / tablet
- **Android (Chrome):** menú ⋮ → *Instalar app* / *Agregar a pantalla principal*.
- **iPhone/iPad (Safari):** botón Compartir → *Agregar a inicio*.
- **Computadora (Chrome/Edge):** ícono de instalar en la barra de direcciones.

---

## Opciones útiles en Supabase

| Situación | Dónde se cambia |
|---|---|
| No quieres que los usuarios confirmen por correo | Authentication → Providers (o Sign In / Up) → Email → desactivar *Confirm email* |
| No quieres que cualquiera con el enlace se registre | Authentication → desactivar *Allow new users to sign up* y crear/invitar usuarios desde **Authentication → Users → Add user** |
| Cambiar un rol manualmente | Table Editor → `perfiles` → columna `rol` (`admin` o `miembro`) |

## Actualizar la app después

Edita los archivos en GitHub (o súbelos de nuevo). Si cambias algo, abre `sw.js` y sube la versión
(`tareas-v1` → `tareas-v2`) para que los teléfonos tomen la versión nueva.

## Límites del plan gratis (referencia, revísalos en supabase.com/pricing)
- Base de datos de 500 MB y 1 GB de archivos: las fotos se comprimen a ~300 KB c/u
  (≈ 3,000 fotos).
- Los proyectos gratis se **pausan tras ~7 días sin uso**; se reactivan desde el panel.
