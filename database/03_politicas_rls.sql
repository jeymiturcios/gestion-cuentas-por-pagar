-- ============================================================
-- Migracion 03: politicas de seguridad por fila (RLS)
-- Motivo: la migracion 01 activo RLS sin politicas, lo que bloquea
-- todo acceso con la clave publica. Esta migracion permite que cada
-- usuaria vea y modifique solo los datos de las empresas a las que
-- pertenece (tabla empresa_usuarios). Una usuaria puede pertenecer
-- a varias empresas: la gerente y la analista trabajan en ambas.
-- No hay politicas de DELETE: borrar queda prohibido hasta que la
-- cliente decida entre eliminar o anular.
-- La API usa la clave de servicio y no se ve afectada.
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- Empresas a las que pertenece la usuaria con sesion iniciada.
-- security definer: lee empresa_usuarios sin pasar por sus propias
-- politicas, para evitar una recursion infinita.
create or replace function public.empresas_del_usuario()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select empresa_id
  from empresa_usuarios
  where usuario_id = auth.uid()
    and activo = true;
$$;

-- Empresas: solo lectura
drop policy if exists empresas_select on empresas;
create policy empresas_select on empresas
  for select to authenticated
  using (id in (select public.empresas_del_usuario()));

-- Empresa_usuarios: cada usuaria ve sus propias membresias
drop policy if exists empresa_usuarios_select on empresa_usuarios;
create policy empresa_usuarios_select on empresa_usuarios
  for select to authenticated
  using (usuario_id = auth.uid());

-- Proveedores: ver, crear y editar dentro de sus empresas
drop policy if exists proveedores_select on proveedores;
create policy proveedores_select on proveedores
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

drop policy if exists proveedores_insert on proveedores;
create policy proveedores_insert on proveedores
  for insert to authenticated
  with check (empresa_id in (select public.empresas_del_usuario()));

drop policy if exists proveedores_update on proveedores;
create policy proveedores_update on proveedores
  for update to authenticated
  using (empresa_id in (select public.empresas_del_usuario()))
  with check (empresa_id in (select public.empresas_del_usuario()));

-- Facturas: ver, crear y editar dentro de sus empresas
drop policy if exists facturas_select on facturas;
create policy facturas_select on facturas
  for select to authenticated
  using (empresa_id in (select public.empresas_del_usuario()));

drop policy if exists facturas_insert on facturas;
create policy facturas_insert on facturas
  for insert to authenticated
  with check (empresa_id in (select public.empresas_del_usuario()));

drop policy if exists facturas_update on facturas;
create policy facturas_update on facturas
  for update to authenticated
  using (empresa_id in (select public.empresas_del_usuario()))
  with check (empresa_id in (select public.empresas_del_usuario()));

commit;