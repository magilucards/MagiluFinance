-- Rutas fijas y mapa de tiendas.
--   clients.lat / lng / geo_src  → posición de la tienda en el mapa (direccion = por su dirección, zona = aproximada por población, manual = colocada a mano)
--   rutas_fijas / rutas_fijas_tiendas → rutas guardadas; una tienda está como mucho en una ruta. Sin acceso directo: todo por funciones.
--   rutas.fija_id → la ruta de un día que sale de una ruta fija (cuenta como pasada de esa ruta)
-- Funciones: rutas_fijas_panel(), ruta_fija_guardar(), ruta_fija_borrar(), tiendas_situar(), ruta_vincular_fija()
-- Vuelta atrás:
--   drop function if exists public.rutas_fijas_panel(), public.ruta_fija_guardar(uuid, text, int, text, uuid[]), public.ruta_fija_borrar(uuid), public.tiendas_situar(jsonb), public.ruta_vincular_fija(uuid, uuid), public._rf_ev(uuid), public.tienda_ficha_guardar(uuid, text, text);
--   alter table public.rutas drop column if exists fija_id; drop table if exists public.rutas_fijas_tiendas, public.rutas_fijas;
--   alter table public.clients drop column if exists lat, drop column if exists lng, drop column if exists geo_src, drop column if exists ruta_notas;

alter table public.clients add column if not exists lat double precision, add column if not exists lng double precision,
  add column if not exists geo_src text check (geo_src in ('direccion', 'zona', 'manual'));
alter table public.clients add column if not exists ruta_notas text check (ruta_notas is null or length(ruta_notas) <= 1000);   -- notas de ruta: mercadillo los martes, dónde aparcar…

