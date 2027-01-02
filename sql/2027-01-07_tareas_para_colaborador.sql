-- Tareas para tu colaborador: las apuntas tú (a mano o por voz: «para JP, …») y a él le llega una notificación al momento.
-- Él las ve en su Inicio y las marca como hechas; tú ves cómo van y recibes el aviso cuando las termina.
alter table public.tareas add column if not exists asignada_por uuid;
create index if not exists tareas_asignada on public.tareas (asignada_por) where asignada_por is not null;

create or replace function public._persona_nombre(p_uid uuid) returns text language sql stable security definer set search_path to '' as $f$
  select case when length(sp.nombre) > 3 and sp.nombre = upper(sp.nombre) then initcap(sp.nombre) else sp.nombre end
    from public.app_spaces sp where sp.owner_id = p_uid order by sp.orden limit 1
$f$;
-- Formas en que el dictado puede escribir un nombre corto: «JP», «J P», «jota pe»
create or replace function public._persona_alias(p_nombre text) returns text language sql immutable set search_path to '' as $f$
  select case when length(n) between 2 and 3 and n ~ '^[a-z]+$' then n || '|' || array_to_string(l, ' ') || '|' ||
      (select string_agg(case c when 'a' then 'a' when 'b' then 'be' when 'c' then 'ce' when 'd' then 'de' when 'e' then 'e' when 'f' then 'efe' when 'g' then 'ge' when 'h' then 'hache'
         when 'i' then 'i' when 'j' then 'jota' when 'k' then 'ka' when 'l' then 'ele' when 'm' then 'eme' when 'n' then 'ene' when 'o' then 'o' when 'p' then 'pe' when 'q' then 'cu'
         when 'r' then 'erre' when 's' then 'ese' when 't' then 'te' when 'u' then 'u' when 'v' then 'uve' when 'w' then 'uve doble' when 'x' then 'equis' when 'y' then 'i griega' else 'zeta' end, ' ' order by o)
         from unnest(l) with ordinality as t(c, o))
    else n end
  from (select public._txt_norm(p_nombre) n, regexp_split_to_array(public._txt_norm(p_nombre), '') l) x
$f$;

-- Da por hecha una tarea; si te la encargó otra persona, se le avisa
create or replace function public._tarea_cerrar(p_id uuid, p_actor uuid) returns void language plpgsql security definer set search_path to '' as $f$
declare t public.tareas;
begin
  update public.tareas set hecha_at = now() where id = p_id and hecha_at is null returning * into t;
  if t.id is not null and t.asignada_por is not null and t.asignada_por <> p_actor then
    perform public._push_evento(t.asignada_por, coalesce(public._persona_nombre(p_actor), 'Tu colaborador') || ' ha hecho una tarea', t.texto, './index.html');
  end if;
end $f$;

create or replace function public._tarea_encargar(p_de uuid, p_para uuid, p_texto text, p_origen text)
returns public.tareas language plpgsql security definer set search_path to '' as $f$
declare r public.tareas;
begin
  if not exists (select 1 from public.app_members m where m.owner_id = p_de and m.user_id = p_para and m.role = 'depositos' and coalesce(m.activo, true)) then
    raise exception 'No es colaborador tuyo' using errcode = '42501';
  end if;
  r := public._tarea_crear(p_para, p_texto, p_origen);
  update public.tareas set asignada_por = p_de where id = r.id returning * into r;
  perform public._push_evento(p_para, 'Tarea de ' || coalesce(public._persona_nombre(p_de), 'tu responsable'), r.texto, './index.html');
  return r;
end $f$;

