-- ============================================================
-- Prueba de la migracion 08: notas de credito y recargos
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 08 tiene que fallar (no existe registrar_recargo).
--
-- Reglas que se prueban:
--   - recargos e intereses suben el saldo sin tocar el total (decision 10);
--   - una nota de credito baja el saldo y nunca supera el saldo (decision 11);
--   - nada se borra: se anula con motivo, y queda quien y cuando (decision 6);
--   - un recargo no se anula si el saldo quedaria negativo, y una nota anulada
--     libera su numero (decisiones de la autora, 13/12/2026).
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000001';
  otra       constant uuid := '99999999-0000-0000-0000-000000000003';
  proveedor  constant uuid := '99999999-0000-0000-0000-000000000002';
  factura_a  constant uuid := '99999999-0000-0000-0000-00000000000a'; -- L 1,150
  factura_e  constant uuid := '99999999-0000-0000-0000-00000000000e'; -- anulada
  usuaria    uuid;
  recargo    uuid;
  nota       uuid;
  pago       uuid;
  resultado  text;
  f          record;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- Datos ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Notas S. de R.L.', 'Prueba Notas', '09999999999991'),
    (otra,    'Otra Empresa Prueba S.A.',        'Otra Prueba',  '09999999999993');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn) values
    (proveedor, empresa, 'PRB-1', 'Proveedor Prueba S.A.', 'Proveedor Prueba', '09999999999992');

  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura_a, empresa, proveedor, 'PRUEBA-A', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150),
    (factura_e, empresa, proveedor, 'PRUEBA-E', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150);

  update facturas set anulado_at = now(), anulado_por = usuaria, motivo_anulacion = 'Prueba'
   where id = factura_e;

  -- ---------- Un interes sube el saldo, no el total ----------
  -- 1,150 + 100 = 1,250.

  recargo := registrar_recargo(empresa, factura_a, current_date, 'INTERES', 'Pago atrasado', 100, usuaria);

  select * into f from facturas_saldo where id = factura_a;
  if f.total <> 1150 or f.recargos <> 100 or f.saldo <> 1250 then
    raise exception 'Recargo: esperado total 1150, recargos 100 y saldo 1250; salio %, % y %', f.total, f.recargos, f.saldo;
  end if;
  if (select created_by from recargos where id = recargo) is distinct from usuaria then
    raise exception 'Recargo: no quedo quien lo registro';
  end if;
  if not exists (select 1 from auditoria where entidad = 'recargo' and accion = 'REGISTRAR' and entidad_id = recargo::text) then
    raise exception 'El recargo no quedo en la auditoria';
  end if;

  -- ---------- Una nota de credito baja el saldo ----------
  -- 1,250 - 250 = 1,000. El proveedor lo toma la base de la factura.

  nota := registrar_nota_credito(empresa, factura_a, 'NC-1', current_date, 'Descuento por volumen', 250, usuaria);

  select * into f from facturas_saldo where id = factura_a;
  if f.notas_credito <> 250 or f.saldo <> 1000 then
    raise exception 'Nota: esperado notas 250 y saldo 1000; salio % y %', f.notas_credito, f.saldo;
  end if;
  if (select proveedor_id from notas_credito where id = nota) <> proveedor then
    raise exception 'Nota: no quedo con el proveedor de su factura';
  end if;
  if not exists (select 1 from auditoria where entidad = 'nota_credito' and accion = 'REGISTRAR' and entidad_id = nota::text) then
    raise exception 'La nota de credito no quedo en la auditoria';
  end if;

  -- ---------- Lo que se rechaza ----------

  -- Una nota mayor que el saldo: A debe 1,000.
  begin
    perform registrar_nota_credito(empresa, factura_a, 'NC-2', current_date, 'Prueba', 1000.01, usuaria);
    raise exception 'Se pudo registrar una nota mayor que el saldo';
  exception when raise_exception then
    if sqlerrm not like 'La nota de crédito supera el saldo de la factura PRUEBA-A%' then raise; end if;
  end;

  -- El mismo numero de nota para el mismo proveedor.
  begin
    perform registrar_nota_credito(empresa, factura_a, 'NC-1', current_date, 'Prueba', 10, usuaria);
    raise exception 'Se pudo repetir el numero de una nota de credito';
  exception when unique_violation then
    null; -- correcto
  end;

  -- En una factura anulada, ni notas ni recargos.
  begin
    perform registrar_nota_credito(empresa, factura_e, 'NC-3', current_date, 'Prueba', 10, usuaria);
    raise exception 'Se pudo registrar una nota en una factura anulada';
  exception when raise_exception then
    if sqlerrm not like 'La factura PRUEBA-E está anulada%' then raise; end if;
  end;

  begin
    perform registrar_recargo(empresa, factura_e, current_date, 'RECARGO', null, 10, usuaria);
    raise exception 'Se pudo registrar un recargo en una factura anulada';
  exception when raise_exception then
    if sqlerrm not like 'La factura PRUEBA-E está anulada%' then raise; end if;
  end;

  -- Una factura de otra empresa.
  begin
    perform registrar_recargo(otra, factura_a, current_date, 'RECARGO', null, 10, usuaria);
    raise exception 'Se pudo registrar un recargo en la factura de otra empresa';
  exception when raise_exception then
    if sqlerrm not like 'La factura no existe en esta empresa%' then raise; end if;
  end;

  -- Montos en cero.
  begin
    perform registrar_recargo(empresa, factura_a, current_date, 'RECARGO', null, 0, usuaria);
    raise exception 'Se pudo registrar un recargo en cero';
  exception when raise_exception then
    if sqlerrm not like 'El monto debe ser mayor que cero%' then raise; end if;
  end;

  begin
    perform registrar_nota_credito(empresa, factura_a, 'NC-4', current_date, 'Prueba', 0, usuaria);
    raise exception 'Se pudo registrar una nota en cero';
  exception when raise_exception then
    if sqlerrm not like 'El monto debe ser mayor que cero%' then raise; end if;
  end;

  -- Nota sin numero o sin motivo.
  begin
    perform registrar_nota_credito(empresa, factura_a, '  ', current_date, 'Prueba', 10, usuaria);
    raise exception 'Se pudo registrar una nota sin numero';
  exception when raise_exception then
    if sqlerrm not like 'Escriba el número de la nota de crédito%' then raise; end if;
  end;

  begin
    perform registrar_nota_credito(empresa, factura_a, 'NC-5', current_date, '  ', 10, usuaria);
    raise exception 'Se pudo registrar una nota sin motivo';
  exception when raise_exception then
    if sqlerrm not like 'Escriba el motivo de la nota de crédito%' then raise; end if;
  end;

  -- Ningun rechazo dejo rastro: A sigue debiendo 1,000.
  select * into f from facturas_saldo where id = factura_a;
  if f.saldo <> 1000 then raise exception 'Un rechazo dejo rastro: A debe %', f.saldo; end if;

  -- ---------- Anular una nota de credito ----------

  resultado := anular_movimiento('NOTA_CREDITO', nota, factura_a, empresa, usuaria, '   ');
  if resultado <> 'SIN_MOTIVO' then raise exception 'Anular sin motivo: esperado SIN_MOTIVO, salio %', resultado; end if;

  resultado := anular_movimiento('NOTA_CREDITO', nota, factura_e, empresa, usuaria, 'Prueba');
  if resultado <> 'NO_EXISTE' then raise exception 'Anular con otra factura: esperado NO_EXISTE, salio %', resultado; end if;

  resultado := anular_movimiento('NOTA_CREDITO', nota, factura_a, otra, usuaria, 'Prueba');
  if resultado <> 'NO_EXISTE' then raise exception 'Anular desde otra empresa: esperado NO_EXISTE, salio %', resultado; end if;

  resultado := anular_movimiento('NOTA_CREDITO', nota, factura_a, empresa, usuaria, 'Importe equivocado');
  if resultado <> 'OK' then raise exception 'Anular nota: esperado OK, salio %', resultado; end if;

  select * into f from notas_credito where id = nota;
  if f.anulado_por is distinct from usuaria or f.motivo_anulacion <> 'Importe equivocado' then
    raise exception 'Nota anulada: no quedo quien ni por que';
  end if;
  if not exists (select 1 from auditoria where entidad = 'nota_credito' and accion = 'ANULAR' and entidad_id = nota::text) then
    raise exception 'La anulacion de la nota no quedo en la auditoria';
  end if;

  select * into f from facturas_saldo where id = factura_a;
  if f.saldo <> 1250 then raise exception 'Nota anulada: A deberia volver a 1250, salio %', f.saldo; end if;

  resultado := anular_movimiento('NOTA_CREDITO', nota, factura_a, empresa, usuaria, 'Otra vez');
  if resultado <> 'YA_ANULADO' then raise exception 'Anular dos veces: esperado YA_ANULADO, salio %', resultado; end if;

  -- La nota anulada libera su numero: se vuelve a registrar bien.
  perform registrar_nota_credito(empresa, factura_a, 'NC-1', current_date, 'Descuento por volumen', 250, usuaria);

  select * into f from facturas_saldo where id = factura_a;
  if f.saldo <> 1000 then raise exception 'Nota corregida: A deberia deber 1000, salio %', f.saldo; end if;

  -- ---------- Un recargo pagado no se anula ----------
  -- Se paga todo (1,000): saldo 0. Anular el interes de 100 dejaria -100.

  pago := registrar_pago(empresa, proveedor, current_date, 'HNL', 1, 'CHEQUE', 'BAC', '0001-PRUEBA', 'CHQ-1', null, usuaria,
    jsonb_build_array(jsonb_build_object('factura_id', factura_a, 'monto', 1000)));

  resultado := anular_movimiento('RECARGO', recargo, factura_a, empresa, usuaria, 'Se cobro de mas');
  if resultado <> 'DEJA_SALDO_NEGATIVO' then
    raise exception 'Recargo pagado: esperado DEJA_SALDO_NEGATIVO, salio %', resultado;
  end if;
  if (select anulado_at from recargos where id = recargo) is not null then
    raise exception 'Recargo pagado: quedo anulado aunque se rechazo';
  end if;

  -- Primero se anula el pago; despues el recargo si se puede: 1,150 - 250 = 900.
  update pagos set anulado_at = now(), anulado_por = usuaria, motivo_anulacion = 'Prueba'
   where id = pago;

  resultado := anular_movimiento('RECARGO', recargo, factura_a, empresa, usuaria, 'Se cobro de mas');
  if resultado <> 'OK' then raise exception 'Anular recargo: esperado OK, salio %', resultado; end if;

  select * into f from facturas_saldo where id = factura_a;
  if f.recargos <> 0 or f.saldo <> 900 then
    raise exception 'Recargo anulado: esperado recargos 0 y saldo 900; salio % y %', f.recargos, f.saldo;
  end if;

  -- Error a proposito: deshace todo lo que inserto la prueba.
  raise exception 'PRUEBA OK: todas las comprobaciones pasaron (no quedo nada guardado)';
end $$;
