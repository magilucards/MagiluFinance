-- De quién es cada cliente: quién lo captó (el dueño del espacio o un colaborador).
-- Aplicado en producción el 2026-12-30 (migración clientes_captado_por).
alter table public.clients add column if not exists captado_por uuid;
comment on column public.clients.captado_por is 'Quién captó al cliente (auth.uid() al darlo de alta). Null = el dueño del espacio.';

create or replace function public.clients_captado_por()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    -- quien da de alta es quien capta; quien lleva el espacio completo puede indicar otra persona
    if v_uid is not null and (new.captado_por is null or not public.space_full()) then new.captado_por := v_uid; end if;
    return new;
  end if;
  -- solo quien lleva el espacio completo puede reasignar un cliente
  if new.captado_por is distinct from old.captado_por and v_uid is not null and not public.space_full() then
    new.captado_por := old.captado_por;
  end if;
  return new;
end $function$;
drop trigger if exists tr_captado_por on public.clients;
create trigger tr_captado_por before insert or update on public.clients for each row execute function public.clients_captado_por();

grant select (captado_por) on public.clients to colaborador;
-- Ya captados por el colaborador al aplicar: Papelería Tonna y Open to Work 24hrs (actualizados a mano).
