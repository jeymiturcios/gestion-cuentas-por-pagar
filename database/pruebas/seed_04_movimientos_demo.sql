-- ============================================================
-- Prueba de los seeds 04 y 05: movimientos de demostracion
-- Se corre en el editor SQL de Supabase, DESPUES de seed/04 y seed/05.
-- Solo lee: no inserta ni cambia nada.
--
-- Siempre termina con un mensaje en rojo (asi se ve en el editor):
--   Paso:  "PRUEBA OK: los datos demo cuadran con los requisitos"
--   Falla: dice cual factura o proveedor no cuadra
--
-- Antes de correr seed/04 tiene que fallar (no existe la factura ...47).
--
-- Los valores esperados son la cuenta que haria la cliente a mano:
--   ...47   L 5,000 gravado + L 2,000 exento + ISV 15 % de 5,000 (750) = 7,750
--           - 1,000 del cheque CHQ-DEMO-0004                          = 6,750
--   ...46   3,450 - 1,000 del mismo cheque                            = 2,450
--   ...102  4,600 - abono 2,000 - nota de credito 300               = 2,300
--   ...777  8,280 + interes por mora 250 (el total no cambia)        = 8,530
--   ...11   1,200 + ISV 180 = 1,380, pagada completa con otro cheque =    0
--   ...10   2,875: el cheque que la abonaba se anulo, no cuenta     = 2,875
--   Cheque CHQ-DEMO-0004 = 1,000 + 1,000 = 2,000, aplicado a dos facturas.
--   Cheque CHQ-DEMO-0003 anulado, con quien, cuando y motivo.
-- ============================================================

do $$
declare
  esperada record;
  f        record;
  cheque   record;
  cai      record;
begin
  for esperada in
    select * from (values
      ('30000000-0000-0000-0000-000000000007'::uuid, 5000.00, 2000.00, 750.00, 7750.00,    0.00,   0.00, 1000.00, 6750.00),
      ('30000000-0000-0000-0000-000000000006'::uuid, 3000.00,    0.00, 450.00, 3450.00,    0.00,   0.00, 1000.00, 2450.00),
      ('30000000-0000-0000-0000-000000000002'::uuid, 4000.00,    0.00, 600.00, 4600.00,    0.00, 300.00, 2000.00, 2300.00),
      ('30000000-0000-0000-0000-000000000005'::uuid, 7200.00,    0.00,1080.00, 8280.00,  250.00,   0.00,    0.00, 8530.00),
      ('30000000-0000-0000-0000-000000000008'::uuid, 1200.00,    0.00, 180.00, 1380.00,    0.00,   0.00, 1380.00,    0.00),
      ('30000000-0000-0000-0000-000000000004'::uuid, 2500.00,    0.00, 375.00, 2875.00,    0.00,   0.00,    0.00, 2875.00)
    ) as v(id, gravado, exento, isv, total, recargos, notas, pagado, saldo)
  loop
    select fa.numero_factura, fa.subtotal_gravado, fa.subtotal_exento, fa.isv, fa.total,
           s.recargos, s.notas_credito, s.pagado, s.saldo
      into f
      from facturas fa
      join facturas_saldo s on s.id = fa.id
     where fa.id = esperada.id;

    if not found then
      raise exception 'Falta la factura demo %: corra seed/04', esperada.id;
    end if;

    if (f.subtotal_gravado, f.subtotal_exento, f.isv, f.total)
       is distinct from (esperada.gravado, esperada.exento, esperada.isv, esperada.total) then
      raise exception 'Factura %: esperado gravado %, exento %, ISV % y total %; salio %, %, % y %',
        f.numero_factura, esperada.gravado, esperada.exento, esperada.isv, esperada.total,
        f.subtotal_gravado, f.subtotal_exento, f.isv, f.total;
    end if;

    if (f.recargos, f.notas_credito, f.pagado, f.saldo)
       is distinct from (esperada.recargos, esperada.notas, esperada.pagado, esperada.saldo) then
      raise exception 'Factura %: esperado recargos %, notas %, pagado % y saldo %; salio %, %, % y %',
        f.numero_factura, esperada.recargos, esperada.notas, esperada.pagado, esperada.saldo,
        f.recargos, f.notas_credito, f.pagado, f.saldo;
    end if;
  end loop;

  -- Un mismo cheque paga varias facturas (regla de pagos).
  select p.monto, count(a.factura_id) as facturas, sum(a.monto_aplicado) as aplicado, p.created_by
    into cheque
    from pagos p
    join pago_aplicaciones a on a.pago_id = p.id
   where p.referencia = 'CHQ-DEMO-0004' and p.anulado_at is null
   group by p.id;

  if cheque is null or (cheque.monto, cheque.facturas, cheque.aplicado) is distinct from (2000.00, 2::bigint, 2000.00) then
    raise exception 'Cheque CHQ-DEMO-0004: esperado L 2,000 activo en 2 facturas; salio %', cheque;
  end if;

  if cheque.created_by is null then
    raise exception 'Cheque CHQ-DEMO-0004: no quedo quien lo registro';
  end if;

  -- Nada se borra: el cheque anulado sigue ahi, con quien, cuando y por que.
  if not exists (select 1 from pagos
                  where id = '40000000-0000-0000-0000-000000000003'
                    and anulado_at is not null and anulado_por is not null
                    and trim(coalesce(motivo_anulacion, '')) <> '') then
    raise exception 'Cheque CHQ-DEMO-0003: esperado anulado con quien, cuando y motivo';
  end if;

  -- Alertas de CAI para el jueves 17/12/2026: 6 dias (rojo, <= 7) y 12 dias (naranja, <= 15).
  for cai in
    select * from (values
      ('20000000-0000-0000-0000-000000000005'::uuid, date '2026-12-23'),
      ('20000000-0000-0000-0000-000000000006'::uuid, date '2026-12-29')
    ) as v(id, fecha_limite)
  loop
    if not exists (select 1 from proveedor_cai where proveedor_id = cai.id and activo and fecha_limite = cai.fecha_limite) then
      raise exception 'Falta el proveedor demo % con CAI que vence el %', cai.id, cai.fecha_limite;
    end if;
  end loop;

  raise exception 'PRUEBA OK: los datos demo cuadran con los requisitos';
end;
$$;
