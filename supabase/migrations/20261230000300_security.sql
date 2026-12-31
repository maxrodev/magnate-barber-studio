-- =====================================================================
-- Magnate Barber Studio · Migración 3: seguridad
-- Row Level Security (RLS), permisos por rol y tiempo real.
-- Principio: se niega todo por defecto y se abre solo lo necesario.
--   anon          = visitante de la web (clave pública)
--   authenticated = usuario con sesión (admin o barbero, según profiles)
--   service_role  = servidor de Astro; NUNCA llega al navegador
-- =====================================================================

-- 1. Cerrar todo
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from public, anon, authenticated;

-- Activar RLS en todas las tablas
alter table public.business_settings  enable row level security;
alter table public.business_hours     enable row level security;
alter table public.profiles           enable row level security;
alter table public.barbers            enable row level security;
alter table public.services           enable row level security;
alter table public.barber_services    enable row level security;
alter table public.barber_schedules   enable row level security;
alter table public.barber_breaks      enable row level security;
alter table public.time_off           enable row level security;
alter table public.customers          enable row level security;
alter table public.appointments       enable row level security;
alter table public.appointment_events enable row level security;
alter table public.booking_attempts   enable row level security;  -- sin políticas: nadie la lee
alter table public.promotions         enable row level security;
alter table public.media_assets       enable row level security;

-- 2. Lectura pública (solo lo que la web necesita mostrar)
grant select (business_name, address, district, city, postal_code, latitude, longitude,
              whatsapp_phone, email, instagram_url, facebook_url, tiktok_url, timezone)
  on public.business_settings to anon, authenticated;
create policy settings_read on public.business_settings for select using (true);

grant select on public.business_hours to anon, authenticated;
create policy hours_read on public.business_hours for select using (true);

grant select (id, display_name, bio, photo_path, sort_order, is_active)
  on public.barbers to anon;
create policy barbers_public_read on public.barbers for select to anon using (is_active);

grant select on public.services to anon;
create policy services_public_read on public.services for select to anon using (is_active);

grant select on public.barber_services to anon, authenticated;
create policy barber_services_read on public.barber_services for select using (true);

-- Promociones: la web solo ve las publicadas y vigentes según sus fechas
grant select on public.promotions to anon;
create policy promotions_public_read on public.promotions for select to anon using (
  status = 'published'
  and (starts_at is null or starts_at <= now())
  and (ends_at is null or ends_at > now())
);

grant select on public.media_assets to anon;
create policy media_public_read on public.media_assets for select to anon using (is_published);

-- 3. Panel (usuarios con sesión)
-- Configuración: solo admin la cambia
grant select, update on public.business_settings to authenticated;
create policy settings_admin_write on public.business_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant insert, update, delete on public.business_hours to authenticated;
create policy hours_admin_write on public.business_hours for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Perfiles: cada uno ve el suyo; el admin ve y gestiona todos.
-- El trigger profiles_guard impide cambiar el propio rol.
grant select, update on public.profiles to authenticated;
grant insert, delete on public.profiles to authenticated;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_self_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());
create policy profiles_admin_insert on public.profiles for insert to authenticated
  with check (public.is_admin());
create policy profiles_admin_delete on public.profiles for delete to authenticated
  using (public.is_admin());

-- Barberos: el panel ve todos (nombre y foto no son privados); solo admin los gestiona
grant select, insert, update, delete on public.barbers to authenticated;
create policy barbers_staff_read on public.barbers for select to authenticated using (true);
create policy barbers_admin_write on public.barbers for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Servicios y precios: solo admin
grant select, insert, update, delete on public.services to authenticated;
create policy services_staff_read on public.services for select to authenticated using (true);
create policy services_admin_write on public.services for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant insert, delete on public.barber_services to authenticated;
create policy barber_services_admin_write on public.barber_services for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Horarios y descansos: admin, o el propio barbero sobre los suyos
grant select, insert, update, delete on public.barber_schedules, public.barber_breaks to authenticated;
create policy schedules_read on public.barber_schedules for select to authenticated
  using (public.can_see_barber(barber_id));
