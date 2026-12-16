-- ============================================================
-- Prueba de la migracion 07: registrar_pago
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 07 tiene que fallar (no existe registrar_pago).
--
-- Reglas de la cliente que se prueban:
--   - un mismo cheque puede pagar varias facturas (decision 5);
--   - nunca se aplica mas que el saldo;
--   - cada pago en una sola moneda;
--   - siempre queda quien registro el pago (decision 4).
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000001';
  otra       constant uuid := '99999999-0000-0000-0000-000000000003';
  proveedor  constant uuid := '99999999-0000-0000-0000-000000000002';
  proveedor2 constant uuid := '99999999-0000-0000-0000-000000000004';
  factura_a  constant uuid := '99999999-0000-0000-0000-00000000000a'; -- L 11,500
  factura_b  constant uuid := '99999999-0000-0000-0000-00000000000b'; -- L 4,600
  factura_c  constant uuid := '99999999-0000-0000-0000-00000000000c'; -- USD 920
  factura_d  constant uuid := '99999999-0000-0000-0000-00000000000d'; -- de otro proveedor
  factura_e  constant uuid := '99999999-0000-0000-0000-00000000000e'; -- anulada
  usuaria    uuid;
  pago       uuid;
  f          record;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- Datos ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Pagos S. de R.L.', 'Prueba Pagos', '09999999999991'),
    (otra,    'Otra Empresa Prueba S.A.',        'Otra Prueba',  '09999999999993');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn) values
    (proveedor,  empresa, 'PRB-1', 'Proveedor Prueba S.A.',  'Proveedor Prueba',  '09999999999992'),
    (proveedor2, empresa, 'PRB-2', 'Proveedor Prueba 2 S.A.', 'Proveedor Prueba 2', '09999999999994');

  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura_a, empresa, proveedor,  'PRUEBA-A', current_date - 40, 30, current_date - 10, 'HNL', 1,  10000, 10000, 0, 15, 1500, 11500),
    (factura_b, empresa, proveedor,  'PRUEBA-B', current_date,      30, current_date + 30, 'HNL', 1,   4000,  4000, 0, 15,  600,  4600),
    (factura_c, empresa, proveedor,  'PRUEBA-C', current_date,      30, current_date + 30, 'USD', 25,   800,   800, 0, 15,  120,   920),
    (factura_d, empresa, proveedor2, 'PRUEBA-D', current_date,      30, current_date + 30, 'HNL', 1,   1000,  1000, 0, 15,  150,  1150),
    (factura_e, empresa, proveedor,  'PRUEBA-E', current_date,      30, current_date + 30, 'HNL', 1,   1000,  1000, 0, 15,  150,  1150);

  update facturas set anulado_at = now(), anulado_por = usuaria, motivo_anulacion = 'Prueba'
   where id = factura_e;

  -- ---------- Un cheque paga dos facturas ----------
  -- 11,500 completo a A y 1,000 a B: el pago vale 12,500 (lo suma la base).

  pago := registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-1', null, usuaria,
    jsonb_build_array(jsonb_build_object('factura_id', factura_a, 'monto', 11500),
                      jsonb_build_object('factura_id', factura_b, 'monto', 1000)));

  select * into f from pagos where id = pago;
  if f.monto <> 12500 then raise exception 'Pago: monto esperado 12500, salio %', f.monto; end if;
  if f.created_by is distinct from usuaria then raise exception 'Pago: no quedo quien lo registro'; end if;

  select * into f from facturas_saldo where id = factura_a;
  if f.saldo <> 0 or f.estado_calculado <> 'PAGADA' then
    raise exception 'A: esperado saldo 0 y PAGADA, salio % y %', f.saldo, f.estado_calculado;
  end if;

  select * into f from facturas_saldo where id = factura_b;
  if f.saldo <> 3600 or f.estado_calculado <> 'PARCIAL' then
    raise exception 'B: esperado saldo 3600 y PARCIAL, salio % y %', f.saldo, f.estado_calculado;
  end if;

  if not exists (select 1 from auditoria where entidad = 'pago' and accion = 'REGISTRAR'
                    and entidad_id = pago::text and usuario_id = usuaria) then
    raise exception 'El pago no quedo en la auditoria';
  end if;

  -- ---------- Lo que se rechaza (y no deja nada guardado) ----------

  -- Mas que el saldo: B debe 3,600.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-2', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 3600.01)));
    raise exception 'Se pudo pagar mas que el saldo';
  exception when raise_exception then
    if sqlerrm not like 'El monto supera el saldo de la factura PRUEBA-B%' then raise; end if;
  end;

  -- Una factura ya pagada.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-3', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_a, 'monto', 1)));
    raise exception 'Se pudo pagar una factura sin saldo';
  exception when raise_exception then
    if sqlerrm not like 'El monto supera el saldo de la factura PRUEBA-A%' then raise; end if;
  end;

  -- Otra moneda: C esta en dolares.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-4', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_c, 'monto', 100)));
    raise exception 'Se pudo pagar en lempiras una factura en dolares';
  exception when raise_exception then
    if sqlerrm not like 'La factura PRUEBA-C está en otra moneda%' then raise; end if;
  end;

  -- Otro proveedor.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-5', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_d, 'monto', 100)));
    raise exception 'Se pudo pagar la factura de otro proveedor';
  exception when raise_exception then
    if sqlerrm not like 'Una de las facturas no pertenece a este proveedor%' then raise; end if;
  end;

  -- Otra empresa: la factura existe, pero no es de esa empresa.
  begin
    perform registrar_pago(otra, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-6', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 100)));
    raise exception 'Se pudo pagar la factura de otra empresa';
  exception when raise_exception then
    if sqlerrm not like 'Una de las facturas no pertenece a este proveedor%' then raise; end if;
  end;

  -- Factura anulada.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-7', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_e, 'monto', 100)));
    raise exception 'Se pudo pagar una factura anulada';
  exception when raise_exception then
    if sqlerrm not like 'La factura PRUEBA-E está anulada%' then raise; end if;
  end;

  -- La misma factura dos veces en un pago.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-8', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 100),
                        jsonb_build_object('factura_id', factura_b, 'monto', 100)));
    raise exception 'Se pudo poner la misma factura dos veces';
  exception when raise_exception then
    if sqlerrm not like 'Una factura aparece dos veces en el pago%' then raise; end if;
  end;

  -- Monto cero.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-9', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 0)));
    raise exception 'Se pudo pagar con monto cero';
  exception when raise_exception then
    if sqlerrm not like 'Los montos deben ser mayores que cero%' then raise; end if;
  end;

  -- Sin facturas.
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-10', null, usuaria,
      '[]'::jsonb);
    raise exception 'Se pudo registrar un pago sin facturas';
  exception when raise_exception then
    if sqlerrm not like 'El pago debe aplicarse al menos a una factura%' then raise; end if;
  end;

  -- El mismo cheque dos veces (doble clic, o se registro dos veces).
  begin
    perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-1', null, usuaria,
      jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 100)));
    raise exception 'Se pudo registrar dos veces el mismo cheque';
  exception when unique_violation then
    null; -- correcto
  end;

  -- Ninguno de los rechazos dejo pagos: B sigue debiendo 3,600.
  select * into f from facturas_saldo where id = factura_b;
  if f.saldo <> 3600 then raise exception 'Un pago rechazado dejo rastro: B debe %', f.saldo; end if;

  -- ---------- Corregir un pago: se anula y se vuelve a registrar ----------
  -- Con el pago anulado, el mismo cheque se puede volver a usar y el saldo vuelve.

  update pagos set anulado_at = now(), anulado_por = usuaria, motivo_anulacion = 'Monto equivocado'
   where id = pago;

  select * into f from facturas_saldo where id = factura_b;
  if f.saldo <> 4600 then raise exception 'Pago anulado: B deberia volver a 4600, salio %', f.saldo; end if;

  perform registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-1', null, usuaria,
    jsonb_build_array(jsonb_build_object('factura_id', factura_b, 'monto', 600)));

  select * into f from facturas_saldo where id = factura_b;
  if f.saldo <> 4000 then raise exception 'Pago corregido: B deberia deber 4000, salio %', f.saldo; end if;

  -- Error a proposito: deshace todo lo que inserto la prueba.
  raise exception 'PRUEBA OK: todas las comprobaciones pasaron (no quedo nada guardado)';
end $$;
