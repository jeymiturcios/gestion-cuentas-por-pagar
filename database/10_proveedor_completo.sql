-- ============================================================
-- Migracion 10: ficha completa del proveedor y tabla de CAI
-- Motivo: decisiones 3 y 8 de la cliente y de la autora (15/12/2026),
-- docs/requisitos.md:
--   - ficha con codigo, tipo (local o extranjero), pais, direccion,
--     credito, descuento, PBX, categoria, centro de costo y contacto;
--   - el codigo no se repite dentro de la empresa;
--   - RTN de 14 digitos si es local; NIT u otro, libre, si es extranjero;
--   - cada proveedor tiene una tabla de CAI, cada uno con su rango y su
--     fecha limite; los rangos de sus CAI activos no se cruzan;
--   - un CAI no se borra: se desactiva y se puede volver a activar.
-- Los CAI que ya estaban en proveedores se copian a la tabla nueva y las
-- columnas viejas se quitan. Las facturas conservan su copia (ADR-003).
-- Prueba: database/pruebas/10_proveedor_completo.sql
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

do $$
begin
  create type tipo_proveedor as enum ('LOCAL', 'EXTRANJERO');
exception when duplicate_object then null;
end $$;

-- ---------- La ficha ----------

alter table proveedores
  add column if not exists codigo                text,
  add column if not exists tipo                  tipo_proveedor not null default 'LOCAL',
  add column if not exists codigo_pais           text not null default 'HN',
  add column if not exists direccion             text,
  add column if not exists limite_credito        numeric(14,2),
  add column if not exists limite_credito_moneda tipo_moneda not null default 'HNL',
  add column if not exists plazo_credito_dias    integer,
  add column if not exists descuento_porcentaje  numeric(5,2),
  add column if not exists pbx                   text,
  add column if not exists categoria             text,
  add column if not exists centro_costo          text,
  add column if not exists contacto_nombre       text,
  add column if not exists contacto_email        text,
  add column if not exists contacto_telefono     text;

-- Los proveedores que ya existian reciben un codigo provisional
-- (PROV-0001, PROV-0002… por empresa), que la usuaria puede cambiar.
update proveedores p
   set codigo = 'PROV-' || lpad(n.numero::text, 4, '0')
  from (select id, row_number() over (partition by empresa_id order by created_at, razon_social) as numero
          from proveedores) n
 where n.id = p.id and p.codigo is null;

alter table proveedores alter column codigo set not null;

alter table proveedores drop constraint if exists uq_proveedores_codigo_empresa;
alter table proveedores add constraint uq_proveedores_codigo_empresa unique (empresa_id, codigo);

alter table proveedores drop constraint if exists ck_proveedores_codigo;
alter table proveedores add constraint ck_proveedores_codigo check (trim(codigo) <> '');

-- Local: RTN de 14 digitos. Extranjero: NIT u otro, sin formato fijo.
alter table proveedores drop constraint if exists ck_proveedores_rtn;
alter table proveedores add constraint ck_proveedores_rtn check (
  coalesce(rtn ~ '^\d{14}$', false)
  or (tipo = 'EXTRANJERO' and coalesce(trim(rtn) <> '', false))
);

alter table proveedores drop constraint if exists ck_proveedores_codigo_pais;
alter table proveedores add constraint ck_proveedores_codigo_pais check (codigo_pais ~ '^[A-Z]{2}$');

alter table proveedores drop constraint if exists ck_proveedores_credito;
alter table proveedores add constraint ck_proveedores_credito check (
  (limite_credito is null or limite_credito >= 0)
  and (plazo_credito_dias is null or plazo_credito_dias >= 0)
  and (descuento_porcentaje is null or descuento_porcentaje between 0 and 100)
);

-- ---------- La tabla de CAI ----------
-- Rango con el formato del SAR: 000-001-01-00000001. Los primeros 10
-- caracteres (establecimiento, punto de emision y tipo de documento) son los
-- mismos en el desde y en el hasta; con ese formato fijo, comparar el texto
-- es comparar los numeros.

create table if not exists proveedor_cai (
  id            uuid primary key default gen_random_uuid(),
  empresa_id    uuid not null references empresas(id) on delete cascade,
  proveedor_id  uuid not null,
  cai           text not null check (trim(cai) <> ''),
  rango_desde   text not null,
  rango_hasta   text not null,
  fecha_limite  date not null,
  activo        boolean not null default true,
  created_by    uuid references usuarios(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint fk_proveedor_cai_proveedor
    foreign key (proveedor_id, empresa_id)
    references proveedores (id, empresa_id) on delete restrict,
  constraint ck_proveedor_cai_formato check (
    rango_desde ~ '^\d{3}-\d{3}-\d{2}-\d{8}$' and rango_hasta ~ '^\d{3}-\d{3}-\d{2}-\d{8}$'
  ),
  constraint ck_proveedor_cai_rango check (
    left(rango_desde, 10) = left(rango_hasta, 10) and rango_desde <= rango_hasta
  )
);

create index if not exists idx_proveedor_cai_proveedor on proveedor_cai (proveedor_id) where activo;
create index if not exists idx_proveedor_cai_vencimiento on proveedor_cai (empresa_id, fecha_limite) where activo;

alter table proveedor_cai enable row level security;
drop policy if exists proveedor_cai_select on proveedor_cai;
create policy proveedor_cai_select on proveedor_cai
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

-- Copia los CAI que estaban en proveedores y quita las columnas viejas.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_name = 'proveedores' and column_name = 'cai') then
    insert into proveedor_cai (empresa_id, proveedor_id, cai, rango_desde, rango_hasta, fecha_limite)
    select empresa_id, id, cai, cai_rango_desde, cai_rango_hasta, cai_fecha_limite
      from proveedores
     where cai is not null;

    drop index if exists idx_proveedores_cai_vencimiento;
    alter table proveedores
      drop column cai,
      drop column cai_rango_desde,
      drop column cai_rango_hasta,
      drop column cai_fecha_limite;
  end if;
