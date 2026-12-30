-- MagiluFinance · 2026-12-30 · Cobros: correos en tono formal (usted) y con número de factura
--
-- · deposits.holded_invoice_number: número de la factura de Holded (p. ej. 2026/372), leído de Holded.
--   Las facturas propias (desde 2027) ya llevan su número en deposits.invoice_number.
-- · _cobros_estado enseña coalesce(invoice_number, holded_invoice_number).
-- · _cobros_texto: «Estimado cliente», trato de usted, firma por defecto «El Equipo de Santofímia Group.»
--   y asunto con la marca («… · Tarjetas Magilu») en vez de la razón social.
-- · cobros_holded_numeros(): rellena los números que falten en los depósitos con cobro pendiente.

alter table public.deposits add column if not exists holded_invoice_number text;

do $do$
declare s text;
begin
  select pg_get_functiondef('public._cobros_estado(uuid)'::regprocedure) into s;
  if position('holded_invoice_number' in s) = 0 then
    s := replace(s, 'dp.deposit_number, dp.invoice_number,',
                    'dp.deposit_number, coalesce(dp.invoice_number, dp.holded_invoice_number) as invoice_number,');
    execute s;
  end if;
end $do$;

create or replace function public.cobros_holded_numeros() returns int
language plpgsql security definer set search_path to 'public', 'extensions', 'vault' as $$
declare v_user uuid := public._cobros_owner(); v_key text; d record; r record; n int := 0; v_num text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'HOLDED_API_KEY' limit 1;
  if v_key is null then return 0; end if;
  for d in select distinct dp.id, dp.holded_invoice_id from pending_collections p join deposits dp on dp.id = p.deposit_id
            where p.user_id = v_user and p.status = 'pendiente' and dp.holded_invoice_id is not null
              and dp.holded_invoice_number is null and dp.invoice_number is null limit 15 loop
    begin
      select x.status, x.content into r from extensions.http(('GET',
        'https://api.holded.com/api/invoicing/v1/documents/invoice/' || d.holded_invoice_id,
        array[extensions.http_header('key', v_key)], null, null)::extensions.http_request) x;
      if r.status = 200 then
        v_num := nullif(btrim((r.content::jsonb)->>'docNumber'), '');
        if v_num is not null then update deposits set holded_invoice_number = left(v_num, 40) where id = d.id; n := n + 1; end if;
      end if;
    exception when others then null;
    end;
  end loop;
  return n;
end $$;
revoke all on function public.cobros_holded_numeros() from public, anon;
grant execute on function public.cobros_holded_numeros() to authenticated;

create or replace function public._cobros_texto(p_user uuid, p_client uuid, p_tono int) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare
  e record; s record; cfg record; d jsonb;
  v_emp text; v_firma text; v_lista text := ''; v_pago text := ''; v_cab text; v_fin text; v_asunto text;
  v_una boolean; v_iban text; v_marca text := 'Tarjetas Magilu'; v_que text; v_dias text;
