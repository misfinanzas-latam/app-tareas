-- =====================================================================
--  APP DE TAREAS — Esquema para Supabase
--  Cómo usar: Supabase → SQL Editor → New query → pegar todo → Run
--  Se puede ejecutar más de una vez sin romper nada.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. TABLAS
-- ---------------------------------------------------------------------

-- Perfil de cada usuario (se crea solo al registrarse)
create table if not exists public.perfiles (
  id        uuid primary key references auth.users(id) on delete cascade,
  email     text,
  nombre    text not null default '',
  rol       text not null default 'miembro' check (rol in ('admin','miembro')),
  creado    timestamptz not null default now()
);

-- Proyectos (obras, restaurantes, clientes, etc.)
create table if not exists public.proyectos (
  id          uuid primary key default gen_random_uuid(),
  nombre      text not null,
  descripcion text default '',
  color       text not null default '#4f46e5',
  archivado   boolean not null default false,
  creado_por  uuid references public.perfiles(id) on delete set null,
  creado      timestamptz not null default now()
);

-- Tareas
create table if not exists public.tareas (
  id            uuid primary key default gen_random_uuid(),
  proyecto_id   uuid references public.proyectos(id) on delete cascade,  -- null = "Bandeja"
  titulo        text not null,
  descripcion   text default '',
  asignado_a    uuid references public.perfiles(id) on delete set null,
  creado_por    uuid references public.perfiles(id) on delete set null default auth.uid(),
  prioridad     smallint not null default 4 check (prioridad between 1 and 4), -- 1 = urgente
  fecha_limite  date,
  estado        text not null default 'pendiente'
                check (estado in ('pendiente','en_progreso','completada')),
  completada_en timestamptz,
  creado        timestamptz not null default now(),
  actualizado   timestamptz not null default now()
);
create index if not exists tareas_asignado_idx on public.tareas(asignado_a);
create index if not exists tareas_proyecto_idx on public.tareas(proyecto_id);

-- Comentarios (con foto opcional)
create table if not exists public.comentarios (
  id        uuid primary key default gen_random_uuid(),
  tarea_id  uuid not null references public.tareas(id) on delete cascade,
  autor_id  uuid references public.perfiles(id) on delete set null default auth.uid(),
  texto     text not null default '',
  foto_path text,                       -- ruta dentro del bucket "fotos"
  creado    timestamptz not null default now()
);
create index if not exists comentarios_tarea_idx on public.comentarios(tarea_id);

-- ---------------------------------------------------------------------
-- 2. FUNCIONES DE APOYO (permisos)
-- ---------------------------------------------------------------------

create or replace function public.es_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and rol = 'admin');
$$;

-- ¿El usuario actual puede ver esta tarea?
create or replace function public.puede_ver_tarea(tid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or exists (
    select 1 from public.tareas t
    where t.id = tid and (t.asignado_a = auth.uid() or t.creado_por = auth.uid())
  );
$$;

-- ¿El usuario actual puede ver este proyecto? (admin, o tiene tareas en él)
create or replace function public.puede_ver_proyecto(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.es_admin() or exists (
    select 1 from public.tareas t
    where t.proyecto_id = pid and (t.asignado_a = auth.uid() or t.creado_por = auth.uid())
  );
$$;

-- ---------------------------------------------------------------------
-- 3. TRIGGERS
-- ---------------------------------------------------------------------

-- 3a. Crear perfil al registrarse. El PRIMER usuario queda como admin.
create or replace function public.crear_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, email, nombre, rol)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'nombre',''), split_part(new.email,'@',1)),
    case when not exists (select 1 from public.perfiles) then 'admin' else 'miembro' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario
  after insert on auth.users
  for each row execute function public.crear_perfil();

-- 3b. Solo un admin puede cambiar roles
create or replace function public.proteger_perfil()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() nulo = cambio hecho desde el panel/SQL de Supabase: se permite
  if new.rol is distinct from old.rol and auth.uid() is not null and not public.es_admin() then
    raise exception 'Solo un administrador puede cambiar roles';
  end if;
  if new.rol = 'miembro' and old.rol = 'admin'
     and (select count(*) from public.perfiles where rol = 'admin') <= 1 then
    raise exception 'Debe quedar al menos un administrador';
  end if;
  new.id := old.id;  new.email := old.email;
  return new;
end $$;

drop trigger if exists antes_editar_perfil on public.perfiles;
create trigger antes_editar_perfil
  before update on public.perfiles
  for each row execute function public.proteger_perfil();

-- 3c. Un miembro solo puede cambiar el ESTADO de una tarea que le asignaron
--     (si la creó él mismo, puede editarla completa). Marca fecha de completado.
create or replace function public.proteger_tarea()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.es_admin() and old.creado_por is distinct from auth.uid() then
    if  new.titulo       is distinct from old.titulo
     or new.descripcion  is distinct from old.descripcion
     or new.asignado_a   is distinct from old.asignado_a
     or new.proyecto_id  is distinct from old.proyecto_id
     or new.prioridad    is distinct from old.prioridad
     or new.fecha_limite is distinct from old.fecha_limite then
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

drop trigger if exists antes_editar_tarea on public.tareas;
create trigger antes_editar_tarea
  before update on public.tareas
  for each row execute function public.proteger_tarea();

