-- ============================================================
-- Datos semilla: fichas completas de los proveedores demo
-- Para mostrar la ficha que pidio la cliente (decision 8):
--   - los 6 proveedores locales con direccion, plazo y limite de
--     credito, descuento, categoria y su contacto;
--   - un proveedor extranjero (Estados Unidos) con su NIT y el
--     limite de credito en dolares. No tiene CAI: es opcional.
-- El plazo de credito llena solo los dias al registrar una factura.
-- Prueba: database/pruebas/seed_06_fichas_demo.sql
-- TODOS los datos son ficticios (nombres, NIT, direcciones, correos).
-- Requiere: seed/01 y seed/04, y las migraciones hasta la 10.
-- Idempotente: solo llena lo que esta vacio (si la usuaria ya edito
-- un dato desde la pantalla, se respeta) y el extranjero tiene id fijo.
-- ============================================================

begin;

update proveedores p set
  direccion            = coalesce(p.direccion, v.direccion),
  plazo_credito_dias   = coalesce(p.plazo_credito_dias, v.plazo),
  limite_credito       = coalesce(p.limite_credito, v.limite),
  descuento_porcentaje = coalesce(p.descuento_porcentaje, v.descuento),
  categoria            = coalesce(p.categoria, v.categoria),
  centro_costo         = coalesce(p.centro_costo, v.centro_costo),
  contacto_nombre      = coalesce(p.contacto_nombre, v.contacto),
  contacto_email       = coalesce(p.contacto_email, v.contacto_email),
  contacto_telefono    = coalesce(p.contacto_telefono, v.contacto_telefono),
  updated_at           = now()
from (values
  ('20000000-0000-0000-0000-000000000001'::uuid, 'Col. Ficticia, calle 1, San Pedro Sula', 30, 150000.00, 2.00,
   'Materiales de red', 'Operaciones', 'Ana Ejemplo', 'ana@cables-demo.test', '9900-0001'),
  ('20000000-0000-0000-0000-000000000002'::uuid, 'Barrio Inventado, 3 avenida, Tegucigalpa', 15, 40000.00, null,
   'Papeleria e impresion', 'Administracion', 'Luis Prueba', 'luis@imprenta-ejemplo.test', '9900-0002'),
  ('20000000-0000-0000-0000-000000000003'::uuid, 'Res. Demo, bloque B, Choluteca', 30, 60000.00, null,
   'Ferreteria', 'Mantenimiento', 'Marta Demo', 'marta@ferreteria-demo.test', '9900-0003'),
  ('20000000-0000-0000-0000-000000000004'::uuid, 'Zona Ficticia, local 4, Choluteca', 45, 80000.00, 5.00,
   'Servicios electricos', 'Mantenimiento', 'Carlos Ejemplo', 'carlos@electricos-prueba.test', '9900-0004'),
  ('20000000-0000-0000-0000-000000000005'::uuid, 'Centro Inventado, local 5, San Pedro Sula', 30, 25000.00, null,
   'Papeleria e impresion', 'Administracion', 'Rosa Prueba', 'rosa@papeleria-demo.test', '9900-0005'),
  ('20000000-0000-0000-0000-000000000006'::uuid, 'Km 6, carretera ficticia, La Lima', 60, 120000.00, null,
   'Transporte', 'Operaciones', 'Jorge Demo', 'jorge@transportes-ejemplo.test', '9900-0006')
) as v(id, direccion, plazo, limite, descuento, categoria, centro_costo, contacto, contacto_email, contacto_telefono)
where p.id = v.id;

-- Proveedor extranjero (Demo Norte): NIT de su pais y limite en dolares.
insert into proveedores (
  id, empresa_id, codigo, razon_social, nombre_comercial, rtn, tipo, codigo_pais, telefono, email,
  direccion, limite_credito, limite_credito_moneda, plazo_credito_dias, categoria, centro_costo,
  contacto_nombre, contacto_email, contacto_telefono
) values (
  '20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001', 'PROV-0005',
  'Network Supplies Example Inc.', 'Network Example', 'EIN 00-0000007', 'EXTRANJERO', 'US', '+1 555 0100',
  'billing@network-example.test', '100 Example Street, Miami, FL', 15000.00, 'USD', 45,
  'Equipos de red', 'Operaciones', 'Pat Example', 'pat@network-example.test', '+1 555 0101'
)
on conflict (id) do nothing;

commit;
