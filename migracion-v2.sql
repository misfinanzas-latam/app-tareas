-- =====================================================================
--  APP DE TAREAS — Migración v2
--  Proyectos (datos, miembros, fases), programación, repetición,
--  recordatorios y cola de notificaciones push.
--  Ejecutar DESPUÉS de esquema.sql. Se puede ejecutar más de una vez.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. PROYECTOS: más datos
-- ---------------------------------------------------------------------
alter table public.proyectos add column if not exists cliente        text default '';
alter table public.proyectos add column if not exists ubicacion      text default '';
alter table public.proyectos add column if not exists responsable_id uuid references public.perfiles(id) on delete set null;
alter table public.proyectos add column if not exists fecha_inicio   date;
alter table public.proyectos add column if not exists fecha_fin      date;
alter table public.proyectos add column if not exists estado         text not null default 'activo';
do $$ begin
  alter table public.proyectos add constraint proyectos_estado_chk check (estado in ('activo','pausado','terminado'));
exception when duplicate_object then null; end $$;

-- Miembros de cada proyecto (ven TODO el proyecto, no solo sus tareas)
create table if not exists public.proyecto_miembros (
  proyecto_id uuid not null references public.proyectos(id) on delete cascade,
  usuario_id  uuid not null references public.perfiles(id)  on delete cascade,
  primary key (proyecto_id, usuario_id)
);

-- Fases / secciones del proyecto
create table if not exists public.secciones (
  id           uuid primary key default gen_random_uuid(),
  proyecto_id  uuid not null references public.proyectos(id) on delete cascade,
  nombre       text not null,
  orden        int  not null default 0,
  fecha_inicio date,
  fecha_fin    date,
  creado       timestamptz not null default now()
);
create index if not exists secciones_proyecto_idx on public.secciones(proyecto_id);

-- ---------------------------------------------------------------------
-- 2. TAREAS: fase, inicio futuro, recordatorio y repetición
-- ---------------------------------------------------------------------
alter table public.tareas add column if not exists seccion_id      uuid references public.secciones(id) on delete set null;
alter table public.tareas add column if not exists fecha_inicio    date;
alter table public.tareas add column if not exists recordatorio_en timestamptz;
alter table public.tareas add column if not exists repetir         text not null default 'no';
do $$ begin
  alter table public.tareas add constraint tareas_repetir_chk check (repetir in ('no','diaria','semanal','mensual','anual'));
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------
-- 3. NOTIFICACIONES PUSH
-- ---------------------------------------------------------------------
create table if not exists public.push_suscripciones (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.perfiles(id) on delete cascade default auth.uid(),
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  dispositivo text,
  creado      timestamptz not null default now()
);

create table if not exists public.notificaciones (
  id          uuid primary key default gen_random_uuid(),
  usuario_id  uuid not null references public.perfiles(id) on delete cascade,
  tarea_id    uuid references public.tareas(id) on delete cascade,
  tipo        text not null,                 -- 'asignacion' | 'recordatorio'
  titulo      text not null,
  cuerpo      text not null default '',
  enviar_en   timestamptz not null default now(),
  enviada_en  timestamptz,
  error       text,
  creado      timestamptz not null default now()
);
create index if not exists notificaciones_pendientes_idx on public.notificaciones(enviar_en) where enviada_en is null;

