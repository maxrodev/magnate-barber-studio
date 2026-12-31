-- =====================================================================
-- Magnate Barber Studio · Migración 4: vistas para el panel
-- Vistas con security_invoker = true: aplican el RLS de quien consulta,
-- así un barbero solo ve en ellas lo que ya podía ver en las tablas.
-- =====================================================================

-- Citas con los nombres que el panel muestra
create view public.appointment_details with (security_invoker = true) as
select
  a.id,
  a.public_code,
  a.barber_id,
  b.display_name as barber_name,
  a.service_id,
  s.name as service_name,
  a.customer_id,
  c.full_name as customer_name,
  c.phone as customer_phone,
  a.starts_at,
  a.ends_at,
  a.status,
  a.source,
  a.price_cents,
  a.duration_min,
  a.customer_note,
  a.internal_note,
  a.is_demo,
  a.created_at,
  a.updated_at
from public.appointments a
join public.barbers b on b.id = a.barber_id
join public.services s on s.id = a.service_id
join public.customers c on c.id = a.customer_id;

-- Actividad reciente: eventos de citas con nombres legibles
create view public.activity_feed with (security_invoker = true) as
select
  e.id,
  e.created_at,
  e.event,
  e.from_status,
  e.to_status,
  e.appointment_id,
  d.customer_name,
  d.barber_name,
  d.service_name,
  d.starts_at,
  d.source,
  p.full_name as actor_name
from public.appointment_events e
join public.appointment_details d on d.id = e.appointment_id
left join public.profiles p on p.id = e.actor_id;

grant select on public.appointment_details, public.activity_feed to authenticated;
