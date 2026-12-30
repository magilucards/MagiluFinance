-- Una sola serie de facturas por NIF. El espacio de un colaborador que comparte el NIF del dueño no emite
-- facturas propias: llevaría su propia numeración (2027-0001) y la duplicaría. Se factura desde el espacio del dueño.
-- Aplicado en producción el 2026-12-30 (migración factura_serie_unica).
do $$
declare v_def text; v_old text := $o$  if auth.uid() is null or v_space is null then raise exception 'No autenticado'; end if;
$o$; v_new text;
begin
  select pg_get_functiondef(oid) into v_def from pg_proc where proname = 'emit_invoice' and pronamespace = 'public'::regnamespace;
  if position(v_old in v_def) = 0 then raise exception 'emit_invoice ha cambiado: no se aplica el parche'; end if;
  if position('SERIE_UNICA' in v_def) > 0 then return; end if;
  v_new := v_old || $n$
  if exists (select 1 from app_members m
               join settings sd on sd.user_id = m.owner_id
               join settings sc on sc.user_id = m.user_id
              where m.user_id = v_space and m.activo and m.role = 'depositos'
                and coalesce(btrim(sc.company_cif), '') <> ''
                and upper(btrim(sc.company_cif)) = upper(btrim(sd.company_cif))) then
    raise exception 'SERIE_UNICA: las facturas se emiten desde el espacio principal para llevar una sola numeración. Cambia de espacio y factura allí.';
  end if;
$n$;
  execute replace(v_def, v_old, v_new);
end $$;