create or replace function public.tarea_voz(p_clave text, p_texto text)
returns text language plpgsql security definer set search_path to '' as $f$
declare v_uid uuid; n text; r public.tareas; v_cli text; v_id uuid; v_n int; v_txt text; resto text; v_para uuid; v_pn text;
begin
  select k.user_id into v_uid from public.tareas_claves k where k.hash = encode(sha256(convert_to(coalesce(p_clave, ''), 'UTF8')), 'hex');
  if v_uid is null then return 'La clave no vale. Crea una nueva en Ajustes, Tareas por voz.'; end if;
  update public.tareas_claves set usada_at = now() where user_id = v_uid;
  n := public._txt_norm(p_texto);
  if length(n) < 2 then return 'No te he entendido. Repítelo.'; end if;
  if n ~ '^(hecha|hecho|hechas|terminada|terminado|completada|completado|lista|listo|ya esta|ya he|ya hice|he hecho|tachar|tacha|borra|borrar|quita|quitar)( |$)' then
    resto := regexp_replace(n, '^(hecha|hecho|hechas|terminada|terminado|completada|completado|lista|listo|ya esta|ya he|ya hice|he hecho|tachar|tacha|borra|borrar|quita|quitar) ?(la |lo |el |de |tarea )*', '');
    select count(*) into v_n from public.tareas t where t.user_id = v_uid and t.hecha_at is null;
    if v_n = 0 then return 'No tienes tareas pendientes.'; end if;
    select x.id, x.texto into v_id, v_txt from (
      select t.id, t.texto, (select count(*) from unnest(public._txt_claves(resto) || string_to_array(resto, ' ')) w where length(w) >= 4 and ' ' || public._txt_norm(t.texto || ' ' || coalesce((select coalesce(c.commercial_name, c.legal_name) from public.clients c where c.id = t.client_id), '')) || ' ' like '% ' || w || ' %') pts
        from public.tareas t where t.user_id = v_uid and t.hecha_at is null) x
     where x.pts > 0 order by x.pts desc, x.id limit 1;
    if v_id is null then
      if v_n = 1 and resto = '' then select t.id, t.texto into v_id, v_txt from public.tareas t where t.user_id = v_uid and t.hecha_at is null;
      else return 'No sé cuál. Tienes ' || v_n || ' pendientes. Dime alguna palabra de la tarea, por ejemplo el nombre de la tienda.'; end if;
    end if;
    perform public._tarea_cerrar(v_id, v_uid);
    return 'Hecha: ' || v_txt || '. Te quedan ' || (v_n - 1) || '.';
  end if;
  -- «Para JP, …», «dile a JP que …»: la tarea es para tu colaborador y se le avisa
  select m.user_id, public._persona_nombre(m.user_id) into v_para, v_pn
    from public.app_members m join public.app_spaces sp on sp.owner_id = m.user_id
   where m.owner_id = v_uid and m.role = 'depositos' and coalesce(m.activo, true)
     and n ~ ('^(tarea )?(para|dile a|dile al|decirle a|avisa a|avisar a|recuerdale a|recordarle a) (' || public._persona_alias(sp.nombre) || ')( |$)')
   limit 1;
  if v_para is not null then r := public._tarea_encargar(v_uid, v_para, p_texto, 'voz');
  else r := public._tarea_crear(v_uid, p_texto, 'voz'); end if;
  select coalesce(c.commercial_name, c.legal_name) into v_cli from public.clients c where c.id = r.client_id;
  return 'Apuntado' || case when v_para is not null then ' para ' || v_pn else '' end || case when v_cli is not null then ' en ' || v_cli else '' end
    || case when r.vence is not null then ', para el ' || extract(day from r.vence)::int || ' de ' || (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from r.vence)::int] else '' end
    || '.' || case when v_para is not null then ' Le he avisado.' else '' end;
end $f$;

create or replace function public.tareas_ver()
returns jsonb language sql stable security definer set search_path to '' as $f$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'texto', t.texto, 'tipo', t.tipo, 'client_id', t.client_id,
      'cliente', (select coalesce(c.commercial_name, c.legal_name) from public.clients c where c.id = t.client_id),
      'vence', t.vence, 'origen', t.origen, 'creada', t.creada, 'hecha_at', t.hecha_at,
      'mia', t.user_id = auth.uid(),
      'de', case when t.user_id = auth.uid() and t.asignada_por is not null then public._persona_nombre(t.asignada_por) end,
      'para', case when t.user_id <> auth.uid() then public._persona_nombre(t.user_id) end)
      order by (t.hecha_at is not null), (t.user_id <> auth.uid()), t.vence nulls last, t.creada desc), '[]'::jsonb)
    from public.tareas t where (t.user_id = auth.uid() or t.asignada_por = auth.uid()) and (t.hecha_at is null or t.hecha_at > now() - interval '24 hours')
$f$;

drop function if exists public.tarea_crear(text);
create or replace function public.tarea_crear(p_texto text, p_para uuid default null)
returns uuid language plpgsql security definer set search_path to '' as $f$
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if p_para is not null and p_para <> auth.uid() then return (public._tarea_encargar(auth.uid(), p_para, p_texto, 'app')).id; end if;
  return (public._tarea_crear(auth.uid(), p_texto, 'app')).id;
end $f$;
create or replace function public.tarea_marcar(p_id uuid, p_hecha boolean)
returns void language plpgsql security definer set search_path to '' as $f$
begin
  if not exists (select 1 from public.tareas t where t.id = p_id and (t.user_id = auth.uid() or t.asignada_por = auth.uid())) then return; end if;
  if p_hecha then perform public._tarea_cerrar(p_id, auth.uid());
  else update public.tareas set hecha_at = null where id = p_id; end if;
end $f$;
-- Borrar: las tuyas y las que encargaste. Una tarea que te encargaron no la borras tú: la marcas como hecha.
create or replace function public.tarea_borrar(p_id uuid)
returns void language sql security definer set search_path to '' as $f$
  delete from public.tareas where id = p_id and ((user_id = auth.uid() and asignada_por is null) or asignada_por = auth.uid())
$f$;

revoke all on function public._persona_nombre(uuid), public._persona_alias(text), public._tarea_cerrar(uuid, uuid), public._tarea_encargar(uuid, uuid, text, text),
  public.tarea_voz(text, text), public.tareas_ver(), public.tarea_crear(text, uuid), public.tarea_marcar(uuid, boolean), public.tarea_borrar(uuid) from public, anon, authenticated;
grant execute on function public.tareas_ver(), public.tarea_crear(text, uuid), public.tarea_marcar(uuid, boolean), public.tarea_borrar(uuid) to authenticated;
grant execute on function public.tarea_voz(text, text) to anon, authenticated;
