-- UNA SOLA FACTURACIÓN (aplicado en producción el 2026-12-30)
-- Migraciones: factura_serie_unica, factura_serie_unica_desde_cualquier_espacio, firmas_siguen_al_deposito.
--
-- · La serie y el libro de facturas son del titular fiscal. El espacio de un colaborador (rol «depositos») que
--   comparte el NIF del dueño emite con los datos y la numeración del dueño; la factura se guarda con
--   user_id = dueño aunque el depósito esté en el espacio del colaborador.
-- · Número con formato 2027/001 (rectificativas R2027/001); a partir de 1000 se usan las cifras que hagan falta.
-- · Quien lleva el depósito puede leer su factura y guardar su PDF.
-- · Las firmas no se modifican: se ven y se anulan desde el espacio que lleva el depósito.
--
-- emit_invoice y rectify_invoice se parchearon sobre su definición vigente (pg_get_functiondef + replace):
--   emit_invoice: v_fiscal := dueño si el espacio es de un colaborador con el mismo NIF, si no v_space;
--                 settings, invoice_next_number, comprobación de fechas e insert usan v_fiscal;
--                 v_full := v_year || '/' || lpad(v_n::text, greatest(3, length(v_n::text)), '0').
--   rectify_invoice: v_full := 'R' || v_year || '/' || lpad(v_n::text, greatest(3, length(v_n::text)), '0').

alter policy space_select on public.invoices
  using (user_id = (select public.current_space())
         or exists (select 1 from public.deposits d where d.id = invoices.deposit_id and d.user_id = (select public.current_space())));

create or replace function public.invoice_pdf_guardar(p_invoice uuid, p_b64 text)
returns boolean language plpgsql security definer set search_path to '' as $function$
declare v_space uuid := public.current_space(); v_owner uuid;
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
  if p_b64 is null or length(p_b64) < 1000 or length(p_b64) > 4000000 or left(p_b64, 5) <> 'JVBER' then return false; end if;
  select i.user_id into v_owner from public.invoices i
   where i.id = p_invoice
     and (i.user_id = v_space or exists (select 1 from public.deposits d where d.id = i.deposit_id and d.user_id = v_space));
  if v_owner is null then return false; end if;
  insert into public.invoice_pdfs (invoice_id, user_id, pdf_b64) values (p_invoice, v_owner, p_b64) on conflict do nothing;
  return true;
end $function$;

alter policy space_select on public.deposit_signatures
  using (user_id = (select public.current_space())
         or exists (select 1 from public.deposits d where d.id = deposit_signatures.deposit_id and d.user_id = (select public.current_space())));

create or replace function public.void_signature(p_signature_id uuid, p_reason text)
returns void language plpgsql security definer set search_path to 'public' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Indica el motivo de la anulación'; end if;
  update deposit_signatures s
     set voided_at = now(), void_reason = trim(p_reason)
   where s.id = p_signature_id
     and (s.user_id = public.current_space()
          or exists (select 1 from deposits d where d.id = s.deposit_id and d.user_id = public.current_space()))
     and s.voided_at is null;
  if not found then raise exception 'Firma no encontrada o ya anulada'; end if;
end;
$function$;
