-- Tareas: lo que apuntas (a mano o dictándolo a Siri con un atajo) para que no se te olvide.
-- Cada persona tiene las suyas. Solo se tocan por funciones; la clave de voz se guarda cifrada (hash) y solo sirve para tareas.
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  texto text not null,
  tipo text,                 -- cierre | visita | factura | pedido | null
  client_id uuid,
  vence date,
  origen text not null default 'app',   -- app | voz
  creada timestamptz not null default now(),
  hecha_at timestamptz
);
create index if not exists tareas_user on public.tareas (user_id, hecha_at, creada desc);
create table if not exists public.tareas_claves (
  user_id uuid primary key,
  hash text not null unique,
  creada timestamptz not null default now(),
  usada_at timestamptz
);
alter table public.tareas enable row level security;
alter table public.tareas_claves enable row level security;
revoke all on public.tareas, public.tareas_claves from anon, authenticated;

create or replace function public._txt_norm(t text) returns text language sql immutable set search_path to '' as $f$
  select btrim(regexp_replace(regexp_replace(lower(translate(coalesce(t, ''), 'áàäâéèëêíìïîóòöôúùüûñçÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇ', 'aaaaeeeeiiiioooouuuuncaaaaeeeeiiiioooouuuunc')), '[^a-z0-9]+', ' ', 'g'), '\s+', ' ', 'g'))
$f$;

-- Palabras que sirven para reconocer una tienda o una tarea (fuera las genéricas)
create or replace function public._txt_claves(t text) returns text[] language sql immutable set search_path to '' as $f$
  select coalesce(array_agg(distinct w), '{}') from unnest(string_to_array(public._txt_norm(t), ' ')) w
   where length(w) >= 4 and w not in ('libreria','llibreria','papeleria','papereria','estanco','kiosco','quiosco','expendeduria','carlin','tienda','bazar','regalos',
     'para','pero','como','esta','este','estos','estas','desde','hasta','entre','sobre','tiene','tienen','quiere','quieren','piden','pide','pedir','dice','dicen','llama','llamar','llamado',
     'dias','semana','semanas','manana','hecha','hecho','tarea','apunta','apuntar','recordar','recuerda','cuando','donde','porque','favor','necesita','necesitan','tarjetas','factura','facturas')
$f$;

create or replace function public._tarea_crear(p_uid uuid, p_texto text, p_origen text)
returns public.tareas language plpgsql security definer set search_path to '' as $f$
declare v_t text := btrim(regexp_replace(coalesce(p_texto, ''), '\s+', ' ', 'g')); n text; v_tipo text; v_vence date; v_cli uuid; m text[]; k int;
  hoy date := (now() at time zone 'Europe/Madrid')::date; r public.tareas;
