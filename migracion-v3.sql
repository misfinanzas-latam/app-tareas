-- =====================================================================
--  APP DE TAREAS — Migración v3 (funciones tipo Todoist)
--  Subtareas, hora y duración, etiquetas, filtros guardados, varios
--  recordatorios, historial de actividad, plantillas, archivos adjuntos,
--  rol invitado, calendario ICS, productividad y respaldos.
--  Ejecutar DESPUÉS de migracion-v2.sql. Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PERFILES: meta diaria y rol "invitado"
-- ---------------------------------------------------------------------
alter table public.perfiles add column if not exists meta_diaria int not null default 5;
alter table public.perfiles drop constraint if exists perfiles_rol_check;
alter table public.perfiles add constraint perfiles_rol_check check (rol in ('admin','miembro','invitado'));

create or replace function public.es_invitado()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'invitado');
$$;

create or replace function public.proteger_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rol is distinct from old.rol and auth.uid() is not null and not public.es_admin() then
    raise exception 'Solo un administrador puede cambiar roles';
  end if;
  if new.rol <> 'admin' and old.rol = 'admin'
     and (select count(*) from public.perfiles where rol = 'admin') <= 1 then
    raise exception 'Debe quedar al menos un administrador';
  end if;
  new.id := old.id;  new.email := old.email;
  return new;
end $$;

-- Enlace privado de calendario (ICS) por usuario
create table if not exists public.calendario_tokens (
  usuario_id uuid primary key references public.perfiles(id) on delete cascade default auth.uid(),
  token      uuid not null unique default gen_random_uuid()
);

-- ---------------------------------------------------------------------
-- 2. TAREAS: subtareas, hora y duración
-- ---------------------------------------------------------------------
alter table public.tareas add column if not exists parent_id    uuid references public.tareas(id) on delete cascade;
alter table public.tareas add column if not exists hora         time;
alter table public.tareas add column if not exists duracion_min int;
create index if not exists tareas_parent_idx on public.tareas(parent_id);

-- ---------------------------------------------------------------------
-- 3. ETIQUETAS, FILTROS, RECORDATORIOS, ACTIVIDAD, PLANTILLAS
-- ---------------------------------------------------------------------
create table if not exists public.etiquetas (
  id         uuid primary key default gen_random_uuid(),
  nombre     text not null unique,
  color      text not null default '#64748b',
  creado_por uuid references public.perfiles(id) on delete set null default auth.uid(),
  creado     timestamptz not null default now()
);
create table if not exists public.tarea_etiquetas (
  tarea_id    uuid not null references public.tareas(id)    on delete cascade,
  etiqueta_id uuid not null references public.etiquetas(id) on delete cascade,
  primary key (tarea_id, etiqueta_id)
);
create table if not exists public.filtros (
  id         uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references public.perfiles(id) on delete cascade default auth.uid(),
  nombre     text not null,
  color      text not null default '#4f46e5',
  config     jsonb not null default '{}',
  creado     timestamptz not null default now()
);
create table if not exists public.recordatorios (
  id         uuid primary key default gen_random_uuid(),
  tarea_id   uuid not null references public.tareas(id) on delete cascade,
  en         timestamptz not null,
  creado_por uuid references public.perfiles(id) on delete set null default auth.uid(),
  creado     timestamptz not null default now()
);
create index if not exists recordatorios_tarea_idx on public.recordatorios(tarea_id);
create table if not exists public.actividad (
  id          bigserial primary key,
  usuario_id  uuid references public.perfiles(id) on delete set null default auth.uid(),
  proyecto_id uuid references public.proyectos(id) on delete cascade,
  tarea_id    uuid references public.tareas(id) on delete set null,
  accion      text not null,
  detalle     text not null default '',
  creado      timestamptz not null default now()
);
create index if not exists actividad_tarea_idx on public.actividad(tarea_id);
create index if not exists actividad_fecha_idx on public.actividad(creado desc);
create table if not exists public.plantillas (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  descripcion text not null default '',
  datos       jsonb not null,
  creado_por  uuid references public.perfiles(id) on delete set null default auth.uid(),
  creado      timestamptz not null default now()
);

-- Archivos adjuntos en comentarios (además de fotos)
alter table public.comentarios add column if not exists archivo_nombre text;
alter table public.comentarios add column if not exists archivo_tipo   text;
alter table public.comentarios add column if not exists archivo_tamano int;
update storage.buckets set file_size_limit = 26214400 where id = 'fotos';   -- 25 MB

