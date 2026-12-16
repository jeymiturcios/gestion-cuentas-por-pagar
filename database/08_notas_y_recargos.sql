-- ============================================================
-- Migracion 08: registrar y anular notas de credito y recargos
-- Motivo: decisiones 6, 10 y 11 de la cliente y decisiones de la autora
-- del 13/12/2026 (docs/requisitos.md):
--   - recargos e intereses suben el saldo sin tocar el total de la factura;
--   - una nota de credito baja el saldo y nunca lo supera;
--   - nada se borra: se anula con motivo, y queda quien y cuando;
--   - un recargo no se anula si el saldo quedaria negativo;
--   - una nota de credito anulada libera su numero;
--   - en una factura anulada no se registran notas ni recargos.
-- Cada funcion hace todo o nada y bloquea la factura mientras revisa.
-- Prueba: database/pruebas/08_notas_y_recargos.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- El numero de una nota no se repite para el mismo proveedor, pero una nota
-- anulada ya no cuenta: asi una nota mal registrada se anula y se vuelve a
-- registrar con su numero real (igual que un cheque anulado).
alter table notas_credito drop constraint if exists uq_notas_credito_numero;
drop index if exists uq_notas_credito_numero_activa;
create unique index uq_notas_credito_numero_activa
  on notas_credito (empresa_id, proveedor_id, numero)
  where anulado_at is null;

-- ---------- Bloquear la factura antes de tocar su saldo ----------
-- "for update" la bloquea hasta terminar: un pago, una nota o un recargo al
-- mismo tiempo esperan su turno y no se pasan del saldo entre los dos.

create or replace function public.bloquear_factura_activa(p_factura_id uuid, p_empresa_id uuid)
returns facturas
language plpgsql
set search_path = public
as $$
declare
  v_factura facturas%rowtype;
begin
  select * into v_factura
    from facturas
   where id = p_factura_id and empresa_id = p_empresa_id
     for update;

  if not found then
    raise exception 'La factura no existe en esta empresa';
  end if;
  if v_factura.anulado_at is not null then
    raise exception 'La factura % está anulada', v_factura.numero_factura;
  end if;

  return v_factura;
end;
$$;

-- ---------- Registrar un recargo o interes ----------

create or replace function public.registrar_recargo(
  p_empresa_id uuid,
  p_factura_id uuid,
  p_fecha      date,
  p_tipo       tipo_recargo,
  p_concepto   text,
  p_monto      numeric,
  p_usuario_id uuid
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_factura facturas%rowtype;
  v_id      uuid;
begin
  v_factura := bloquear_factura_activa(p_factura_id, p_empresa_id);

  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto debe ser mayor que cero';
  end if;

  insert into recargos (empresa_id, factura_id, fecha, tipo, concepto, monto, created_by)
  values (p_empresa_id, p_factura_id, p_fecha, p_tipo, nullif(trim(p_concepto), ''), p_monto, p_usuario_id)
  returning id into v_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'REGISTRAR', 'recargo', v_id::text,
          jsonb_build_object('numero_factura', v_factura.numero_factura, 'tipo', p_tipo, 'monto', p_monto));

  return v_id;
end;
$$;

-- ---------- Registrar una nota de credito ----------
-- El proveedor lo toma de la factura: nunca lo manda el navegador.

create or replace function public.registrar_nota_credito(
  p_empresa_id uuid,
  p_factura_id uuid,
  p_numero     text,
  p_fecha      date,
  p_motivo     text,
  p_monto      numeric,
  p_usuario_id uuid
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_factura facturas%rowtype;
  v_saldo   numeric(14,2);
  v_id      uuid;
begin
  v_factura := bloquear_factura_activa(p_factura_id, p_empresa_id);

  if trim(coalesce(p_numero, '')) = '' then
    raise exception 'Escriba el número de la nota de crédito';
  end if;
  if trim(coalesce(p_motivo, '')) = '' then
    raise exception 'Escriba el motivo de la nota de crédito';
  end if;
  if p_monto is null or p_monto <= 0 then
    raise exception 'El monto debe ser mayor que cero';
  end if;

  select saldo into v_saldo from facturas_saldo where id = p_factura_id;
  if p_monto > v_saldo then
    raise exception 'La nota de crédito supera el saldo de la factura %', v_factura.numero_factura;
  end if;

  insert into notas_credito (empresa_id, proveedor_id, factura_id, numero, fecha, motivo, monto, created_by)
  values (p_empresa_id, v_factura.proveedor_id, p_factura_id, trim(p_numero), p_fecha, trim(p_motivo), p_monto, p_usuario_id)
  returning id into v_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'REGISTRAR', 'nota_credito', v_id::text,
          jsonb_build_object('numero_factura', v_factura.numero_factura, 'numero', trim(p_numero), 'monto', p_monto));

  return v_id;
