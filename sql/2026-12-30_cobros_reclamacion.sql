-- MagiluFinance · 2026-12-30 · Cobros: perseguir las facturas vencidas hasta cobrarlas
--
-- Qué hace
--   · Cada tienda con facturas por transferencia vencidas hace 7 días o más entra en seguimiento.
--   · Avisos por correo desde el Gmail del dueño (lo manda un pequeño programa en su cuenta de Google,
--     ver cobros-gmail.txt): 1.º a los 7 días de vencida, 2.º a los 15, 3.º a los 30 y último aviso a los 45.
--     Entre dos avisos pasan al menos 7 días. Solo de lunes a viernes, de 9 a 14 h (hora de Madrid).
--   · Los tres primeros salen solos. El último aviso (y los siguientes, cada 15 días) esperan a que el dueño
--     los apruebe en la app.
--   · Si la tienda contesta (con o sin justificante), el seguimiento se PARA y se avisa al dueño.
--     Nunca se marca nada como cobrado solo: lo marca el dueño (collect_pending, como en Tesorería).
--   · Las remesas no se persiguen: las cobra el dueño por el banco.
--
-- Tablas (sin acceso directo desde la app; todo pasa por funciones):
--   cobros_config       una fila por dueño: encendido, firma, clave del programa de Gmail (solo su huella)
--   cobros_seguimiento  una fila por tienda en seguimiento: último aviso, pausa, aprobación
--   cobros_eventos      historial: avisos enviados, respuestas, pausas…
-- Funciones de la app (solo el dueño, en su propio espacio):
--   cobros_panel() · cobros_ajustes(activo, firma) · cobros_nueva_clave() · cobros_accion(tienda, acción, días)
--   cobros_borrador(tienda) · cobros_pedir_prueba()
-- Funciones del programa de Gmail (se identifican con la clave, no con sesión):
--   cobros_bot_plan · cobros_bot_reservar · cobros_bot_enviado · cobros_bot_respuesta
--
-- Vuelta atrás:
--   drop function if exists public.cobros_panel(), public.cobros_ajustes(boolean, text), public.cobros_nueva_clave(),
--     public.cobros_accion(uuid, text, int), public.cobros_borrador(uuid), public.cobros_pedir_prueba(),
--     public.cobros_bot_plan(text, text), public.cobros_bot_reservar(text, uuid, int),
--     public.cobros_bot_enviado(text, uuid, boolean, text, text),
--     public.cobros_bot_respuesta(text, uuid, text, text, timestamptz, text, text, int),
--     public._cobros_estado(uuid), public._cobros_texto(uuid, uuid, int), public._cobros_bot_user(text),
--     public._cobros_owner(), public._cobros_eur(numeric);
--   drop table if exists public.cobros_eventos, public.cobros_seguimiento, public.cobros_config;

create table if not exists public.cobros_config (
  user_id       uuid primary key,
  activo        boolean not null default false,
  firma         text,
  bot_key_hash  text,
  bot_email     text,
  bot_last_seen timestamptz,
  prueba        boolean not null default false,
  updated_at    timestamptz not null default now()
);
create table if not exists public.cobros_seguimiento (
  user_id       uuid not null,
  client_id     uuid not null references public.clients(id) on delete cascade,
  paso          int  not null default 0,          -- último aviso enviado (0 = ninguno)
  ultimo_envio  timestamptz,
  inicio        timestamptz,                      -- primer aviso de esta racha
  paso_prev     int,
  envio_prev    timestamptz,
  thread_id     text,
  aprobado      boolean not null default false,   -- el dueño ha aprobado el próximo aviso firme
  avisado_paso  int,                              -- ya se avisó al dueño de que este aviso espera su aprobación
  pausado       boolean not null default false,
  pausa_motivo  text,                             -- 'respuesta' | 'manual'
  pausado_hasta date,
  updated_at    timestamptz not null default now(),
  primary key (user_id, client_id)
);
create table if not exists public.cobros_eventos (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null,
  client_id   uuid not null references public.clients(id) on delete cascade,
  tipo        text not null check (tipo in ('envio','manual','fallo','respuesta','pausa','reanudar','aprobado')),
  paso        int,
  importe     numeric(12,2),
  asunto      text,
  extracto    text,
  adjuntos    int,
  thread_id   text,
  message_id  text,
  created_at  timestamptz not null default now()
);
create unique index if not exists cobros_eventos_msg on public.cobros_eventos (user_id, message_id) where message_id is not null;
create index if not exists cobros_eventos_cliente on public.cobros_eventos (user_id, client_id, created_at desc);

