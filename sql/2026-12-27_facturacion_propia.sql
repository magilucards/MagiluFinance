-- MagiluFinance · 2026-12-27 · Facturación propia (sustituye a Holded desde el 1 de enero de 2027)
--
-- · invoices: registro de facturas. Cada fila guarda una foto completa (emisor, cliente, líneas, impuestos)
--   y NO se puede modificar ni borrar: un error se corrige con una factura rectificativa.
-- · invoice_counters: último número por espacio, serie y año. Se reserva dentro de la misma operación
--   que crea la factura, así que no puede haber huecos ni números repetidos.
-- · emit_invoice(depósito): mismas comprobaciones que holded_emit_invoice + numeración propia.
-- · rectify_invoice(factura, motivo): rectificativa por el total (serie R) y el depósito vuelve a «recontado».
-- · Numeración: 2027-0001, 2027-0002… · rectificativas R2027-0001…
-- · La fecha de expedición es SIEMPRE el día en que se emite (hora de Madrid): número y fecha van en orden.
--
-- Vuelta atrás (solo si no se ha emitido ninguna factura):
--   drop function public.emit_invoice(uuid); drop function public.rectify_invoice(uuid,text);
--   drop view … (recrear v_deposit_totals sin las dos columnas); drop table public.invoices, public.invoice_counters;

alter table public.settings
  add column if not exists company_address     text,
  add column if not exists company_postal_code text,
  add column if not exists company_city        text,
  add column if not exists company_province    text,
  add column if not exists invoicing_start     date not null default date '2027-01-01';
comment on column public.settings.invoicing_start is 'Primer día en que se emiten facturas propias (antes: Holded).';

create table if not exists public.invoice_counters (
  user_id     uuid not null,
  series      text not null,
  year        int  not null,
  last_number int  not null default 0,
  primary key (user_id, series, year)
);
alter table public.invoice_counters enable row level security;
revoke all on public.invoice_counters from anon, authenticated;

create table if not exists public.invoices (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null,
  kind           text not null check (kind in ('F','R')),           -- F factura · R rectificativa
  series         text not null,
  year           int  not null,
  number         int  not null check (number > 0),
  full_number    text not null,
  issue_date     date not null,                                     -- fecha de expedición
  operation_date date,                                              -- fecha de la operación (recuento)
  deposit_id     uuid references public.deposits(id),
  deposit_number int,
  client_id      uuid,
  issuer         jsonb not null,                                    -- emisor tal como era al emitir
  customer       jsonb not null,                                    -- cliente tal como era al emitir
  lines          jsonb not null,
  taxes          jsonb not null,
  base           numeric(12,2) not null,
  iva            numeric(12,2) not null,
  re             numeric(12,2) not null,
  total          numeric(12,2) not null,
  has_re         boolean not null default false,
  payment_method text,
  notes          text,
  rectifies_id   uuid references public.invoices(id),
  rectify_reason text,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  unique (user_id, series, year, number),
  unique (user_id, full_number),
  check ((kind = 'R') = (rectifies_id is not null))
);
create unique index if not exists invoices_una_rectificativa on public.invoices (rectifies_id) where rectifies_id is not null;
create index if not exists invoices_fecha on public.invoices (user_id, issue_date desc, number desc);
create index if not exists invoices_deposito on public.invoices (deposit_id);

alter table public.invoices enable row level security;
drop policy if exists space_select on public.invoices;
create policy space_select on public.invoices for select to authenticated
  using (user_id = (select public.current_space()));
revoke all on public.invoices from anon, authenticated;
grant select on public.invoices to authenticated;

create or replace function public.invoices_inmutable() returns trigger
language plpgsql set search_path to '' as $$
begin
  raise exception 'Las facturas emitidas no se pueden modificar ni borrar: emite una rectificativa';
end $$;
drop trigger if exists tr_inmutable on public.invoices;
create trigger tr_inmutable before update or delete on public.invoices
  for each row execute function public.invoices_inmutable();
drop trigger if exists tr_inmutable_truncate on public.invoices;
create trigger tr_inmutable_truncate before truncate on public.invoices
  for each statement execute function public.invoices_inmutable();

alter table public.deposits
  add column if not exists invoice_id     uuid references public.invoices(id),
  add column if not exists invoice_number text;

