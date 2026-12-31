-- SOLO LOCAL: usuarios de prueba en la tabla auth.users imitada.
-- En Supabase se crean con scripts/create-demo-users.mjs (API de Auth).
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'admin.demo@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'diego.demo@example.test'),
  ('33333333-3333-4333-8333-333333333333', 'gustavo.demo@example.test')
on conflict do nothing;
insert into public.profiles (id, full_name, role) values
  ('11111111-1111-4111-8111-111111111111', 'Admin Demo', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'Diego (demo)', 'barber'),
  ('33333333-3333-4333-8333-333333333333', 'Gustavo (demo)', 'barber')
on conflict do nothing;
update public.barbers set profile_id = '22222222-2222-4222-8222-222222222222' where display_name = 'Diego';
update public.barbers set profile_id = '33333333-3333-4333-8333-333333333333' where display_name = 'Gustavo';
