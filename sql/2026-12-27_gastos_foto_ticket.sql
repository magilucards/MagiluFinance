-- MagiluFinance · 2026-12-27 · Foto del ticket en los gastos
-- APLICADO en producción el 2026-12-27 (migración gastos_foto_ticket).
-- Añade una columna y un almacén PRIVADO. Los gastos anteriores quedan sin foto.
-- Vuelta atrás:  alter table public.expenses drop column receipt_path;  (y vaciar el almacén «tickets»)

alter table public.expenses add column if not exists receipt_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tickets', 'tickets', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- Mismo criterio que la tabla expenses: solo quien tiene el espacio completo.
drop policy if exists tickets_select on storage.objects;
drop policy if exists tickets_insert on storage.objects;
drop policy if exists tickets_delete on storage.objects;
create policy tickets_select on storage.objects for select to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.current_space())::text and (select public.space_full()));
create policy tickets_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.current_space())::text and (select public.space_full()));
create policy tickets_delete on storage.objects for delete to authenticated
  using (bucket_id = 'tickets' and (storage.foldername(name))[1] = (select public.current_space())::text and (select public.space_full()));