alter table public.cobros_config      enable row level security;
alter table public.cobros_seguimiento enable row level security;
alter table public.cobros_eventos     enable row level security;
revoke all on public.cobros_config, public.cobros_seguimiento, public.cobros_eventos from anon, authenticated;

-- ---------------------------------------------------------------- ayudas internas
create or replace function public._cobros_eur(n numeric) returns text
language sql immutable set search_path to '' as $$
  select replace(to_char(coalesce(n, 0), 'FM999999990.00'), '.', ',') || ' €'
$$;

-- Solo el dueño, y solo dentro de su propio espacio
create or replace function public._cobros_owner() returns uuid
language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if public.space_role() is distinct from 'propio' then
    raise exception 'Cobros solo está disponible en tu propio espacio' using errcode = '42501';
  end if;
  return auth.uid();
end $$;

create or replace function public._cobros_bot_user(p_key text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v uuid;
begin
  if p_key is null or length(p_key) < 32 then raise exception 'Clave no válida' using errcode = '42501'; end if;
  select user_id into v from public.cobros_config
   where bot_key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
  if v is null then raise exception 'Clave no válida' using errcode = '42501'; end if;
  return v;
end $$;

-- Estado de cada tienda con algo vencido hace 7 días o más (transferencia y similares; remesas no)
create or replace function public._cobros_estado(p_user uuid)
returns table (client_id uuid, nombre text, email text, total numeric, dias int, deudas jsonb, ids uuid[],
               paso int, tono int, proxima date, toca boolean, aprobar boolean,
               pausado boolean, pausa_motivo text, pausado_hasta date,
               ultimo_envio timestamptz, inicio timestamptz, thread_id text, avisado_paso int)
language sql stable security definer set search_path to '' as $$
  with hoy as (select (now() at time zone 'Europe/Madrid')::date as d),
  deu as (
    select dp.client_id, p.id, p.amount, p.invoice_date, coalesce(p.expected_date, p.invoice_date) as vence,
           dp.deposit_number, dp.invoice_number, l.name as tienda,
           (select d from hoy) - coalesce(p.expected_date, p.invoice_date) as dias
      from public.pending_collections p
      join public.deposits dp on dp.id = p.deposit_id
      left join public.client_locations l on l.id = dp.location_id
     where p.user_id = p_user and p.status = 'pendiente' and p.payment_method <> 'remesa' and dp.client_id is not null
  ),
  g as (
    select d.client_id, sum(d.amount) as total, max(d.dias) as dias, array_agg(d.id order by d.vence, d.id) as ids,
           jsonb_agg(jsonb_build_object('id', d.id, 'importe', d.amount, 'fecha', d.invoice_date, 'vence', d.vence,
                     'dias', d.dias, 'deposito', d.deposit_number, 'factura', d.invoice_number, 'tienda', d.tienda)
                     order by d.vence, d.id) as deudas
      from deu d where d.dias >= 7 group by d.client_id
  ),
  x as (
    select g.*, coalesce(s.paso, 0) as paso0, s.ultimo_envio, s.inicio, s.thread_id, s.avisado_paso,
           coalesce(s.aprobado, false) as aprobado,
           (coalesce(s.pausado, false) and (s.pausado_hasta is null or s.pausado_hasta > (select d from hoy))) as en_pausa,
           s.pausa_motivo, s.pausado_hasta,
           case when g.dias >= 45 then 5 when g.dias >= 30 then 3 when g.dias >= 15 then 2 else 1 end as tope,
           (s.ultimo_envio at time zone 'Europe/Madrid')::date as ult
      from g left join public.cobros_seguimiento s on s.user_id = p_user and s.client_id = g.client_id
  ),
  y as (
    select x.*, least(x.paso0 + 1, x.tope) as tono,
           case when x.ult is null then (select d from hoy)
                when x.paso0 >= 4 then x.ult + 15
                else least(x.ult + 15, greatest(x.ult + 7,
                       (select d from hoy) - x.dias + (array[7, 15, 30, 45])[x.paso0 + 1])) end as proxima
      from x
  )
  select y.client_id,
         coalesce(nullif(btrim(c.commercial_name), ''), c.legal_name, '(sin nombre)'),
         nullif(lower(btrim(regexp_replace(coalesce(c.email, ''), '[,;\s]+', ',', 'g'), ', ')), ''),
         y.total, y.dias, y.deudas, y.ids, y.paso0, y.tono, y.proxima,
         (not y.en_pausa and y.proxima <= (select d from hoy)),
         (y.tono >= 4 and not y.aprobado),
         y.en_pausa, case when y.en_pausa then y.pausa_motivo end, case when y.en_pausa then y.pausado_hasta end,
         y.ultimo_envio, y.inicio, y.thread_id, y.avisado_paso
    from y join public.clients c on c.id = y.client_id
$$;

-- Texto del aviso (asunto y cuerpo) según el tono: 1 amable · 2 segundo · 3 tercero · 4 último aviso · 5 seguimiento
create or replace function public._cobros_texto(p_user uuid, p_client uuid, p_tono int) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  e record; s record; cfg record; d jsonb;
  v_emp text; v_firma text; v_lista text := ''; v_pago text := ''; v_cab text; v_fin text; v_asunto text;
  v_una boolean; v_iban text;
begin
  select * into e from public._cobros_estado(p_user) t where t.client_id = p_client;
  if e.client_id is null then return null; end if;
  select * into s from public.settings where user_id = p_user;
  select * into cfg from public.cobros_config where user_id = p_user;
  v_emp := coalesce(nullif(btrim(s.company_legal_name), ''), 'Magilu');
  v_firma := coalesce(nullif(btrim(cfg.firma), ''), v_emp);
  v_una := jsonb_array_length(e.deudas) = 1;

  for d in select * from jsonb_array_elements(e.deudas) loop
    v_lista := v_lista || '· ' || case when d->>'factura' is not null then 'Factura ' || (d->>'factura') || ' del ' else 'Factura del ' end
      || to_char((d->>'fecha')::date, 'DD/MM/YYYY')
      || case when d->>'deposito' is not null then ' (depósito n.º ' || (d->>'deposito') || ')' else '' end
      || case when d->>'tienda' is not null then ' · ' || (d->>'tienda') else '' end
      || ': ' || public._cobros_eur((d->>'importe')::numeric) || E'\n';
  end loop;
  if not v_una then v_lista := v_lista || 'Total pendiente: ' || public._cobros_eur(e.total) || E'\n'; end if;

  v_iban := upper(regexp_replace(coalesce(s.creditor_iban, ''), '\s', '', 'g'));
  if v_iban <> '' then
    v_pago := E'Datos para la transferencia:\nIBAN: ' || btrim(regexp_replace(v_iban, '(.{4})', '\1 ', 'g'))
      || E'\nTitular: ' || v_emp || E'\nConcepto: ' || e.nombre || E'\n';
  end if;
  if nullif(btrim(s.bizum_phone), '') is not null then
    v_pago := v_pago || 'También puedes pagar por Bizum al ' || btrim(s.bizum_phone) || E'.\n';
  end if;

  if p_tono <= 1 then
    v_asunto := 'Recordatorio de pago · ' || v_emp;
    v_cab := E'Hola:\n\nTe escribo por si se ha pasado: tenemos pendiente de recibir el pago de '
      || case when v_una then 'esta factura' else 'estas facturas' end || E':\n\n';
    v_fin := E'Si ya lo has pagado, contesta a este correo con el justificante de la transferencia y lo dejamos resuelto.\n\nMuchas gracias.';
  elsif p_tono = 2 then
    v_asunto := 'Segundo recordatorio de pago · ' || v_emp;
    v_cab := E'Hola:\n\nTe escribimos de nuevo porque seguimos sin recibir el pago de '
      || case when v_una then 'esta factura, que lleva ' else 'estas facturas. La más antigua lleva ' end
      || e.dias || E' días vencida:\n\n';
    v_fin := E'Te agradecemos que hagas la transferencia estos días. Si ya está hecha, contesta a este correo con el justificante. Y si hay algún problema con la factura, dínoslo y lo vemos.\n\nGracias.';
  elsif p_tono = 3 then
    v_asunto := 'Tercer aviso de pago · ' || v_emp;
    v_cab := E'Hola:\n\nEs el tercer aviso que te enviamos. '
      || case when v_una then 'Esta factura sigue sin pagar y lleva ' else 'Estas facturas siguen sin pagar y la más antigua lleva ' end
      || e.dias || E' días vencida:\n\n';
    v_fin := E'Necesitamos que hagas el pago en los próximos 5 días o que nos contestes hoy con la fecha en la que lo vas a hacer. Si ya está pagado, envíanos el justificante contestando a este correo.\n\nGracias.';
  elsif p_tono = 4 then
    v_asunto := 'Último aviso de pago · ' || v_emp;
    v_cab := E'Hola:\n\nTe hemos enviado varios recordatorios sin respuesta. Este es el último aviso antes de reclamar la deuda. Importe pendiente, vencido hace '
      || e.dias || E' días:\n\n';
    v_fin := E'Si en 7 días no hemos recibido el pago o una propuesta de pago por tu parte, reclamaremos la deuda por la vía que corresponda. En ese caso nos reservamos el derecho a exigir además los intereses de demora y la indemnización por costes de cobro que establece la Ley 3/2004, de medidas de lucha contra la morosidad en las operaciones comerciales.\n\nSi ya has pagado, envíanos el justificante contestando a este correo.';
  else
    v_asunto := 'Deuda pendiente de pago · ' || v_emp;
    v_cab := E'Hola:\n\nSeguimos sin recibir el pago ni una respuesta a nuestros avisos anteriores. La deuda sigue pendiente y lleva '
      || e.dias || E' días vencida:\n\n';
    v_fin := E'Te pedimos que la pagues o que contactes con nosotros hoy mismo. Mantenemos la reserva de reclamar los intereses de demora y los costes de cobro de la Ley 3/2004.\n\nSi ya has pagado, envíanos el justificante contestando a este correo.';
  end if;

  return jsonb_build_object('asunto', v_asunto,
    'cuerpo', v_cab || v_lista || E'\n' || v_pago || case when v_pago <> '' then E'\n' else '' end || v_fin || E'\n\n' || v_firma,
    'tono', p_tono, 'total', e.total);
end $$;

-- ---------------------------------------------------------------- funciones de la app
create or replace function public.cobros_panel() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner(); cfg record; v_deudores jsonb; v_rem jsonb;
begin
  -- Tiendas que ya no deben nada vencido: fuera del seguimiento (la próxima deuda empieza de cero)
  delete from public.cobros_seguimiento s
   where s.user_id = v_user and not exists (select 1 from public._cobros_estado(v_user) e where e.client_id = s.client_id);

  select * into cfg from public.cobros_config where user_id = v_user;
  select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object('eventos', coalesce((
            select jsonb_agg(to_jsonb(q) order by q.created_at desc) from (
              select ev.tipo, ev.paso, ev.importe, ev.asunto, ev.extracto, ev.adjuntos, ev.thread_id, ev.created_at
                from public.cobros_eventos ev
               where ev.user_id = v_user and ev.client_id = e.client_id
                 and ev.created_at >= coalesce(e.inicio, now()) - interval '1 day'
               order by ev.created_at desc limit 8) q), '[]'::jsonb))
          order by e.pausado desc, e.dias desc), '[]'::jsonb)
    into v_deudores from public._cobros_estado(v_user) e;
  select jsonb_build_object('n', count(*), 'total', coalesce(sum(amount), 0)) into v_rem
    from public.pending_collections where user_id = v_user and status = 'pendiente' and payment_method = 'remesa';

  return jsonb_build_object(
    'activo', coalesce(cfg.activo, false),
    'firma', cfg.firma,
    'tiene_clave', cfg.bot_key_hash is not null,
    'conectado', coalesce(cfg.bot_last_seen > now() - interval '3 hours', false),
    'bot_email', cfg.bot_email, 'bot_last_seen', cfg.bot_last_seen,
    'hoy', (now() at time zone 'Europe/Madrid')::date,
    'deudores', v_deudores, 'remesas', v_rem);
