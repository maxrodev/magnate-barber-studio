-- =====================================================================
-- Magnate Barber Studio · Migración 2: lógica de reservas
-- Toda regla de negocio vive aquí, en la base de datos, para que nadie
-- pueda saltársela manipulando el navegador.
-- Errores: se lanzan con un código corto en "message" (ej. SLOT_TAKEN)
-- que el frontend traduce a un mensaje claro en español.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Ayudantes de identidad y permisos
-- ---------------------------------------------------------------------
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from profiles
    where id = auth.uid() and role = 'admin' and is_active
  )
$$;

-- Barbero vinculado al usuario que inició sesión (null si no es barbero)
create or replace function public.current_barber_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select b.id from barbers b
  join profiles p on p.id = b.profile_id
  where p.id = auth.uid() and p.is_active and b.is_active
$$;

-- ¿Puede el usuario actual ver la agenda de este barbero?
create or replace function public.can_see_barber(p_barber_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_admin()
      or p_barber_id = public.current_barber_id()
      or exists (
        select 1 from barbers b
        where b.id = public.current_barber_id() and b.can_view_all_agendas
      )
$$;

-- ¿Puede el usuario actual MODIFICAR citas de este barbero?
-- (ver todas las agendas no da permiso para cambiarlas)
create or replace function public.can_manage_barber(p_barber_id uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_admin() or p_barber_id = public.current_barber_id()
$$;

-- Impide que un usuario cambie su propio rol o se reactive.
create or replace function public.guard_profile_changes() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Sin sesión (migraciones, service_role) se permite.
  if auth.uid() is null then
    return new;
  end if;
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active)
     and not public.is_admin() then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN_ROLE_CHANGE';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_changes();

-- Normaliza un celular peruano a +519XXXXXXXX. Devuelve null si no es válido.
create or replace function public.normalize_pe_phone(p_phone text) returns text
language plpgsql immutable as $$
declare
  digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if digits ~ '^9[0-9]{8}$' then
    return '+51' || digits;
  elsif digits ~ '^519[0-9]{8}$' then
    return '+' || digits;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- DISPONIBILIDAD
-- Devuelve los horarios libres de un servicio en una fecha (hora de Lima).
-- Considera: horario del local, horario de cada barbero, descansos,
-- vacaciones y bloqueos, feriados del local, citas activas, separación
-- entre citas, anticipación mínima y máximo de días hacia adelante.
-- ---------------------------------------------------------------------
create or replace function public.get_available_slots(
  p_service_id uuid,
  p_date date,
  p_barber_id uuid default null
) returns table (barber_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  with s as (
    select * from business_settings where id = 1
  ),
  svc as (
    select id, duration_min from services where id = p_service_id and is_active
  ),
  b as (
    select br.id
    from barbers br
    join barber_services bs on bs.barber_id = br.id and bs.service_id = p_service_id
    where br.is_active and (p_barber_id is null or br.id = p_barber_id)
  ),
  -- Ventanas de trabajo = intersección del horario del barbero con el del local
  win as (
    select b.id as barber_id,
           greatest(sch.start_time, bh.opens_at) as w_start,
           least(sch.end_time, bh.closes_at) as w_end
    from b
    join barber_schedules sch on sch.barber_id = b.id
                             and sch.weekday = extract(isodow from p_date)
    join business_hours bh on bh.weekday = sch.weekday
    where greatest(sch.start_time, bh.opens_at) < least(sch.end_time, bh.closes_at)
  ),
  -- Candidatos cada N minutos que caben completos dentro de la ventana
  cand as (
    select w.barber_id,
           gs::time as local_start,
           (gs + make_interval(mins => svc.duration_min))::time as local_end,
           gs at time zone s.timezone as starts_at,
           (gs + make_interval(mins => svc.duration_min)) at time zone s.timezone as ends_at,
           (gs + make_interval(mins => svc.duration_min + s.buffer_min)) at time zone s.timezone as blocked_until
    from win w
    cross join s
    cross join svc
    cross join lateral generate_series(
      p_date + w.w_start,
      p_date + w.w_end - make_interval(mins => svc.duration_min),
      make_interval(mins => s.slot_interval_min)
    ) as gs
  )
  select distinct c.barber_id, c.starts_at, c.ends_at
  from cand c
  cross join s
  where c.starts_at >= now() + make_interval(mins => s.min_notice_min)
    and p_date <= (now() at time zone s.timezone)::date + s.max_advance_days
    and not exists (
      select 1 from barber_breaks bb
      where bb.barber_id = c.barber_id
        and bb.weekday = extract(isodow from p_date)
        and bb.start_time < c.local_end
        and bb.end_time > c.local_start
    )
    and not exists (
      select 1 from time_off t
      where (t.barber_id = c.barber_id or t.barber_id is null)
        and tstzrange(t.starts_at, t.ends_at, '[)') && tstzrange(c.starts_at, c.blocked_until, '[)')
    )
    and not exists (
      select 1 from appointments a
      where a.barber_id = c.barber_id
        and a.status in ('pending', 'confirmed', 'in_progress', 'completed')
        and tstzrange(a.starts_at, a.blocked_until, '[)') && tstzrange(c.starts_at, c.blocked_until, '[)')
    )
  order by c.starts_at, c.barber_id
$$;

-- ---------------------------------------------------------------------
-- ANTISPAM: registra un intento y dice si se permite.
-- El servidor la llama ANTES de reservar, en su propia transacción,
-- para que los intentos fallidos también cuenten.
-- ---------------------------------------------------------------------
create or replace function public.register_booking_attempt(p_client_key text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_limit int;
  v_count int;
begin
  select max_attempts_per_15min into v_limit from business_settings where id = 1;
  delete from booking_attempts where created_at < now() - interval '1 day';
  insert into booking_attempts (client_key) values (p_client_key);
  select count(*) into v_count from booking_attempts
  where client_key = p_client_key and created_at > now() - interval '15 minutes';
  return v_count <= v_limit;
end $$;

-- ---------------------------------------------------------------------
-- RESERVA WEB (cliente)
-- Solo el servidor (service_role) puede llamarla, después de verificar
-- Turnstile. Revalida la disponibilidad y deja que la restricción de
-- exclusión resuelva las carreras entre dos clientes simultáneos.
-- ---------------------------------------------------------------------
create or replace function public.book_appointment(
  p_service_id uuid,
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_full_name text,
  p_phone text,
  p_email text default null,
  p_note text default null
) returns table (
  appointment_id uuid,
  public_code text,
  status public.appointment_status,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_set business_settings;
  v_svc services;
  v_phone text;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_email text := nullif(btrim(coalesce(p_email, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_customer uuid;
  v_active int;
  v_status appointment_status;
  v_row appointments;
begin
  select * into v_set from business_settings where id = 1;

  -- 1. Validar datos (no se confía en el formulario)
  if length(v_name) < 2 or length(v_name) > 80 then
    raise exception using errcode = 'P0001', message = 'INVALID_NAME';
  end if;
  v_phone := normalize_pe_phone(p_phone);
  if v_phone is null then
    raise exception using errcode = 'P0001', message = 'INVALID_PHONE';
  end if;
  if v_email is not null and v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception using errcode = 'P0001', message = 'INVALID_EMAIL';
  end if;
  if length(coalesce(v_note, '')) > 500 then
    raise exception using errcode = 'P0001', message = 'INVALID_NOTE';
  end if;

  select * into v_svc from services where id = p_service_id and is_active;
  if not found then
    raise exception using errcode = 'P0001', message = 'SERVICE_UNAVAILABLE';
  end if;

  -- 2. El horario pedido debe estar entre los disponibles
  if not exists (
    select 1 from get_available_slots(p_service_id, (p_starts_at at time zone v_set.timezone)::date, p_barber_id) g
    where g.starts_at = p_starts_at and g.barber_id = p_barber_id
  ) then
    raise exception using errcode = 'P0001', message = 'SLOT_UNAVAILABLE';
  end if;

  -- 3. Cliente: se identifica por su celular
  insert into customers (full_name, phone, email)
  values (v_name, v_phone, v_email)
  on conflict (phone) do update
    set full_name = excluded.full_name,
        email = coalesce(excluded.email, customers.email)
  returning id into v_customer;

  select count(*) into v_active from appointments a
  where a.customer_id = v_customer
    and a.status in ('pending', 'confirmed')
    and a.starts_at > now();
  if v_active >= v_set.max_active_per_customer then
    raise exception using errcode = 'P0001', message = 'TOO_MANY_ACTIVE';
  end if;

  v_status := case when v_set.auto_confirm_online then 'confirmed' else 'pending' end;

  -- 4. Insertar. Si otro cliente ganó el mismo horario un instante antes,
  --    la restricción appointments_no_overlap lo rechaza aquí.
  begin
    insert into appointments (
      barber_id, service_id, customer_id, starts_at, ends_at, blocked_until,
      status, source, price_cents, duration_min, customer_note
    ) values (
      p_barber_id, p_service_id, v_customer, p_starts_at,
      p_starts_at + make_interval(mins => v_svc.duration_min),
      p_starts_at + make_interval(mins => v_svc.duration_min + v_set.buffer_min),
      v_status, 'online', v_svc.price_cents, v_svc.duration_min, v_note
    ) returning * into v_row;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_TAKEN';
  end;

  return query select v_row.id, v_row.public_code, v_row.status, v_row.starts_at, v_row.ends_at;
end $$;

-- ---------------------------------------------------------------------
-- CONSULTA Y CANCELACIÓN POR EL CLIENTE
-- Requiere el código de reserva + el celular: sin ambos no devuelve nada.
-- ---------------------------------------------------------------------
create or replace function public.get_my_appointment(p_code text, p_phone text)
returns table (
  public_code text,
  status public.appointment_status,
  starts_at timestamptz,
  ends_at timestamptz,
  service_name text,
  barber_name text,
  price_cents int,
  can_cancel boolean
)
language sql stable security definer set search_path = public, pg_temp as $$
  select a.public_code, a.status, a.starts_at, a.ends_at, s.name, b.display_name, a.price_cents,
         a.status in ('pending', 'confirmed')
           and a.starts_at > now() + make_interval(mins => bs.cancel_notice_min)
  from appointments a
  join customers c on c.id = a.customer_id
  join services s on s.id = a.service_id
  join barbers b on b.id = a.barber_id
  cross join business_settings bs
  where a.public_code = upper(btrim(p_code))
    and c.phone = public.normalize_pe_phone(p_phone)
$$;

create or replace function public.cancel_my_appointment(p_code text, p_phone text)
returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_id uuid;
begin
  select a.id into v_id
  from appointments a
  join customers c on c.id = a.customer_id
  cross join business_settings bs
  where a.public_code = upper(btrim(p_code))
    and c.phone = public.normalize_pe_phone(p_phone)
    and a.status in ('pending', 'confirmed')
    and a.starts_at > now() + make_interval(mins => bs.cancel_notice_min)
  for update of a;
  if v_id is null then
    raise exception using errcode = 'P0001', message = 'CANNOT_CANCEL';
  end if;
  update appointments
     set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Cancelada por el cliente'
   where id = v_id;
  return true;
end $$;

-- ---------------------------------------------------------------------
-- PANEL: citas presenciales, cambios de estado y reprogramación
-- ---------------------------------------------------------------------
-- Transiciones permitidas entre estados
create or replace function public.is_valid_transition(
  p_from public.appointment_status, p_to public.appointment_status
) returns boolean
language sql immutable as $$
  select (p_from, p_to) in (
    ('pending', 'confirmed'), ('pending', 'cancelled'),
    ('confirmed', 'in_progress'), ('confirmed', 'cancelled'), ('confirmed', 'no_show'),
    ('in_progress', 'completed')
  )
$$;

-- Registra una cita creada en el local (presencial, teléfono o WhatsApp).
-- Bloquea la disponibilidad igual que una reserva web.
create or replace function public.staff_create_appointment(
  p_barber_id uuid,
  p_service_id uuid,
  p_starts_at timestamptz,
  p_full_name text,
  p_phone text,
  p_source public.appointment_source default 'walk_in',
  p_internal_note text default null
) returns uuid
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_set business_settings;
  v_svc services;
  v_phone text := public.normalize_pe_phone(p_phone);
  v_customer uuid;
  v_id uuid;
begin
  if not public.can_manage_barber(p_barber_id) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;
  if p_source = 'online' then
    raise exception using errcode = 'P0001', message = 'INVALID_SOURCE';
  end if;
  if v_phone is null then
    raise exception using errcode = 'P0001', message = 'INVALID_PHONE';
  end if;
  select * into v_set from business_settings where id = 1;
  select * into v_svc from services where id = p_service_id and is_active;
  if not found then
    raise exception using errcode = 'P0001', message = 'SERVICE_UNAVAILABLE';
  end if;
  -- No se puede registrar encima de un bloqueo o vacaciones
  if exists (
    select 1 from time_off t
    where (t.barber_id = p_barber_id or t.barber_id is null)
      and tstzrange(t.starts_at, t.ends_at, '[)')
          && tstzrange(p_starts_at, p_starts_at + make_interval(mins => v_svc.duration_min), '[)')
  ) then
    raise exception using errcode = 'P0001', message = 'BLOCKED_TIME';
  end if;

  insert into customers (full_name, phone)
  values (btrim(p_full_name), v_phone)
  on conflict (phone) do update set full_name = excluded.full_name
  returning id into v_customer;

  begin
    insert into appointments (
      barber_id, service_id, customer_id, starts_at, ends_at, blocked_until,
      status, source, price_cents, duration_min, internal_note, created_by
    ) values (
      p_barber_id, p_service_id, v_customer, p_starts_at,
      p_starts_at + make_interval(mins => v_svc.duration_min),
      p_starts_at + make_interval(mins => v_svc.duration_min + v_set.buffer_min),
      'confirmed', p_source, v_svc.price_cents, v_svc.duration_min, p_internal_note, auth.uid()
    ) returning id into v_id;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_TAKEN';
  end;
  return v_id;
end $$;

create or replace function public.set_appointment_status(
  p_appointment_id uuid,
  p_status public.appointment_status,
  p_reason text default null
) returns public.appointment_status
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_appt appointments;
begin
  select * into v_appt from appointments where id = p_appointment_id for update;
  if not found or not public.can_manage_barber(v_appt.barber_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND';
  end if;
  if not public.is_valid_transition(v_appt.status, p_status) then
    raise exception using errcode = 'P0001', message = 'INVALID_TRANSITION';
  end if;
  update appointments
     set status = p_status,
         cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
         cancel_reason = case when p_status = 'cancelled' then left(p_reason, 200) else cancel_reason end
   where id = p_appointment_id;
  return p_status;
end $$;

create or replace function public.reschedule_appointment(
  p_appointment_id uuid,
  p_starts_at timestamptz,
  p_barber_id uuid default null
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_appt appointments;
  v_set business_settings;
  v_target uuid;
begin
  select * into v_appt from appointments where id = p_appointment_id for update;
  if not found or not public.can_manage_barber(v_appt.barber_id) then
    raise exception using errcode = 'P0001', message = 'NOT_FOUND';
  end if;
  v_target := coalesce(p_barber_id, v_appt.barber_id);
  -- Un barbero solo puede mover citas dentro de su propia agenda
  if not public.can_manage_barber(v_target) then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;
  if v_appt.status not in ('pending', 'confirmed') then
    raise exception using errcode = 'P0001', message = 'INVALID_TRANSITION';
  end if;
  select * into v_set from business_settings where id = 1;
  begin
    update appointments
       set barber_id = v_target,
           starts_at = p_starts_at,
           ends_at = p_starts_at + make_interval(mins => v_appt.duration_min),
           blocked_until = p_starts_at + make_interval(mins => v_appt.duration_min + v_set.buffer_min)
     where id = p_appointment_id;
  exception when exclusion_violation then
    raise exception using errcode = 'P0001', message = 'SLOT_TAKEN';
  end;
end $$;