-- La vista de totales enseña también la factura propia (dos columnas nuevas al final)
create or replace view public.v_deposit_totals with (security_invoker = true) as
 SELECT d.id, d.user_id, d.client_id, d.location_id, d.delivery_date, d.recount_date, d.invoice_date, d.status,
    d.regime, d.client_has_re, d.payment_method, d.deposit_number, d.holded_invoice_id, d.holded_invoice_status,
    d.notes, d.client_note, d.created_at, d.updated_at,
    COALESCE(d.recount_date, d.invoice_date, d.delivery_date) AS dia,
    COALESCE(d.client_has_re, c.vat_regime = 'recargo_equivalencia'::text, false) AS has_re,
    COALESCE(t.n_lines, 0::bigint) AS n_lines,
    COALESCE(t.units_delivered, 0::numeric) AS units_delivered,
    COALESCE(t.units_sold, 0::numeric) AS units_sold,
    COALESCE(t.importe_counted, 0::numeric) AS importe_counted,
    COALESCE(t.valor_deposito, 0::numeric) AS valor_deposito,
    COALESCE(t.base, 0::numeric) AS base,
    COALESCE(t.iva, 0::numeric) AS iva,
    COALESCE(t.re, 0::numeric) AS re,
    COALESCE(t.base, 0::numeric) + COALESCE(t.iva, 0::numeric) + COALESCE(t.re, 0::numeric) AS total,
    pc.status AS collection_status,
    d.created_by, d.recontado_por, d.facturado_por,
    d.invoice_id, d.invoice_number
   FROM deposits d
     LEFT JOIN clients c ON c.id = d.client_id
     LEFT JOIN LATERAL ( SELECT count(*) AS n_lines,
            sum(dl.qty_delivered) AS units_delivered,
            sum(dl.qty_delivered - dl.qty_remaining) FILTER (WHERE dl.qty_remaining IS NOT NULL) AS units_sold,
            sum((dl.qty_delivered - dl.qty_remaining) * dl.unit_price) FILTER (WHERE dl.qty_remaining IS NOT NULL) AS importe_counted,
            sum(dl.qty_delivered * dl.unit_price) AS valor_deposito,
            sum(x.base) AS base,
            sum(CASE WHEN COALESCE(d.regime, 'A'::text) <> 'B'::text THEN x.base * COALESCE(dl.vat_rate, 21)::numeric / 100.0 ELSE 0::numeric END) AS iva,
            sum(CASE WHEN COALESCE(d.regime, 'A'::text) <> 'B'::text AND COALESCE(d.client_has_re, c.vat_regime = 'recargo_equivalencia'::text, false)
                     THEN x.base * CASE COALESCE(dl.vat_rate, 21) WHEN 21 THEN 0.052 WHEN 10 THEN 0.014 WHEN 4 THEN 0.005 ELSE 0::numeric END
                     ELSE 0::numeric END) AS re
           FROM deposit_lines dl
             CROSS JOIN LATERAL ( SELECT (dl.qty_delivered - COALESCE(dl.qty_remaining, 0::numeric)) * dl.unit_price AS base) x
          WHERE dl.deposit_id = d.id) t ON true
     LEFT JOIN LATERAL ( SELECT p.status FROM pending_collections p WHERE p.deposit_id = d.id LIMIT 1) pc ON true;

-- Reserva el siguiente número (bloquea la fila del contador hasta que termina la operación)
create or replace function public.invoice_next_number(p_user uuid, p_series text, p_year int) returns int
language plpgsql security definer set search_path to '' as $$
declare v_n int;
begin
  insert into public.invoice_counters as ic (user_id, series, year, last_number)
  values (p_user, p_series, p_year, 1)
  on conflict (user_id, series, year) do update set last_number = ic.last_number + 1
  returning last_number into v_n;
  return v_n;
end $$;
revoke all on function public.invoice_next_number(uuid, text, int) from public, anon, authenticated;