end $$;

create or replace function public.cobros_ajustes(p_activo boolean, p_firma text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner();
begin
  insert into public.cobros_config as c (user_id, activo, firma)
  values (v_user, coalesce(p_activo, false), nullif(btrim(left(p_firma, 120)), ''))
  on conflict (user_id) do update set activo = coalesce(p_activo, c.activo),
    firma = case when p_firma is null then c.firma else nullif(btrim(left(p_firma, 120)), '') end, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Clave nueva para el programa de Gmail. Solo se enseña esta vez; la anterior deja de valer.
create or replace function public.cobros_nueva_clave() returns text
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner(); v_key text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into public.cobros_config as c (user_id, bot_key_hash)
  values (v_user, encode(extensions.digest(v_key, 'sha256'), 'hex'))
  on conflict (user_id) do update set bot_key_hash = excluded.bot_key_hash, bot_last_seen = null, bot_email = null, updated_at = now();
  return v_key;
end $$;

create or replace function public.cobros_pedir_prueba() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner();
begin
  update public.cobros_config set prueba = true, updated_at = now() where user_id = v_user and bot_key_hash is not null;
  if not found then raise exception 'Primero conecta tu Gmail'; end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cobros_borrador(p_client uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner(); v_tono int;
begin
  select tono into v_tono from public._cobros_estado(v_user) where client_id = p_client;
  if v_tono is null then raise exception 'Esta tienda no tiene nada vencido'; end if;
  return public._cobros_texto(v_user, p_client, v_tono);
end $$;

-- pausar (p_dias: nº de días, o sin fecha si es null) · reanudar · aprobar · manual (lo he enviado yo, p. ej. por WhatsApp)
create or replace function public.cobros_accion(p_client uuid, p_accion text, p_dias int default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner(); e record; v_hoy date := (now() at time zone 'Europe/Madrid')::date;
begin
  select * into e from public._cobros_estado(v_user) t where t.client_id = p_client;
  if e.client_id is null then raise exception 'Esta tienda no tiene nada vencido'; end if;
  insert into public.cobros_seguimiento (user_id, client_id) values (v_user, p_client) on conflict do nothing;

  if p_accion = 'pausar' then
    update public.cobros_seguimiento set pausado = true, pausa_motivo = 'manual',
           pausado_hasta = case when p_dias between 1 and 365 then v_hoy + p_dias end, updated_at = now()
     where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo, extracto)
    values (v_user, p_client, 'pausa', case when p_dias between 1 and 365 then 'Hasta el ' || to_char(v_hoy + p_dias, 'DD/MM/YYYY') else 'Sin fecha' end);
  elsif p_accion = 'reanudar' then
    update public.cobros_seguimiento set pausado = false, pausa_motivo = null, pausado_hasta = null, updated_at = now()
     where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo) values (v_user, p_client, 'reanudar');
  elsif p_accion = 'aprobar' then
    update public.cobros_seguimiento set aprobado = true, updated_at = now() where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo, paso) values (v_user, p_client, 'aprobado', e.tono);
  elsif p_accion = 'manual' then
    update public.cobros_seguimiento set paso = e.tono, ultimo_envio = now(), inicio = coalesce(inicio, now()),
           aprobado = false, updated_at = now()
     where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo, paso, importe) values (v_user, p_client, 'manual', e.tono, e.total);
  else
    raise exception 'Acción no válida';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- funciones del programa de Gmail
