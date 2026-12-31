-- =====================================================================
-- Datos iniciales para la DEMO.
-- Confirmado (fuentes oficiales del negocio, revisadas el 30/12/2026):
--   dirección, coordenadas, WhatsApp, correo, horario, Diego y Gustavo.
-- [PENDIENTE DE CONFIRMAR CON EL PROPIETARIO]:
--   precios (Fresha muestra versiones distintas), tercer servicio,
--   enlaces de Instagram y TikTok.
-- Todo lo ficticio lleva is_demo = true o la marca [DEMO].
-- Las cuentas de acceso (admin y barberos) NO se crean aquí: las crea
-- scripts/create-demo-users con la API de Supabase Auth.
-- =====================================================================

insert into public.business_settings (
  id, business_name, address, district, city, postal_code, latitude, longitude,
  whatsapp_phone, email, instagram_url, facebook_url, tiktok_url, timezone,
  slot_interval_min, buffer_min, min_notice_min, max_advance_days, cancel_notice_min,
  auto_confirm_online
) values (
  1, 'Magnate Barber Studio', 'Urb. Albino Herrera Mz. W Lote 11', 'Bocanegra', 'Callao', '07036',
  -12.009635, -77.104656,
  '+51964237771', 'magnate.barberstudio@gmail.com',
  null,  -- [PENDIENTE] Instagram sin verificar
  'https://www.facebook.com/MagnateBarberStudio.pe/',
  null,  -- [PENDIENTE] TikTok sin verificar
  'America/Lima',
  15, 0, 60, 30, 120,
  false
) on conflict (id) do nothing;

-- Horario del local: lun–vie 14:00–20:30, sáb 11:00–20:30, dom cerrado
insert into public.business_hours (weekday, opens_at, closes_at)
select d, time '14:00', time '20:30' from generate_series(1, 5) d
union all
select 6, time '11:00', time '20:30';

-- Barberos (nombres confirmados en Fresha). Sin foto ni bio hasta tener las reales.
insert into public.barbers (id, display_name, sort_order) values
  ('00000000-0000-4000-8000-0000000000d1', 'Diego', 1),
  ('00000000-0000-4000-8000-0000000000a2', 'Gustavo', 2);

-- Servicios. Precios = los del perfil de Fresha al 30/12/2026, a confirmar.
insert into public.services (id, name, description, duration_min, price_cents, sort_order) values
  ('00000000-0000-4000-8000-00000000c001', 'Tratamiento facial + corte de cabello',
   '[PENDIENTE] Precio por confirmar con el propietario.', 60, 6000, 1),
  ('00000000-0000-4000-8000-00000000c002', 'Corte + ondulación',
   '[PENDIENTE] Precio por confirmar con el propietario.', 120, 12000, 2),
  ('00000000-0000-4000-8000-00000000c003', 'Corte de cabello',
   '[PENDIENTE] Servicio y precio vistos solo en un listado de Fresha.', 60, 3500, 3);

-- Ambos barberos ofrecen todos los servicios (por confirmar)
insert into public.barber_services (barber_id, service_id)
select b.id, s.id from public.barbers b cross join public.services s;

-- Horario de cada barbero = horario del local (por confirmar)
insert into public.barber_schedules (barber_id, weekday, start_time, end_time)
select b.id, h.weekday, h.opens_at, h.closes_at
from public.barbers b cross join public.business_hours h;

-- Promociones de ejemplo, claramente marcadas
insert into public.promotions (title, description, status, starts_at, ends_at, is_demo) values
  ('[DEMO] Promoción de ejemplo vigente',
   'Ejemplo para mostrar cómo se ve una promoción publicada. No es una oferta real.',
   'published', now() - interval '1 day', now() + interval '30 days', true),
  ('[DEMO] Promoción programada',
   'Ejemplo de promoción que se publicará sola en una fecha futura.',
   'published', now() + interval '7 days', now() + interval '21 days', true),
  ('[DEMO] Borrador',
   'Ejemplo de promoción en preparación: no se ve en la web.',
   'draft', null, null, true);
