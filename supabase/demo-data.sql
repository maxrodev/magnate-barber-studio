-- =====================================================================
-- DATOS FICTICIOS PARA LA DEMO (no ejecutar en producción).
-- Clientes "Cliente Demo NN" con celulares +51 900 000 NNN y citas
-- alrededor de HOY, para que el panel tenga algo que mostrar.
-- Todo queda marcado con is_demo = true. Para borrarlo:
--   delete from appointments where is_demo; delete from customers where is_demo;
-- Se puede ejecutar varias veces: primero borra lo demo anterior.
-- =====================================================================
delete from public.appointments where is_demo;
delete from public.customers where is_demo;

insert into public.customers (full_name, phone, is_demo)
select format('Cliente Demo %s', lpad(n::text, 2, '0')), format('+51900000%s', lpad(n::text, 3, '0')), true
from generate_series(1, 30) n;

-- Citas: (día relativo a hoy, barbero, servicio, hora local, estado, origen, cliente)
with plan(d, barber, svc, hm, st, src, cust) as (values
  -- Hace 1 a 6 días (historial para las estadísticas)
  (-6, 'Diego', 'c003', '14:00', 'completed', 'online', 1), (-6, 'Gustavo', 'c001', '15:00', 'completed', 'online', 2),
  (-5, 'Diego', 'c001', '16:00', 'completed', 'walk_in', 3), (-5, 'Gustavo', 'c003', '14:30', 'no_show', 'online', 4),
  (-4, 'Diego', 'c002', '14:00', 'completed', 'online', 5), (-4, 'Gustavo', 'c003', '17:00', 'completed', 'whatsapp', 6),
  (-3, 'Diego', 'c003', '18:00', 'completed', 'online', 7), (-3, 'Gustavo', 'c001', '16:00', 'cancelled', 'online', 8),
  (-2, 'Diego', 'c001', '15:00', 'completed', 'online', 9), (-2, 'Gustavo', 'c002', '14:00', 'completed', 'walk_in', 10),
  (-1, 'Diego', 'c003', '14:00', 'completed', 'online', 11), (-1, 'Gustavo', 'c003', '19:00', 'completed', 'online', 12),
  -- Hoy
  (0, 'Diego', 'c001', '14:00', 'completed', 'online', 13), (0, 'Diego', 'c003', '15:00', 'completed', 'online', 14),
  (0, 'Diego', 'c002', '16:00', 'in_progress', 'online', 15), (0, 'Diego', 'c003', '18:15', 'confirmed', 'walk_in', 16),
  (0, 'Diego', 'c001', '19:30', 'pending', 'online', 17),
  (0, 'Gustavo', 'c003', '14:30', 'completed', 'online', 18), (0, 'Gustavo', 'c001', '16:00', 'in_progress', 'online', 19),
  (0, 'Gustavo', 'c002', '17:30', 'confirmed', 'phone', 20), (0, 'Gustavo', 'c003', '19:30', 'pending', 'online', 21),
  -- Próximos días
  (1, 'Diego', 'c003', '15:00', 'confirmed', 'online', 22), (1, 'Gustavo', 'c001', '17:00', 'pending', 'online', 23),
  (2, 'Diego', 'c001', '14:30', 'pending', 'online', 24), (3, 'Gustavo', 'c002', '15:00', 'confirmed', 'online', 25)
)
insert into public.appointments (barber_id, service_id, customer_id, starts_at, ends_at, blocked_until,
                                 status, source, price_cents, duration_min, is_demo, cancelled_at)
select b.id, s.id, c.id,
       ((now() at time zone 'America/Lima')::date + p.d + p.hm::time) at time zone 'America/Lima',
       ((now() at time zone 'America/Lima')::date + p.d + p.hm::time + make_interval(mins => s.duration_min)) at time zone 'America/Lima',
       ((now() at time zone 'America/Lima')::date + p.d + p.hm::time + make_interval(mins => s.duration_min)) at time zone 'America/Lima',
       p.st::public.appointment_status, p.src::public.appointment_source, s.price_cents, s.duration_min, true,
       case when p.st = 'cancelled' then now() end
from plan p
join public.barbers b on b.display_name = p.barber
join public.services s on s.id = ('00000000-0000-4000-8000-00000000' || p.svc)::uuid
join public.customers c on c.phone = format('+51900000%s', lpad(p.cust::text, 3, '0'))
-- Sábados con horario de tarde y domingo cerrado: se omiten las del domingo
where extract(isodow from (now() at time zone 'America/Lima')::date + p.d) <> 7;