-- Qué hay que enviar ahora, qué remitentes hay que vigilar y de qué hay que avisar al dueño
create or replace function public.cobros_bot_plan(p_key text, p_email text default null) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare
  v_user uuid := public._cobros_bot_user(p_key); cfg record;
  v_ahora timestamp := now() at time zone 'Europe/Madrid';
  v_horario boolean; v_enviar jsonb := '[]'::jsonb; v_vigilar jsonb; v_aprobar jsonb; v_prueba jsonb; e record;
begin
  update public.cobros_config set bot_last_seen = now(), bot_email = coalesce(nullif(left(p_email, 200), ''), bot_email)
   where user_id = v_user returning * into cfg;
  delete from public.cobros_seguimiento s
   where s.user_id = v_user and not exists (select 1 from public._cobros_estado(v_user) t where t.client_id = s.client_id);

  v_horario := extract(isodow from v_ahora) between 1 and 5 and extract(hour from v_ahora) between 9 and 13;
  if cfg.activo and v_horario then
    for e in select * from public._cobros_estado(v_user) t where t.toca and not t.aprobar and t.email is not null order by t.dias desc limit 40 loop
      v_enviar := v_enviar || (public._cobros_texto(v_user, e.client_id, e.tono)
                    || jsonb_build_object('client_id', e.client_id, 'para', e.email, 'nombre', e.nombre));
    end loop;
  end if;

  -- Respuestas: cualquier correo de una tienda en seguimiento desde su primer aviso
  select coalesce(jsonb_agg(jsonb_build_object('client_id', t.client_id, 'nombre', t.nombre, 'email', m.em,
           'desde', floor(extract(epoch from greatest(t.inicio, now() - interval '30 days')))::bigint)), '[]'::jsonb)
    into v_vigilar
    from public._cobros_estado(v_user) t cross join lateral unnest(string_to_array(t.email, ',')) as m(em)
   where t.inicio is not null and t.email is not null and m.em like '%@%';

  -- Avisos firmes que esperan aprobación (se avisa una vez por aviso)
  select coalesce(jsonb_agg(jsonb_build_object('nombre', t.nombre, 'total', t.total, 'dias', t.dias)), '[]'::jsonb)
    into v_aprobar from public._cobros_estado(v_user) t
   where cfg.activo and t.toca and t.aprobar and t.avisado_paso is distinct from t.tono;
  update public.cobros_seguimiento s set avisado_paso = t.tono
    from public._cobros_estado(v_user) t
   where cfg.activo and s.user_id = v_user and s.client_id = t.client_id and t.toca and t.aprobar and t.avisado_paso is distinct from t.tono;
  insert into public.cobros_seguimiento (user_id, client_id, avisado_paso)
  select v_user, t.client_id, t.tono from public._cobros_estado(v_user) t
   where cfg.activo and t.toca and t.aprobar and t.avisado_paso is distinct from t.tono
  on conflict do nothing;

  if cfg.prueba then
    update public.cobros_config set prueba = false where user_id = v_user;
    select public._cobros_texto(v_user, t.client_id, t.tono) || jsonb_build_object('nombre', t.nombre) into v_prueba
      from public._cobros_estado(v_user) t order by t.dias desc limit 1;
    v_prueba := coalesce(v_prueba, jsonb_build_object('asunto', 'Cobros Magilu', 'nombre', 'ninguna tienda',
      'cuerpo', 'La conexión funciona. Ahora mismo no hay ninguna factura vencida que reclamar.'));
  end if;

  return jsonb_build_object('activo', cfg.activo, 'enviar', v_enviar, 'vigilar', v_vigilar, 'aprobar', v_aprobar, 'prueba', v_prueba);