create table if not exists public.rutas_fijas (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  nombre text not null check (length(btrim(nombre)) between 1 and 60),
  cada_dias int not null default 90 check (cada_dias between 7 and 365),
  color text not null default '#1558d0' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index if not exists rutas_fijas_owner on public.rutas_fijas (owner_id);
create table if not exists public.rutas_fijas_tiendas (
  ruta_id uuid not null references public.rutas_fijas(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  orden int not null,
  primary key (ruta_id, client_id));
create unique index if not exists rutas_fijas_tiendas_una on public.rutas_fijas_tiendas (client_id);
alter table public.rutas_fijas enable row level security;
alter table public.rutas_fijas_tiendas enable row level security;
revoke all on public.rutas_fijas, public.rutas_fijas_tiendas from public, anon, authenticated;
alter table public.rutas add column if not exists fija_id uuid references public.rutas_fijas(id) on delete set null;

-- Días en que se tocó cada tienda: entrega, recuento o visita marcada en la ruta del día (una visita sin recuento también cuenta)
create or replace function public._rf_ev(p_uid uuid)
returns table (client_id uuid, dia date) language sql stable security definer set search_path to '' as $function$
  select d.client_id, d.delivery_date from public.deposits d where d.user_id = p_uid and d.delivery_date is not null
  union select d.client_id, d.recount_date from public.deposits d where d.user_id = p_uid and d.recount_date is not null
  union select rp.client_id, (rp.hecho_at at time zone 'Europe/Madrid')::date from public.ruta_paradas rp join public.rutas r on r.id = rp.ruta_id
        where r.owner_id = p_uid and rp.hecho_at is not null
$function$;
revoke all on function public._rf_ev(uuid) from public, anon, authenticated;

create or replace function public.rutas_fijas_panel()
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_hoy date := (now() at time zone 'Europe/Madrid')::date; v_t jsonb; v_r jsonb;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'nombre', coalesce(nullif(btrim(c.commercial_name), ''), c.legal_name, '(sin nombre)'),
      'ciudad', coalesce(btrim(c.city), ''), 'cp', coalesce(btrim(c.postal_code), ''), 'direccion', coalesce(btrim(c.address), ''), 'provincia', coalesce(btrim(c.province), ''),
      'lat', c.lat, 'lng', c.lng, 'geo', c.geo_src,
      'pago', case when c.payment_method = 'remesa_sepa' then 'remesa' when c.payment_method in ('efectivo', 'transferencia') then c.payment_method
                   else (select d.payment_method from public.deposits d where d.client_id = c.id and d.user_id = v_uid and d.status = 'facturado' and d.payment_method is not null
                         order by d.invoice_date desc nulls last limit 1) end,
      'ult', (select max(e.dia) from public._rf_ev(v_uid) e where e.client_id = c.id),
      'abierto', exists (select 1 from public.deposits d where d.client_id = c.id and d.user_id = v_uid and d.status = 'abierto'),
      'ruta', (select t.ruta_id from public.rutas_fijas_tiendas t where t.client_id = c.id),
      -- ficha de la tienda en el mapa
      'telefono', coalesce(btrim(c.phone), ''), 'notas', coalesce(c.ruta_notas, ''), 'pago_ficha', c.payment_method,
      'rec', (select jsonb_build_object('dia', v.recount_date, 'base', round(v.base, 2)) from public.v_deposit_totals v
               where v.user_id = v_uid and v.client_id = c.id and v.status in ('recontado', 'facturado') and v.recount_date is not null
               order by v.recount_date desc limit 1),
      'dep', (select jsonb_build_object('id', v.id, 'dia', v.delivery_date, 'valor', round(v.valor_deposito, 2)) from public.v_deposit_totals v
               where v.user_id = v_uid and v.client_id = c.id and v.status = 'abierto' order by v.delivery_date desc limit 1)
    ) order by coalesce(nullif(btrim(c.commercial_name), ''), c.legal_name)), '[]'::jsonb) into v_t
  from public.clients c where c.user_id = v_uid and c.is_client and c.is_active;
  select coalesce(jsonb_agg(x.j order by x.prox nulls first, x.nombre), '[]'::jsonb) into v_r from (
    select f.nombre, q.ultima + f.cada_dias prox, jsonb_build_object('id', f.id, 'nombre', f.nombre, 'cada_dias', f.cada_dias, 'color', f.color,
        'tiendas', coalesce((select jsonb_agg(t.client_id order by t.orden) from public.rutas_fijas_tiendas t where t.ruta_id = f.id), '[]'::jsonb),
        'ultima', q.ultima, 'proxima', q.ultima + f.cada_dias, 'faltan', (q.ultima + f.cada_dias) - v_hoy) j
    from public.rutas_fijas f
    left join lateral (
      select max(z.dia) ultima from (
        -- una pasada: el día en que se tocaron al menos 3 tiendas de la ruta (o el 40 % si es corta)…
        select e.dia from public._rf_ev(v_uid) e join public.rutas_fijas_tiendas t on t.client_id = e.client_id and t.ruta_id = f.id
        group by e.dia having count(distinct e.client_id) >= greatest(1, least(3, ceil((select count(*) from public.rutas_fijas_tiendas t2 where t2.ruta_id = f.id) * 0.4)::int))
        -- …o el día en que se hizo una ruta del día sacada de esta ruta fija
        union all select r.fecha from public.rutas r where r.fija_id = f.id and r.owner_id = v_uid
               and exists (select 1 from public.ruta_paradas rp where rp.ruta_id = r.id and rp.hecho_at is not null)
      ) z where z.dia <= v_hoy) q on true
    where f.owner_id = v_uid) x;
  return jsonb_build_object('hoy', v_hoy, 'tiendas', v_t, 'rutas', v_r);
end $function$;

