-- =====================================================================
-- SOLO PARA PRUEBAS LOCALES. NO ejecutar en Supabase.
-- Imita las piezas de Supabase que las migraciones necesitan:
-- el esquema "auth", la función auth.uid() y los roles anon,
-- authenticated y service_role. En Supabase todo esto ya existe.
-- =====================================================================
create schema if not exists auth;
create schema if not exists extensions;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique
);

-- En Supabase, auth.uid() lee el "sub" del JWT de la sesión.
create or replace function auth.uid() returns uuid
language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