end $$;

-- Antes de enviar: aparta el aviso para que no pueda salir dos veces. Devuelve true si se puede enviar.
create or replace function public.cobros_bot_reservar(p_key text, p_client uuid, p_tono int) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_bot_user(p_key); e record;
begin
  perform pg_advisory_xact_lock(hashtextextended('cobros:' || v_user::text || ':' || p_client::text, 0));
  if not coalesce((select activo from public.cobros_config where user_id = v_user), false) then return false; end if;
  select * into e from public._cobros_estado(v_user) t where t.client_id = p_client;
  if e.client_id is null or not e.toca or e.aprobar or e.tono <> p_tono then return false; end if;
  insert into public.cobros_seguimiento as s (user_id, client_id, paso, ultimo_envio, inicio, paso_prev, envio_prev)
  values (v_user, p_client, p_tono, now(), now(), 0, null)
  on conflict (user_id, client_id) do update set paso_prev = s.paso, envio_prev = s.ultimo_envio,
    paso = p_tono, ultimo_envio = now(), inicio = coalesce(s.inicio, now()), aprobado = false, updated_at = now();
  return true;
end $$;

-- Después de enviar: guarda el resultado. Si falló, se deshace la reserva y se reintenta en la próxima pasada.
create or replace function public.cobros_bot_enviado(p_key text, p_client uuid, p_ok boolean, p_thread text default null, p_error text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_bot_user(p_key); s record; e record;
begin
  select * into s from public.cobros_seguimiento where user_id = v_user and client_id = p_client;
  if s.client_id is null then return jsonb_build_object('ok', false); end if;
  select * into e from public._cobros_estado(v_user) t where t.client_id = p_client;
  if p_ok then
    update public.cobros_seguimiento set thread_id = coalesce(nullif(left(p_thread, 100), ''), thread_id), updated_at = now()
     where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo, paso, importe, thread_id)
    values (v_user, p_client, 'envio', s.paso, e.total, nullif(left(p_thread, 100), ''));
  else
    update public.cobros_seguimiento set paso = coalesce(paso_prev, 0), ultimo_envio = envio_prev,
           inicio = case when envio_prev is null then null else inicio end, updated_at = now()
     where user_id = v_user and client_id = p_client;
    insert into public.cobros_eventos (user_id, client_id, tipo, paso, extracto)
    values (v_user, p_client, 'fallo', s.paso, left(coalesce(p_error, 'Error al enviar'), 300));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Un correo de la tienda: se guarda (una sola vez por mensaje) y el seguimiento se para hasta que el dueño decida
