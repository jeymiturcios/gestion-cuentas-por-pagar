-- ============================================================
-- Prueba de la migracion 10: ficha completa del proveedor y tabla de CAI
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 10 tiene que fallar (no existe la columna codigo).
--
-- Reglas que se prueban (decisiones 3 y 8 de la cliente y de la autora,
-- 15/12/2026, en docs/requisitos.md):
--   - el codigo es obligatorio y no se repite dentro de la empresa;
--   - RTN de 14 digitos si es local; NIT libre si es extranjero;
--   - cualquier proveedor puede tener CAI, con su rango y fecha limite;
--   - los rangos de los CAI activos de un proveedor no se cruzan;
--   - un CAI no se borra: se desactiva y se puede volver a activar.
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000021';
  otra       constant uuid := '99999999-0000-0000-0000-000000000023';
  local      constant uuid := '99999999-0000-0000-0000-000000000022';
  extranjero constant uuid := '99999999-0000-0000-0000-000000000024';
  usuaria    uuid;
  cai_1      uuid;
  cai_2      uuid;
  resultado  text;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- La ficha ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Proveedores S.A.', 'Prueba Proveedores', '09999999999921'),
    (otra,    'Otra Empresa Prueba Prov S.A.',   'Otra Prov',          '09999999999923');

  insert into proveedores (
    id, empresa_id, codigo, razon_social, nombre_comercial, rtn, tipo, codigo_pais, telefono,
    direccion, limite_credito, limite_credito_moneda, plazo_credito_dias, descuento_porcentaje,
    pbx, categoria, centro_costo, contacto_nombre, contacto_email, contacto_telefono
  ) values
    (local, empresa, 'P-001', 'Proveedor Local Prueba S.A.', 'Local Prueba', '09999999999922', 'LOCAL', 'HN', '2200-0000',
     'Barrio Ficticio, Tegucigalpa', 50000, 'HNL', 30, 2.5,
     '2200-1000', 'Materiales', 'CC-01', 'Contacto Ficticio', 'contacto@local-prueba.test', '9999-0000'),
    (extranjero, empresa, 'P-002', 'Foreign Supplier Test Inc.', 'Foreign Test', 'NIT-12-345', 'EXTRANJERO', 'US', '+1 555 0100',
     null, 2000, 'USD', 45, null, null, null, null, null, null, null);

  -- El mismo codigo en otra empresa si se puede.
  insert into proveedores (empresa_id, codigo, razon_social, nombre_comercial, rtn, telefono)
  values (otra, 'P-001', 'Otro Proveedor Prueba S.A.', 'Otro Prueba', '09999999999924', '2200-0001');

  if (select tipo from proveedores where id = local) <> 'LOCAL'
     or (select limite_credito_moneda from proveedores where id = extranjero) <> 'USD' then
    raise exception 'La ficha no guardo el tipo o la moneda del limite de credito';
  end if;

  -- El codigo no se repite dentro de la empresa.
  begin
    insert into proveedores (empresa_id, codigo, razon_social, nombre_comercial, rtn, telefono)
    values (empresa, 'P-001', 'Repetido S.A.', 'Repetido', '09999999999925', '2200-0002');
    raise exception 'Se pudo repetir el codigo P-001 en la misma empresa';
  exception when unique_violation then null;
  end;

  -- Sin codigo no se guarda.
  begin
    insert into proveedores (empresa_id, razon_social, nombre_comercial, rtn, telefono)
    values (empresa, 'Sin Codigo S.A.', 'Sin Codigo', '09999999999926', '2200-0003');
    raise exception 'Se pudo guardar un proveedor sin codigo';
  exception when not_null_violation then null;
  end;

  -- Un local con un RTN que no tiene 14 digitos no se guarda.
  begin
    insert into proveedores (empresa_id, codigo, razon_social, nombre_comercial, rtn, tipo, telefono)
    values (empresa, 'P-003', 'RTN Corto S.A.', 'RTN Corto', '12345', 'LOCAL', '2200-0004');
    raise exception 'Se pudo guardar un proveedor local con RTN de 5 digitos';
  exception when check_violation then null;
  end;

  -- Un descuento mayor que 100 % no se guarda.
  begin
    update proveedores set descuento_porcentaje = 150 where id = local;
    raise exception 'Se pudo guardar un descuento de 150 %%';
  exception when check_violation then null;
  end;

  -- ---------- La tabla de CAI ----------

  cai_1 := registrar_cai(empresa, local, 'CAI-PRUEBA-1', '000-001-01-00000001', '000-001-01-00005000', current_date + 90, usuaria);

  -- Un extranjero tambien puede tener CAI.
  perform registrar_cai(empresa, extranjero, 'CAI-PRUEBA-EXT', '000-001-01-00000001', '000-001-01-00001000', current_date + 90, usuaria);

  if not exists (select 1 from auditoria where entidad = 'cai' and accion = 'REGISTRAR' and entidad_id = cai_1::text) then
    raise exception 'El CAI no quedo en la auditoria';
  end if;

  -- Un rango que se cruza con otro CAI activo del mismo proveedor se rechaza.
  begin
    perform registrar_cai(empresa, local, 'CAI-PRUEBA-2', '000-001-01-00004000', '000-001-01-00009000', current_date + 90, usuaria);
    raise exception 'Se pudo registrar un rango que se cruza con CAI-PRUEBA-1';
  exception when raise_exception then
    if sqlerrm not like 'El rango se cruza con el CAI CAI-PRUEBA-1%' then raise; end if;
  end;

  -- El mismo correlativo en otro punto de emision no se cruza.
  perform registrar_cai(empresa, local, 'CAI-PRUEBA-3', '000-002-01-00000001', '000-002-01-00005000', current_date + 90, usuaria);

  -- Un rango al reves (desde mayor que hasta) se rechaza.
  begin
    perform registrar_cai(empresa, local, 'CAI-PRUEBA-4', '000-001-01-00009000', '000-001-01-00006000', current_date + 90, usuaria);
    raise exception 'Se pudo registrar un rango al reves';
  exception when raise_exception then
    if sqlerrm not like 'El rango no es válido%' then raise; end if;
  end;

  -- Un proveedor de otra empresa no existe para esta.
  begin
    perform registrar_cai(otra, local, 'CAI-PRUEBA-5', '000-003-01-00000001', '000-003-01-00000010', current_date + 90, usuaria);
    raise exception 'Se pudo registrar un CAI en un proveedor de otra empresa';
  exception when raise_exception then
    if sqlerrm not like 'El proveedor no existe en esta empresa%' then raise; end if;
  end;

  -- ---------- Desactivar y activar ----------

  resultado := cambiar_estado_cai(cai_1, empresa, false, usuaria);
  if resultado <> 'OK' or (select activo from proveedor_cai where id = cai_1) then
    raise exception 'Desactivar: esperado OK y el CAI inactivo; salio %', resultado;
  end if;

  -- Desactivado, su rango queda libre para el CAI nuevo.
  cai_2 := registrar_cai(empresa, local, 'CAI-PRUEBA-2', '000-001-01-00004000', '000-001-01-00009000', current_date + 180, usuaria);

  -- Y ya no se puede volver a activar el viejo: se cruzaria.
  resultado := cambiar_estado_cai(cai_1, empresa, true, usuaria);
  if resultado <> 'SE_CRUZA' or (select activo from proveedor_cai where id = cai_1) then
    raise exception 'Activar cruzado: esperado SE_CRUZA y el CAI inactivo; salio %', resultado;
  end if;

  resultado := cambiar_estado_cai(cai_1, otra, false, usuaria);
  if resultado <> 'NO_EXISTE' then
    raise exception 'CAI de otra empresa: esperado NO_EXISTE; salio %', resultado;
  end if;

  if not exists (select 1 from proveedor_cai where id = cai_1) then
    raise exception 'Desactivar borro el CAI';
  end if;

  -- Las columnas viejas del CAI ya no estan en proveedores.
  if exists (select 1 from information_schema.columns
              where table_name = 'proveedores' and column_name like 'cai%') then
    raise exception 'Quedaron columnas cai* en proveedores';
  end if;

  raise exception 'PRUEBA OK: todas las comprobaciones pasaron';
end;
$$;
