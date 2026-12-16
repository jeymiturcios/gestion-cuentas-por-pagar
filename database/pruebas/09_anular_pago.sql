-- ============================================================
-- Prueba de la migracion 09: anular pagos
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 09 tiene que fallar (no existe anular_pago).
--
-- Reglas que se prueban (decision 6 de la cliente y de la autora, 10/12/2026):
--   - nada se borra: el pago se anula con motivo, y queda quien y cuando;
--   - sus facturas recuperan el saldo solas (el saldo se calcula);
--   - el cheque anulado se puede volver a registrar;
--   - una factura se puede anular cuando ya no tiene pagos activos.
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000011';
  otra       constant uuid := '99999999-0000-0000-0000-000000000013';
  proveedor  constant uuid := '99999999-0000-0000-0000-000000000012';
  factura_a  constant uuid := '99999999-0000-0000-0000-0000000000a1'; -- L 1,150
  factura_b  constant uuid := '99999999-0000-0000-0000-0000000000b1'; -- L 2,300
  usuaria    uuid;
  pago       uuid;
  resultado  text;
  p          record;
  saldo_a    numeric;
  saldo_b    numeric;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- Datos ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Pagos S. de R.L.', 'Prueba Pagos', '09999999999911'),
    (otra,    'Otra Empresa Prueba Pagos S.A.',  'Otra Pagos',   '09999999999913');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn) values
    (proveedor, empresa, 'PRB-1', 'Proveedor Prueba Pagos S.A.', 'Proveedor Pagos', '09999999999912');

  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura_a, empresa, proveedor, 'PRUEBA-PA', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150),
    (factura_b, empresa, proveedor, 'PRUEBA-PB', current_date, 30, current_date + 30, 'HNL', 1, 2000, 2000, 0, 15, 300, 2300);

  -- Un cheque de L 1,500: A completa (1,150) y B con un abono (350).
  pago := registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0000-PRUEBA', 'CHQ-P1', null, usuaria,
                         jsonb_build_array(jsonb_build_object('factura_id', factura_a, 'monto', 1150),
                                           jsonb_build_object('factura_id', factura_b, 'monto', 350)));

  -- ---------- Lo que se rechaza, sin cambiar nada ----------

  resultado := anular_pago(pago, empresa, usuaria, '   ');
  if resultado <> 'SIN_MOTIVO' then
    raise exception 'Sin motivo: esperado SIN_MOTIVO; salio %', resultado;
  end if;

  resultado := anular_pago(pago, otra, usuaria, 'Prueba');
  if resultado <> 'NO_EXISTE' then
    raise exception 'Pago de otra empresa: esperado NO_EXISTE; salio %', resultado;
  end if;

  if (select anulado_at from pagos where id = pago) is not null then
    raise exception 'Un intento rechazado dejo el pago anulado';
  end if;

  -- Con el pago activo, la factura A no se puede anular.
  if anular_factura(factura_a, empresa, usuaria, 'Prueba') <> 'TIENE_MOVIMIENTOS' then
    raise exception 'Se pudo anular una factura con un pago activo';
  end if;

  -- ---------- Anular el pago ----------

  resultado := anular_pago(pago, empresa, usuaria, '  Monto equivocado  ');
  if resultado <> 'OK' then
    raise exception 'Anular: esperado OK; salio %', resultado;
  end if;

  select * into p from pagos where id = pago;
  if p.anulado_at is null or p.anulado_por is distinct from usuaria or p.motivo_anulacion <> 'Monto equivocado' then
    raise exception 'Anular: no quedo cuando, quien o el motivo (%, %, %)', p.anulado_at, p.anulado_por, p.motivo_anulacion;
  end if;

  -- Nada se borra: el pago y sus aplicaciones siguen ahi.
  if (select count(*) from pago_aplicaciones where pago_id = pago) <> 2 then
    raise exception 'Anular borro las aplicaciones del pago';
  end if;

  -- Las facturas vuelven a su total: 1,150 y 2,300.
  select saldo into saldo_a from facturas_saldo where id = factura_a;
  select saldo into saldo_b from facturas_saldo where id = factura_b;
  if saldo_a <> 1150 or saldo_b <> 2300 then
    raise exception 'Saldos: esperado 1150 y 2300; salio % y %', saldo_a, saldo_b;
  end if;

  if not exists (select 1 from auditoria where entidad = 'pago' and accion = 'ANULAR' and entidad_id = pago::text) then
    raise exception 'La anulacion del pago no quedo en la auditoria';
  end if;

  resultado := anular_pago(pago, empresa, usuaria, 'Otra vez');
  if resultado <> 'YA_ANULADO' then
    raise exception 'Anular dos veces: esperado YA_ANULADO; salio %', resultado;
  end if;

  -- ---------- Despues de anular ----------

  -- El mismo cheque se vuelve a registrar con el monto correcto.
  perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0000-PRUEBA', 'CHQ-P1', null, usuaria,
                         jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 300)));

  -- A ya no tiene pagos activos: ahora si se puede anular.
  if anular_factura(factura_a, empresa, usuaria, 'Registrada dos veces') <> 'OK' then
    raise exception 'No se pudo anular una factura sin pagos activos';
  end if;

  raise exception 'PRUEBA OK: todas las comprobaciones pasaron';
end;
$$;
