-- ============================================================
-- Migracion 07: registrar pagos con una funcion que hace todo o nada
-- Motivo: reglas de la cliente sobre pagos (requisitos, decisiones 4 y 5):
--   - un mismo cheque o transferencia puede pagar varias facturas;
--   - nunca se aplica mas que el saldo (el saldo sale de facturas_saldo);
--   - cada pago en una sola moneda, igual a la de sus facturas;
--   - siempre queda quien registro el pago.
-- Si algo falla, no queda nada guardado: ni el pago ni sus aplicaciones.
-- Prueba: database/pruebas/07_registrar_pago.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- El mismo cheque o transferencia no se registra dos veces (por ejemplo,
-- con un doble clic). Un pago anulado no cuenta: asi un pago mal registrado
-- se anula y se vuelve a registrar con el mismo cheque.
drop index if exists uq_pagos_referencia_activa;
create unique index uq_pagos_referencia_activa
  on pagos (empresa_id, banco, numero_cuenta, referencia)
  where anulado_at is null;

-- Revisa cada factura del pago y devuelve el total. Falla con un mensaje
-- para la usuaria si alguna no se puede pagar asi.
create or replace function public.validar_aplicaciones_de_pago(
  p_empresa_id   uuid,
  p_proveedor_id uuid,
  p_moneda       tipo_moneda,
  p_aplicaciones jsonb
) returns numeric
language plpgsql
set search_path = public
as $$
declare
  v_total   numeric(14,2) := 0;
  v_aplic   record;
  v_factura record;
  v_saldo   numeric(14,2);
begin
  if jsonb_typeof(p_aplicaciones) is distinct from 'array' or jsonb_array_length(p_aplicaciones) = 0 then
    raise exception 'El pago debe aplicarse al menos a una factura';
  end if;

  if (select count(distinct e->>'factura_id') from jsonb_array_elements(p_aplicaciones) e)
     <> jsonb_array_length(p_aplicaciones) then
    raise exception 'Una factura aparece dos veces en el pago';
  end if;

  for v_aplic in
    select (e->>'factura_id')::uuid as factura_id, (e->>'monto')::numeric(14,2) as monto
      from jsonb_array_elements(p_aplicaciones) e
  loop
    select id, numero_factura, moneda, proveedor_id, empresa_id, anulado_at into v_factura
      from facturas where id = v_aplic.factura_id;

    if not found or v_factura.empresa_id <> p_empresa_id or v_factura.proveedor_id <> p_proveedor_id then
      raise exception 'Una de las facturas no pertenece a este proveedor';
    end if;
    if v_factura.anulado_at is not null then
      raise exception 'La factura % está anulada', v_factura.numero_factura;
    end if;
    if v_factura.moneda <> p_moneda then
      raise exception 'La factura % está en otra moneda', v_factura.numero_factura;
    end if;
    if v_aplic.monto is null or v_aplic.monto <= 0 then
      raise exception 'Los montos deben ser mayores que cero';
    end if;

    select saldo into v_saldo from facturas_saldo where id = v_aplic.factura_id;
    if v_aplic.monto > v_saldo then
      raise exception 'El monto supera el saldo de la factura %', v_factura.numero_factura;
    end if;

    v_total := v_total + v_aplic.monto;
  end loop;

  return v_total;
end;
$$;

create or replace function public.registrar_pago(
  p_empresa_id    uuid,
  p_proveedor_id  uuid,
  p_fecha         date,
  p_moneda        tipo_moneda,
  p_tipo_cambio   numeric,
  p_forma_pago    forma_pago,
  p_banco         banco,
  p_numero_cuenta text,
  p_referencia    text,
  p_nota          text,
  p_usuario_id    uuid,
  p_aplicaciones  jsonb
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_pago_id uuid;
  v_total   numeric(14,2);
begin
  -- Bloquea las facturas (en orden fijo) hasta terminar: dos pagos al mismo
  -- tiempo a la misma factura no pueden pasarse del saldo entre los dos.
  perform 1 from facturas
   where id in (select (e->>'factura_id')::uuid
                  from jsonb_array_elements(case when jsonb_typeof(p_aplicaciones) = 'array'
                                                 then p_aplicaciones else '[]'::jsonb end) e)
   order by id
   for update;

  -- El total lo suma la base: nunca se usa uno que mande el navegador.
  v_total := validar_aplicaciones_de_pago(p_empresa_id, p_proveedor_id, p_moneda, p_aplicaciones);

  insert into pagos (empresa_id, proveedor_id, fecha, monto, moneda, tipo_cambio,
                     forma_pago, banco, numero_cuenta, referencia, nota, created_by)
  values (p_empresa_id, p_proveedor_id, p_fecha, v_total, p_moneda, p_tipo_cambio,
          p_forma_pago, p_banco, trim(p_numero_cuenta), trim(p_referencia), p_nota, p_usuario_id)
  returning id into v_pago_id;

  insert into pago_aplicaciones (pago_id, factura_id, empresa_id, monto_aplicado)
  select v_pago_id, (e->>'factura_id')::uuid, p_empresa_id, (e->>'monto')::numeric(14,2)
    from jsonb_array_elements(p_aplicaciones) e;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'REGISTRAR', 'pago', v_pago_id::text,
          jsonb_build_object('monto', v_total, 'referencia', trim(p_referencia), 'aplicaciones', p_aplicaciones));

  return v_pago_id;
end;
$$;

-- Solo la API (clave de servicio) puede registrar pagos; nadie desde el navegador.
revoke all on function public.validar_aplicaciones_de_pago(uuid, uuid, tipo_moneda, jsonb)
  from public, anon, authenticated;
grant execute on function public.validar_aplicaciones_de_pago(uuid, uuid, tipo_moneda, jsonb)
  to service_role;
revoke all on function public.registrar_pago(uuid, uuid, date, tipo_moneda, numeric, forma_pago, banco, text, text, text, uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.registrar_pago(uuid, uuid, date, tipo_moneda, numeric, forma_pago, banco, text, text, text, uuid, jsonb)
  to service_role;

commit;
