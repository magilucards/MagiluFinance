-- Copia de seguridad automática: cada semana se guarda una foto de los datos de cada espacio (las 8 últimas).
-- Vive en este mismo proyecto: protege de borrados y errores, no de perder el proyecto entero (para eso, descárgala desde Ajustes).
create table if not exists public.copias (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  creada timestamptz not null default now(),
  filas integer not null default 0,
  tablas jsonb not null
);
create index if not exists copias_user_creada on public.copias (user_id, creada desc);
alter table public.copias enable row level security;
revoke all on public.copias from anon, authenticated;

create or replace function public._copia_hacer(p_uid uuid)
returns uuid language plpgsql security definer set search_path to '' as $function$
declare t record; v jsonb; v_tablas jsonb := '{}'::jsonb; v_filas int := 0; v_id uuid;
begin
  for t in
    select c.table_name, string_agg(format('x.%I = $1', c.column_name), ' or ') as cond
      from information_schema.columns c join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
     where c.table_schema = 'public' and tb.table_type = 'BASE TABLE' and c.column_name in ('user_id', 'owner_id') and c.data_type = 'uuid'
       and c.table_name not in ('copias', 'audit_log', 'push_subs', 'push_estado', 'dist_admins')
       and c.table_name not like 'arc\_%' and c.table_name not like 'dist\_%'
     group by c.table_name order by c.table_name
  loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x where %s', t.table_name, t.cond) into v using p_uid;
    v_tablas := v_tablas || jsonb_build_object(t.table_name, v); v_filas := v_filas + jsonb_array_length(v);
  end loop;
  select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v from public.ruta_paradas p where p.ruta_id in (select r.id from public.rutas r where r.owner_id = p_uid);
  v_tablas := v_tablas || jsonb_build_object('ruta_paradas', v); v_filas := v_filas + jsonb_array_length(v);
  if v_filas = 0 then return null; end if;
  insert into public.copias (user_id, filas, tablas) values (p_uid, v_filas, v_tablas) returning id into v_id;
  delete from public.copias c where c.user_id = p_uid and c.id not in (select k.id from public.copias k where k.user_id = p_uid order by k.creada desc limit 8);
  return v_id;
end $function$;

create or replace function public._copia_semanal()
returns integer language plpgsql security definer set search_path to '' as $function$
declare u record; n int := 0;
begin
  for u in select s.user_id from public.settings s loop
    begin if public._copia_hacer(u.user_id) is not null then n := n + 1; end if; exception when others then null; end;
  end loop;
  return n;
end $function$;
revoke all on function public._copia_hacer(uuid), public._copia_semanal() from public, anon, authenticated;

-- Lo que ve cada persona: sus copias y la descarga de una
create or replace function public.copias_lista()
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'creada', c.creada, 'filas', c.filas) order by c.creada desc), '[]'::jsonb)
    from public.copias c where c.user_id = auth.uid()
$function$;
create or replace function public.copia_descargar(p_id uuid)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('app', 'Magilu Finance', 'origen', 'copia automática semanal', 'exported_at', c.creada, 'tables', c.tablas)
    from public.copias c where c.id = p_id and c.user_id = auth.uid()
$function$;
revoke all on function public.copias_lista(), public.copia_descargar(uuid) from public, anon;
grant execute on function public.copias_lista(), public.copia_descargar(uuid) to authenticated;

-- Domingos a las 03:17 UTC
select cron.unschedule(jobid) from cron.job where jobname = 'copia-semanal';
select cron.schedule('copia-semanal', '17 3 * * 0', $cron$ select public._copia_semanal(); $cron$);
