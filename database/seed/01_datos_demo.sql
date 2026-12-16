-- ============================================================
-- Datos semilla de demostracion
-- TODOS los datos son ficticios: nombres, RTN, CAI, telefonos y
-- correos son inventados. Nunca usar datos reales de la empresa
-- ni de sus proveedores en este archivo.
-- Idempotente: ids fijos + "on conflict do nothing", se puede
-- correr varias veces sin duplicar filas.
-- Requiere las migraciones hasta la 10 (codigo y tabla de CAI).
-- ============================================================

begin;

-- Empresas (2): la gerente y la analista trabajan en ambas
insert into empresas (id, razon_social, nombre_comercial, rtn) values
  ('10000000-0000-0000-0000-000000000001', 'Telecable Demo Norte S. de R.L.', 'Demo Norte', '08019000000001'),
  ('10000000-0000-0000-0000-000000000002', 'Conexion Demo Sur S.A.',          'Demo Sur',   '08019000000002')
on conflict (id) do nothing;

-- Proveedores (4): dos por empresa, todos locales y con CAI
insert into proveedores (
  id, empresa_id, codigo, razon_social, nombre_comercial, rtn, telefono, email
) values
  ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'PROV-0001',
   'Distribuidora de Cable Ficticia S.A.', 'Cables Demo', '08019999000011',
   '2200-0001', 'ventas@cables-demo.test'),

  ('20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 'PROV-0002',
   'Imprenta Ejemplo S. de R.L.', 'Imprenta Ejemplo', '08019999000022',
   '2200-0002', 'facturacion@imprenta-ejemplo.test'),

  ('20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002', 'PROV-0001',
   'Ferreteria Demo Sur S.A.', 'Ferreteria Demo', '08019999000033',
   '2200-0003', 'cobros@ferreteria-demo.test'),

  ('20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002', 'PROV-0002',
   'Servicios Electricos Prueba S. de R.L.', 'Electricos Prueba', '08019999000044',
   '2200-0004', 'admin@electricos-prueba.test')
on conflict (id) do nothing;

-- Su CAI (migracion 10). No se repite si ya estaba (por ejemplo, copiado
-- por la migracion desde las columnas viejas).
insert into proveedor_cai (empresa_id, proveedor_id, cai, rango_desde, rango_hasta, fecha_limite)
select v.empresa_id, v.proveedor_id, v.cai, v.desde, v.hasta, v.limite
from (values
  ('10000000-0000-0000-0000-000000000001'::uuid, '20000000-0000-0000-0000-000000000001'::uuid,
   'A1B2C3-D4E5F6-0A1B2C-3D4E5F-6A7B8C-9D', '000-001-01-00000001', '000-001-01-00005000', date '2027-01-15'),
  ('10000000-0000-0000-0000-000000000001'::uuid, '20000000-0000-0000-0000-000000000002'::uuid,
   'B2C3D4-E5F6A7-1B2C3D-4E5F6A-7B8C9D-0E', '000-001-01-00000001', '000-001-01-00001000', date '2027-06-30'),
  ('10000000-0000-0000-0000-000000000002'::uuid, '20000000-0000-0000-0000-000000000003'::uuid,
   'C3D4E5-F6A7B8-2C3D4E-5F6A7B-8C9D0E-1F', '000-002-01-00000001', '000-002-01-00002000', date '2027-08-31'),
  ('10000000-0000-0000-0000-000000000002'::uuid, '20000000-0000-0000-0000-000000000004'::uuid,
   'D4E5F6-A7B8C9-3D4E5F-6A7B8C-9D0E1F-2A', '000-001-01-00000500', '000-001-01-00001500', date '2027-05-31')
) as v(empresa_id, proveedor_id, cai, desde, hasta, limite)
where not exists (select 1 from proveedor_cai c where c.proveedor_id = v.proveedor_id and c.cai = v.cai);

-- Facturas (5): vencidas, vigentes, en lempiras y en dolares.
-- El vencimiento se calcula: fecha de la factura + dias de credito.
-- Todo su subtotal es gravado (migracion 05): total = gravado + exento + isv.
insert into facturas (
  id, empresa_id, proveedor_id, numero_factura, cai,
  fecha_factura, dias_credito, fecha_vencimiento,
  moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total, concepto
) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', '000-001-01-00000101', 'A1B2C3-D4E5F6-0A1B2C-3D4E5F-6A7B8C-9D',
   '2026-10-01', 30, date '2026-10-01' + 30,
   'HNL', 1, 10000.00, 10000.00, 0, 15, 1500.00, 11500.00, 'Cable coaxial (dato de prueba)'),

  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', '000-001-01-00000102', 'A1B2C3-D4E5F6-0A1B2C-3D4E5F-6A7B8C-9D',
   '2026-11-20', 30, date '2026-11-20' + 30,
   'HNL', 1, 4000.00, 4000.00, 0, 15, 600.00, 4600.00, 'Conectores (dato de prueba)'),

  ('30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000002', '000-001-01-00000045', 'B2C3D4-E5F6A7-1B2C3D-4E5F6A-7B8C9D-0E',
   '2026-11-05', 15, date '2026-11-05' + 15,
   'USD', 25.0000, 800.00, 800.00, 0, 15, 120.00, 920.00, 'Volantes publicitarios (dato de prueba)'),

  ('30000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000003', '000-002-01-00000010', 'C3D4E5-F6A7B8-2C3D4E-5F6A7B-8C9D0E-1F',
   '2026-11-25', 30, date '2026-11-25' + 30,
   'HNL', 1, 2500.00, 2500.00, 0, 15, 375.00, 2875.00, 'Herramientas (dato de prueba)'),

  ('30000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000004', '000-001-01-00000777', 'D4E5F6-A7B8C9-3D4E5F-6A7B8C-9D0E1F-2A',
   '2026-09-10', 60, date '2026-09-10' + 60,
   'HNL', 1, 7200.00, 7200.00, 0, 15, 1080.00, 8280.00, 'Instalacion electrica (dato de prueba)')
on conflict (id) do nothing;

commit;