create or replace function public.cobros_bot_respuesta(p_key text, p_client uuid, p_message_id text, p_thread text,
  p_fecha timestamptz, p_asunto text, p_extracto text, p_adjuntos int) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_bot_user(p_key); v_id uuid;
begin
  if p_message_id is null or p_message_id = '' then raise exception 'Falta el mensaje'; end if;
  if not exists (select 1 from public.cobros_seguimiento where user_id = v_user and client_id = p_client and inicio is not null) then
    return jsonb_build_object('nuevo', false);
  end if;
  insert into public.cobros_eventos (user_id, client_id, tipo, asunto, extracto, adjuntos, thread_id, message_id, created_at)
  values (v_user, p_client, 'respuesta', left(p_asunto, 200), left(p_extracto, 500), greatest(coalesce(p_adjuntos, 0), 0),
          left(p_thread, 100), left(p_message_id, 100), coalesce(p_fecha, now()))
  on conflict (user_id, message_id) where message_id is not null do nothing
  returning id into v_id;
  if v_id is null then return jsonb_build_object('nuevo', false); end if;
  update public.cobros_seguimiento set pausado = true, pausa_motivo = 'respuesta', pausado_hasta = null, updated_at = now()
   where user_id = v_user and client_id = p_client;
  return jsonb_build_object('nuevo', true);