-- Respaldos diarios (solo el admin puede descargarlos)
insert into storage.buckets (id, name, public) values ('respaldos', 'respaldos', false) on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 4. FUNCIONES DE APOYO
-- ---------------------------------------------------------------------
create or replace function public.puede_editar_tarea(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or exists (
    select 1 from public.tareas t where t.id = tid and (t.creado_por = auth.uid() or t.asignado_a = auth.uid()));
$$;

-- Recalcula los avisos de recordatorio pendientes de una tarea
create or replace function public.reprogramar_recordatorios(tid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  t record;
  destino uuid;
  cuando text;
begin
  delete from public.notificaciones where tarea_id = tid and tipo = 'recordatorio' and enviada_en is null;
  select * into t from public.tareas where id = tid;
  if not found or t.estado = 'completada' then return; end if;
  destino := coalesce(t.asignado_a, t.creado_por);
  if destino is null then return; end if;
  cuando := case when t.fecha_limite is not null
                 then ' · ' || to_char(t.fecha_limite, 'DD/MM') || coalesce(' ' || to_char(t.hora, 'HH24:MI'), '')
                 else '' end;
  insert into public.notificaciones (usuario_id, tarea_id, tipo, titulo, cuerpo, enviar_en)
  select destino, tid, 'recordatorio', '⏰ Recordatorio', t.titulo || cuando, r.en
  from public.recordatorios r
  where r.tarea_id = tid and r.en > now() - interval '5 minutes';
end $$;

-- ---------------------------------------------------------------------
-- 5. TRIGGERS DE TAREAS (reemplazan los de v2)
-- ---------------------------------------------------------------------
create or replace function public.proteger_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.es_admin() and old.creado_por is distinct from auth.uid() then
    if  new.titulo       is distinct from old.titulo
     or new.descripcion  is distinct from old.descripcion
     or new.asignado_a   is distinct from old.asignado_a
     or new.proyecto_id  is distinct from old.proyecto_id
     or new.prioridad    is distinct from old.prioridad
     or new.fecha_limite is distinct from old.fecha_limite
     or new.seccion_id   is distinct from old.seccion_id
     or new.fecha_inicio is distinct from old.fecha_inicio
     or new.repetir      is distinct from old.repetir
     or new.parent_id    is distinct from old.parent_id
     or new.hora         is distinct from old.hora
     or new.duracion_min is distinct from old.duracion_min then
      raise exception 'Solo un administrador puede modificar esos datos de la tarea';
    end if;
  end if;
  new.creado_por := old.creado_por;
  if new.estado = 'completada' and old.estado <> 'completada' then
    new.completada_en := now();
  elsif new.estado <> 'completada' then
    new.completada_en := null;
  end if;
  new.actualizado := now();
  return new;
end $$;

-- Repetición: crea la siguiente tarea con sus etiquetas, recordatorios y subtareas
create or replace function public.repetir_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  paso  interval;
  base  date;
  nuevo uuid;
begin
  if new.estado = 'completada' and old.estado <> 'completada' and new.repetir <> 'no' then
    paso := case new.repetir when 'diaria' then interval '1 day' when 'semanal' then interval '7 days'
                             when 'mensual' then interval '1 month' else interval '1 year' end;
    base := coalesce(new.fecha_limite, current_date);
    perform set_config('app.repeticion', '1', true);
    insert into public.tareas (proyecto_id, seccion_id, parent_id, titulo, descripcion, asignado_a, creado_por,
                               prioridad, fecha_limite, fecha_inicio, hora, duracion_min, repetir)
    values (new.proyecto_id, new.seccion_id, new.parent_id, new.titulo, new.descripcion, new.asignado_a, new.creado_por,
            new.prioridad, (base + paso)::date,
            case when new.fecha_inicio is not null then (new.fecha_inicio + paso)::date end,
            new.hora, new.duracion_min, new.repetir)
    returning id into nuevo;
    -- subtareas (vuelven a quedar pendientes)
    insert into public.tareas (proyecto_id, seccion_id, parent_id, titulo, descripcion, asignado_a, creado_por, prioridad)
    select s.proyecto_id, s.seccion_id, nuevo, s.titulo, s.descripcion, s.asignado_a, s.creado_por, s.prioridad
    from public.tareas s where s.parent_id = new.id;
    perform set_config('app.repeticion', '0', true);
    insert into public.tarea_etiquetas (tarea_id, etiqueta_id)
      select nuevo, etiqueta_id from public.tarea_etiquetas where tarea_id = new.id;
    insert into public.recordatorios (tarea_id, en, creado_por)
      select nuevo, en + paso, creado_por from public.recordatorios where tarea_id = new.id;
    new.repetir := 'no';
  end if;
  return new;
end $$;

-- Avisos: asignación inmediata; recordatorios se recalculan con la tabla recordatorios
create or replace function public.encolar_notificaciones()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  quien text;
  cuando text := case when new.fecha_limite is not null
                      then ' · vence ' || to_char(new.fecha_limite, 'DD/MM') || coalesce(' ' || to_char(new.hora, 'HH24:MI'), '')
                      else '' end;
begin
  if new.asignado_a is not null
     and (tg_op = 'INSERT' or old.asignado_a is distinct from new.asignado_a)
     and new.asignado_a is distinct from auth.uid()
     and coalesce(current_setting('app.repeticion', true), '0') <> '1' then
    select nombre into quien from public.perfiles where id = auth.uid();
    insert into public.notificaciones (usuario_id, tarea_id, tipo, titulo, cuerpo)
    values (new.asignado_a, new.id, 'asignacion', 'Nueva tarea asignada',
            new.titulo || cuando || coalesce(' · de ' || quien, ''));
  end if;
  if tg_op = 'UPDATE' and (old.asignado_a is distinct from new.asignado_a or old.estado is distinct from new.estado
       or old.titulo is distinct from new.titulo or old.fecha_limite is distinct from new.fecha_limite
       or old.hora is distinct from new.hora) then
    perform public.reprogramar_recordatorios(new.id);
  end if;
  return new;
end $$;

create or replace function public.recordatorio_cambio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform public.reprogramar_recordatorios(coalesce(new.tarea_id, old.tarea_id));
  return null;
end $$;
drop trigger if exists despues_recordatorio on public.recordatorios;
create trigger despues_recordatorio
  after insert or update or delete on public.recordatorios
  for each row execute function public.recordatorio_cambio();

-- Pasar el recordatorio único de v2 a la tabla nueva (una sola vez)
insert into public.recordatorios (tarea_id, en, creado_por)
select t.id, t.recordatorio_en, t.creado_por from public.tareas t
where t.recordatorio_en is not null
  and not exists (select 1 from public.recordatorios r where r.tarea_id = t.id and r.en = t.recordatorio_en);
update public.tareas set recordatorio_en = null where recordatorio_en is not null;

-- ---------------------------------------------------------------------
-- 6. HISTORIAL DE ACTIVIDAD (automático)
-- ---------------------------------------------------------------------
create or replace function public.registrar_actividad_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n text;
begin
  if tg_op = 'INSERT' then
    insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
    values (new.proyecto_id, new.id,
            case when coalesce(current_setting('app.repeticion', true), '0') = '1' then 'programó la repetición'
                 when new.parent_id is null then 'creó la tarea' else 'creó la subtarea' end, new.titulo);
  elsif tg_op = 'DELETE' then
    -- si se está borrando el proyecto completo, no se registra cada tarea
    if old.proyecto_id is null or exists (select 1 from public.proyectos where id = old.proyecto_id) then
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (old.proyecto_id, null, 'eliminó la tarea', old.titulo);
    end if;
    return old;
  else
    if old.estado is distinct from new.estado then
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (new.proyecto_id, new.id, case new.estado when 'completada' then 'completó' when 'en_progreso' then 'marcó en progreso' else 'reabrió' end, new.titulo);
    end if;
    if old.asignado_a is distinct from new.asignado_a then
      select nombre into n from public.perfiles where id = new.asignado_a;
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (new.proyecto_id, new.id, 'asignó a ' || coalesce(n, 'nadie'), new.titulo);
    end if;
    if old.fecha_limite is distinct from new.fecha_limite then
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (new.proyecto_id, new.id, 'cambió la fecha a ' || coalesce(to_char(new.fecha_limite, 'DD/MM/YYYY'), 'sin fecha'), new.titulo);
    end if;
    if old.titulo is distinct from new.titulo then
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (new.proyecto_id, new.id, 'renombró', old.titulo || ' → ' || new.titulo);
    end if;
    if old.seccion_id is distinct from new.seccion_id then
      select nombre into n from public.secciones where id = new.seccion_id;
      insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
      values (new.proyecto_id, new.id, 'movió a ' || coalesce(n, 'sin fase'), new.titulo);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists despues_tarea_actividad on public.tareas;
create trigger despues_tarea_actividad
  after insert or update or delete on public.tareas
  for each row execute function public.registrar_actividad_tarea();

create or replace function public.registrar_actividad_comentario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.actividad (proyecto_id, tarea_id, accion, detalle)
  select t.proyecto_id, t.id, case when new.archivo_nombre is not null or new.foto_path is not null then 'adjuntó un archivo' else 'comentó' end,
         left(coalesce(nullif(new.texto, ''), new.archivo_nombre, 'foto'), 120)
  from public.tareas t where t.id = new.tarea_id;
  return new;
end $$;
drop trigger if exists despues_comentario_actividad on public.comentarios;
create trigger despues_comentario_actividad
  after insert on public.comentarios
  for each row execute function public.registrar_actividad_comentario();

-- ---------------------------------------------------------------------
-- 7. SEGURIDAD (RLS)
-- ---------------------------------------------------------------------
alter table public.calendario_tokens enable row level security;
alter table public.etiquetas         enable row level security;
alter table public.tarea_etiquetas   enable row level security;
alter table public.filtros           enable row level security;
alter table public.recordatorios     enable row level security;
alter table public.actividad         enable row level security;
alter table public.plantillas        enable row level security;

-- Invitados no crean tareas
drop policy if exists tareas_crear on public.tareas;
create policy tareas_crear on public.tareas for insert to authenticated
  with check (
    not public.es_invitado() and (
      public.es_admin()
      or (creado_por = auth.uid() and asignado_a = auth.uid()
          and (proyecto_id is null or public.puede_ver_proyecto(proyecto_id))))
  );

drop policy if exists cal_propio on public.calendario_tokens;
create policy cal_propio on public.calendario_tokens for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

drop policy if exists etiquetas_ver on public.etiquetas;
drop policy if exists etiquetas_crear on public.etiquetas;
drop policy if exists etiquetas_editar on public.etiquetas;
drop policy if exists etiquetas_borrar on public.etiquetas;
create policy etiquetas_ver    on public.etiquetas for select to authenticated using (true);
create policy etiquetas_crear  on public.etiquetas for insert to authenticated with check (not public.es_invitado());
create policy etiquetas_editar on public.etiquetas for update to authenticated using (creado_por = auth.uid() or public.es_admin());
create policy etiquetas_borrar on public.etiquetas for delete to authenticated using (creado_por = auth.uid() or public.es_admin());

drop policy if exists te_ver on public.tarea_etiquetas;
drop policy if exists te_poner on public.tarea_etiquetas;
drop policy if exists te_quitar on public.tarea_etiquetas;
create policy te_ver    on public.tarea_etiquetas for select to authenticated using (public.puede_ver_tarea(tarea_id));
create policy te_poner  on public.tarea_etiquetas for insert to authenticated with check (public.puede_editar_tarea(tarea_id));
create policy te_quitar on public.tarea_etiquetas for delete to authenticated using (public.puede_editar_tarea(tarea_id));

drop policy if exists filtros_propios on public.filtros;
create policy filtros_propios on public.filtros for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

drop policy if exists rec_ver on public.recordatorios;
drop policy if exists rec_poner on public.recordatorios;
drop policy if exists rec_quitar on public.recordatorios;
create policy rec_ver    on public.recordatorios for select to authenticated using (public.puede_ver_tarea(tarea_id));
create policy rec_poner  on public.recordatorios for insert to authenticated with check (public.puede_editar_tarea(tarea_id));
create policy rec_quitar on public.recordatorios for delete to authenticated using (public.puede_editar_tarea(tarea_id));

drop policy if exists act_ver on public.actividad;
create policy act_ver on public.actividad for select to authenticated
  using (public.es_admin() or usuario_id = auth.uid()
         or (tarea_id is not null and public.puede_ver_tarea(tarea_id))
         or (tarea_id is null and proyecto_id is not null and public.puede_ver_proyecto(proyecto_id)));

drop policy if exists plantillas_ver on public.plantillas;
drop policy if exists plantillas_admin on public.plantillas;
create policy plantillas_ver   on public.plantillas for select to authenticated using (not public.es_invitado());
create policy plantillas_admin on public.plantillas for all    to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists respaldos_admin on storage.objects;
create policy respaldos_admin on storage.objects for select to authenticated
  using (bucket_id = 'respaldos' and public.es_admin());

-- Permisos de API
grant select, insert, update, delete on public.calendario_tokens, public.etiquetas, public.tarea_etiquetas,
  public.filtros, public.recordatorios, public.plantillas to authenticated;
grant select on public.actividad to authenticated;
grant execute on function public.es_invitado(), public.puede_editar_tarea(uuid) to authenticated;
-- La Edge Function (calendario ICS y respaldos) lee todo con service_role
grant usage on schema public to service_role;
grant select on all tables in schema public to service_role;
grant delete on public.actividad to service_role;

-- Tiempo real
do $$ begin
  begin alter publication supabase_realtime add table public.etiquetas;       exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tarea_etiquetas; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.filtros;         exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.plantillas;      exception when duplicate_object then null; end;
end $$;
