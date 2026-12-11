-- ============================================================
-- Datos semilla: pagos de demostracion
-- Completan los estados de factura en Demo Norte para el recorrido:
--   ...101  L 11,500  vencida   -> pago completo con cheque  -> PAGADA
--   ...102  L  4,600  vigente   -> abono de 2,000            -> PARCIAL (debe 2,600)
--   ...045  US$  920  vencida   -> sin pagos                 -> VENCIDA
--   ...046  L  3,450  nueva     -> sin pagos                 -> PENDIENTE
-- TODOS los datos son ficticios (cuentas y cheques inventados).
-- Requiere: seed/01, seed/02 y las migraciones hasta la 07.
-- Los pagos se insertan directo (no con registrar_pago) para fijar sus ids.
-- No se le aplica un pago a una factura anulada (por si se anulo alguna demo).
-- Idempotente: ids fijos + "on conflict do nothing".
-- ============================================================

begin;

-- Factura nueva, pendiente: L 3,000 gravado + 15 % = L 3,450.
insert into facturas (
  id, empresa_id, proveedor_id, numero_factura, cai,
  fecha_factura, dias_credito, fecha_vencimiento,
  moneda, tipo_cambio, subtotal, subtotal_gravado, subtotal_exento, isv_porcentaje, isv, total, concepto
) values
  ('30000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000002', '000-001-01-00000046', 'B2C3D4-E5F6A7-1B2C3D-4E5F6A-7B8C9D-0E',
   '2026-12-01', 30, date '2026-12-01' + 30,
   'HNL', 1, 3000.00, 3000.00, 0, 15, 450.00, 3450.00, 'Rotulos (dato de prueba)')
on conflict (id) do nothing;

-- Pagos: uno por cheque y uno por transferencia, registrados por la gerente demo.
insert into pagos (
  id, empresa_id, proveedor_id, fecha, monto, moneda, tipo_cambio,
  forma_pago, banco, numero_cuenta, referencia, nota, created_by
)
select v.id, v.empresa_id, v.proveedor_id, v.fecha, v.monto, 'HNL', 1,
       v.forma_pago::forma_pago, v.banco::banco, v.numero_cuenta, v.referencia, v.nota,
       (select id from usuarios where email = 'gerente.demo@example.com')
from (values
  ('40000000-0000-0000-0000-000000000001'::uuid, '10000000-0000-0000-0000-000000000001'::uuid,
   '20000000-0000-0000-0000-000000000001'::uuid, date '2026-11-02', 11500.00,
   'CHEQUE', 'BAC', '0000-DEMO-01', 'CHQ-DEMO-0001', 'Pago completo (dato de prueba)',
   '30000000-0000-0000-0000-000000000001'::uuid),
  ('40000000-0000-0000-0000-000000000002'::uuid, '10000000-0000-0000-0000-000000000001'::uuid,
   '20000000-0000-0000-0000-000000000001'::uuid, date '2026-12-05', 2000.00,
   'TRANSFERENCIA', 'FICOHSA', '0000-DEMO-02', 'TRF-DEMO-0002', 'Abono (dato de prueba)',
   '30000000-0000-0000-0000-000000000002'::uuid)
) as v(id, empresa_id, proveedor_id, fecha, monto, forma_pago, banco, numero_cuenta, referencia, nota, factura_id)
where exists (select 1 from facturas f where f.id = v.factura_id and f.anulado_at is null)
on conflict (id) do nothing;

insert into pago_aplicaciones (pago_id, factura_id, empresa_id, monto_aplicado)
select p.id, v.factura_id, p.empresa_id, p.monto
from (values
  ('40000000-0000-0000-0000-000000000001'::uuid, '30000000-0000-0000-0000-000000000001'::uuid),
  ('40000000-0000-0000-0000-000000000002'::uuid, '30000000-0000-0000-0000-000000000002'::uuid)
) as v(pago_id, factura_id)
join pagos p on p.id = v.pago_id
on conflict (pago_id, factura_id) do nothing;

commit;
