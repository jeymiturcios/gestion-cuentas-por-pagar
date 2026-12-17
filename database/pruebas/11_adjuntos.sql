-- ============================================================
-- Prueba de la migracion 11: archivos adjuntos de las facturas
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 11 tiene que fallar (no existe registrar_adjunto).
--
-- Reglas que se prueban (requisitos.md y decisiones de la autora, 16/12/2026):
--   - deposito privado, solo PDF, JPG o PNG, maximo 10 MB;
--   - cada archivo guarda quien lo subio y su ruta no se repite;
--   - a una factura anulada no se le suben archivos;
--   - un archivo se anula con motivo, queda quien y cuando, y no se borra.
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000021';
  proveedor  constant uuid := '99999999-0000-0000-0000-000000000022';
  factura    constant uuid := '99999999-0000-0000-0000-0000000000c1';
  anulada    constant uuid := '99999999-0000-0000-0000-0000000000c2';
  otra       constant uuid := '99999999-0000-0000-0000-0000000000c3';
  tercera    constant uuid := '99999999-0000-0000-0000-0000000000c4';
  usuaria    uuid;
  primero    uuid;
  segundo    uuid;
  resultado  text;
  deposito   record;
  fila       adjuntos%rowtype;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  -- ---------- El deposito ----------

  select * into deposito from storage.buckets where id = 'adjuntos';
  if not found then
    raise exception 'No existe el deposito "adjuntos"';
  end if;
  if deposito.public then
    raise exception 'El deposito "adjuntos" tiene que ser privado';
  end if;
  if deposito.file_size_limit is distinct from 10485760 then
    raise exception 'El limite del deposito deberia ser 10 MB (10485760 bytes), es %', deposito.file_size_limit;
  end if;
  if not (deposito.allowed_mime_types @> array['application/pdf', 'image/jpeg', 'image/png']
          and array_length(deposito.allowed_mime_types, 1) = 3) then
    raise exception 'El deposito deberia aceptar solo PDF, JPG y PNG; acepta %', deposito.allowed_mime_types;
  end if;

  -- ---------- Datos ----------

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Adjuntos S. de R.L.', 'Prueba Adjuntos', '09999999999921');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn) values
    (proveedor, empresa, 'PRB-1', 'Proveedor Prueba Adjuntos S.A.', 'Proveedor Adjuntos', '09999999999922');

  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura, empresa, proveedor, 'PRUEBA-ADJ1', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150),
    (anulada, empresa, proveedor, 'PRUEBA-ADJ2', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150),
    (otra,    empresa, proveedor, 'PRUEBA-ADJ3', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150),
    (tercera, empresa, proveedor, 'PRUEBA-ADJ4', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150);

  perform anular_factura(anulada, empresa, usuaria, 'Factura de prueba');

  -- ---------- Registrar ----------

  primero := registrar_adjunto(empresa, factura, 'factura.pdf', 'application/pdf', 2048,
                               empresa || '/' || factura || '/a.pdf', usuaria);
  segundo := registrar_adjunto(empresa, otra, 'orden.png', 'image/png', 4096,
                               empresa || '/' || otra || '/b.png', usuaria);
  select * into fila from adjuntos where id = primero;
  if fila.created_by is distinct from usuaria then
    raise exception 'El archivo deberia guardar quien lo subio';
  end if;

  -- La misma ruta no se registra dos veces.
  begin
    perform registrar_adjunto(empresa, tercera, 'otra.pdf', 'application/pdf', 1,
                              empresa || '/' || factura || '/a.pdf', usuaria);
    raise exception 'La misma ruta no deberia registrarse dos veces';
  exception when unique_violation then
    null; -- esperado
  end;

  -- ---------- Factura anulada ----------

  begin
    perform registrar_adjunto(empresa, anulada, 'x.pdf', 'application/pdf', 1,
                              empresa || '/' || anulada || '/x.pdf', usuaria);
    resultado := 'SE REGISTRO';
  exception when sqlstate 'P0001' then
    resultado := sqlerrm;
  end;
  if resultado not like '%anulada: no se le adjuntan archivos%' then
    raise exception 'A una factura anulada no se le deberian subir archivos (salio: %)', resultado;
  end if;

  -- ---------- Anular un archivo ----------

  resultado := anular_adjunto(primero, factura, empresa, usuaria, '   ');
  if resultado <> 'SIN_MOTIVO' then
    raise exception 'Sin motivo deberia dar SIN_MOTIVO, dio %', resultado;
  end if;

  resultado := anular_adjunto(primero, anulada, empresa, usuaria, 'Otra factura');
  if resultado <> 'NO_EXISTE' then
    raise exception 'Un archivo de otra factura deberia dar NO_EXISTE, dio %', resultado;
  end if;

  resultado := anular_adjunto(primero, factura, empresa, usuaria, 'Era el PDF de otra factura');
  if resultado <> 'OK' then
    raise exception 'Anular deberia dar OK, dio %', resultado;
  end if;

  select * into fila from adjuntos where id = primero;
  if fila.id is null then
    raise exception 'El archivo anulado no deberia borrarse';
  end if;
  if fila.anulado_at is null or fila.anulado_por is distinct from usuaria
     or fila.motivo_anulacion <> 'Era el PDF de otra factura' then
    raise exception 'La anulacion deberia guardar quien, cuando y el motivo';
  end if;
  if not exists (select 1 from auditoria where entidad = 'adjunto' and entidad_id = primero::text and accion = 'ANULAR') then
    raise exception 'La anulacion deberia quedar en auditoria';
  end if;

  resultado := anular_adjunto(primero, factura, empresa, usuaria, 'Otra vez');
  if resultado <> 'YA_ANULADO' then
    raise exception 'Anular dos veces deberia dar YA_ANULADO, dio %', resultado;
  end if;

  if (select anulado_at from adjuntos where id = segundo) is not null then
    raise exception 'Anular un archivo no deberia tocar los demas';
  end if;

  raise exception 'PRUEBA OK: todas las comprobaciones pasaron';
end;
$$;