create or replace function public.emit_invoice(p_deposit_id uuid) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  d record; c record; s record;
  v_space uuid := public.current_space();
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_has_re boolean; v_lines jsonb; v_taxes jsonb;
  v_base numeric(12,2); v_iva numeric(12,2); v_re numeric(12,2);
  v_year int; v_n int; v_full text; v_id uuid; v_loc text; v_last date;
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;

  select * into d from deposits where id = p_deposit_id and user_id = v_space for update;
  if d.id is null then raise exception 'Depósito no encontrado'; end if;
  if coalesce(d.regime,'A') <> 'A' then raise exception 'Solo se facturan los depósitos en régimen A'; end if;
  if d.invoice_id is not null then raise exception 'Este depósito ya tiene la factura %', d.invoice_number; end if;
  if d.holded_invoice_id is not null then raise exception 'Este depósito ya tiene factura en Holded'; end if;
  if d.status <> 'recontado' then raise exception 'Solo se factura un depósito recontado (este está «%»)', d.status; end if;

  select * into s from settings where user_id = v_space;
  if s.user_id is null or coalesce(btrim(s.company_legal_name),'') = '' or coalesce(btrim(s.company_cif),'') = '' then
    raise exception 'FALTAN_DATOS_EMISOR: falta tu nombre o razón social y tu NIF';
  end if;
  if coalesce(btrim(s.company_address),'') = '' or coalesce(btrim(s.company_postal_code),'') = '' or coalesce(btrim(s.company_city),'') = '' then
    raise exception 'FALTAN_DATOS_EMISOR: falta tu domicilio fiscal (dirección, código postal y población)';
  end if;
  if v_today < s.invoicing_start then
    raise exception 'La facturación propia empieza el %; hasta entonces se factura en Holded', to_char(s.invoicing_start, 'DD/MM/YYYY');
  end if;

  select * into c from clients where id = d.client_id and user_id = v_space;
  if c.id is null then raise exception 'Cliente del depósito no encontrado'; end if;
  if coalesce(btrim(c.nif),'') = '' then raise exception 'El cliente no tiene NIF: complétalo en Contactos'; end if;
  if coalesce(btrim(c.legal_name),'') = '' then raise exception 'El cliente no tiene nombre o razón social: complétalo en Contactos'; end if;
  if coalesce(btrim(c.address),'') = '' then raise exception 'El cliente no tiene dirección: complétala en Contactos (es obligatoria en la factura)'; end if;

  if coalesce(c.requires_signature, false) and not exists (
       select 1 from deposit_signatures g where g.deposit_id = d.id and g.moment = 'recuento' and g.voided_at is null) then
    raise exception 'Este cliente exige el recuento firmado antes de facturar.';
  end if;

  if d.location_id is not null then select name into v_loc from client_locations where id = d.location_id; end if;
  v_has_re := coalesce(d.client_has_re, (c.vat_regime = 'recargo_equivalencia'), false);

  select coalesce(jsonb_agg(jsonb_build_object(
           'code', dl.product_code, 'name', dl.product_name,
           'units', dl.qty_delivered - coalesce(dl.qty_remaining,0),
           'price', dl.unit_price,
           'base', round((dl.qty_delivered - coalesce(dl.qty_remaining,0)) * dl.unit_price, 2),
           'vat_rate', coalesce(dl.vat_rate, 21)) order by dl.sort_order, dl.product_code), '[]'::jsonb)
    into v_lines
    from deposit_lines dl
   where dl.deposit_id = d.id and (dl.qty_delivered - coalesce(dl.qty_remaining,0)) > 0;
  if v_lines = '[]'::jsonb then raise exception 'El depósito no tiene unidades vendidas que facturar'; end if;

  -- Impuestos por tipo de IVA: se redondea la cuota de cada tipo, no línea a línea
  with g as (
    select coalesce(dl.vat_rate, 21)::numeric as rate,
           round(sum((dl.qty_delivered - coalesce(dl.qty_remaining,0)) * dl.unit_price), 2) as base
      from deposit_lines dl
     where dl.deposit_id = d.id and (dl.qty_delivered - coalesce(dl.qty_remaining,0)) > 0
     group by 1),
  t as (
    select rate, base, round(base * rate / 100.0, 2) as iva,
           case when v_has_re then case rate when 21 then 5.2 when 10 then 1.4 when 4 then 0.5 else 0 end else 0 end as re_rate
      from g)
  select jsonb_agg(jsonb_build_object('vat_rate', rate, 'base', base, 'iva', iva, 're_rate', re_rate,
                                      're', round(base * re_rate / 100.0, 2)) order by rate desc),
         sum(base), sum(iva), sum(round(base * re_rate / 100.0, 2))
    into v_taxes, v_base, v_iva, v_re from t;

  v_year := extract(year from v_today)::int;
  v_n := public.invoice_next_number(v_space, 'F', v_year);
  select max(issue_date) into v_last from invoices where user_id = v_space and series = 'F' and year = v_year;
  if v_last is not null and v_last > v_today then raise exception 'Hay una factura con fecha posterior a hoy (%)', v_last; end if;
  v_full := v_year::text || '-' || lpad(v_n::text, 4, '0');

  insert into invoices (user_id, kind, series, year, number, full_number, issue_date, operation_date,
      deposit_id, deposit_number, client_id, issuer, customer, lines, taxes, base, iva, re, total, has_re,
      payment_method, notes, created_by)
  values (v_space, 'F', 'F', v_year, v_n, v_full, v_today, d.recount_date,
      d.id, d.deposit_number, c.id,
      jsonb_build_object('name', btrim(s.company_legal_name), 'nif', upper(btrim(s.company_cif)), 'address', btrim(s.company_address),
        'postal_code', btrim(s.company_postal_code), 'city', btrim(s.company_city), 'province', nullif(btrim(coalesce(s.company_province,'')),'')),
      jsonb_build_object('name', btrim(c.legal_name), 'commercial_name', nullif(btrim(coalesce(c.commercial_name,'')),''),
        'nif', upper(btrim(c.nif)), 'address', btrim(c.address), 'postal_code', nullif(btrim(coalesce(c.postal_code,'')),''),
        'city', nullif(btrim(coalesce(c.city,'')),''), 'province', nullif(btrim(coalesce(c.province,'')),''),
        'store', v_loc),
      v_lines, v_taxes, v_base, v_iva, v_re, v_base + v_iva + v_re, v_has_re,
      d.payment_method,
      concat('Depósito n.º ', coalesce(d.deposit_number::text, '—'), case when v_loc is not null then ' · Tienda ' || v_loc end),
      auth.uid())
  returning id into v_id;

  update deposits set invoice_id = v_id, invoice_number = v_full, status = 'facturado',
         invoice_date = v_today, updated_at = now()
   where id = d.id;

  return jsonb_build_object('ok', true, 'invoice_id', v_id, 'invoiceNum', v_full, 'total', v_base + v_iva + v_re);