create or replace function public.ruta_fija_guardar(p_id uuid, p_nombre text, p_cada int, p_color text, p_tiendas uuid[])
returns uuid language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_id uuid := p_id; v_n int := coalesce(array_length(p_tiendas, 1), 0);
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if length(btrim(coalesce(p_nombre, ''))) = 0 then raise exception 'Ponle nombre a la ruta'; end if;
  if v_n = 0 then raise exception 'La ruta no tiene tiendas'; end if;
  if v_n > 40 then raise exception 'Una ruta admite 40 tiendas como mucho'; end if;
  if (select count(*) from public.clients c where c.id = any(p_tiendas) and c.user_id = v_uid) <> (select count(distinct x) from unnest(p_tiendas) x) then
    raise exception 'Hay una tienda que no es de tu espacio' using errcode = '42501';
  end if;
  if v_id is null then
    insert into public.rutas_fijas (owner_id, nombre, cada_dias, color) values (v_uid, btrim(p_nombre), coalesce(p_cada, 90), coalesce(p_color, '#1558d0')) returning id into v_id;
  else
    update public.rutas_fijas set nombre = btrim(p_nombre), cada_dias = coalesce(p_cada, cada_dias), color = coalesce(p_color, color), updated_at = now()
     where id = v_id and owner_id = v_uid;
    if not found then raise exception 'Esa ruta no existe' using errcode = '42501'; end if;
  end if;
  -- una tienda está en una sola ruta: al ponerla aquí sale de donde estuviera
  delete from public.rutas_fijas_tiendas t using public.rutas_fijas f where f.id = t.ruta_id and f.owner_id = v_uid and (t.ruta_id = v_id or t.client_id = any(p_tiendas));
  insert into public.rutas_fijas_tiendas (ruta_id, client_id, orden)
    select v_id, x.id, min(x.ord)::int from unnest(p_tiendas) with ordinality x(id, ord) group by x.id;
  -- las rutas que se hayan quedado vacías al moverles tiendas se borran
  delete from public.rutas_fijas f where f.owner_id = v_uid and not exists (select 1 from public.rutas_fijas_tiendas t where t.ruta_id = f.id);
  return v_id;
end $function$;

create or replace function public.ruta_fija_borrar(p_id uuid)
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  delete from public.rutas_fijas where id = p_id and owner_id = auth.uid();
  if not found then raise exception 'Esa ruta no existe' using errcode = '42501'; end if;
end $function$;

-- Coloca tiendas en el mapa: [{id, lat, lng, src}]. Una posición puesta a mano no se pisa con una automática.
create or replace function public.tiendas_situar(p jsonb)
returns int language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_n int;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 1000 then raise exception 'Datos no válidos'; end if;
  update public.clients c set lat = (x->>'lat')::double precision, lng = (x->>'lng')::double precision, geo_src = x->>'src'
    from jsonb_array_elements(p) x
   where c.id = (x->>'id')::uuid and c.user_id = v_uid
     and (x->>'lat')::double precision between -90 and 90 and (x->>'lng')::double precision between -180 and 180
     and x->>'src' in ('direccion', 'zona', 'manual')
     and (x->>'src' = 'manual' or c.geo_src is distinct from 'manual');
  get diagnostics v_n = row_count; return v_n;
end $function$;

-- Ficha de la tienda desde el mapa: forma de pago y notas de ruta
create or replace function public.tienda_ficha_guardar(p_id uuid, p_pago text, p_notas text)
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if p_pago is not null and p_pago not in ('efectivo', 'remesa_sepa', 'transferencia', 'pendiente_revisar') then raise exception 'Forma de pago no válida'; end if;
  update public.clients c set payment_method = coalesce(p_pago, c.payment_method), ruta_notas = nullif(btrim(left(coalesce(p_notas, ''), 1000)), ''), updated_at = now()
   where c.id = p_id and c.user_id = auth.uid();
  if not found then raise exception 'Esa tienda no es de tu espacio' using errcode = '42501'; end if;
end $function$;
revoke all on function public.tienda_ficha_guardar(uuid, text, text) from public, anon;
grant execute on function public.tienda_ficha_guardar(uuid, text, text) to authenticated;

create or replace function public.ruta_vincular_fija(p_ruta uuid, p_fija uuid)
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  update public.rutas r set fija_id = p_fija where r.id = p_ruta and r.owner_id = auth.uid()
     and (p_fija is null or exists (select 1 from public.rutas_fijas f where f.id = p_fija and f.owner_id = auth.uid()));
end $function$;

revoke all on function public.rutas_fijas_panel(), public.ruta_fija_guardar(uuid, text, int, text, uuid[]), public.ruta_fija_borrar(uuid), public.tiendas_situar(jsonb), public.ruta_vincular_fija(uuid, uuid) from public, anon;
grant execute on function public.rutas_fijas_panel(), public.ruta_fija_guardar(uuid, text, int, text, uuid[]), public.ruta_fija_borrar(uuid), public.tiendas_situar(jsonb), public.ruta_vincular_fija(uuid, uuid) to authenticated;
