-- ============================================================
-- Migracion 11: archivos adjuntos de las facturas
-- Motivo: requisitos.md (adjuntos PDF, JPG o PNG de maximo 10 MB, archivos
-- privados) y decisiones de la autora (16/12/2026):
--   - una factura puede tener varios archivos;
--   - un archivo equivocado no se borra: se anula con motivo, y queda
--     quien y cuando (como pagos, notas y recargos);
--   - a una factura anulada no se le suben archivos.
-- El archivo vive en Supabase Storage, en el deposito privado "adjuntos",
-- con la ruta empresa_id/factura_id/<uuid>.<ext>. La columna url guarda esa
-- ruta interna, nunca un enlace publico.
-- Prueba: database/pruebas/11_adjuntos.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- ---------- Deposito privado ----------
-- Storage rechaza al subir lo que no sea PDF, JPG o PNG, o pase de 10 MB
-- (10 * 1024 * 1024 bytes). La API lo vuelve a revisar al confirmar.
-- Sin politicas para "authenticated": desde el navegador solo se sube con el
-- enlace firmado que da la API, y solo se ve con otro enlace firmado de 60 s.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('adjuntos', 'adjuntos', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update
   set public = false,
       file_size_limit = excluded.file_size_limit,
       allowed_mime_types = excluded.allowed_mime_types;

-- ---------- Quien lo subio y su anulacion ----------

alter table adjuntos add column if not exists created_by       uuid references usuarios(id);
alter table adjuntos add column if not exists anulado_at       timestamptz;
alter table adjuntos add column if not exists anulado_por      uuid references usuarios(id);
alter table adjuntos add column if not exists motivo_anulacion text;

-- La misma regla que las otras anulaciones (migracion 06).
alter table adjuntos drop constraint if exists ck_adjuntos_anulacion;
alter table adjuntos add constraint ck_adjuntos_anulacion check (
  (anulado_at is null) = (anulado_por is null)
  and (anulado_at is null or length(trim(coalesce(motivo_anulacion, ''))) > 0)
);

-- Una ruta no se registra dos veces.
create unique index if not exists uq_adjuntos_url on adjuntos (url);
create index if not exists idx_adjuntos_factura on adjuntos (factura_id);

-- Cada usuaria ve solo los de sus empresas (como las demas tablas).
drop policy if exists adjuntos_select on adjuntos;
create policy adjuntos_select on adjuntos
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

-- ---------- Registrar ----------
-- Todo o nada: bloquea la factura, revisa que no este anulada y guarda la
-- fila con su auditoria. Las reglas que fallan levantan P0001 con el
-- mensaje para la usuaria (como registrar_recargo).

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

  insert into adjuntos (empresa_id, factura_id, nombre_archivo, mime_type, tamano_bytes, url, created_by)
  values (p_empresa_id, p_factura_id, p_nombre_archivo, p_mime_type, p_tamano_bytes, p_ruta, p_usuario_id)
  returning id into v_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'CREAR', 'adjunto', v_id::text,
          jsonb_build_object('factura', v_factura.numero_factura, 'archivo', p_nombre_archivo));

  return v_id;
end;
$$;

-- ---------- Anular ----------
-- Devuelve un codigo que la API traduce: OK, SIN_MOTIVO, NO_EXISTE, YA_ANULADO.
-- El archivo se queda en Storage: nada se borra.

create or replace function public.anular_adjunto(
  p_adjunto_id uuid,
  p_factura_id uuid,
  p_empresa_id uuid,
  p_usuario_id uuid,
  p_motivo     text
) returns text
language plpgsql
set search_path = public
as $$
declare
  v_motivo  text := trim(coalesce(p_motivo, ''));
  v_adjunto adjuntos%rowtype;
begin
  if v_motivo = '' then
    return 'SIN_MOTIVO';
  end if;

  select * into v_adjunto
    from adjuntos
   where id = p_adjunto_id and factura_id = p_factura_id and empresa_id = p_empresa_id
     for update;

  if not found then
    return 'NO_EXISTE';
  end if;
  if v_adjunto.anulado_at is not null then
    return 'YA_ANULADO';
  end if;

  update adjuntos
     set anulado_at = now(), anulado_por = p_usuario_id, motivo_anulacion = v_motivo
   where id = p_adjunto_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'ANULAR', 'adjunto', p_adjunto_id::text,
          jsonb_build_object('archivo', v_adjunto.nombre_archivo, 'motivo', v_motivo));

  return 'OK';
end;
$$;

-- Solo la API (clave de servicio) registra y anula; nadie desde el navegador.
revoke all on function public.registrar_adjunto(uuid, uuid, text, text, bigint, text, uuid) from public, anon, authenticated;
grant execute on function public.registrar_adjunto(uuid, uuid, text, text, bigint, text, uuid) to service_role;
revoke all on function public.anular_adjunto(uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.anular_adjunto(uuid, uuid, uuid, uuid, text) to service_role;

commit;
