-- Notificaciones push: suscripciones de cada móvil, lo ya notificado y la configuración privada del servidor.
create table if not exists public.push_subs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  creado timestamptz not null default now(),
  ultimo_ok timestamptz
);
alter table public.push_subs enable row level security;
revoke all on public.push_subs from anon;
grant select, insert, delete on public.push_subs to authenticated;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Solo el servidor (sin políticas ni permisos para las personas)
create table if not exists public.push_estado (user_id uuid primary key references auth.users(id) on delete cascade, claves jsonb not null default '[]'::jsonb, enviado_at timestamptz);
create table if not exists public.push_config (clave text primary key, valor text not null);
alter table public.push_estado enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_estado, public.push_config from anon, authenticated;
insert into public.push_config (clave, valor) values ('cron_key', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;

-- Suscribir este móvil: si el mismo móvil ya estaba a nombre de otra sesión, pasa a la actual
create or replace function public.push_suscribir(p_endpoint text, p_p256dh text, p_auth text)
returns jsonb language plpgsql security definer set search_path to '' as $function$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if coalesce(p_endpoint, '') !~ '^https://' or length(p_endpoint) > 2000 or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then raise exception 'Suscripción no válida'; end if;
  insert into public.push_subs (user_id, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  return jsonb_build_object('ok', true);
end $function$;
revoke all on function public.push_suscribir(text, text, text) from public, anon;
grant execute on function public.push_suscribir(text, text, text) to authenticated;

-- Una vez al día (08:07 en invierno, 09:07 en verano, hora de Madrid) el servidor calcula los avisos y notifica los nuevos
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'avisos-push-diario';
select cron.schedule('avisos-push-diario', '7 7 * * *', $cron$
  select net.http_post(
    url := 'https://bgrsjftxwuduvlglfpky.supabase.co/functions/v1/avisos-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select valor from public.push_config where clave = 'cron_key')),
    body := '{"op":"diario"}'::jsonb, timeout_milliseconds := 20000);
$cron$);
