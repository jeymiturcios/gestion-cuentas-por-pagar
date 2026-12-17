-- ============================================================
-- Migracion 12: un solo archivo vigente por factura
-- Motivo: decision de la autora (16/12/2026), que reemplaza la de "varios
-- archivos" de la migracion 11 y sigue la seccion 1 de requisitos.md ("un
-- documento adjunto"). Para cambiar el archivo se anula el actual y se sube
-- otro; el anulado queda en el historial.
-- Antes de correrla: si alguna factura ya tiene dos archivos vigentes, el
-- indice no se crea y el error lo dice. Se anula uno desde la pantalla y se
-- vuelve a correr.
-- Prueba: database/pruebas/12_un_adjunto_por_factura.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- La regla en la base: dos usuarias subiendo a la vez no dejan dos vigentes.
create unique index if not exists uq_adjuntos_vigente_por_factura
  on adjuntos (factura_id)
  where anulado_at is null;

-- Igual que en la migracion 11, mas la revision del archivo vigente. El
-- hint YA_TIENE_ARCHIVO le dice a la API cual regla fallo.
create or replace function public.registrar_adjunto(
  p_empresa_id     uuid,
  p_factura_id     uuid,
  p_nombre_archivo text,
  p_mime_type      text,
  p_tamano_bytes   bigint,
  p_ruta           text,
  p_usuario_id     uuid
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_factura facturas%rowtype;
  v_id      uuid;
begin
  select * into v_factura
    from facturas
   where id = p_factura_id and empresa_id = p_empresa_id
     for update;

  if not found then
    raise exception 'La factura no existe en esta empresa' using errcode = 'P0001';
  end if;
  if v_factura.anulado_at is not null then
    raise exception 'La factura está anulada: no se le adjuntan archivos' using errcode = 'P0001';
  end if;
  if exists (select 1 from adjuntos where factura_id = p_factura_id and anulado_at is null) then
    raise exception 'Esta factura ya tiene un archivo. Para cambiarlo, anule el actual.'
      using errcode = 'P0001', hint = 'YA_TIENE_ARCHIVO';
  end if;

  insert into adjuntos (empresa_id, factura_id, nombre_archivo, mime_type, tamano_bytes, url, created_by)
  values (p_empresa_id, p_factura_id, p_nombre_archivo, p_mime_type, p_tamano_bytes, p_ruta, p_usuario_id)
  returning id into v_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'CREAR', 'adjunto', v_id::text,
          jsonb_build_object('factura', v_factura.numero_factura, 'archivo', p_nombre_archivo));

  return v_id;
end;
$$;

revoke all on function public.registrar_adjunto(uuid, uuid, text, text, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.registrar_adjunto(uuid, uuid, text, text, bigint, text, uuid) to service_role;

commit;
