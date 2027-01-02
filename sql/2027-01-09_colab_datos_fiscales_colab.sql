-- El colaborador también puede leer los datos fiscales de su liquidación (los suyos y los de quien le paga), para descargar el PDF.
-- Con p_colab null (o su propio id) se resuelve su dueño. El dueño sigue pidiéndolos con el id de su colaborador.
create or replace function public.colab_datos_fiscales(p_colab uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid(); v_owner uuid; v_colab uuid;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if p_colab is not null and exists (select 1 from public.app_members m where m.user_id = p_colab and m.owner_id = v_uid and m.role = 'depositos') then
    v_owner := v_uid; v_colab := p_colab;
  elsif p_colab is null or p_colab = v_uid then
    select m.owner_id into v_owner from public.app_members m where m.user_id = v_uid and m.role = 'depositos' and m.activo limit 1;
    v_colab := v_uid;
  end if;
  if v_owner is null then raise exception 'No es colaborador tuyo' using errcode = '42501'; end if;
  return jsonb_build_object(
    'colab', (select jsonb_build_object('nombre', s.company_legal_name, 'nif', s.company_cif, 'direccion', s.company_address, 'cp', s.company_postal_code, 'poblacion', s.company_city, 'provincia', s.company_province)
                from public.settings s where s.user_id = v_colab),
    'dueno', (select jsonb_build_object('nombre', s.company_legal_name, 'nif', s.company_cif, 'direccion', s.company_address, 'cp', s.company_postal_code, 'poblacion', s.company_city, 'provincia', s.company_province)
                from public.settings s where s.user_id = v_owner));
end $function$;
revoke all on function public.colab_datos_fiscales(uuid) from public, anon;
grant execute on function public.colab_datos_fiscales(uuid) to authenticated, colaborador;
