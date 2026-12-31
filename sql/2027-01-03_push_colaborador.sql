-- Notificaciones al colaborador: liquidación cerrada, liquidación pagada y ruta asignada. Se envían al momento.
grant select, insert, delete on public.push_subs to colaborador;
drop policy if exists push_subs_own on public.push_subs;
create policy push_subs_own on public.push_subs for all to authenticated, colaborador using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant execute on function public.push_suscribir(text, text, text) to colaborador;

-- Encola una notificación para una persona (sale al confirmarse la operación). Nunca rompe la operación que la lanza.
create or replace function public._push_evento(p_uid uuid, p_titulo text, p_texto text, p_url text default './index.html')
returns void language plpgsql security definer set search_path to '' as $function$
begin
  if p_uid is null or not exists (select 1 from public.push_subs where user_id = p_uid) then return; end if;
  perform net.http_post(
    url := 'https://bgrsjftxwuduvlglfpky.supabase.co/functions/v1/avisos-push',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-key', (select valor from public.push_config where clave = 'cron_key')),
    body := jsonb_build_object('op', 'evento', 'uid', p_uid, 'title', p_titulo, 'body', p_texto, 'url', p_url), timeout_milliseconds := 15000);
exception when others then null;
end $function$;
revoke all on function public._push_evento(uuid, text, text, text) from public, anon, authenticated;

create or replace function public._mes_txt(p date) returns text language sql immutable set search_path to '' as
$function$ select (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from p)::int] $function$;
create or replace function public._eur_txt(n numeric) returns text language sql immutable set search_path to '' as
$function$ select replace(trim(to_char(round(coalesce(n, 0), 2), '999999990.00')), '.', ',') || ' €' $function$;

alter table public.rutas add column if not exists avisada_at timestamptz;

-- Se añaden los avisos a las funciones que ya existen, sin tocar el resto de su código
do $do$
declare d text; n text;
begin
  -- Liquidación cerrada
  d := pg_get_functiondef('public.colab_liquidar(uuid,date,numeric,numeric)'::regprocedure);
  if position('_push_evento' in d) = 0 then
    n := replace(d, E'returning id into v_id;\n', E'returning id into v_id;\n  perform public._push_evento(p_colab, ''Liquidación de '' || public._mes_txt(v_mes) || '' lista'', ''A cobrar: '' || public._eur_txt(v_com + v_iva - v_ret) || ''. Tienes el detalle en tu Inicio.'');\n');
    if n = d then raise exception 'colab_liquidar: no se encontró el punto de inserción'; end if;
    execute n;
  end if;
  -- Liquidación pagada
  d := pg_get_functiondef('public.colab_liquidacion_pagar(uuid,date,text)'::regprocedure);
  if position('_push_evento' in d) = 0 then
    n := replace(d, E'  return jsonb_build_object(''ok'', true);', E'  if p_fecha is not null then\n    perform public._push_evento(l.colab_id, ''Liquidación de '' || public._mes_txt(l.mes) || '' pagada'', ''Te han pagado '' || public._eur_txt(l.a_pagar) || ''.'')\n       from public.colab_liquidaciones l where l.id = p_id;\n  end if;\n  return jsonb_build_object(''ok'', true);');
    if n = d then raise exception 'colab_liquidacion_pagar: no se encontró el punto de inserción'; end if;
    execute n;
  end if;
  -- Ruta asignada o cambiada (como mucho un aviso cada 10 minutos por ruta, para no avisar en cada retoque)
  d := pg_get_functiondef('public.ruta_guardar(date,uuid,jsonb)'::regprocedure);
  if position('_push_evento' in d) = 0 then
    n := replace(d, E'  return jsonb_build_object(''ok'', true, ''ruta_id'', v_id, ''paradas'', i);',
      E'  if p_para <> v_uid and i > 0 and p_fecha >= (now() at time zone ''Europe/Madrid'')::date\n     and exists (select 1 from public.rutas r where r.id = v_id and (r.avisada_at is null or r.avisada_at < now() - interval ''10 minutes'')) then\n    perform public._push_evento(p_para,\n      case when (select r.avisada_at is null from public.rutas r where r.id = v_id) then ''Tienes ruta '' else ''Ha cambiado tu ruta '' end\n        || case p_fecha - (now() at time zone ''Europe/Madrid'')::date when 0 then ''para hoy'' when 1 then ''para mañana'' else ''para el '' || to_char(p_fecha, ''DD/MM'') end,\n      i || case when i = 1 then '' tienda'' else '' tiendas'' end || ''. Tócalo para verla.'', ''./ruta.html'');\n    update public.rutas set avisada_at = now() where id = v_id;\n  end if;\n  return jsonb_build_object(''ok'', true, ''ruta_id'', v_id, ''paradas'', i);');
    if n = d then raise exception 'ruta_guardar: no se encontró el punto de inserción'; end if;
    execute n;
  end if;
end $do$;