end $$;
revoke all on function public.emit_invoice(uuid) from public, anon;
grant execute on function public.emit_invoice(uuid) to authenticated;

create or replace function public.rectify_invoice(p_invoice_id uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  i record; v_space uuid := public.current_space();
  v_today date := (now() at time zone 'Europe/Madrid')::date;
  v_year int; v_n int; v_full text; v_id uuid; v_lines jsonb; v_taxes jsonb;
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
  if not public.space_full() then raise exception 'Solo quien lleva el espacio completo puede rectificar facturas'; end if;
  if coalesce(btrim(p_reason),'') = '' then raise exception 'Escribe el motivo de la rectificación'; end if;

  select * into i from invoices where id = p_invoice_id and user_id = v_space;
  if i.id is null then raise exception 'Factura no encontrada'; end if;
  if i.kind <> 'F' then raise exception 'Una rectificativa no se rectifica'; end if;
  if exists (select 1 from invoices r where r.rectifies_id = i.id) then raise exception 'La factura % ya está rectificada', i.full_number; end if;
  if i.deposit_id is not null then
    perform 1 from deposits where id = i.deposit_id for update;
    if exists (select 1 from pending_collections p where p.deposit_id = i.deposit_id and p.status = 'cobrado') then
      raise exception 'Esta factura ya está cobrada: vuelve a poner el cobro como pendiente en Tesorería antes de rectificarla';
    end if;
  end if;

  select jsonb_agg(l || jsonb_build_object('units', -(l->>'units')::numeric, 'base', -(l->>'base')::numeric)) into v_lines
    from jsonb_array_elements(i.lines) l;
  select jsonb_agg(t || jsonb_build_object('base', -(t->>'base')::numeric, 'iva', -(t->>'iva')::numeric, 're', -(t->>'re')::numeric)) into v_taxes
    from jsonb_array_elements(i.taxes) t;

  v_year := extract(year from v_today)::int;
  v_n := public.invoice_next_number(v_space, 'R', v_year);
  v_full := 'R' || v_year::text || '-' || lpad(v_n::text, 4, '0');

  insert into invoices (user_id, kind, series, year, number, full_number, issue_date, operation_date,
      deposit_id, deposit_number, client_id, issuer, customer, lines, taxes, base, iva, re, total, has_re,
      payment_method, notes, rectifies_id, rectify_reason, created_by)
  values (v_space, 'R', 'R', v_year, v_n, v_full, v_today, i.operation_date,
      i.deposit_id, i.deposit_number, i.client_id, i.issuer, i.customer, v_lines, v_taxes,
      -i.base, -i.iva, -i.re, -i.total, i.has_re, i.payment_method,
      concat('Rectifica la factura ', i.full_number, ' de ', to_char(i.issue_date, 'DD/MM/YYYY')),
      i.id, btrim(p_reason), auth.uid())
  returning id into v_id;

  -- El depósito queda otra vez recontado y sin factura: se puede corregir y volver a facturar
  if i.deposit_id is not null then
    update deposits set invoice_id = null, invoice_number = null, status = 'recontado', invoice_date = null, updated_at = now()
     where id = i.deposit_id and invoice_id = i.id;
  end if;

  return jsonb_build_object('ok', true, 'invoice_id', v_id, 'invoiceNum', v_full, 'rectifies', i.full_number, 'deposit_id', i.deposit_id);
end $$;
revoke all on function public.rectify_invoice(uuid, text) from public, anon;
grant execute on function public.rectify_invoice(uuid, text) to authenticated;
