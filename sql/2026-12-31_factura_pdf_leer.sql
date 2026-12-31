-- Libro de facturas: leer la copia del PDF guardada al emitir (invoice_pdfs no tiene lectura directa).
-- Mismo permiso que ver la factura: es de tu espacio, o su depósito lo es.
create or replace function public.invoice_pdf_leer(p_invoice uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare v_space uuid := public.current_space(); v text;
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
  select p.pdf_b64 into v
    from public.invoice_pdfs p join public.invoices i on i.id = p.invoice_id
   where i.id = p_invoice
     and (i.user_id = v_space or exists (select 1 from public.deposits d where d.id = i.deposit_id and d.user_id = v_space));
  return v;   -- null = no hay copia guardada
end $function$;
revoke all on function public.invoice_pdf_leer(uuid) from public, anon;
grant execute on function public.invoice_pdf_leer(uuid) to authenticated, colaborador;