begin
  select * into e from public._cobros_estado(p_user) t where t.client_id = p_client;
  if e.client_id is null then return null; end if;
  select * into s from public.settings where user_id = p_user;
  select * into cfg from public.cobros_config where user_id = p_user;
  v_emp := coalesce(nullif(btrim(s.company_legal_name), ''), 'Magilu');
  v_firma := coalesce(nullif(btrim(cfg.firma), ''), 'El Equipo de Santofímia Group.');
  v_una := jsonb_array_length(e.deudas) = 1;
  v_que := case when v_una then 'esta factura' else 'estas facturas' end || ' de las tarjetas de felicitación Magilu';
  v_dias := case when v_una then 'lleva ' else 'la más antigua lleva ' end || e.dias || ' días vencida';

  for d in select * from jsonb_array_elements(e.deudas) loop
    v_lista := v_lista || '· ' || case when d->>'factura' is not null then 'Factura n.º ' || (d->>'factura') || ' del ' else 'Factura del ' end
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
    v_pago := v_pago || 'También puede pagar por Bizum al ' || btrim(s.bizum_phone) || E'.\n';
  end if;

  if p_tono <= 1 then
    v_asunto := 'Recordatorio de pago · ' || v_marca;
    v_cab := E'Estimado cliente:\n\nLe escribimos por si se le ha pasado: tenemos pendiente de recibir el pago de ' || v_que || E':\n\n';
    v_fin := E'Si ya lo ha pagado, conteste a este correo con el justificante de la transferencia y lo dejamos resuelto.\n\nUn saludo.\nMuchas gracias.';
  elsif p_tono = 2 then
    v_asunto := 'Segundo recordatorio de pago · ' || v_marca;
    v_cab := E'Estimado cliente:\n\nLe escribimos de nuevo porque seguimos sin recibir el pago de ' || v_que
      || case when v_una then ', que ' else '; ' end || v_dias || E':\n\n';
    v_fin := E'Le agradecemos que realice la transferencia en los próximos días. Si ya está hecha, conteste a este correo con el justificante. Y si hay alguna incidencia con la factura, indíquenoslo y la revisamos.\n\nUn saludo.\nMuchas gracias.';
  elsif p_tono = 3 then
    v_asunto := 'Tercer aviso de pago · ' || v_marca;
    v_cab := E'Estimado cliente:\n\nEste es el tercer aviso que le enviamos. Sigue pendiente el pago de ' || v_que
      || case when v_una then ', que ' else '; ' end || v_dias || E':\n\n';
    v_fin := E'Le rogamos que realice el pago en los próximos 5 días o que nos indique hoy mismo, contestando a este correo, la fecha en la que lo va a realizar. Si ya está pagado, envíenos el justificante.\n\nUn saludo.';
  elsif p_tono = 4 then
    v_asunto := 'Último aviso de pago · ' || v_marca;
    v_cab := E'Estimado cliente:\n\nLe hemos enviado varios recordatorios sin obtener respuesta. Este es el último aviso antes de proceder a la reclamación de la deuda. Importe pendiente, vencido hace '
      || e.dias || E' días:\n\n';
    v_fin := E'Si en el plazo de 7 días no hemos recibido el pago o una propuesta de pago por su parte, reclamaremos la deuda por la vía que corresponda. En ese caso nos reservamos el derecho a exigir además los intereses de demora y la indemnización por costes de cobro que establece la Ley 3/2004, de medidas de lucha contra la morosidad en las operaciones comerciales.\n\nSi ya ha realizado el pago, envíenos el justificante contestando a este correo.\n\nAtentamente,';
  else
    v_asunto := 'Deuda pendiente de pago · ' || v_marca;
    v_cab := E'Estimado cliente:\n\nSeguimos sin recibir el pago ni una respuesta a nuestros avisos anteriores. La deuda continúa pendiente y lleva '
      || e.dias || E' días vencida:\n\n';
    v_fin := E'Le rogamos que realice el pago o que se ponga en contacto con nosotros hoy mismo. Mantenemos la reserva de reclamar los intereses de demora y los costes de cobro previstos en la Ley 3/2004.\n\nSi ya ha realizado el pago, envíenos el justificante contestando a este correo.\n\nAtentamente,';
  end if;

  return jsonb_build_object('asunto', v_asunto,
    'cuerpo', v_cab || v_lista || E'\n' || v_pago || case when v_pago <> '' then E'\n' else '' end || v_fin || E'\n\n' || v_firma,
    'tono', p_tono, 'total', e.total);
end $$;
revoke all on function public._cobros_texto(uuid, uuid, int) from public, anon, authenticated;

-- El panel enseña también el nombre fiscal y el NIF de cada tienda (para casar una transferencia con su deudor)
do $do$
declare s text;
begin
  select pg_get_functiondef('public.cobros_panel()'::regprocedure) into s;
  if position('''fiscal''' in s) = 0 then
    s := replace(s, 'jsonb_build_object(''eventos'',',
      'jsonb_build_object(''fiscal'', (select c.legal_name from public.clients c where c.id = e.client_id), ''nif'', (select c.nif from public.clients c where c.id = e.client_id), ''eventos'',');
    execute s;
  end if;
end $do$;
