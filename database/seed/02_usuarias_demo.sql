-- ============================================================
-- Usuarias demo (ficticias) y sus membresias.
-- Requisito: crear antes las cuentas en Supabase Auth
-- (Authentication -> Users) con estos correos.
-- Las contraseñas NO van en este archivo ni en el repositorio.
-- Las dos usuarias trabajan con las dos empresas demo.
-- Idempotente: se puede correr varias veces sin duplicar filas.
-- ============================================================

begin;

-- Registro en usuarios, con el mismo id de Supabase Auth
insert into usuarios (id, nombre, email)
select id, 'Gerente Demo', email
from auth.users
where email = 'gerente.demo@example.com'
on conflict (id) do nothing;

insert into usuarios (id, nombre, email)
select id, 'Analista Demo', email
from auth.users
where email = 'analista.demo@example.com'
on conflict (id) do nothing;

-- Membresias: cada usuaria en las dos empresas (4 filas)
insert into empresa_usuarios (empresa_id, usuario_id, rol)
select e.id,
       u.id,
       case when u.email = 'gerente.demo@example.com'
            then 'GERENTE'::rol_usuario
            else 'ANALISTA'::rol_usuario
       end
from usuarios u
cross join empresas e
where u.email in ('gerente.demo@example.com', 'analista.demo@example.com')
  and e.id in ('10000000-0000-0000-0000-000000000001',
               '10000000-0000-0000-0000-000000000002')
on conflict (empresa_id, usuario_id) do nothing;

commit;