-- ---------------------------------------------------------------------
-- 4. SEGURIDAD POR FILAS (RLS)
-- ---------------------------------------------------------------------
alter table public.perfiles    enable row level security;
alter table public.proyectos   enable row level security;
alter table public.tareas      enable row level security;
alter table public.comentarios enable row level security;

-- PERFILES: todos los usuarios ven la lista (para poder asignar);
--           cada quien edita su nombre; el admin edita a todos.
drop policy if exists perfiles_ver    on public.perfiles;
drop policy if exists perfiles_editar on public.perfiles;
create policy perfiles_ver    on public.perfiles for select to authenticated using (true);
create policy perfiles_editar on public.perfiles for update to authenticated
  using (id = auth.uid() or public.es_admin())
  with check (id = auth.uid() or public.es_admin());

-- PROYECTOS: admin gestiona; miembros ven los proyectos donde tienen tareas.
drop policy if exists proyectos_ver      on public.proyectos;
drop policy if exists proyectos_crear    on public.proyectos;
drop policy if exists proyectos_editar   on public.proyectos;
drop policy if exists proyectos_eliminar on public.proyectos;
create policy proyectos_ver      on public.proyectos for select to authenticated using (public.puede_ver_proyecto(id));
create policy proyectos_crear    on public.proyectos for insert to authenticated with check (public.es_admin());
create policy proyectos_editar   on public.proyectos for update to authenticated using (public.es_admin()) with check (public.es_admin());
create policy proyectos_eliminar on public.proyectos for delete to authenticated using (public.es_admin());

-- TAREAS
drop policy if exists tareas_ver      on public.tareas;
drop policy if exists tareas_crear    on public.tareas;
drop policy if exists tareas_editar   on public.tareas;
drop policy if exists tareas_eliminar on public.tareas;
create policy tareas_ver on public.tareas for select to authenticated
  using (public.es_admin() or asignado_a = auth.uid() or creado_por = auth.uid());
-- Admin crea cualquier tarea; un miembro solo tareas personales (asignadas a sí mismo)
create policy tareas_crear on public.tareas for insert to authenticated
  with check (
    public.es_admin()
    or (creado_por = auth.uid() and asignado_a = auth.uid()
        and (proyecto_id is null or public.puede_ver_proyecto(proyecto_id)))
  );
create policy tareas_editar on public.tareas for update to authenticated
  using (public.es_admin() or asignado_a = auth.uid() or creado_por = auth.uid())
  with check (public.es_admin() or asignado_a = auth.uid() or creado_por = auth.uid());
create policy tareas_eliminar on public.tareas for delete to authenticated
  using (public.es_admin() or creado_por = auth.uid());

-- COMENTARIOS
drop policy if exists comentarios_ver      on public.comentarios;
drop policy if exists comentarios_crear    on public.comentarios;
drop policy if exists comentarios_eliminar on public.comentarios;
create policy comentarios_ver on public.comentarios for select to authenticated
  using (public.puede_ver_tarea(tarea_id));
create policy comentarios_crear on public.comentarios for insert to authenticated
  with check (autor_id = auth.uid() and public.puede_ver_tarea(tarea_id));
create policy comentarios_eliminar on public.comentarios for delete to authenticated
  using (autor_id = auth.uid() or public.es_admin());

-- ---------------------------------------------------------------------
-- 5. ALMACENAMIENTO DE FOTOS (bucket privado "fotos")
--    Ruta de cada foto: <id_tarea>/<archivo>.jpg
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('fotos', 'fotos', false)
on conflict (id) do nothing;

drop policy if exists fotos_ver    on storage.objects;
drop policy if exists fotos_subir  on storage.objects;
drop policy if exists fotos_borrar on storage.objects;
create policy fotos_ver on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and public.puede_ver_tarea(((storage.foldername(name))[1])::uuid));
create policy fotos_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and public.puede_ver_tarea(((storage.foldername(name))[1])::uuid));
create policy fotos_borrar on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (owner = auth.uid() or public.es_admin()));

-- ---------------------------------------------------------------------
-- 5b. PERMISOS DE ACCESO A LA API (necesarios si el proyecto no los da
--     automáticamente). La seguridad real la siguen haciendo las reglas RLS.
-- ---------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on public.perfiles, public.proyectos,
      public.tareas, public.comentarios to authenticated;
grant execute on function public.es_admin(), public.puede_ver_tarea(uuid),
      public.puede_ver_proyecto(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- 6. TIEMPO REAL (la lista se actualiza sola en todos los dispositivos)
-- ---------------------------------------------------------------------
do $$
begin
  begin alter publication supabase_realtime add table public.tareas;      exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.comentarios; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.proyectos;   exception when duplicate_object then null; end;
end $$;

-- ---------------------------------------------------------------------
-- 7. SI YA TENÍAS USUARIOS ANTES DE CORRER ESTE SCRIPT
--    (crea sus perfiles; el más antiguo queda como admin)
-- ---------------------------------------------------------------------
insert into public.perfiles (id, email, nombre, rol)
select u.id, u.email, coalesce(nullif(u.raw_user_meta_data->>'nombre',''), split_part(u.email,'@',1)),
       case when row_number() over (order by u.created_at) = 1
             and not exists (select 1 from public.perfiles where rol = 'admin')
            then 'admin' else 'miembro' end
from auth.users u
on conflict (id) do nothing;
