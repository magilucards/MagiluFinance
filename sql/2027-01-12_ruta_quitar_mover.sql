-- Quitar la ruta de un día y pasarla a otro día. Solo el dueño del espacio (igual que ruta_guardar).
-- Lo recaudado no depende de la ruta (sale de los depósitos), así que quitar o mover una ruta no toca ningún importe.

create or replace function public._ruta_mia(p_fecha date, p_para uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare v_uid uuid := auth.uid(); v_id uuid;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p_fecha is null or p_para is null then raise exception 'Faltan datos de la ruta'; end if;
  if exists (select 1 from public.app_members m where m.user_id = v_uid and m.activo and m.role = 'depositos') then
    raise exception 'Tu ruta te la pone el dueño del espacio' using errcode = '42501';
  end if;
  select r.id into v_id from public.rutas r where r.owner_id = v_uid and r.para = p_para and r.fecha = p_fecha;
  if v_id is null then raise exception 'Ese día no hay ruta'; end if;
  return v_id;
end $$;
revoke all on function public._ruta_mia(date, uuid) from public, anon, authenticated;

-- Quita la ruta de ese día, con sus marcas de visitado
create or replace function public.ruta_quitar(p_fecha date, p_para uuid) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_id uuid := public._ruta_mia(p_fecha, p_para); v_uid uuid := auth.uid(); n int;
begin
  select count(*) into n from public.ruta_paradas where ruta_id = v_id;
  delete from public.rutas where id = v_id;
  if p_para <> v_uid and n > 0 and p_fecha >= (now() at time zone 'Europe/Madrid')::date then
    perform public._push_evento(p_para, 'Se ha quitado tu ruta ' || case p_fecha - (now() at time zone 'Europe/Madrid')::date when 0 then 'de hoy' when 1 then 'de mañana' else 'del ' || to_char(p_fecha, 'DD/MM') end,
      'Ese día ya no tienes ruta puesta.', './ruta.html');
  end if;
  return jsonb_build_object('ok', true, 'paradas', n);
end $$;

-- Pasa la ruta a otro día. Si ya hay tiendas visitadas, esas se quedan en su día y solo se pasa lo pendiente.
-- Si el día de destino ya tiene ruta: se rechaza, salvo p_reemplazar (y nunca si allí ya hay visitas hechas).
create or replace function public.ruta_mover(p_fecha date, p_para uuid, p_nueva date, p_reemplazar boolean default false) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare v_id uuid := public._ruta_mia(p_fecha, p_para); v_uid uuid := auth.uid(); v_dst uuid; v_hechas int; v_pend int; v_fija uuid;
begin
  if p_nueva is null or p_nueva = p_fecha then raise exception 'Elige otro día'; end if;
  select count(*) filter (where hecho_at is not null), count(*) filter (where hecho_at is null) into v_hechas, v_pend from public.ruta_paradas where ruta_id = v_id;
  if v_pend = 0 then raise exception 'No queda ninguna tienda pendiente que pasar a otro día'; end if;
  select r.id into v_dst from public.rutas r where r.owner_id = v_uid and r.para = p_para and r.fecha = p_nueva;
  if v_dst is not null and exists (select 1 from public.ruta_paradas where ruta_id = v_dst) then
    if exists (select 1 from public.ruta_paradas where ruta_id = v_dst and hecho_at is not null) then raise exception 'Ese día ya tiene una ruta con visitas hechas'; end if;
    if not coalesce(p_reemplazar, false) then raise exception 'OCUPADO'; end if;
  end if;
  if v_dst is not null then delete from public.rutas where id = v_dst; end if;
  if v_hechas = 0 then
    update public.rutas set fecha = p_nueva, updated_at = now(), avisada_at = null where id = v_id;
  else
    select fija_id into v_fija from public.rutas where id = v_id;
    insert into public.rutas (owner_id, para, fecha, fija_id) values (v_uid, p_para, p_nueva, v_fija) returning id into v_dst;
    update public.ruta_paradas set ruta_id = v_dst where ruta_id = v_id and hecho_at is null;
    update public.ruta_paradas rp set orden = q.n from (select id, row_number() over (partition by ruta_id order by orden) n from public.ruta_paradas where ruta_id in (v_id, v_dst)) q where q.id = rp.id;
    update public.rutas set updated_at = now() where id = v_id;
  end if;
  if p_para <> v_uid and p_nueva >= (now() at time zone 'Europe/Madrid')::date then
    perform public._push_evento(p_para, 'Tu ruta ha cambiado de día', 'Ahora es ' || case p_nueva - (now() at time zone 'Europe/Madrid')::date when 0 then 'hoy' when 1 then 'mañana' else 'el ' || to_char(p_nueva, 'DD/MM') end
      || ': ' || v_pend || case when v_pend = 1 then ' tienda.' else ' tiendas.' end, './ruta.html');
    update public.rutas set avisada_at = now() where owner_id = v_uid and para = p_para and fecha = p_nueva;
  end if;
  return jsonb_build_object('ok', true, 'pasadas', v_pend, 'quedan', v_hechas);
end $$;

revoke all on function public.ruta_quitar(date, uuid), public.ruta_mover(date, uuid, date, boolean) from public, anon;
grant execute on function public.ruta_quitar(date, uuid), public.ruta_mover(date, uuid, date, boolean) to authenticated;