create policy schedules_write on public.barber_schedules for all to authenticated
  using (public.can_manage_barber(barber_id)) with check (public.can_manage_barber(barber_id));
create policy breaks_read on public.barber_breaks for select to authenticated
  using (public.can_see_barber(barber_id));
create policy breaks_write on public.barber_breaks for all to authenticated
  using (public.can_manage_barber(barber_id)) with check (public.can_manage_barber(barber_id));

-- Bloqueos: los del local (barber_id null) solo el admin; cada barbero los suyos
grant select, insert, update, delete on public.time_off to authenticated;
create policy time_off_read on public.time_off for select to authenticated
  using (barber_id is null or public.can_see_barber(barber_id));
create policy time_off_write on public.time_off for all to authenticated
  using (case when barber_id is null then public.is_admin() else public.can_manage_barber(barber_id) end)
  with check (case when barber_id is null then public.is_admin() else public.can_manage_barber(barber_id) end);

-- Citas: lectura según la agenda que se puede ver. Las escrituras van
-- SOLO por funciones (staff_create_appointment, set_appointment_status,
-- reschedule_appointment), que validan permisos y transiciones.
-- El admin puede además editar notas internas directamente.
grant select on public.appointments to authenticated;
grant update (internal_note) on public.appointments to authenticated;
create policy appointments_read on public.appointments for select to authenticated
  using (public.can_see_barber(barber_id));
create policy appointments_note_update on public.appointments for update to authenticated
  using (public.can_manage_barber(barber_id)) with check (public.can_manage_barber(barber_id));

-- Clientes: el admin todos; el barbero solo los que tienen citas en
-- agendas que puede ver (lo "necesario" para atenderlos).
grant select on public.customers to authenticated;
grant update (notes) on public.customers to authenticated;
create policy customers_read on public.customers for select to authenticated using (
  public.is_admin() or exists (
    select 1 from public.appointments a
    where a.customer_id = customers.id and public.can_see_barber(a.barber_id)
  )
);
create policy customers_admin_update on public.customers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select on public.appointment_events to authenticated;
create policy events_read on public.appointment_events for select to authenticated using (
  exists (select 1 from public.appointments a
          where a.id = appointment_events.appointment_id and public.can_see_barber(a.barber_id))
);

-- Promociones y fotos: solo admin las gestiona
grant select, insert, update, delete on public.promotions to authenticated;
grant select on public.promotions_admin to authenticated;
create policy promotions_staff_read on public.promotions for select to authenticated using (true);
create policy promotions_admin_write on public.promotions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.media_assets to authenticated;
create policy media_staff_read on public.media_assets for select to authenticated using (true);
create policy media_admin_write on public.media_assets for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- 4. Funciones: quién puede llamar a cada una
grant execute on function public.get_available_slots(uuid, date, uuid) to anon, authenticated, service_role;
grant execute on function public.get_my_appointment(text, text) to anon, service_role;
grant execute on function public.cancel_my_appointment(text, text) to anon, service_role;
-- Reservar y antispam: SOLO el servidor (tras verificar Turnstile)
grant execute on function public.register_booking_attempt(text) to service_role;
grant execute on function public.book_appointment(uuid, uuid, timestamptz, text, text, text, text) to service_role;
-- Panel
grant execute on function public.staff_create_appointment(uuid, uuid, timestamptz, text, text, public.appointment_source, text) to authenticated;
grant execute on function public.set_appointment_status(uuid, public.appointment_status, text) to authenticated;
grant execute on function public.reschedule_appointment(uuid, timestamptz, uuid) to authenticated;
-- Ayudantes que las políticas usan
grant execute on function public.is_admin() to authenticated;
grant execute on function public.current_barber_id() to authenticated;
grant execute on function public.can_see_barber(uuid) to authenticated;
grant execute on function public.can_manage_barber(uuid) to authenticated;
grant execute on function public.normalize_pe_phone(text) to anon, authenticated, service_role;

-- 5. Tiempo real: el panel recibe cambios de citas y bloqueos.
-- Realtime respeta RLS: cada barbero solo recibe lo que puede leer.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.appointments, public.time_off;
  end if;
end $$;
