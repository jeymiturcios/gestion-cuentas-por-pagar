-- ============================================================
-- Prueba del seed 06: fichas completas de los proveedores demo
-- Se corre en el editor SQL de Supabase, DESPUES de seed/06.
-- Solo lee: no inserta ni cambia nada.
--
-- Siempre termina con un mensaje en rojo (asi se ve en el editor):
--   Paso:  "PRUEBA OK: las fichas demo estan completas"
--   Falla: dice cual proveedor o cual dato falta
--
-- Antes de correr seed/06 tiene que fallar (las fichas no tienen
-- plazo ni contacto, y no existe el proveedor extranjero).
--
-- Lo esperado sale de la ficha que pidio la cliente (decision 8) y de
-- las reglas de la autora (15/12/2026): un extranjero usa su NIT, el
-- pais es el del proveedor y el limite de credito va con su moneda.
-- ============================================================

do $$
declare
  extranjero constant uuid := '20000000-0000-0000-0000-000000000007';
  p          record;
begin
  -- Los 6 locales: ficha con plazo, limite, direccion y contacto.
  for p in
    select id, nombre_comercial, plazo_credito_dias, limite_credito, direccion, contacto_nombre, contacto_email
      from proveedores
     where id in ('20000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002',
                  '20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000004',
                  '20000000-0000-0000-0000-000000000005', '20000000-0000-0000-0000-000000000006')
  loop
    if p.plazo_credito_dias is null or p.limite_credito is null or p.direccion is null
       or p.contacto_nombre is null or p.contacto_email is null then
      raise exception 'Ficha incompleta de %: falta plazo, limite, direccion o contacto', p.nombre_comercial;
    end if;
  end loop;

  -- Un proveedor extranjero, con NIT libre y limite en dolares.
  select * into p from proveedores where id = extranjero;
  if not found then
    raise exception 'Falta el proveedor extranjero demo: corra seed/06';
  end if;
  if (p.tipo, p.codigo_pais, p.limite_credito_moneda, p.activo)
     is distinct from ('EXTRANJERO'::tipo_proveedor, 'US', 'USD'::tipo_moneda, true) then
    raise exception 'Extranjero: esperado EXTRANJERO, US, USD y activo; salio %, %, % y %',
      p.tipo, p.codigo_pais, p.limite_credito_moneda, p.activo;
  end if;
  if p.rtn ~ '^\d{14}$' then
    raise exception 'Extranjero: deberia tener un NIT de su pais, no un RTN hondureno';
  end if;

  raise exception 'PRUEBA OK: las fichas demo estan completas';
end;
$$;
