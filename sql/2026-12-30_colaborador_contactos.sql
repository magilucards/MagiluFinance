-- El colaborador de depósitos puede dar de alta clientes (nunca proveedores) y sus puntos de venta.
-- No puede borrar. Deja de ver los contactos que además son proveedores.
-- Aplicado en producción el 2026-12-30 (migración colaborador_contactos).
grant insert on public.clients to colaborador;
grant insert, update on public.client_locations to colaborador;

alter policy space_insert on public.clients to authenticated, colaborador
  with check (user_id = (select public.current_space())
              and ((select public.space_full()) or (is_client and not coalesce(is_supplier, false))));
alter policy space_update on public.clients
  using (user_id = (select public.current_space()) and ((select public.space_full()) or is_client))
  with check (user_id = (select public.current_space())
              and ((select public.space_full()) or (is_client and not coalesce(is_supplier, false))));
alter policy space_select on public.clients
  using (user_id = (select public.current_space()) and ((select public.space_full()) or (is_client and not coalesce(is_supplier, false))));

create policy colab_insert on public.client_locations for insert to colaborador
  with check (user_id = (select public.current_space())
              and exists (select 1 from public.clients c where c.id = client_id and c.user_id = (select public.current_space())));
create policy colab_update on public.client_locations for update to colaborador
  using (user_id = (select public.current_space()))
  with check (user_id = (select public.current_space()));

-- Migración colaborador_ruta_y_factura_propia (aplicada el 2026-12-30):
-- dentro del espacio del dueño, el colaborador no podía abrir su ruta ni emitir factura propia.
grant execute on function public.ruta_panel(date) to colaborador;
grant execute on function public.ruta_marcar(uuid, boolean) to colaborador;
grant execute on function public.emit_invoice(uuid) to colaborador;
grant execute on function public.invoice_pdf_guardar(uuid, text) to colaborador;
grant select on public.invoices to colaborador;
alter policy space_select on public.invoices to authenticated, colaborador;
