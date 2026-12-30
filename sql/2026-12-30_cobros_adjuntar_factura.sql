-- MagiluFinance · 2026-12-30 · Cobros: el recordatorio lleva adjunta la factura en PDF
--
-- · Facturas de Holded: el PDF se pide a Holded en el momento de enviar (cobros_bot_pdfs).
-- · Facturas propias (desde 2027): la app guarda una copia del PDF al emitir o compartir (invoice_pdfs),
--   porque el PDF se genera en el móvil y el servidor no puede rehacerlo.
-- · _cobros_texto devuelve además «cuerpo_adj» (con la frase «Le adjuntamos de nuevo la factura») y «n».
--   El programa de Gmail usa cuerpo_adj solo si ha conseguido adjuntar todas las facturas.

create table if not exists public.invoice_pdfs (
  invoice_id uuid primary key references public.invoices(id),
  user_id    uuid not null,
  pdf_b64    text not null,
  created_at timestamptz not null default now()
);
alter table public.invoice_pdfs enable row level security;
revoke all on public.invoice_pdfs from anon, authenticated;

create or replace function public.invoice_pdf_guardar(p_invoice uuid, p_b64 text) returns boolean
language plpgsql security definer set search_path to '' as $$
declare v_space uuid := public.current_space();
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
  if p_b64 is null or length(p_b64) < 1000 or length(p_b64) > 4000000 or left(p_b64, 5) <> 'JVBER' then return false; end if;
  if not exists (select 1 from public.invoices i where i.id = p_invoice and i.user_id = v_space) then return false; end if;
  insert into public.invoice_pdfs (invoice_id, user_id, pdf_b64) values (p_invoice, v_space, p_b64) on conflict do nothing;
  return true;
end $$;
revoke all on function public.invoice_pdf_guardar(uuid, text) from public, anon;
grant execute on function public.invoice_pdf_guardar(uuid, text) to authenticated;

-- ¿Cuántas de las facturas vencidas de la tienda se pueden adjuntar?
create or replace function public._cobros_adjuntables(p_user uuid, p_client uuid) returns int
language sql stable security definer set search_path to '' as $$
  select count(*)::int
    from public._cobros_estado(p_user) e cross join lateral unnest(e.ids) as x(id)
    join public.pending_collections p on p.id = x.id
    join public.deposits dp on dp.id = p.deposit_id
   where e.client_id = p_client
     and (dp.holded_invoice_id is not null or exists (select 1 from public.invoice_pdfs f where f.invoice_id = dp.invoice_id))
$$;
revoke all on function public._cobros_adjuntables(uuid, uuid) from public, anon, authenticated;

-- PDFs de las facturas vencidas de una tienda, en base64 (máximo 6). Los de Holded llegan con unas
-- cabeceras delante del PDF: el programa de Gmail las quita (busca «%PDF»).
create or replace function public.cobros_bot_pdfs(p_key text, p_client uuid) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions', 'vault' as $$
declare v_user uuid := public._cobros_bot_user(p_key); v_key text; d record; r record; v_out jsonb := '[]'::jsonb; v_b64 text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'HOLDED_API_KEY' limit 1;
  for d in
    select dp.holded_invoice_id, dp.invoice_id, coalesce(dp.invoice_number, dp.holded_invoice_number, to_char(p.invoice_date, 'YYYY-MM-DD')) as num
      from public._cobros_estado(v_user) e cross join lateral unnest(e.ids) with ordinality as x(id, o)
      join pending_collections p on p.id = x.id join deposits dp on dp.id = p.deposit_id
     where e.client_id = p_client order by x.o limit 6
  loop
    v_b64 := null;
    begin
      if d.invoice_id is not null then
        select f.pdf_b64 into v_b64 from invoice_pdfs f where f.invoice_id = d.invoice_id;
      elsif d.holded_invoice_id is not null and v_key is not null then
        select x.status, x.content into r from extensions.http(('GET',
          'https://api.holded.com/api/invoicing/v1/documents/invoice/' || d.holded_invoice_id || '/pdf',
          array[extensions.http_header('key', v_key)], null, null)::extensions.http_request) x;
        if r.status = 200 then v_b64 := (r.content::jsonb)->>'data'; end if;
      end if;
    exception when others then v_b64 := null;
    end;
    if v_b64 is not null and length(v_b64) > 1000 then
      v_out := v_out || jsonb_build_object('nombre', 'Factura ' || regexp_replace(d.num, '[^0-9A-Za-z]+', '-', 'g') || '.pdf', 'b64', v_b64);
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function public.cobros_bot_pdfs(text, uuid) from public, authenticated;
grant execute on function public.cobros_bot_pdfs(text, uuid) to anon;

do $do$
declare s text;
begin
  select pg_get_functiondef('public._cobros_texto(uuid,uuid,integer)'::regprocedure) into s;
  if position('cuerpo_adj' in s) = 0 then
    s := replace(s, $a$    'tono', p_tono, 'total', e.total);$a$,
$b$    'cuerpo_adj', v_cab || v_lista || E'\n' || case when v_una then 'Le adjuntamos de nuevo la factura.' else 'Le adjuntamos de nuevo las facturas.' end || E'\n\n'
      || v_pago || case when v_pago <> '' then E'\n' else '' end || v_fin || E'\n\n' || v_firma,
    'n', jsonb_array_length(e.deudas), 'tono', p_tono, 'total', e.total);$b$);
    execute s;
  end if;
end $do$;

-- La vista previa de la app enseña el texto tal como saldrá (con la frase del adjunto si se puede adjuntar todo)
create or replace function public.cobros_borrador(p_client uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_user uuid := public._cobros_owner(); v_tono int; t jsonb; v_adj int;
begin
  select tono into v_tono from public._cobros_estado(v_user) where client_id = p_client;
  if v_tono is null then raise exception 'Esta tienda no tiene nada vencido'; end if;
  t := public._cobros_texto(v_user, p_client, v_tono);
  v_adj := public._cobros_adjuntables(v_user, p_client);
  if v_adj >= (t->>'n')::int then t := t || jsonb_build_object('cuerpo', t->>'cuerpo_adj'); end if;
  return (t - 'cuerpo_adj') || jsonb_build_object('adjuntos', least(v_adj, 6));
end $$;

-- El correo de prueba también lleva la factura: el plan dice de qué tienda es
do $do$
declare s text;
begin
  select pg_get_functiondef('public.cobros_bot_plan(text,text)'::regprocedure) into s;
  if position('''client_id'', t.client_id) into v_prueba' in s) = 0 then
    s := replace(s, 'jsonb_build_object(''nombre'', t.nombre) into v_prueba', 'jsonb_build_object(''nombre'', t.nombre, ''client_id'', t.client_id) into v_prueba');
    execute s;
  end if;
end $do$;
