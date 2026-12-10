-- ============================================================
-- Migracion 06: saldo en un solo lugar y anulaciones
-- Motivo: decisiones 6, 10 y 11 de la cliente (correo recibido el 10/12/2026).
--   - Nada se borra: facturas, pagos, recargos y notas de credito se anulan
--     y conservan su historial (quien, cuando y por que).
--   - Recargos e intereses: valores adicionales ligados a la factura,
--     separados de su valor original.
--   - Notas de credito: ligadas a la factura original (numero, fecha,
--     motivo, importe); bajan su saldo.
--   - saldo = total bruto + recargos - pagos - notas de credito,
--     sin contar lo anulado. Se calcula solo en la vista facturas_saldo.
-- Prueba: database/pruebas/06_saldo_y_anulaciones.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- Permite exigir que una nota de credito sea del mismo proveedor que su factura.
-- Se crea solo si falta: no se puede borrar y volver a crear porque
-- notas_credito depende de ella.
do $$
begin
  alter table facturas add constraint uq_facturas_id_empresa_proveedor
    unique (id, empresa_id, proveedor_id);
exception when duplicate_table or duplicate_object then
  null; -- ya existe
end $$;

-- ---------- Recargos e intereses ----------
-- Van en la moneda de su factura.

do $$
begin
  create type tipo_recargo as enum ('INTERES', 'RECARGO');
exception when duplicate_object then
  null; -- ya existe
end $$;

create table if not exists recargos (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id) on delete cascade,
  factura_id       uuid not null,
  fecha            date not null,
  tipo             tipo_recargo not null,
  concepto         text,
  monto            numeric(14,2) not null check (monto > 0),
  created_by       uuid references usuarios(id),
  created_at       timestamptz not null default now(),
  constraint fk_recargos_factura_empresa
    foreign key (factura_id, empresa_id)
    references facturas (id, empresa_id) on delete restrict
);

-- ---------- Notas de credito ----------
-- El numero no se repite para un mismo proveedor.

create table if not exists notas_credito (
  id               uuid primary key default gen_random_uuid(),
  empresa_id       uuid not null references empresas(id) on delete cascade,
  proveedor_id     uuid not null,
  factura_id       uuid not null,
  numero           text not null,
  fecha            date not null,
  motivo           text not null,
  monto            numeric(14,2) not null check (monto > 0),
  created_by       uuid references usuarios(id),
  created_at       timestamptz not null default now(),
  constraint uq_notas_credito_numero unique (empresa_id, proveedor_id, numero),
  constraint fk_notas_credito_factura
    foreign key (factura_id, empresa_id, proveedor_id)
    references facturas (id, empresa_id, proveedor_id) on delete restrict
);

create index if not exists idx_recargos_factura      on recargos (factura_id);
create index if not exists idx_notas_credito_factura on notas_credito (factura_id);

-- Misma regla que las demas tablas (migracion 03): cada usuaria ve solo
-- lo de sus empresas. La API usa la clave de servicio.
alter table recargos      enable row level security;
alter table notas_credito enable row level security;

drop policy if exists recargos_select on recargos;
create policy recargos_select on recargos
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

drop policy if exists notas_credito_select on notas_credito;
create policy notas_credito_select on notas_credito
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

-- ---------- Anulacion: la misma regla para las cuatro tablas ----------
-- Una anulacion siempre deja quien la hizo, cuando y por que
-- (el motivo es obligatorio: decision de la autora, 10/12/2026).
-- Se escribe una sola vez y se aplica a cada tabla.

do $$
declare
  tabla text;
begin
  foreach tabla in array array['facturas', 'pagos', 'recargos', 'notas_credito'] loop
    execute format('alter table %I add column if not exists anulado_at timestamptz', tabla);
    execute format('alter table %I add column if not exists anulado_por uuid references usuarios(id)', tabla);
    execute format('alter table %I add column if not exists motivo_anulacion text', tabla);
    execute format('alter table %I drop constraint if exists %I', tabla, 'ck_' || tabla || '_anulacion');
    execute format(
      'alter table %I add constraint %I check ('
      || '(anulado_at is null) = (anulado_por is null) '
      || 'and (anulado_at is null or length(trim(coalesce(motivo_anulacion, %L))) > 0))',
      tabla, 'ck_' || tabla || '_anulacion', '');
  end loop;