end;
$$;

-- ---------- Anular un recargo o una nota de credito ----------
-- La misma regla para los dos; la tabla sale del tipo, nunca del navegador.
-- Devuelve un codigo que la API traduce en el mensaje para la usuaria:
--   OK, SIN_MOTIVO, NO_EXISTE, YA_ANULADO, DEJA_SALDO_NEGATIVO

create or replace function public.anular_movimiento(
  p_tipo          text,
  p_movimiento_id uuid,
  p_factura_id    uuid,
  p_empresa_id    uuid,
  p_usuario_id    uuid,
  p_motivo        text
) returns text
language plpgsql
set search_path = public
as $$
declare
  v_tabla   text;
  v_entidad text;
  v_motivo  text := trim(coalesce(p_motivo, ''));
  v_monto   numeric(14,2);
  v_anulado timestamptz;
  v_filas   integer;
  v_saldo   numeric(14,2);
begin
  case p_tipo
    when 'RECARGO'      then v_tabla := 'recargos';      v_entidad := 'recargo';
    when 'NOTA_CREDITO' then v_tabla := 'notas_credito'; v_entidad := 'nota_credito';
    else raise exception 'Tipo de movimiento desconocido: %', p_tipo;
  end case;

  if v_motivo = '' then
    return 'SIN_MOTIVO';
  end if;

  -- Primero la factura y despues el movimiento: el mismo orden que los pagos.
  perform 1 from facturas where id = p_factura_id and empresa_id = p_empresa_id for update;

  execute format(
    'select monto, anulado_at from %I where id = $1 and factura_id = $2 and empresa_id = $3 for update',
    v_tabla)
    into v_monto, v_anulado
    using p_movimiento_id, p_factura_id, p_empresa_id;
  get diagnostics v_filas = row_count;

  if v_filas = 0 then
    return 'NO_EXISTE';
  end if;
  if v_anulado is not null then
    return 'YA_ANULADO';
  end if;

  -- Quitar un recargo baja el saldo: si ya estaba pagado, quedaria negativo.
  if p_tipo = 'RECARGO' then
    select saldo into v_saldo from facturas_saldo where id = p_factura_id;
    if v_saldo - v_monto < 0 then
      return 'DEJA_SALDO_NEGATIVO';
    end if;
  end if;

  execute format(
    'update %I set anulado_at = now(), anulado_por = $1, motivo_anulacion = $2 where id = $3',
    v_tabla)
    using p_usuario_id, v_motivo, p_movimiento_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'ANULAR', v_entidad, p_movimiento_id::text,
          jsonb_build_object('factura_id', p_factura_id, 'monto', v_monto, 'motivo', v_motivo));

  return 'OK';
end;
$$;

-- Solo la API (clave de servicio) puede usarlas; nadie desde el navegador.
revoke all on function public.bloquear_factura_activa(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bloquear_factura_activa(uuid, uuid) to service_role;
revoke all on function public.registrar_recargo(uuid, uuid, date, tipo_recargo, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.registrar_recargo(uuid, uuid, date, tipo_recargo, text, numeric, uuid) to service_role;
revoke all on function public.registrar_nota_credito(uuid, uuid, text, date, text, numeric, uuid) from public, anon, authenticated;
grant execute on function public.registrar_nota_credito(uuid, uuid, text, date, text, numeric, uuid) to service_role;
revoke all on function public.anular_movimiento(text, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.anular_movimiento(text, uuid, uuid, uuid, uuid, text) to service_role;

commit;
