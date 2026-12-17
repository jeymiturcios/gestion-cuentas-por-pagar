-- ============================================================
-- Prueba de la migracion 12: un solo archivo vigente por factura
-- Se corre en el editor SQL de Supabase.
--
-- Todo va en UN solo bloque y termina SIEMPRE con un error a proposito:
-- asi Postgres deshace todo lo que la prueba inserto. No deja nada guardado.
--
--   Paso:  el error dice  "PRUEBA OK: todas las comprobaciones pasaron"
--   Falla: el error dice  cual regla no se cumplio
--
-- Antes de la migracion 12 tiene que fallar: deja subir un segundo archivo.
--
-- Reglas que se prueban (decision de la autora, 16/12/2026):
--   - una factura tiene un solo archivo vigente;
--   - para cambiarlo se anula el actual y entonces si se sube otro;
--   - la base lo cuida aunque se salten la funcion (indice unico).
-- Datos ficticios.
-- ============================================================

do $$
declare
  empresa    constant uuid := '99999999-0000-0000-0000-000000000031';
  proveedor  constant uuid := '99999999-0000-0000-0000-000000000032';
  factura    constant uuid := '99999999-0000-0000-0000-0000000000d1';
  usuaria    uuid;
  primero    uuid;
  resultado  text;
  pista      text;
begin
  select id into usuaria from usuarios order by created_at limit 1;
  if usuaria is null then
    raise exception 'La prueba necesita al menos una usuaria registrada';
  end if;

  insert into empresas (id, razon_social, nombre_comercial, rtn) values
    (empresa, 'Empresa Prueba Un Adjunto S. de R.L.', 'Prueba Un Adjunto', '09999999999931');

  insert into proveedores (id, empresa_id, codigo, razon_social, nombre_comercial, rtn) values
    (proveedor, empresa, 'PRB-1', 'Proveedor Prueba Un Adjunto S.A.', 'Proveedor Un Adjunto', '09999999999932');

  insert into facturas (
    id, empresa_id, proveedor_id, numero_factura, fecha_factura, dias_credito, fecha_vencimiento,
    moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total
  ) values
    (factura, empresa, proveedor, 'PRUEBA-UNA1', current_date, 30, current_date + 30, 'HNL', 1, 1000, 1000, 0, 15, 150, 1150);

  primero := registrar_adjunto(empresa, factura, 'factura.pdf', 'application/pdf', 2048,
                               empresa || '/' || factura || '/a.pdf', usuaria);

  -- ---------- Un segundo archivo vigente no se acepta ----------

  begin
    perform registrar_adjunto(empresa, factura, 'otra.pdf', 'application/pdf', 1024,
                              empresa || '/' || factura || '/b.pdf', usuaria);
    resultado := 'SE REGISTRO';
  exception when sqlstate 'P0001' then
    get stacked diagnostics resultado = message_text, pista = pg_exception_hint;
  end;
  if resultado is distinct from 'Esta factura ya tiene un archivo. Para cambiarlo, anule el actual.'
     or pista is distinct from 'YA_TIENE_ARCHIVO' then
    raise exception 'Un segundo archivo vigente no deberia aceptarse (salio: %, pista: %)', resultado, pista;
  end if;

  -- Ni siquiera insertando directo en la tabla.
  begin
    insert into adjuntos (empresa_id, factura_id, nombre_archivo, mime_type, tamano_bytes, url, created_by)
    values (empresa, factura, 'directo.pdf', 'application/pdf', 1, empresa || '/' || factura || '/c.pdf', usuaria);
    resultado := 'SE INSERTO';
  exception when unique_violation then
    resultado := 'BLOQUEADO';
  end;
  if resultado <> 'BLOQUEADO' then
    raise exception 'La base deberia impedir dos archivos vigentes en la misma factura';
  end if;

  -- ---------- Anulando el actual, se puede subir otro ----------

  resultado := anular_adjunto(primero, factura, empresa, usuaria, 'Era el PDF de otra factura');
  if resultado <> 'OK' then
    raise exception 'Anular deberia dar OK, dio %', resultado;
  end if;

  perform registrar_adjunto(empresa, factura, 'correcta.pdf', 'application/pdf', 2048,
                            empresa || '/' || factura || '/d.pdf', usuaria);

  if (select count(*) from adjuntos where factura_id = factura) <> 2
     or (select count(*) from adjuntos where factura_id = factura and anulado_at is null) <> 1 then
    raise exception 'Deberia quedar el anulado en el historial y uno solo vigente';
  end if;

  raise exception 'PRUEBA OK: todas las comprobaciones pasaron';
end;
$$;
