-- Ejecutar en Supabase SQL Editor. No contiene usuarios, contraseñas ni datos operativos.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','consultar')),
  display_name text not null,
  created_at timestamptz not null default now()
);
create table public.dashboard_versions (
  id uuid primary key default gen_random_uuid(),
  plant text not null default '0713' check (plant='0713'),
  snapshot_path text not null,
  source_name text not null,
  source_type text not null,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  restored_from uuid references public.dashboard_versions(id)
);
create table public.dashboard_state (
  plant text primary key check (plant='0713'),
  version_id uuid references public.dashboard_versions(id)
);
insert into public.dashboard_state(plant) values ('0713');
create table public.import_jobs (
  id uuid primary key default gen_random_uuid(),
  plant text not null default '0713' check (plant='0713'),
  owner_id uuid not null references public.profiles(id),
  source_type text not null check (source_type in ('bw','zindii','observations','weekly','monthly','yields','pbix')),
  source_name text not null,
  original_path text not null unique,
  snapshot_path text,
  status text not null default 'uploaded' check (status in ('uploaded','processing','prepared','published','failed')),
  base_version uuid references public.dashboard_versions(id),
  report jsonb,
  error text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
alter table public.dashboard_versions enable row level security;
alter table public.dashboard_state enable row level security;
alter table public.import_jobs enable row level security;
create policy profile_self on public.profiles for select to authenticated using (id=auth.uid());
create policy published_read on public.dashboard_versions for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid()));
create policy state_read on public.dashboard_state for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid()));
create policy job_admin_read on public.import_jobs for select to authenticated
  using (exists(select 1 from public.profiles where id=auth.uid() and role='admin'));
-- No se permite escribir roles, versiones, estado o trabajos desde el navegador.
revoke all on public.profiles,public.dashboard_versions,public.dashboard_state,public.import_jobs from anon,authenticated;
grant select on public.profiles,public.dashboard_versions,public.dashboard_state,public.import_jobs to authenticated;
grant all on public.profiles,public.dashboard_versions,public.dashboard_state,public.import_jobs to service_role;

insert into storage.buckets(id,name,public,file_size_limit)
values ('chivacoa-private','chivacoa-private',false,10485760)
on conflict(id) do update set public=false,file_size_limit=10485760;
-- Sin políticas públicas en storage.objects. La API crea URLs firmadas, temporales,
-- después de verificar Supabase Auth y el perfil. No se expone service_role al navegador.

create function public.publish_import(p_job uuid,p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare j public.import_jobs; s public.dashboard_state; v public.dashboard_versions;
begin
  if not exists(select 1 from public.profiles where id=p_user and role='admin') then raise exception 'Administrador requerido'; end if;
  select * into s from public.dashboard_state where plant='0713' for update;
  select * into j from public.import_jobs where id=p_job and owner_id=p_user and plant='0713' for update;
  if j.id is null or j.status<>'prepared' or j.created_at<now()-interval '1 hour' then raise exception 'Borrador vencido o no preparado'; end if;
  if s.version_id is distinct from j.base_version then raise exception 'Se publicó otra versión. Vuelve a cargar y validar'; end if;
  if j.snapshot_path is null then raise exception 'Falta el corte validado'; end if;
  insert into public.dashboard_versions(snapshot_path,source_name,source_type,created_by)
    values(j.snapshot_path,j.source_name,j.source_type,p_user) returning * into v;
  update public.dashboard_state set version_id=v.id where plant='0713';
  update public.import_jobs set status='published' where id=j.id;
  return jsonb_build_object('version',v.id,'publishedAt',v.created_at,'source',v.source_name,'sourceType',v.source_type);
end $$;
create function public.restore_dashboard(p_version uuid,p_user uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare previous public.dashboard_versions; v public.dashboard_versions;
begin
  if not exists(select 1 from public.profiles where id=p_user and role='admin') then raise exception 'Administrador requerido'; end if;
  perform 1 from public.dashboard_state where plant='0713' for update;
  select * into previous from public.dashboard_versions where id=p_version and plant='0713';
  if previous.id is null then raise exception 'Versión inexistente'; end if;
  insert into public.dashboard_versions(snapshot_path,source_name,source_type,created_by,restored_from)
    values(previous.snapshot_path,'Restauración: '||previous.source_name,'restore',p_user,previous.id) returning * into v;
  -- Un snapshot restaurado reutiliza el objeto privado anterior, no se duplica el dato.
  update public.dashboard_state set version_id=v.id where plant='0713';
  return jsonb_build_object('version',v.id,'publishedAt',v.created_at,'source',v.source_name,'sourceType','restore');
end $$;
revoke all on function public.publish_import(uuid,uuid),public.restore_dashboard(uuid,uuid) from public,anon,authenticated;
grant execute on function public.publish_import(uuid,uuid),public.restore_dashboard(uuid,uuid) to service_role;

create function public.bootstrap_dashboard(p_snapshot text,p_user uuid) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare current_version uuid; new_version uuid;
begin
  if not exists(select 1 from public.profiles where id=p_user and role='admin') then raise exception 'Administrador requerido'; end if;
  select version_id into current_version from public.dashboard_state where plant='0713' for update;
  if current_version is not null then raise exception 'La carga inicial ya existe; usa el panel'; end if;
  if p_snapshot not like 'snapshots/%' then raise exception 'Ruta inválida'; end if;
  insert into public.dashboard_versions(snapshot_path,source_name,source_type,created_by)
    values(p_snapshot,'Carga inicial privada','bootstrap',p_user) returning id into new_version;
  update public.dashboard_state set version_id=new_version where plant='0713';
  return new_version;
end $$;
revoke all on function public.bootstrap_dashboard(text,uuid) from public,anon,authenticated;
grant execute on function public.bootstrap_dashboard(text,uuid) to service_role;
