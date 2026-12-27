-- MagiluFinance · 2026-12-27 · Copia de seguridad antes de publicar la interfaz nueva
-- APLICADO en producción el 2026-12-27 (migración copia_seguridad_20261227).
-- Copia de todas las tablas de public en el esquema copia_20261227 (sin acceso desde la app)
-- y el texto de todas las funciones en copia_20261227._funciones.
-- Recuperar una tabla (ejemplo):  select * from copia_20261227.deposits;
-- Borrar la copia cuando ya no haga falta:  drop schema copia_20261227 cascade;

create schema if not exists copia_20261227;
revoke all on schema copia_20261227 from public, anon, authenticated;
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('create table if not exists copia_20261227.%I as table public.%I', t.tablename, t.tablename);
    execute format('alter table copia_20261227.%I enable row level security', t.tablename);
    execute format('revoke all on copia_20261227.%I from public, anon, authenticated', t.tablename);
  end loop;
end $$;
create table if not exists copia_20261227._funciones as
  select p.proname, pg_get_function_identity_arguments(p.oid) args, pg_get_functiondef(p.oid) def
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f';
alter table copia_20261227._funciones enable row level security;
revoke all on copia_20261227._funciones from public, anon, authenticated;
