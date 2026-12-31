-- 1) El colaborador de depósitos solo lee las facturas que ha emitido él (antes leía todas las del espacio).
drop policy if exists space_select on public.invoices;
create policy space_select on public.invoices for select to authenticated, colaborador
using (
  (user_id = (select public.current_space())
   or exists (select 1 from public.deposits d where d.id = invoices.deposit_id and d.user_id = (select public.current_space())))
  and ((select public.space_role()) is distinct from 'depositos' or created_by = (select auth.uid()))
);

create or replace function public.invoice_pdf_leer(p_invoice uuid)
returns text language plpgsql stable security definer set search_path to '' as $function$
declare v_space uuid := public.current_space(); v text;
begin
  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
  select p.pdf_b64 into v
    from public.invoice_pdfs p join public.invoices i on i.id = p.invoice_id
   where i.id = p_invoice
     and (i.user_id = v_space or exists (select 1 from public.deposits d where d.id = i.deposit_id and d.user_id = v_space))
     and (public.space_role() is distinct from 'depositos' or i.created_by = auth.uid());
  return v;
end $function$;

-- 2) Cada cuántos días hay que visitar la tienda (vacío = 90). Lo usa el aviso «tiendas sin visitar» de Inicio.
alter table public.clients add column if not exists visita_dias integer check (visita_dias is null or visita_dias between 7 and 365);
