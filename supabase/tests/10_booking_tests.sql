-- =====================================================================
-- Pruebas del esquema (PostgreSQL local). Cada bloque lanza un error si
-- algo no se cumple; si todo pasa, se ve "OK" en cada prueba.
-- Ejecutar con: scripts/test-db.sh
-- =====================================================================
\set ON_ERROR_STOP 1
set client_min_messages = notice;

-- Ayudante: actuar como un rol y usuario concretos dentro de la transacción
create or replace function pg_temp.act_as(p_role text, p_sub uuid default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    case when p_sub is null then '{}' else json_build_object('sub', p_sub)::text end, true);
  perform set_config('role', p_role, true);
end $$;

-- Usuarios de prueba (en Supabase los crea Auth; aquí la tabla imitada)
insert into auth.users (id, email) values
  ('11111111-1111-4111-8111-111111111111', 'admin.demo@example.test'),
  ('22222222-2222-4222-8222-222222222222', 'diego.demo@example.test'),
  ('33333333-3333-4333-8333-333333333333', 'gustavo.demo@example.test');
insert into public.profiles (id, full_name, role) values
  ('11111111-1111-4111-8111-111111111111', 'Admin Demo', 'admin'),
  ('22222222-2222-4222-8222-222222222222', 'Diego (demo)', 'barber'),
  ('33333333-3333-4333-8333-333333333333', 'Gustavo (demo)', 'barber');
update public.barbers set profile_id = '22222222-2222-4222-8222-222222222222' where display_name = 'Diego';
update public.barbers set profile_id = '33333333-3333-4333-8333-333333333333' where display_name = 'Gustavo';

-- Próximo lunes (al menos 1 día en el futuro) en hora de Lima
create table pg_temp.ctx as
select ((now() at time zone 'America/Lima')::date
        + (8 - extract(isodow from (now() at time zone 'America/Lima')::date))::int) as monday,
       '00000000-0000-4000-8000-00000000c001'::uuid as svc60,
       '00000000-0000-4000-8000-0000000000d1'::uuid as diego,
       '00000000-0000-4000-8000-0000000000a2'::uuid as gustavo;

-- T01 · Horarios de un lunes: 14:00 a 19:30 cada 15 min = 23 por barbero
do $$
declare n int; c record;
begin
  select * into c from pg_temp.ctx;
  select count(*) into n from get_available_slots(c.svc60, c.monday);
  if n <> 46 then raise exception 'T01 esperaba 46 horarios, obtuvo %', n; end if;
  raise notice 'OK T01 · lunes: 46 horarios libres (23 por barbero)';
end $$;

-- T02 · Domingo cerrado
do $$
declare n int; c record;
begin
  select * into c from pg_temp.ctx;
  select count(*) into n from get_available_slots(c.svc60, c.monday + 6);
  if n <> 0 then raise exception 'T02 domingo debería tener 0, tiene %', n; end if;
  raise notice 'OK T02 · domingo: 0 horarios';
end $$;

-- T03 · Zona horaria: 14:00 en Lima = 19:00 UTC
do $$
declare first_slot timestamptz; c record;
begin
  select * into c from pg_temp.ctx;
  select min(starts_at) into first_slot from get_available_slots(c.svc60, c.monday);
  if first_slot <> (c.monday + time '19:00') at time zone 'UTC' then
    raise exception 'T03 primer horario incorrecto: %', first_slot;
  end if;
  raise notice 'OK T03 · 14:00 Lima se guarda como 19:00 UTC';
end $$;

-- T04 · Fuera de rango: ayer y dentro de 40 días = 0 horarios
do $$
declare a int; b int; c record;
begin
  select * into c from pg_temp.ctx;
  select count(*) into a from get_available_slots(c.svc60, (now() at time zone 'America/Lima')::date - 1);
  select count(*) into b from get_available_slots(c.svc60, (now() at time zone 'America/Lima')::date + 40);
  if a <> 0 or b <> 0 then raise exception 'T04 ayer=% y +40 días=%', a, b; end if;
  raise notice 'OK T04 · no se ofrecen fechas pasadas ni más allá de 30 días';
end $$;

-- T05 · Reserva web (como servidor) y su efecto en la disponibilidad
do $$
declare r record; n int; c record;
begin
  select * into c from pg_temp.ctx;
  perform pg_temp.act_as('service_role');
  select * into r from book_appointment(c.svc60, c.diego, (c.monday + time '14:00') at time zone 'America/Lima',
                                        'Cliente Demo 01', '900 000 001', null, 'Primera vez');
  if r.status <> 'pending' then raise exception 'T05 estado %', r.status; end if;
  if length(r.public_code) <> 8 then raise exception 'T05 código %', r.public_code; end if;
  perform set_config('role', 'postgres', true);
  select count(*) into n from get_available_slots(c.svc60, c.monday, c.diego);
  if n <> 19 then raise exception 'T05 Diego debería tener 19 libres, tiene %', n; end if;
  raise notice 'OK T05 · reserva creada como pendiente (código %); Diego pasa de 23 a 19 horarios', r.public_code;
