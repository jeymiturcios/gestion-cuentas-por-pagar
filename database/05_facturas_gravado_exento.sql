-- ============================================================
-- Migracion 05: facturas con subtotal gravado y subtotal exento
-- Motivo: la cliente confirmo (correo recibido el 10/12/2026) que las
-- facturas pueden tener valores gravados y exentos por separado. El
-- impuesto se calcula solo sobre lo gravado y el total bruto suma todo:
--   isv   = gravado x tasa
--   total = gravado + exento + isv
-- subtotal se conserva como gravado + exento, para no romper lo que ya lo lee.
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

alter table facturas add column if not exists subtotal_gravado numeric(14,2);
alter table facturas add column if not exists subtotal_exento  numeric(14,2);

-- Las facturas ya guardadas calcularon su ISV sobre todo el subtotal:
-- todo su subtotal era gravado.
update facturas
   set subtotal_gravado = subtotal,
       subtotal_exento  = 0
 where subtotal_gravado is null;

alter table facturas alter column subtotal_gravado set not null;
alter table facturas alter column subtotal_exento  set not null;
alter table facturas alter column subtotal_exento  set default 0;

-- La regla vieja (total = subtotal + isv) se reemplaza por la completa.
alter table facturas drop constraint if exists ck_facturas_total;
alter table facturas drop constraint if exists ck_facturas_montos;
alter table facturas add constraint ck_facturas_montos check (
  subtotal_gravado >= 0
  and subtotal_exento >= 0
  and subtotal = subtotal_gravado + subtotal_exento
  and total = subtotal_gravado + subtotal_exento + isv
);

commit;