end $$;

-- ---------------------------------------------------------------- permisos
revoke all on function public._cobros_eur(numeric), public._cobros_owner(), public._cobros_bot_user(text),
  public._cobros_estado(uuid), public._cobros_texto(uuid, uuid, int) from public, anon, authenticated;
revoke all on function public.cobros_panel(), public.cobros_ajustes(boolean, text), public.cobros_nueva_clave(),
  public.cobros_pedir_prueba(), public.cobros_borrador(uuid), public.cobros_accion(uuid, text, int) from public, anon;
grant execute on function public.cobros_panel(), public.cobros_ajustes(boolean, text), public.cobros_nueva_clave(),
  public.cobros_pedir_prueba(), public.cobros_borrador(uuid), public.cobros_accion(uuid, text, int) to authenticated;
revoke all on function public.cobros_bot_plan(text, text), public.cobros_bot_reservar(text, uuid, int),
  public.cobros_bot_enviado(text, uuid, boolean, text, text),
  public.cobros_bot_respuesta(text, uuid, text, text, timestamptz, text, text, int) from public, authenticated;
grant execute on function public.cobros_bot_plan(text, text), public.cobros_bot_reservar(text, uuid, int),
  public.cobros_bot_enviado(text, uuid, boolean, text, text),
  public.cobros_bot_respuesta(text, uuid, text, text, timestamptz, text, text, int) to anon;
