-- ============================================================
-- Migracion 04: usuarios conectados a Supabase Auth (ADR-004)
-- Motivo: las contraseñas las maneja Supabase Auth, no el sistema.
-- usuarios.id pasa a ser el mismo id de auth.users, para que
-- auth.uid() coincida con las membresias de empresa_usuarios y las
-- politicas RLS de la migracion 03 se apliquen.
-- Requisito: la tabla usuarios debe estar vacia o con ids que ya
-- existan en auth.users.
-- Idempotente: se puede correr varias veces sin error.
-- ============================================================

begin;

-- El id ya no se genera aca: viene de Supabase Auth
alter table usuarios alter column id drop default;

-- Las contraseñas las guarda Supabase Auth, nunca esta tabla
alter table usuarios drop column if exists password_hash;

-- Cada usuaria del sistema es una cuenta de Supabase Auth.
-- Si se borra la cuenta, se borra tambien su registro aca.
alter table usuarios drop constraint if exists fk_usuarios_auth;
alter table usuarios
  add constraint fk_usuarios_auth
  foreign key (id) references auth.users (id) on delete cascade;

-- Cada usuaria puede ver solo su propio registro
drop policy if exists usuarios_select_propio on usuarios;
create policy usuarios_select_propio on usuarios
  for select to authenticated
  using (id = auth.uid());

commit;