end $$;

-- T06 · Pedir el mismo horario otra vez: rechazado por la función
do $$
declare c record;
begin
  select * into c from pg_temp.ctx;
  begin
    perform book_appointment(c.svc60, c.diego, (c.monday + time '14:30') at time zone 'America/Lima',
                             'Cliente Demo 02', '900000002');
    raise exception 'T06 debió fallar';
  exception when others then
    if sqlerrm <> 'SLOT_UNAVAILABLE' then raise exception 'T06 error inesperado: %', sqlerrm; end if;
  end;
  raise notice 'OK T06 · horario que se cruza con otra cita: SLOT_UNAVAILABLE';
end $$;

-- T07 · Aunque alguien inserte directo en la tabla, la base de datos lo impide
do $$
declare c record; cust uuid;
begin
  select * into c from pg_temp.ctx;
  select id into cust from customers limit 1;
  begin
    insert into appointments (barber_id, service_id, customer_id, starts_at, ends_at, blocked_until, status, price_cents, duration_min)
    values (c.diego, c.svc60, cust, (c.monday + time '14:30') at time zone 'America/Lima',
            (c.monday + time '15:30') at time zone 'America/Lima', (c.monday + time '15:30') at time zone 'America/Lima',
            'confirmed', 6000, 60);
    raise exception 'T07 debió fallar';
  exception when exclusion_violation then null;
  end;
  raise notice 'OK T07 · inserción directa que se cruza: la restricción de exclusión la rechaza';
end $$;

-- T08 · Validación de datos del cliente
do $$
declare c record; e text;
begin
  select * into c from pg_temp.ctx;
  foreach e in array array['INVALID_PHONE', 'INVALID_NAME'] loop
    begin
      if e = 'INVALID_PHONE' then
        perform book_appointment(c.svc60, c.gustavo, (c.monday + time '18:00') at time zone 'America/Lima', 'Ana Demo', '12345');
      else
        perform book_appointment(c.svc60, c.gustavo, (c.monday + time '18:00') at time zone 'America/Lima', 'A', '900000009');
      end if;
      raise exception 'T08 debió fallar con %', e;
    exception when others then
      if sqlerrm <> e then raise exception 'T08 esperaba %, obtuvo %', e, sqlerrm; end if;
    end;
  end loop;
  raise notice 'OK T08 · teléfono y nombre inválidos se rechazan en el servidor';
end $$;

-- T09 · Descanso semanal y feriado del local
do $$
declare c record; n int;
begin
  select * into c from pg_temp.ctx;
  insert into barber_breaks (barber_id, weekday, start_time, end_time, label)
  values (c.gustavo, 1, '17:00', '17:30', 'Refrigerio (prueba)');
  -- Con servicio de 60 min, se pierden los inicios de 16:15 a 17:15 (5 horarios)
  select count(*) into n from get_available_slots(c.svc60, c.monday, c.gustavo);
  if n <> 18 then raise exception 'T09 Gustavo con descanso: esperaba 18, obtuvo %', n; end if;
  insert into time_off (barber_id, kind, starts_at, ends_at, reason)
  values (null, 'holiday', (c.monday + 7)::timestamp at time zone 'America/Lima',
          (c.monday + 8)::timestamp at time zone 'America/Lima', 'Feriado (prueba)');
  select count(*) into n from get_available_slots(c.svc60, c.monday + 7);
  if n <> 0 then raise exception 'T09 feriado: esperaba 0, obtuvo %', n; end if;
  raise notice 'OK T09 · el descanso quita 5 horarios y el feriado cierra el día';
end $$;

-- T10 · Permisos: un barbero solo ve lo suyo
do $$
declare c record; n int; m int; g uuid;
begin
  select * into c from pg_temp.ctx;
  -- Cita de Gustavo creada por el admin (presencial)
  perform pg_temp.act_as('authenticated', '11111111-1111-4111-8111-111111111111');
  g := staff_create_appointment(c.gustavo, c.svc60, (c.monday + time '19:00') at time zone 'America/Lima',
                                'Cliente Demo 03', '900000003', 'walk_in', 'Llegó sin cita');
  -- Ahora como Diego
  perform pg_temp.act_as('authenticated', '22222222-2222-4222-8222-222222222222');
  select count(*) into n from appointments;
  select count(*) into m from customers;
  if n <> 1 or m <> 1 then raise exception 'T10 Diego ve % citas y % clientes (esperaba 1 y 1)', n, m; end if;
  begin
    perform set_appointment_status(g, 'cancelled');
    raise exception 'T10 Diego no debería poder cancelar una cita de Gustavo';
  exception when others then
    if sqlerrm <> 'NOT_FOUND' then raise exception 'T10 error inesperado: %', sqlerrm; end if;
  end;
  begin
    perform staff_create_appointment(c.gustavo, c.svc60, (c.monday + time '15:00') at time zone 'America/Lima',
                                     'Cliente Demo 04', '900000004');
    raise exception 'T10 Diego no debería registrar citas para Gustavo';
  exception when others then
    if sqlerrm <> 'FORBIDDEN' then raise exception 'T10 error inesperado: %', sqlerrm; end if;
  end;
  perform set_config('role', 'postgres', true);
  raise notice 'OK T10 · Diego ve 1 cita y 1 cliente; no puede cancelar ni registrar en la agenda de Gustavo';
