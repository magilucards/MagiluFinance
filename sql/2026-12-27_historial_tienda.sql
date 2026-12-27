-- MagiluFinance · 2026-12-27 · Historial de la tienda: visitas y reposiciones
-- APLICADO en producción el 2026-12-27 (migración historial_tienda_deposit_events).
-- Solo añade una tabla. Vuelta atrás:  drop table public.deposit_events;
--   kind = 'visita'      → nota de visita (con o sin recuento)
--   kind = 'reposicion'  → tarjetas añadidas a un depósito abierto sin recontar. Las cantidades se suman
--                          en deposit_lines desde la app; aquí queda el apunte (qué, cuánto y cuándo).
-- Nota: con la entrega firmada, tr_guard_signed_deposit_lines no deja añadir: hay que anular la firma.

create table if not exists public.deposit_events (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid(),
  deposit_id  uuid not null references public.deposits(id) on delete cascade,
  client_id   uuid references public.clients(id) on delete set null,
  location_id uuid references public.client_locations(id) on delete set null,
  kind        text not null check (kind in ('visita','reposicion')),
  event_date  date not null default current_date,
  note        text check (note is null or char_length(note) <= 500),
  lines       jsonb,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists idx_deposit_events_dep on public.deposit_events (deposit_id, event_date desc);
create index if not exists idx_deposit_events_cli on public.deposit_events (user_id, client_id, event_date desc);
alter table public.deposit_events enable row level security;
drop policy if exists space_all on public.deposit_events;
create policy space_all on public.deposit_events for all to authenticated
  using (user_id = (select public.current_space()))
  with check (user_id = (select public.current_space()));
drop trigger if exists tr_space_user on public.deposit_events;
create trigger tr_space_user before insert on public.deposit_events
  for each row execute function public.set_space_user();
revoke all on public.deposit_events from anon;
