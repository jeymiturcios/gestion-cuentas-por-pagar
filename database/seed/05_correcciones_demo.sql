-- ============================================================
-- Datos semilla: correcciones hechas al ensayar la presentacion
-- (15 y 16/12/2026). Deja una base nueva igual que la de la demo:
--   - el cheque CHQ-DEMO-0003 queda ANULADO, con su motivo
--     (muestra que un pago se anula y conserva su historial);
--   - la factura ...11 se paga con otro cheque (CHQ-DEMO-0005);
--   - un cheque nuevo, CHQ-DEMO-0004, paga dos facturas de
--     Imprenta Ejemplo (un mismo cheque, varias facturas).
-- Saldos esperados: database/pruebas/seed_04_movimientos_demo.sql
-- TODOS los datos son ficticios.
-- Requiere: seed/01 a seed/04 y las migraciones hasta la 10.
-- Usa las funciones de la base (anular_pago, registrar_pago), asi
-- quedan las mismas reglas y la auditoria que desde la pantalla.
-- Idempotente: cada paso revisa antes si ya se hizo.
-- ============================================================

do $$
declare
  demo_norte constant uuid := '10000000-0000-0000-0000-000000000001';
  demo_sur   constant uuid := '10000000-0000-0000-0000-000000000002';
  imprenta   constant uuid := '20000000-0000-0000-0000-000000000002';
  ferreteria constant uuid := '20000000-0000-0000-0000-000000000003';
  cheque_03  constant uuid := '40000000-0000-0000-0000-000000000003';
  factura_11 constant uuid := '30000000-0000-0000-0000-000000000008';
  gerente    uuid := (select id from usuarios where email = 'gerente.demo@example.com');
  analista   uuid := (select id from usuarios where email = 'analista.demo@example.com');
begin
  if gerente is null or analista is null then
    raise exception 'Faltan las usuarias demo: corra seed/02';
  end if;

  if exists (select 1 from pagos where id = cheque_03 and anulado_at is null) then
    perform anular_pago(cheque_03, demo_sur, gerente, 'Datos de prueba: se anula para mostrar la anulación');
  end if;

  if (select saldo from facturas_saldo where id = factura_11) > 0 then
    perform registrar_pago(demo_sur, ferreteria, date '2026-12-15', 'HNL', 1, 'CHEQUE', 'BAC', '0000-DEMO-05',
      'CHQ-DEMO-0005', 'Paga la factura que cubria el cheque anulado (dato de prueba)', gerente,
      jsonb_build_array(jsonb_build_object('factura_id', factura_11, 'monto', 1380)));
  end if;

  if not exists (select 1 from pagos where empresa_id = demo_norte and referencia = 'CHQ-DEMO-0004') then
    perform registrar_pago(demo_norte, imprenta, date '2026-12-16', 'HNL', 1, 'CHEQUE', 'BAC', '0000-DEMO-04',
      'CHQ-DEMO-0004', 'Un cheque para dos facturas (dato de prueba)', analista,
      jsonb_build_array(
        jsonb_build_object('factura_id', '30000000-0000-0000-0000-000000000006'::uuid, 'monto', 1000),
        jsonb_build_object('factura_id', '30000000-0000-0000-0000-000000000007'::uuid, 'monto', 1000)));
  end if;
end $$;