end $$;

-- T11 · Un barbero no puede subir su propio rol a admin
do $$
begin
  perform pg_temp.act_as('authenticated', '22222222-2222-4222-8222-222222222222');
  begin
    update profiles set role = 'admin' where id = '22222222-2222-4222-8222-222222222222';
    raise exception 'T11 debió fallar';
  exception when others then
    if sqlerrm <> 'FORBIDDEN_ROLE_CHANGE' then raise exception 'T11 error inesperado: %', sqlerrm; end if;
  end;
  perform set_config('role', 'postgres', true);
  raise notice 'OK T11 · cambio de rol propio bloqueado';
end $$;

-- T12 · Visitante anónimo
do $$
declare n int; c record;
begin
  select * into c from pg_temp.ctx;
  perform pg_temp.act_as('anon');
  begin
    perform count(*) from customers;
    raise exception 'T12 anon no debería leer clientes';
  exception when insufficient_privilege then null;
  end;
  begin
    perform book_appointment(c.svc60, c.diego, (c.monday + time '16:00') at time zone 'America/Lima', 'Bot', '900000099');
    raise exception 'T12 anon no debería poder reservar sin pasar por el servidor';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from appointments;
    raise exception 'T12 anon no debería leer citas';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from promotions;
  if n <> 1 then raise exception 'T12 anon debería ver 1 promoción vigente, ve %', n; end if;
  select count(*) into n from get_available_slots(c.svc60, c.monday);
  if n = 0 then raise exception 'T12 anon debería ver horarios'; end if;
  perform set_config('role', 'postgres', true);
  raise notice 'OK T12 · anónimo: sin acceso a clientes, citas ni reservas directas; ve 1 promoción vigente y los horarios';
end $$;

-- T13 · Estados: transiciones válidas e inválidas, y cancelar libera el horario
do $$
declare c record; a uuid; n_before int; n_after int;
begin
  select * into c from pg_temp.ctx;
  select id into a from appointments where barber_id = c.diego and status = 'pending' limit 1;
  perform pg_temp.act_as('authenticated', '22222222-2222-4222-8222-222222222222');
  begin
    perform set_appointment_status(a, 'completed');
    raise exception 'T13 pendiente → completada debió fallar';
  exception when others then
    if sqlerrm <> 'INVALID_TRANSITION' then raise exception 'T13 error inesperado: %', sqlerrm; end if;
  end;
  perform set_appointment_status(a, 'confirmed');
  perform set_config('role', 'postgres', true);
  select count(*) into n_before from get_available_slots(c.svc60, c.monday, c.diego);
  perform pg_temp.act_as('authenticated', '22222222-2222-4222-8222-222222222222');
  perform set_appointment_status(a, 'cancelled', 'Prueba');
  perform set_config('role', 'postgres', true);
  select count(*) into n_after from get_available_slots(c.svc60, c.monday, c.diego);
  if n_after - n_before <> 4 then raise exception 'T13 cancelar debería liberar 4 horarios, liberó %', n_after - n_before; end if;
  if (select count(*) from appointment_events where appointment_id = a) <> 3 then
    raise exception 'T13 el historial debería tener 3 eventos';
  end if;
  raise notice 'OK T13 · pendiente → completada rechazado; confirmar y cancelar funcionan; cancelar libera 4 horarios; historial con 3 eventos';
end $$;

-- T14 · Consulta del cliente: código + celular
do $$
declare c record; r record; n int;
begin
  select * into c from pg_temp.ctx;
  perform pg_temp.act_as('service_role');
  select * into r from book_appointment(c.svc60, c.diego, (c.monday + time '17:00') at time zone 'America/Lima',
                                        'Cliente Demo 05', '+51 900-000-005');
  perform pg_temp.act_as('anon');
  select count(*) into n from get_my_appointment(r.public_code, '999999999');
  if n <> 0 then raise exception 'T14 con celular equivocado no debería devolver nada'; end if;
  select count(*) into n from get_my_appointment(lower(r.public_code), '900000005');
  if n <> 1 then raise exception 'T14 con datos correctos debería devolver 1'; end if;
  perform cancel_my_appointment(r.public_code, '900000005');
  perform set_config('role', 'postgres', true);
  if (select status from appointments where public_code = r.public_code) <> 'cancelled' then
    raise exception 'T14 la cancelación no se aplicó';
  end if;
  raise notice 'OK T14 · el cliente consulta y cancela solo con código + celular';
end $$;

-- T15 · Estado efectivo de las promociones (admin)
do $$
declare s text;
begin
  select string_agg(effective_status, ',' order by effective_status) into s from promotions_admin;
  if s <> 'draft,published,scheduled' then raise exception 'T15 estados: %', s; end if;
  raise notice 'OK T15 · promociones: borrador, publicada y programada se calculan solas';
end $$;
