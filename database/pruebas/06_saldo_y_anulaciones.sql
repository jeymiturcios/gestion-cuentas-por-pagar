-- ============================================================
-- Prueba de la migracion 06: saldo en un solo lugar y anulaciones
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto, sin importar como
-- el editor maneje las transacciones. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual cuenta no cuadro (por ejemplo "A: saldo ...")
--
-- Antes de la migracion 06 tiene que fallar (no existen recargos,
-- notas_credito ni anular_factura).
--
-- Los valores esperados salen de la regla de la cliente, no del codigo:
--   saldo = total bruto + recargos - pagos - notas de credito,
--   sin contar lo anulado.
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa   constant uuid := '99999999-0000-0000-0000-000000000001';
  proveedor constant uuid := '99999999-0000-0000-0000-000000000002';
  factura_a constant uuid := '99999999-0000-0000-0000-00000000000a';
  factura_b constant uuid := '99999999-0000-0000-0000-00000000000b';
  factura_c constant uuid := '99999999-0000-0000-0000-00000000000c';
  pago_1    constant uuid := '99999999-0000-0000-0000-0000000000d1';
  pago_2    constant uuid := '99999999-0000-0000-0000-0000000000d2';
  usuaria   uuid;
  resultado text;
  f         record;
begin
  -- Quien anula: cualquier usuaria existente (la prueba no depende de cual).
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- Datos ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn)
  values (empresa, 'Empresa Prueba Saldo S. de R.L.', 'Prueba Saldo', '09999999999991');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn)
  values (proveedor, empresa, 'PRB-1', 'Proveedor Prueba S.A.', 'Proveedor Prueba', '09999999999992');

  -- A: con movimientos activos y anulados.  B: se anula.  C: vencida sin movimientos.
  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura_a, empresa, proveedor, 'PRUEBA-A', current_date, 30, current_date + 30,
     'HNL', 1, 10000, 10000, 0, 15, 1500, 11500),
    (factura_b, empresa, proveedor, 'PRUEBA-B', current_date, 30, current_date + 30,
     'HNL', 1, 4000, 4000, 0, 15, 600, 4600),
    (factura_c, empresa, proveedor, 'PRUEBA-C', current_date - 60, 30, current_date - 30,
     'HNL', 1, 2500, 2500, 0, 15, 375, 2875);

  update facturas
     set anulado_at = now(), anulado_por = usuaria, motivo_anulacion = 'Prueba'
   where id = factura_b;

  -- Pagos a la factura A: 5,000 activo y 3,000 anulado.
  insert into pagos (id, empresa_id, proveedor_id, fecha, monto, forma_pago, banco, numero_cuenta, referencia,
                     anulado_at, anulado_por, motivo_anulacion)
  values
    (pago_1, empresa, proveedor, current_date, 5000, 'CHEQUE', 'BAC', '0000-PRUEBA', 'PRUEBA-1', null, null, null),
    (pago_2, empresa, proveedor, current_date, 3000, 'CHEQUE', 'BAC', '0000-PRUEBA', 'PRUEBA-2', now(), usuaria, 'Prueba');

  insert into pago_aplicaciones (pago_id, factura_id, empresa_id, monto_aplicado) values
    (pago_1, factura_a, empresa, 5000),
    (pago_2, factura_a, empresa, 3000);

  -- Recargos a la factura A: 200 activo y 999 anulado.
  insert into recargos (empresa_id, factura_id, fecha, tipo, concepto, monto, anulado_at, anulado_por, motivo_anulacion)
  values
    (empresa, factura_a, current_date, 'INTERES', 'Prueba', 200, null, null, null),
    (empresa, factura_a, current_date, 'RECARGO', 'Prueba', 999, now(), usuaria, 'Prueba');

  -- Notas de credito a la factura A: 1,000 activa y 500 anulada.
  insert into notas_credito (empresa_id, proveedor_id, factura_id, numero, fecha, motivo, monto,
                             anulado_at, anulado_por, motivo_anulacion)
  values
    (empresa, proveedor, factura_a, 'NC-PRUEBA-1', current_date, 'Descuento', 1000, null, null, null),
    (empresa, proveedor, factura_a, 'NC-PRUEBA-2', current_date, 'Devolucion', 500, now(), usuaria, 'Prueba');

  -- ---------- Saldo ----------

  -- A: 11,500 + 200 - 5,000 - 1,000 = 5,700 (lo anulado no cuenta).
  select * into f from facturas_saldo where id = factura_a;
  if f.pagado <> 5000 then raise exception 'A: pagado esperado 5000, salio %', f.pagado; end if;
  if f.recargos <> 200 then raise exception 'A: recargos esperados 200, salio %', f.recargos; end if;
  if f.notas_credito <> 1000 then raise exception 'A: notas de credito esperadas 1000, salio %', f.notas_credito; end if;
  if f.saldo <> 5700 then raise exception 'A: saldo esperado 5700, salio %', f.saldo; end if;
  if f.estado_calculado <> 'PARCIAL' then raise exception 'A: estado esperado PARCIAL, salio %', f.estado_calculado; end if;

  -- B: anulada, no se le debe nada.
  select * into f from facturas_saldo where id = factura_b;
  if f.saldo <> 0 then raise exception 'B: una factura anulada no tiene saldo, salio %', f.saldo; end if;
  if f.estado_calculado <> 'ANULADA' then raise exception 'B: estado esperado ANULADA, salio %', f.estado_calculado; end if;

  -- C: sin movimientos y vencida, como antes de la migracion.
  select * into f from facturas_saldo where id = factura_c;
  if f.saldo <> 2875 then raise exception 'C: saldo esperado 2875, salio %', f.saldo; end if;
  if f.estado_calculado <> 'VENCIDA' then raise exception 'C: estado esperado VENCIDA, salio %', f.estado_calculado; end if;

  -- ---------- Reglas de la anulacion en la base ----------

  -- Siempre deja constancia de quien la hizo.
  begin
    update facturas set anulado_at = now(), motivo_anulacion = 'x' where id = factura_c;
    raise exception 'Se pudo anular sin dejar constancia de quien';
  exception when check_violation then
    null; -- correcto: la base lo rechazo
  end;

  -- El motivo es obligatorio (decision de la autora, 10/12/2026).
  begin
    update facturas set anulado_at = now(), anulado_por = usuaria where id = factura_c;
    raise exception 'Se pudo anular sin motivo';
  exception when check_violation then
    null; -- correcto: la base lo rechazo
  end;

  -- ---------- anular_factura ----------

  -- A tiene un pago, un recargo y una nota activos: primero se anulan esos.
  resultado := anular_factura(factura_a, empresa, usuaria, 'Prueba');
  if resultado <> 'TIENE_MOVIMIENTOS' then raise exception 'A con movimientos: esperado TIENE_MOVIMIENTOS, salio %', resultado; end if;

  resultado := anular_factura(factura_c, empresa, usuaria, '   ');
  if resultado <> 'SIN_MOTIVO' then raise exception 'Sin motivo: esperado SIN_MOTIVO, salio %', resultado; end if;

  -- Una factura de otra empresa no se encuentra.
  resultado := anular_factura(factura_c, gen_random_uuid(), usuaria, 'Prueba');
  if resultado <> 'NO_EXISTE' then raise exception 'Otra empresa: esperado NO_EXISTE, salio %', resultado; end if;

  resultado := anular_factura(factura_c, empresa, usuaria, '  Factura duplicada  ');
  if resultado <> 'OK' then raise exception 'C: esperado OK, salio %', resultado; end if;

  select * into f from facturas where id = factura_c;
  if f.anulado_por <> usuaria or f.motivo_anulacion <> 'Factura duplicada' then
    raise exception 'C: no quedo quien anulo o el motivo (%, %)', f.anulado_por, f.motivo_anulacion;
  end if;

  select * into f from facturas_saldo where id = factura_c;
  if f.saldo <> 0 or f.estado_calculado <> 'ANULADA' then
    raise exception 'C anulada: esperado saldo 0 y ANULADA, salio % y %', f.saldo, f.estado_calculado;
  end if;

  if not exists (select 1 from auditoria where entidad = 'factura' and accion = 'ANULAR'
                    and entidad_id = factura_c::text and usuario_id = usuaria) then
    raise exception 'C: la anulacion no quedo en la auditoria';
  end if;

  resultado := anular_factura(factura_c, empresa, usuaria, 'Otra vez');
  if resultado <> 'YA_ANULADA' then raise exception 'C otra vez: esperado YA_ANULADA, salio %', resultado; end if;

  -- Error a proposito: deshace todo lo que inserto la prueba.
  raise exception 'PRUEBA OK: todas las comprobaciones pasaron (no quedo nada guardado)';
end $$;
