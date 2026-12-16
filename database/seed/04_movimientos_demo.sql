-- ============================================================
-- Datos semilla: lo que se agrego despues de los pagos
-- Para el recorrido de la presentacion:
--   - factura con gravado y exento (ISV solo sobre lo gravado);
--   - interes por mora y nota de credito (suben y bajan el saldo);
--   - un cheque que paga dos facturas del mismo proveedor;
--   - dos CAI por vencer, para ver las alertas de 15 y 7 dias
--     el jueves 17/12/2026.
-- Saldos esperados: database/pruebas/seed_04_movimientos_demo.sql
-- TODOS los datos son ficticios (nombres, RTN, CAI, cuentas y cheques).
-- Requiere: seed/01 a seed/03 y las migraciones hasta la 10.
-- Se inserta directo (no con las funciones) para fijar los ids.
-- Idempotente: ids fijos + "on conflict do nothing".
-- ============================================================

begin;

-- ---------- Proveedores con el CAI por vencer (Demo Norte) ----------
-- El jueves 17/12: 6 dias (rojo, <= 7) y 12 dias (naranja, <= 15).
insert into proveedores (
  id, empresa_id, codigo, razon_social, nombre_comercial, rtn, telefono, email
) values
  ('20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 'PROV-0003',
   'Papeleria Ficticia S.A.', 'Papeleria Demo', '08019999000055',
   '2200-0005', 'ventas@papeleria-demo.test'),

  ('20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 'PROV-0004',
   'Transportes Ejemplo S. de R.L.', 'Transportes Ejemplo', '08019999000066',
   '2200-0006', 'cobros@transportes-ejemplo.test')
on conflict (id) do nothing;

-- Su CAI (migracion 10). No se repite si ya estaba.
insert into proveedor_cai (empresa_id, proveedor_id, cai, rango_desde, rango_hasta, fecha_limite)
select '10000000-0000-0000-0000-000000000001', v.proveedor_id, v.cai, v.desde, v.hasta, v.limite
from (values
  ('20000000-0000-0000-0000-000000000005'::uuid, 'E5F6A7-B8C9D0-4E5F6A-7B8C9D-0E1F2A-3B',
   '000-001-01-00000001', '000-001-01-00000500', date '2026-12-23'),
  ('20000000-0000-0000-0000-000000000006'::uuid, 'F6A7B8-C9D0E1-5F6A7B-8C9D0E-1F2A3B-4C',
   '000-003-01-00000001', '000-003-01-00001000', date '2026-12-29')
) as v(proveedor_id, cai, desde, hasta, limite)
where not exists (select 1 from proveedor_cai c where c.proveedor_id = v.proveedor_id and c.cai = v.cai);

-- ---------- Facturas nuevas ----------
-- ...47 (Demo Norte): L 5,000 gravado + L 2,000 exento + ISV 750 = L 7,750.
-- ...11 (Demo Sur):   L 1,200 gravado + ISV 180 = L 1,380, ya vencida.
insert into facturas (
  id, empresa_id, proveedor_id, numero_factura, cai,
  fecha_factura, dias_credito, fecha_vencimiento,
  moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total, concepto
) values
  ('30000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000002', '000-001-01-00000047', 'B2C3D4-E5F6A7-1B2C3D-4E5F6A-7B8C9D-0E',
   '2026-12-10', 30, date '2026-12-10' + 30,
   'HNL', 1, 7000.00, 5000.00, 2000.00, 15, 750.00, 7750.00, 'Impresos y libros exentos (dato de prueba)'),

  ('30000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000002',
   '20000000-0000-0000-0000-000000000003', '000-002-01-00000011', 'C3D4E5-F6A7B8-2C3D4E-5F6A7B-8C9D0E-1F',
   '2026-11-01', 30, date '2026-11-01' + 30,
   'HNL', 1, 1200.00, 1200.00, 0, 15, 180.00, 1380.00, 'Candados (dato de prueba)')
on conflict (id) do nothing;

-- ---------- Interes por mora y nota de credito ----------
-- Solo en facturas activas (por si se anulo alguna demo).
insert into recargos (id, empresa_id, factura_id, fecha, tipo, concepto, monto, created_by)
select '50000000-0000-0000-0000-000000000001', f.empresa_id, f.id, date '2026-12-01',
       'INTERES'::tipo_recargo, 'Interés por mora (dato de prueba)', 250.00,
       (select id from usuarios where email = 'gerente.demo@example.com')
from facturas f
where f.id = '30000000-0000-0000-0000-000000000005' and f.anulado_at is null
on conflict (id) do nothing;

insert into notas_credito (id, empresa_id, proveedor_id, factura_id, numero, fecha, motivo, monto, created_by)
select '60000000-0000-0000-0000-000000000001', f.empresa_id, f.proveedor_id, f.id, 'NC-DEMO-0001',
       date '2026-12-08', 'Devolución de conectores dañados (dato de prueba)', 300.00,
       (select id from usuarios where email = 'gerente.demo@example.com')
from facturas f
where f.id = '30000000-0000-0000-0000-000000000002' and f.anulado_at is null
on conflict (id) do nothing;

-- ---------- Un cheque que paga dos facturas (Demo Sur) ----------
-- L 1,380 completa a la ...11 y L 1,000 de abono a la ...10 = L 2,380.
-- Lo registra la analista demo: asi se ven las dos usuarias en Pagos.
insert into pagos (
  id, empresa_id, proveedor_id, fecha, monto, moneda, tipo_cambio,
  forma_pago, banco, numero_cuenta, referencia, nota, created_by
)
select '40000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000002',
       '20000000-0000-0000-0000-000000000003', date '2026-12-10', 2380.00, 'HNL'::tipo_moneda, 1,
       'CHEQUE'::forma_pago, 'BAC'::banco, '0000-DEMO-03', 'CHQ-DEMO-0003', 'Un cheque para dos facturas (dato de prueba)',
       (select id from usuarios where email = 'analista.demo@example.com')
where not exists (
  select 1 from facturas
   where id in ('30000000-0000-0000-0000-000000000008', '30000000-0000-0000-0000-000000000004')
     and anulado_at is not null
)
on conflict (id) do nothing;

insert into pago_aplicaciones (pago_id, factura_id, empresa_id, monto_aplicado)
select p.id, v.factura_id, p.empresa_id, v.monto
from (values
  ('30000000-0000-0000-0000-000000000008'::uuid, 1380.00),
  ('30000000-0000-0000-0000-000000000004'::uuid, 1000.00)
) as v(factura_id, monto)
join pagos p on p.id = '40000000-0000-0000-0000-000000000003'
on conflict (pago_id, factura_id) do nothing;

commit;