begin
  if length(v_t) < 2 then raise exception 'Tarea vacía'; end if;
  v_t := upper(left(v_t, 1)) || substr(left(v_t, 300), 2);
  n := ' ' || public._txt_norm(v_t) || ' ';
  v_tipo := case when n ~ ' (cierra|cierran|cerrar|cierre|traspas[a-z]*|jubil[a-z]*) ' then 'cierre'
                 when n ~ ' (factura|facturas|reenvi[a-z]*) ' then 'factura'
                 when n ~ ' (tarjetas|pedido|navidad|mas genero|mas producto) ' then 'pedido'
                 when n ~ ' (reponer|reposicion|reponga|pasar|pase|pases|visita|visitar|recuento|recontar) ' then 'visita' end;
  -- Fecha: «mañana», «pasado mañana», «en 15 días», «en dos semanas», «en un mes»
  m := regexp_match(n, ' en (\d+|un|una|dos|tres|cuatro|cinco|seis|siete|ocho|diez|quince|veinte|treinta) (dia|dias|semana|semanas|mes|meses) ');
  if m is not null then
    k := case m[1] when 'un' then 1 when 'una' then 1 when 'dos' then 2 when 'tres' then 3 when 'cuatro' then 4 when 'cinco' then 5 when 'seis' then 6 when 'siete' then 7
                   when 'ocho' then 8 when 'diez' then 10 when 'quince' then 15 when 'veinte' then 20 when 'treinta' then 30 else least(m[1]::int, 730) end;
    v_vence := case when m[2] like 'dia%' then hoy + k when m[2] like 'semana%' then hoy + 7 * k else (hoy + make_interval(months => k))::date end;
  elsif n ~ ' pasado manana ' then v_vence := hoy + 2;
  elsif n ~ ' manana ' and n !~ ' (por|de) la manana ' then v_vence := hoy + 1;
  elsif n ~ ' hoy ' then v_vence := hoy;
  end if;
  -- Tienda: la única cuyo nombre encaja mejor con lo dictado (si hay empate o ninguna, se guarda sin tienda)
  select x.id into v_cli from (
    select c.id, (select count(*) from unnest(public._txt_claves(coalesce(c.commercial_name, c.legal_name))) w where n like '% ' || w || ' %') pts
      from public.clients c
     where c.user_id = p_uid or c.user_id in (select mb.owner_id from public.app_members mb where mb.user_id = p_uid)
  ) x where x.pts > 0
   order by x.pts desc limit 1;
  if v_cli is not null and (select count(*) from (
      select (select count(*) from unnest(public._txt_claves(coalesce(c.commercial_name, c.legal_name))) w where n like '% ' || w || ' %') pts
        from public.clients c where c.user_id = p_uid or c.user_id in (select mb.owner_id from public.app_members mb where mb.user_id = p_uid)) y
      where y.pts = (select count(*) from unnest(public._txt_claves((select coalesce(c2.commercial_name, c2.legal_name) from public.clients c2 where c2.id = v_cli))) w where n like '% ' || w || ' %')) > 1
  then v_cli := null; end if;
  insert into public.tareas (user_id, texto, tipo, client_id, vence, origen) values (p_uid, v_t, v_tipo, v_cli, v_vence, p_origen) returning * into r;
  return r;
end $f$;

-- Puerta de voz: el atajo del iPhone manda la clave y lo dictado. «Hecha …» da por hecha la tarea que mejor encaje.
create or replace function public.tarea_voz(p_clave text, p_texto text)
returns text language plpgsql security definer set search_path to '' as $f$
declare v_uid uuid; n text; r public.tareas; v_cli text; v_resp text; v_id uuid; v_n int; v_txt text; resto text;
begin
  select k.user_id into v_uid from public.tareas_claves k where k.hash = encode(sha256(convert_to(coalesce(p_clave, ''), 'UTF8')), 'hex');
  if v_uid is null then return 'La clave no vale. Crea una nueva en Ajustes, Tareas por voz.'; end if;
  update public.tareas_claves set usada_at = now() where user_id = v_uid;
  n := public._txt_norm(p_texto);
  if length(n) < 2 then return 'No te he entendido. Repítelo.'; end if;
  if n ~ '^(hecha|hecho|hechas|terminada|terminado|completada|completado|lista|listo|ya esta|ya he|ya hice|he hecho|tachar|tacha|borra|borrar|quita|quitar)( |$)' then
    resto := regexp_replace(n, '^(hecha|hecho|hechas|terminada|terminado|completada|completado|lista|listo|ya esta|ya he|ya hice|he hecho|tachar|tacha|borra|borrar|quita|quitar) ?(la |lo |el |de |tarea )*', '');
    select count(*) into v_n from public.tareas t where t.user_id = v_uid and t.hecha_at is null;
    if v_n = 0 then return 'No tienes tareas pendientes.'; end if;
    select x.id, x.texto into v_id, v_txt from (
      select t.id, t.texto, (select count(*) from unnest(public._txt_claves(resto) || string_to_array(resto, ' ')) w where length(w) >= 4 and ' ' || public._txt_norm(t.texto || ' ' || coalesce((select coalesce(c.commercial_name, c.legal_name) from public.clients c where c.id = t.client_id), '')) || ' ' like '% ' || w || ' %') pts
        from public.tareas t where t.user_id = v_uid and t.hecha_at is null) x
     where x.pts > 0 order by x.pts desc, x.id limit 1;
    if v_id is null then
      if v_n = 1 and resto = '' then select t.id, t.texto into v_id, v_txt from public.tareas t where t.user_id = v_uid and t.hecha_at is null;
      else return 'No sé cuál. Tienes ' || v_n || ' pendientes. Dime alguna palabra de la tarea, por ejemplo el nombre de la tienda.'; end if;
    end if;
    update public.tareas set hecha_at = now() where id = v_id;
    return 'Hecha: ' || v_txt || '. Te quedan ' || (v_n - 1) || '.';
  end if;
  r := public._tarea_crear(v_uid, p_texto, 'voz');
  select coalesce(c.commercial_name, c.legal_name) into v_cli from public.clients c where c.id = r.client_id;
  v_resp := 'Apuntado' || case when v_cli is not null then ' en ' || v_cli else '' end
    || case when r.vence is not null then ', para el ' || extract(day from r.vence)::int || ' de ' || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from r.vence)::int] else '' end || '.';
  return v_resp;
