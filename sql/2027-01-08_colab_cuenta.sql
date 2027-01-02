-- Cuenta entre el dueño y su colaborador, mes a mes: estado de cada liquidación y las facturas que la componen.
-- La leen los dos (cada uno la suya). No incluye costes de producto ni el IRPF del dueño.

-- 1) Al cerrar una liquidación se guarda también el depósito, el número de factura y el total de cada venta.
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
         coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'dia', x.invoice_date, 'cliente', x.cliente, 'deposito', x.deposit_number,
                                               'factura', coalesce(nullif(d.invoice_number::text, ''), nullif(d.holded_invoice_number::text, '')),
                                               'base', x.base, 'total', x.total, 'comision', round(x.base * v_pct / 100, 2))
                            order by x.invoice_date, x.deposit_number), '[]'::jsonb)
    into v_base, v_ventas
    from public._colab_ventas(v_uid, p_colab, v_su) x
    left join public.deposits d on d.id = x.id
   where x.cuenta and x.status = 'facturado' and x.invoice_date >= v_mes and x.invoice_date < (v_mes + interval '1 month')::date;
  v_com := round(v_base * v_pct / 100, 2);
  v_iva := round(v_com * coalesce(p_iva_pct, 0) / 100, 2);
  v_ret := round(v_com * coalesce(p_ret_pct, 0) / 100, 2);
  insert into public.colab_liquidaciones (owner_id, colab_id, mes, pct, base, comision, iva_pct, ret_pct, iva, retencion, a_pagar, ventas)
  values (v_uid, p_colab, v_mes, v_pct, v_base, v_com, coalesce(p_iva_pct, 0), coalesce(p_ret_pct, 0), v_iva, v_ret, v_com + v_iva - v_ret, v_ventas)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $function$;

-- 2) El panel: todos los meses con ventas o liquidación, del más reciente al más antiguo.
--    estado: en_curso (mes actual sin cerrar) · por_cerrar (mes pasado sin cerrar) · cerrada (pendiente de pago) · pagada
create or replace function public.colab_cuenta(p_colab uuid default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_owner uuid; v_colab uuid; v_rol text; v_su boolean;
        v_hoy date := date_trunc('month', (now() at time zone 'Europe/Madrid'))::date; v_meses jsonb; v_pct numeric;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p_colab is not null then
    if not exists (select 1 from public.app_members m where m.user_id = p_colab and m.owner_id = v_uid and m.role = 'depositos') then
      raise exception 'No es colaborador tuyo' using errcode = '42501';
    end if;
    v_owner := v_uid; v_colab := p_colab; v_rol := 'dueno';
  else
    select m.owner_id into v_owner from public.app_members m where m.user_id = v_uid and m.role = 'depositos' and m.activo limit 1;
    if v_owner is not null then v_colab := v_uid; v_rol := 'colab';
    else
      select m.user_id into v_colab from public.app_members m where m.owner_id = v_uid and m.role = 'depositos' order by m.activo desc limit 1;
      v_owner := v_uid; v_rol := 'dueno';
    end if;
  end if;
  if v_colab is null then return jsonb_build_object('rol', 'ninguno', 'meses', '[]'::jsonb); end if;
  v_su := exists (select 1 from public.app_members m where m.user_id = v_owner and m.owner_id = v_colab and m.activo and m.role = 'completo');
  select cp.pct into v_pct from public.colab_pagos cp where cp.owner_id = v_owner and cp.colab_id = v_colab and cp.mes <= v_hoy order by cp.mes desc limit 1;

  with v as materialized (
    select x.id, x.invoice_date as dia, x.cliente, x.deposit_number as deposito, x.base, x.total,
           coalesce(nullif(d.invoice_number::text, ''), nullif(d.holded_invoice_number::text, '')) as factura,
           date_trunc('month', x.invoice_date)::date as mes
      from public._colab_ventas(v_owner, v_colab, v_su) x
      left join public.deposits d on d.id = x.id
     where x.cuenta and x.status = 'facturado' and x.invoice_date is not null
  ), l as (
    select * from public.colab_liquidaciones q where q.owner_id = v_owner and q.colab_id = v_colab
  ), ms as (
    select mes from v union select mes from l union select v_hoy
  ), r as (
    select ms.mes, lq.id as liq_id,
           coalesce(lq.pct, (select cp.pct from public.colab_pagos cp where cp.owner_id = v_owner and cp.colab_id = v_colab and cp.mes <= ms.mes order by cp.mes desc limit 1)) as pct,
           lq.base as l_base, lq.comision as l_com, lq.iva_pct, lq.ret_pct, lq.iva, lq.retencion, lq.a_pagar, lq.ventas, lq.cerrada_at, lq.pagada_el, lq.pago_nota
      from ms left join l lq on lq.mes = ms.mes
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'mes', r.mes,
      'estado', case when r.liq_id is not null and r.pagada_el is not null then 'pagada' when r.liq_id is not null then 'cerrada'
                     when r.mes = v_hoy then 'en_curso' else 'por_cerrar' end,
      'id', r.liq_id, 'pct', r.pct, 'iva_pct', r.iva_pct, 'ret_pct', r.ret_pct, 'iva', r.iva, 'retencion', r.retencion,
      'cerrada_at', r.cerrada_at, 'pagada_el', r.pagada_el, 'pago_nota', r.pago_nota,
      'base', coalesce(r.l_base, (select round(sum(v.base), 2) from v where v.mes = r.mes), 0),
      'comision', coalesce(r.l_com, round(coalesce((select sum(v.base) from v where v.mes = r.mes), 0) * coalesce(r.pct, 0) / 100, 2)),
      'a_pagar', r.a_pagar,
      -- Facturadas en ese mes después de cerrar la liquidación: no entraron en la cuenta
      'fuera', case when r.liq_id is null then 0 else (select count(*) from v where v.mes = r.mes
                 and not exists (select 1 from jsonb_array_elements(r.ventas) e where e->>'id' = v.id::text
                                     or (e->>'id' is null and (e->>'deposito')::int = v.deposito and e->>'cliente' = v.cliente))) end,
      'facturas', case when r.liq_id is not null then r.ventas else coalesce((select jsonb_agg(jsonb_build_object(
                     'id', v.id, 'dia', v.dia, 'cliente', v.cliente, 'deposito', v.deposito, 'factura', v.factura,
                     'base', v.base, 'total', v.total, 'comision', round(v.base * coalesce(r.pct, 0) / 100, 2)) order by v.dia, v.deposito)
                   from v where v.mes = r.mes), '[]'::jsonb) end
    ) order by r.mes desc), '[]'::jsonb)
    into v_meses
    from r
   where r.liq_id is not null or r.mes = v_hoy or exists (select 1 from v where v.mes = r.mes);

  return jsonb_build_object('rol', v_rol, 'pct', v_pct,
    'colab', jsonb_build_object('id', v_colab, 'nombre', public._persona_nombre(v_colab)),
    'dueno', jsonb_build_object('id', v_owner, 'nombre', public._persona_nombre(v_owner)),
    'meses', v_meses);
end $function$;

revoke all on function public.colab_cuenta(uuid) from public, anon;
grant execute on function public.colab_cuenta(uuid) to authenticated, colaborador;
