-- ============================================================
-- Migracion 09: anular pagos
-- Motivo: decision 6 de la cliente y de la autora (10/12/2026),
-- docs/requisitos.md:
--   - nada se borra: el pago se anula con motivo, y queda quien y cuando;
--   - sus facturas recuperan el saldo solas, porque facturas_saldo no cuenta
--     lo anulado;
--   - el cheque anulado se puede volver a registrar (indice parcial de la 07).
-- Hace todo o nada y bloquea las facturas del pago mientras revisa.
-- Prueba: database/pruebas/09_anular_pago.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- Devuelve un codigo que la API traduce en el mensaje para la usuaria:
--   OK, SIN_MOTIVO, NO_EXISTE, YA_ANULADO
create or replace function public.anular_pago(
  p_pago_id    uuid,
  p_empresa_id uuid,
  p_usuario_id uuid,
  p_motivo     text
) returns text
language plpgsql
set search_path = public
as $$
declare
  v_motivo text := trim(coalesce(p_motivo, ''));
  v_pago   pagos%rowtype;
begin
  if v_motivo = '' then
    return 'SIN_MOTIVO';
  end if;

  -- Primero las facturas (en orden fijo) y despues el pago: el mismo orden
  -- que registrar_pago, para que dos operaciones no se esperen entre si.
  perform 1 from facturas
   where id in (select factura_id from pago_aplicaciones
                 where pago_id = p_pago_id and empresa_id = p_empresa_id)
   order by id
   for update;

  select * into v_pago
    from pagos
   where id = p_pago_id and empresa_id = p_empresa_id
     for update;

  if not found then
    return 'NO_EXISTE';
  end if;
  if v_pago.anulado_at is not null then
    return 'YA_ANULADO';
  end if;

  update pagos
     set anulado_at = now(), anulado_por = p_usuario_id, motivo_anulacion = v_motivo
   where id = p_pago_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'ANULAR', 'pago', p_pago_id::text,
          jsonb_build_object('monto', v_pago.monto, 'referencia', v_pago.referencia, 'motivo', v_motivo));

  return 'OK';
end;
$$;

-- Solo la API (clave de servicio) puede anular pagos; nadie desde el navegador.
revoke all on function public.anular_pago(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.anular_pago(uuid, uuid, uuid, text) to service_role;

commit;