end $f$;

create or replace function public.tareas_ver()
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'texto', t.texto, 'tipo', t.tipo, 'client_id', t.client_id,
      'cliente', (select coalesce(c.commercial_name, c.legal_name) from public.clients c where c.id = t.client_id),
      'vence', t.vence, 'origen', t.origen, 'creada', t.creada, 'hecha_at', t.hecha_at)
      order by (t.hecha_at is not null), t.vence nulls last, t.creada desc), '[]'::jsonb)
    from public.tareas t where t.user_id = auth.uid() and (t.hecha_at is null or t.hecha_at > now() - interval '24 hours')
$f$;
create or replace function public.tarea_crear(p_texto text)
returns uuid language plpgsql security definer set search_path to '' as $f$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  return (public._tarea_crear(auth.uid(), p_texto, 'app')).id;
end $f$;
create or replace function public.tarea_marcar(p_id uuid, p_hecha boolean)
returns void language sql security definer set search_path to '' as $f$
  update public.tareas set hecha_at = case when p_hecha then now() end where id = p_id and user_id = auth.uid()
$f$;
create or replace function public.tarea_borrar(p_id uuid)
returns void language sql security definer set search_path to '' as $f$
  delete from public.tareas where id = p_id and user_id = auth.uid()
$f$;
-- Clave de voz: se enseña una sola vez al crearla; crear otra anula la anterior
create or replace function public.tareas_clave_nueva()
returns text language plpgsql security definer set search_path to '' as $f$
declare v text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  insert into public.tareas_claves (user_id, hash) values (auth.uid(), encode(sha256(convert_to(v, 'UTF8')), 'hex'))
    on conflict (user_id) do update set hash = excluded.hash, creada = now(), usada_at = null;
  return v;
end $f$;
create or replace function public.tareas_clave_quitar()
returns void language sql security definer set search_path to '' as $f$
  delete from public.tareas_claves where user_id = auth.uid()
$f$;
create or replace function public.tareas_clave_estado()
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce((select jsonb_build_object('activa', true, 'creada', k.creada, 'usada_at', k.usada_at) from public.tareas_claves k where k.user_id = auth.uid()), jsonb_build_object('activa', false))
$f$;

revoke all on function public._txt_norm(text), public._txt_claves(text), public._tarea_crear(uuid, text, text), public.tarea_voz(text, text), public.tareas_ver(), public.tarea_crear(text),
  public.tarea_marcar(uuid, boolean), public.tarea_borrar(uuid), public.tareas_clave_nueva(), public.tareas_clave_quitar(), public.tareas_clave_estado() from public, anon, authenticated;
grant execute on function public.tareas_ver(), public.tarea_crear(text), public.tarea_marcar(uuid, boolean), public.tarea_borrar(uuid),
  public.tareas_clave_nueva(), public.tareas_clave_quitar(), public.tareas_clave_estado() to authenticated;
grant execute on function public.tarea_voz(text, text) to anon, authenticated;