-- ---------------------------------------------------------------------
-- 4. FUNCIONES DE PERMISOS (actualizadas: incluyen miembros de proyecto)
-- ---------------------------------------------------------------------
create or replace function public.es_miembro(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select pid is not null and exists (
    select 1 from public.proyecto_miembros where proyecto_id = pid and usuario_id = auth.uid());
$$;

create or replace function public.puede_ver_proyecto(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or public.es_miembro(pid) or exists (
    select 1 from public.tareas t
    where t.proyecto_id = pid and (t.asignado_a = auth.uid() or t.creado_por = auth.uid())
  );
$$;

create or replace function public.puede_ver_tarea(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or exists (
    select 1 from public.tareas t
    where t.id = tid and (t.asignado_a = auth.uid() or t.creado_por = auth.uid() or public.es_miembro(t.proyecto_id))
  );
$$;

-- ---------------------------------------------------------------------
-- 5. TRIGGERS
-- ---------------------------------------------------------------------

-- 5a. Protección: un miembro no cambia datos de tareas que no creó
create or replace function public.proteger_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.es_admin() and old.creado_por is distinct from auth.uid() then
    if  new.titulo          is distinct from old.titulo
     or new.descripcion     is distinct from old.descripcion
     or new.asignado_a      is distinct from old.asignado_a
     or new.proyecto_id     is distinct from old.proyecto_id
     or new.prioridad       is distinct from old.prioridad
     or new.fecha_limite    is distinct from old.fecha_limite
     or new.seccion_id      is distinct from old.seccion_id
     or new.fecha_inicio    is distinct from old.fecha_inicio
     or new.recordatorio_en is distinct from old.recordatorio_en
     or new.repetir         is distinct from old.repetir then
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

-- 5b. Repetición: al completar una tarea repetitiva se crea la siguiente
--     (se ejecuta después de 5a por orden alfabético del nombre del trigger)
create or replace function public.repetir_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  paso interval;
  base date;
begin
  if new.estado = 'completada' and old.estado <> 'completada' and new.repetir <> 'no' then
    paso := case new.repetir when 'diaria' then interval '1 day' when 'semanal' then interval '7 days'
                             when 'mensual' then interval '1 month' else interval '1 year' end;
    base := coalesce(new.fecha_limite, current_date);
    perform set_config('app.repeticion', '1', true);
    insert into public.tareas (proyecto_id, seccion_id, titulo, descripcion, asignado_a, creado_por,
                               prioridad, fecha_limite, fecha_inicio, recordatorio_en, repetir)
    values (new.proyecto_id, new.seccion_id, new.titulo, new.descripcion, new.asignado_a, new.creado_por,
            new.prioridad, (base + paso)::date,
            case when new.fecha_inicio is not null then (new.fecha_inicio + paso)::date end,
            case when new.recordatorio_en is not null then new.recordatorio_en + paso end,
            new.repetir);
    perform set_config('app.repeticion', '0', true);
    new.repetir := 'no';   -- la serie continúa en la tarea nueva
  end if;
  return new;
end $$;

drop trigger if exists antes_repetir_tarea on public.tareas;
create trigger antes_repetir_tarea
  before update on public.tareas
  for each row execute function public.repetir_tarea();

-- 5c. Cola de notificaciones: asignación y recordatorio
create or replace function public.encolar_notificaciones()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  destino uuid := coalesce(new.asignado_a, new.creado_por);
  quien   text;
  fecha   text := case when new.fecha_limite is not null then ' · vence ' || to_char(new.fecha_limite, 'DD/MM') else '' end;
begin
  -- Aviso de asignación (no al que se asigna a sí mismo, ni en repeticiones automáticas)
  if new.asignado_a is not null
     and (tg_op = 'INSERT' or old.asignado_a is distinct from new.asignado_a)
     and new.asignado_a is distinct from auth.uid()
     and coalesce(current_setting('app.repeticion', true), '0') <> '1' then
    select nombre into quien from public.perfiles where id = auth.uid();
    insert into public.notificaciones (usuario_id, tarea_id, tipo, titulo, cuerpo)
    values (new.asignado_a, new.id, 'asignacion', 'Nueva tarea asignada',
            new.titulo || fecha || coalesce(' · de ' || quien, ''));
  end if;

  -- Recordatorio: se (re)programa si cambia la hora, el responsable o el estado
  if tg_op = 'INSERT'
     or old.recordatorio_en is distinct from new.recordatorio_en
     or old.asignado_a      is distinct from new.asignado_a
     or old.estado          is distinct from new.estado then
    delete from public.notificaciones where tarea_id = new.id and tipo = 'recordatorio' and enviada_en is null;
    if new.recordatorio_en is not null and new.estado <> 'completada' and destino is not null then
      insert into public.notificaciones (usuario_id, tarea_id, tipo, titulo, cuerpo, enviar_en)
      values (destino, new.id, 'recordatorio', '⏰ Recordatorio', new.titulo || fecha, new.recordatorio_en);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists despues_tarea_notificar on public.tareas;
create trigger despues_tarea_notificar
  after insert or update on public.tareas
  for each row execute function public.encolar_notificaciones();

-- ---------------------------------------------------------------------
-- 6. SEGURIDAD (RLS)
-- ---------------------------------------------------------------------
alter table public.proyecto_miembros  enable row level security;
alter table public.secciones          enable row level security;
alter table public.push_suscripciones enable row level security;
alter table public.notificaciones     enable row level security;

-- Tareas: los miembros del proyecto también las ven
drop policy if exists tareas_ver on public.tareas;
create policy tareas_ver on public.tareas for select to authenticated
  using (public.es_admin() or asignado_a = auth.uid() or creado_por = auth.uid() or public.es_miembro(proyecto_id));

drop policy if exists miembros_ver on public.proyecto_miembros;
drop policy if exists miembros_admin on public.proyecto_miembros;
create policy miembros_ver   on public.proyecto_miembros for select to authenticated using (public.puede_ver_proyecto(proyecto_id));
create policy miembros_admin on public.proyecto_miembros for all    to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists secciones_ver on public.secciones;
drop policy if exists secciones_admin on public.secciones;
create policy secciones_ver   on public.secciones for select to authenticated using (public.puede_ver_proyecto(proyecto_id));
create policy secciones_admin on public.secciones for all    to authenticated using (public.es_admin()) with check (public.es_admin());

drop policy if exists push_propias on public.push_suscripciones;
create policy push_propias on public.push_suscripciones for all to authenticated
  using (usuario_id = auth.uid()) with check (usuario_id = auth.uid());

drop policy if exists notif_propias on public.notificaciones;
create policy notif_propias on public.notificaciones for select to authenticated using (usuario_id = auth.uid());

grant select, insert, update, delete on public.proyecto_miembros, public.secciones, public.push_suscripciones to authenticated;
grant select on public.notificaciones to authenticated;
grant execute on function public.es_miembro(uuid) to authenticated;
-- La Edge Function usa service_role: necesita leer la cola y las suscripciones
grant usage on schema public to service_role;
grant select, insert, update, delete on public.notificaciones, public.push_suscripciones to service_role;

-- Tiempo real para las tablas nuevas
do $$ begin
  begin alter publication supabase_realtime add table public.secciones;         exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.proyecto_miembros; exception when duplicate_object then null; end;
end $$;
