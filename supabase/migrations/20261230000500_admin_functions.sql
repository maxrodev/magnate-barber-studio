-- =====================================================================
-- Magnate Barber Studio · Migración 5: funciones del administrador
-- Cambios de varias filas que deben hacerse completos o no hacerse.
-- p_days: [{"weekday":1,"from":"14:00","to":"20:30"}, ...] (días ausentes = cerrado)
-- =====================================================================

create or replace function public.admin_set_business_hours(p_days jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception using errcode = 'P0001', message = 'FORBIDDEN'; end if;
  delete from business_hours where true;
  insert into business_hours (weekday, opens_at, closes_at)
  select (d->>'weekday')::smallint, (d->>'from')::time, (d->>'to')::time
  from jsonb_array_elements(p_days) d;
end $$;

create or replace function public.admin_set_barber_schedule(p_barber_id uuid, p_days jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_admin() then raise exception using errcode = 'P0001', message = 'FORBIDDEN'; end if;
  delete from barber_schedules where barber_id = p_barber_id;
  insert into barber_schedules (barber_id, weekday, start_time, end_time)
  select p_barber_id, (d->>'weekday')::smallint, (d->>'from')::time, (d->>'to')::time
  from jsonb_array_elements(p_days) d;
end $$;

-- Crea un servicio y lo asigna a todos los barberos activos
create or replace function public.admin_create_service(p_name text, p_duration_min int, p_price_cents int)
returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception using errcode = 'P0001', message = 'FORBIDDEN'; end if;
  insert into services (name, duration_min, price_cents, sort_order)
  values (btrim(p_name), p_duration_min, p_price_cents, coalesce((select max(sort_order) + 1 from services), 1))
  returning id into v_id;
  insert into barber_services (barber_id, service_id) select id, v_id from barbers where is_active;
  return v_id;
end $$;

revoke execute on function public.admin_set_business_hours(jsonb) from public, anon;
revoke execute on function public.admin_set_barber_schedule(uuid, jsonb) from public, anon;
revoke execute on function public.admin_create_service(text, int, int) from public, anon;
grant execute on function public.admin_set_business_hours(jsonb) to authenticated;
grant execute on function public.admin_set_barber_schedule(uuid, jsonb) to authenticated;
grant execute on function public.admin_create_service(text, int, int) to authenticated;
