-- Liquidación mensual del colaborador: foto cerrada de sus ventas facturadas del mes, su comisión y si está pagada.
-- Una por dueño, colaborador y mes. Solo el dueño la cierra, la reabre (si no está pagada) y la marca como pagada.
-- El colaborador solo puede leer las suyas. La foto no guarda costes de producto.
create table if not exists public.colab_liquidaciones (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null,
  colab_id uuid not null,
  mes date not null,
  pct numeric not null,
  base numeric not null,
  comision numeric not null,
  iva_pct numeric not null default 0,
  ret_pct numeric not null default 0,
  iva numeric not null default 0,
  retencion numeric not null default 0,
  a_pagar numeric not null,
  ventas jsonb not null default '[]'::jsonb,
  cerrada_at timestamptz not null default now(),
  pagada_el date,
  pago_nota text,
  unique (owner_id, colab_id, mes)
);
alter table public.colab_liquidaciones enable row level security;
revoke all on public.colab_liquidaciones from anon, authenticated;
-- Sin políticas: solo se accede por las funciones de abajo.

create or replace function public.colab_liquidaciones_ver(p_colab uuid default null)
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', l.id, 'mes', l.mes, 'colab', l.colab_id, 'mia', l.colab_id = auth.uid(),
           'pct', l.pct, 'base', l.base, 'comision', l.comision, 'iva_pct', l.iva_pct, 'ret_pct', l.ret_pct,
           'iva', l.iva, 'retencion', l.retencion, 'a_pagar', l.a_pagar, 'ventas', l.ventas,
           'cerrada_at', l.cerrada_at, 'pagada_el', l.pagada_el, 'pago_nota', l.pago_nota) order by l.mes desc), '[]'::jsonb)
    from public.colab_liquidaciones l
   where (l.owner_id = auth.uid() and (p_colab is null or l.colab_id = p_colab))
      or (l.colab_id = auth.uid() and p_colab is null)
$function$;

create or replace function public.colab_liquidar(p_colab uuid, p_mes date, p_iva_pct numeric default 0, p_ret_pct numeric default 0)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_mes date := date_trunc('month', p_mes)::date; v_pct numeric; v_su boolean;
        v_base numeric; v_ventas jsonb; v_com numeric; v_iva numeric; v_ret numeric; v_id uuid;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if not exists (select 1 from public.app_members m where m.user_id = p_colab and m.owner_id = v_uid and m.role = 'depositos') then
    raise exception 'No es colaborador tuyo' using errcode = '42501';
  end if;
  if coalesce(p_iva_pct, 0) < 0 or coalesce(p_iva_pct, 0) > 30 or coalesce(p_ret_pct, 0) < 0 or coalesce(p_ret_pct, 0) > 30 then raise exception 'Porcentaje no válido'; end if;
  if exists (select 1 from public.colab_liquidaciones where owner_id = v_uid and colab_id = p_colab and mes = v_mes) then
    raise exception 'Ese mes ya está liquidado';
  end if;
  select cp.pct into v_pct from public.colab_pagos cp
   where cp.owner_id = v_uid and cp.colab_id = p_colab and cp.mes <= v_mes order by cp.mes desc limit 1;
  if v_pct is null then raise exception 'Fija antes el porcentaje del mes'; end if;
  v_su := exists (select 1 from public.app_members m where m.user_id = v_uid and m.owner_id = p_colab and m.activo and m.role = 'completo');
  select coalesce(round(sum(x.base), 2), 0),
         coalesce(jsonb_agg(jsonb_build_object('dia', x.invoice_date, 'cliente', x.cliente, 'deposito', x.deposit_number,
                                               'base', x.base, 'comision', round(x.base * v_pct / 100, 2))
                            order by x.invoice_date, x.deposit_number), '[]'::jsonb)
    into v_base, v_ventas
    from public._colab_ventas(v_uid, p_colab, v_su) x
   where x.cuenta and x.status = 'facturado' and x.invoice_date >= v_mes and x.invoice_date < (v_mes + interval '1 month')::date;
  v_com := round(v_base * v_pct / 100, 2);
  v_iva := round(v_com * coalesce(p_iva_pct, 0) / 100, 2);
  v_ret := round(v_com * coalesce(p_ret_pct, 0) / 100, 2);
  insert into public.colab_liquidaciones (owner_id, colab_id, mes, pct, base, comision, iva_pct, ret_pct, iva, retencion, a_pagar, ventas)
  values (v_uid, p_colab, v_mes, v_pct, v_base, v_com, coalesce(p_iva_pct, 0), coalesce(p_ret_pct, 0), v_iva, v_ret, v_com + v_iva - v_ret, v_ventas)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

create or replace function public.colab_liquidacion_pagar(p_id uuid, p_fecha date, p_nota text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  update public.colab_liquidaciones set pagada_el = p_fecha, pago_nota = case when p_fecha is null then null else nullif(btrim(coalesce(p_nota, '')), '') end
   where id = p_id and owner_id = auth.uid();
  if not found then raise exception 'Liquidación no encontrada' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.colab_liquidacion_reabrir(p_id uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if exists (select 1 from public.colab_liquidaciones where id = p_id and owner_id = auth.uid() and pagada_el is not null) then
    raise exception 'Está pagada: quita antes el pago';
  end if;
  delete from public.colab_liquidaciones where id = p_id and owner_id = auth.uid();
  if not found then raise exception 'Liquidación no encontrada' using errcode = '42501'; end if;
  return jsonb_build_object('ok', true);
end $function$;

revoke all on function public.colab_liquidaciones_ver(uuid), public.colab_liquidar(uuid, date, numeric, numeric),
  public.colab_liquidacion_pagar(uuid, date, text), public.colab_liquidacion_reabrir(uuid) from public, anon;
grant execute on function public.colab_liquidaciones_ver(uuid) to authenticated, colaborador;
grant execute on function public.colab_liquidar(uuid, date, numeric, numeric), public.colab_liquidacion_pagar(uuid, date, text), public.colab_liquidacion_reabrir(uuid) to authenticated;