end $$;

-- ---------- Funciones ----------

-- El CAI activo del proveedor con el que se cruza el rango (o null).
create or replace function public.cai_que_se_cruza(
  p_proveedor_id uuid,
  p_rango_desde  text,
  p_rango_hasta  text,
  p_excepto_id   uuid
) returns text
language sql
stable
set search_path = public
as $$
  select cai
    from proveedor_cai
   where proveedor_id = p_proveedor_id
     and activo
     and id is distinct from p_excepto_id
     and left(rango_desde, 10) = left(p_rango_desde, 10)
     and rango_desde <= p_rango_hasta
     and p_rango_desde <= rango_hasta
   limit 1;
$$;

-- Bloquea el proveedor hasta terminar: dos CAI registrados al mismo tiempo
-- no pueden cruzarse entre ellos.
create or replace function public.registrar_cai(
  p_empresa_id   uuid,
  p_proveedor_id uuid,
  p_cai          text,
  p_rango_desde  text,
  p_rango_hasta  text,
  p_fecha_limite date,
  p_usuario_id   uuid
) returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_desde  text := trim(coalesce(p_rango_desde, ''));
  v_hasta  text := trim(coalesce(p_rango_hasta, ''));
  v_cruce  text;
  v_id     uuid;
begin
  perform 1 from proveedores where id = p_proveedor_id and empresa_id = p_empresa_id for update;
  if not found then
    raise exception 'El proveedor no existe en esta empresa';
  end if;

  if trim(coalesce(p_cai, '')) = '' then
    raise exception 'Escriba el número de CAI';
  end if;
  if v_desde !~ '^\d{3}-\d{3}-\d{2}-\d{8}$' or v_hasta !~ '^\d{3}-\d{3}-\d{2}-\d{8}$'
     or left(v_desde, 10) <> left(v_hasta, 10) or v_desde > v_hasta then
    raise exception 'El rango no es válido: use el formato 000-001-01-00000001 y un "desde" menor que el "hasta"';
  end if;
  if p_fecha_limite is null then
    raise exception 'La fecha límite del CAI es obligatoria';
  end if;

  v_cruce := cai_que_se_cruza(p_proveedor_id, v_desde, v_hasta, null);
  if v_cruce is not null then
    raise exception 'El rango se cruza con el CAI %', v_cruce;
  end if;

  insert into proveedor_cai (empresa_id, proveedor_id, cai, rango_desde, rango_hasta, fecha_limite, created_by)
  values (p_empresa_id, p_proveedor_id, trim(p_cai), v_desde, v_hasta, p_fecha_limite, p_usuario_id)
  returning id into v_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, 'REGISTRAR', 'cai', v_id::text,
          jsonb_build_object('proveedor_id', p_proveedor_id, 'cai', trim(p_cai),
                             'rango', v_desde || ' al ' || v_hasta, 'fecha_limite', p_fecha_limite));

  return v_id;
end;
$$;

-- Devuelve un codigo que la API traduce: OK, NO_EXISTE o SE_CRUZA.
create or replace function public.cambiar_estado_cai(
  p_cai_id     uuid,
  p_empresa_id uuid,
  p_activo     boolean,
  p_usuario_id uuid
) returns text
language plpgsql
set search_path = public
as $$
declare
  v_cai proveedor_cai%rowtype;
begin
  select * into v_cai from proveedor_cai where id = p_cai_id and empresa_id = p_empresa_id;
  if not found then
    return 'NO_EXISTE';
  end if;

  -- El mismo orden que registrar_cai: primero el proveedor.
  perform 1 from proveedores where id = v_cai.proveedor_id for update;

  if p_activo and not v_cai.activo
     and cai_que_se_cruza(v_cai.proveedor_id, v_cai.rango_desde, v_cai.rango_hasta, v_cai.id) is not null then
    return 'SE_CRUZA';
  end if;

  update proveedor_cai set activo = p_activo, updated_at = now() where id = p_cai_id;

  insert into auditoria (empresa_id, usuario_id, accion, entidad, entidad_id, detalle)
  values (p_empresa_id, p_usuario_id, case when p_activo then 'ACTIVAR' else 'DESACTIVAR' end, 'cai',
          p_cai_id::text, jsonb_build_object('cai', v_cai.cai));

  return 'OK';
end;
$$;

-- Solo la API (clave de servicio) puede usarlas; nadie desde el navegador.
revoke all on function public.cai_que_se_cruza(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.cai_que_se_cruza(uuid, text, text, uuid) to service_role;
revoke all on function public.registrar_cai(uuid, uuid, text, text, text, date, uuid) from public, anon, authenticated;
grant execute on function public.registrar_cai(uuid, uuid, text, text, text, date, uuid) to service_role;
revoke all on function public.cambiar_estado_cai(uuid, uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.cambiar_estado_cai(uuid, uuid, boolean, uuid) to service_role;

commit;