end $$;

-- ---------- El saldo, en un solo lugar ----------
-- Cada suma va en su propia subconsulta: con joins, un pago se contaria
-- una vez por cada recargo o nota de la misma factura.

drop view if exists facturas_saldo;
create view facturas_saldo with (security_invoker = true) as
with movimientos as (
  select f.id,
         f.empresa_id,
         f.numero_factura,
         f.total,
         f.fecha_vencimiento,
         f.anulado_at,
         coalesce((select sum(a.monto_aplicado)
                     from pago_aplicaciones a
                     join pagos p on p.id = a.pago_id
                    where a.factura_id = f.id and p.anulado_at is null), 0) as pagado,
         coalesce((select sum(r.monto)
                     from recargos r
                    where r.factura_id = f.id and r.anulado_at is null), 0) as recargos,
         coalesce((select sum(n.monto)
                     from notas_credito n
                    where n.factura_id = f.id and n.anulado_at is null), 0) as notas_credito
  from facturas f
)
select id,
       empresa_id,
       numero_factura,
       total,
       pagado,
       case when anulado_at is not null then 0
            else total + recargos - pagado - notas_credito
       end as saldo,
       case
         when anulado_at is not null                          then 'ANULADA'
         when total + recargos - pagado - notas_credito <= 0  then 'PAGADA'
         when fecha_vencimiento < current_date                then 'VENCIDA'
         when pagado > 0                                      then 'PARCIAL'
         else 'PENDIENTE'
       end as estado_calculado,
       recargos,
       notas_credito
from movimientos;

-- ---------- Anular una factura ----------
-- Todo o nada: marca la factura y deja la fila en auditoria en una sola
-- transaccion. "for update" bloquea la factura mientras se revisa, para que
-- nadie le aplique un pago entre la revision y la anulacion.
-- Devuelve un codigo; la API lo traduce en el mensaje para la usuaria.
--   OK, SIN_MOTIVO, NO_EXISTE, YA_ANULADA, TIENE_MOVIMIENTOS

create or replace function public.tiene_movimientos_activos(p_factura_id uuid)
returns boolean
language sql
stable
set search_path = public
as $$
  select exists (select 1 from pago_aplicaciones a join pagos p on p.id = a.pago_id
                  where a.factura_id = p_factura_id and p.anulado_at is null)
      or exists (select 1 from recargos
                  where factura_id = p_factura_id and anulado_at is null)
      or exists (select 1 from notas_credito
                  where factura_id = p_factura_id and anulado_at is null);
$$;

create or replace function public.anular_factura(
  p_factura_id uuid,
  p_empresa_id uuid,
  p_usuario_id uuid,
  p_motivo     text
)
returns text
language plpgsql
set search_path = public
as $$
declare
  v_factura facturas%rowtype;
  v_motivo  text := trim(coalesce(p_motivo, ''));
begin
  if v_motivo = '' then
    return 'SIN_MOTIVO';
  end if;

  select * into v_factura
    from facturas
   where id = p_factura_id and empresa_id = p_empresa_id
     for update;

  if not found then
    return 'NO_EXISTE';
  end if;
  if v_factura.anulado_at is not null then
    return 'YA_ANULADA';
  end if;
  if tiene_movimientos_activos(p_factura_id) then
    return 'TIENE_MOVIMIENTOS';
  end if;

  update facturas
     set anulado_at = now(), anulado_por = p_usuario_id,
         motivo_anulacion = v_motivo, updated_at = now()
   where id = p_factura_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'ANULAR', 'factura', p_factura_id::text,
          jsonb_build_object('numero_factura', v_factura.numero_factura, 'motivo', v_motivo));

  return 'OK';
end;
$$;

-- Solo la API (clave de servicio) puede anular; nadie desde el navegador.
revoke all on function public.anular_factura(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.anular_factura(uuid, uuid, uuid, text) to service_role;
revoke all on function public.tiene_movimientos_activos(uuid) from public, anon, authenticated;
grant execute on function public.tiene_movimientos_activos(uuid) to service_role;

commit;
