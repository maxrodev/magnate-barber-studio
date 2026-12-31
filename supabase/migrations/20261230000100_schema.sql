-- =====================================================================
-- Magnate Barber Studio · Migración 1: esquema
-- Tablas, tipos, restricciones e índices.
-- Fechas y horas: se guardan como timestamptz (UTC) y se interpretan
-- en America/Lima. Los horarios semanales usan "time" local de Lima.
-- Dinero: en céntimos de sol (integer) para evitar errores de redondeo.
-- =====================================================================

create schema if not exists extensions;
-- btree_gist permite combinar "=" (mismo barbero) con "&&" (rangos que se
-- cruzan) en una restricción de exclusión: la base de la regla antiduplicados.
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- Tipos controlados (estados)
-- ---------------------------------------------------------------------
create type public.app_role as enum ('admin', 'barber');

create type public.appointment_status as enum (
  'pending',      -- Pendiente: solicitada, falta confirmar
  'confirmed',    -- Confirmada
  'in_progress',  -- En curso
  'completed',    -- Completada
  'cancelled',    -- Cancelada
  'no_show'       -- No asistió
);

create type public.appointment_source as enum ('online', 'walk_in', 'phone', 'whatsapp');

-- Estado que el admin elige. "Programada" y "Expirada" no se guardan:
-- se calculan con las fechas (ver vista promotions_admin).
create type public.promotion_status as enum ('draft', 'published', 'hidden');

create type public.time_off_kind as enum ('vacation', 'block', 'holiday');

create type public.media_kind as enum ('gallery', 'team', 'promotion', 'site');

-- ---------------------------------------------------------------------
-- Función genérica para mantener updated_at
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Configuración del negocio (una sola fila, id = 1)
-- ---------------------------------------------------------------------
create table public.business_settings (
  id smallint primary key default 1 check (id = 1),
  business_name text not null,
  address text not null,
  district text,
  city text not null,
  postal_code text,
  latitude numeric(9, 6),
  longitude numeric(9, 6),
  whatsapp_phone text,           -- formato +51XXXXXXXXX
  email text,
  instagram_url text,
  facebook_url text,
  tiktok_url text,
  timezone text not null default 'America/Lima',
  slot_interval_min int not null default 15 check (slot_interval_min between 5 and 120),
  buffer_min int not null default 0 check (buffer_min between 0 and 60),       -- separación entre citas
  min_notice_min int not null default 60 check (min_notice_min between 0 and 10080),
  max_advance_days int not null default 30 check (max_advance_days between 1 and 365),
  cancel_notice_min int not null default 120 check (cancel_notice_min between 0 and 10080),
  auto_confirm_online boolean not null default false,  -- false: las reservas web llegan como "pendiente"
  max_active_per_customer int not null default 2 check (max_active_per_customer between 1 and 10),
  max_attempts_per_15min int not null default 5 check (max_attempts_per_15min between 1 and 100),
  updated_at timestamptz not null default now()
);
create trigger business_settings_touch before update on public.business_settings
  for each row execute function public.touch_updated_at();

-- Horario de atención del local. weekday: 1 = lunes ... 7 = domingo (ISO).
-- Un día sin filas = cerrado. Se permiten varios tramos por día.
create table public.business_hours (
  id uuid primary key default gen_random_uuid(),
  weekday smallint not null check (weekday between 1 and 7),
  opens_at time not null,
  closes_at time not null,
  check (closes_at > opens_at)
);
create index business_hours_weekday_idx on public.business_hours (weekday);

-- ---------------------------------------------------------------------
-- Personas: perfiles de usuarios del panel y barberos
-- ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) between 2 and 80),
  role public.app_role not null default 'barber',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

create table public.barbers (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles (id) on delete set null,
  display_name text not null check (length(btrim(display_name)) between 2 and 40),
  bio text check (length(bio) <= 400),
  photo_path text,                         -- ruta en Supabase Storage
  is_active boolean not null default true,
  can_view_all_agendas boolean not null default false,  -- permiso que da el admin
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger barbers_touch before update on public.barbers
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Servicios
-- ---------------------------------------------------------------------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 80),
  description text check (length(description) <= 400),
  duration_min int not null check (duration_min between 5 and 480 and duration_min % 5 = 0),
  price_cents int not null check (price_cents >= 0),
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger services_touch before update on public.services
  for each row execute function public.touch_updated_at();

-- Qué barbero ofrece qué servicio
create table public.barber_services (
  barber_id uuid not null references public.barbers (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete cascade,
  primary key (barber_id, service_id)
);
create index barber_services_service_idx on public.barber_services (service_id);

-- ---------------------------------------------------------------------
-- Disponibilidad de cada barbero
-- ---------------------------------------------------------------------
-- Horario semanal (hora local de Lima)
create table public.barber_schedules (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time)
);
create index barber_schedules_lookup_idx on public.barber_schedules (barber_id, weekday);

-- Descansos que se repiten cada semana (ej. refrigerio)
create table public.barber_breaks (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  start_time time not null,
  end_time time not null,
  label text,
  check (end_time > start_time)
);
create index barber_breaks_lookup_idx on public.barber_breaks (barber_id, weekday);

-- Bloqueos puntuales: vacaciones, bloqueos manuales y feriados.
-- barber_id NULL = afecta a todo el local (ej. feriado).
create table public.time_off (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid references public.barbers (id) on delete cascade,
  kind public.time_off_kind not null default 'block',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text check (length(reason) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index time_off_range_idx on public.time_off using gist (barber_id, tstzrange(starts_at, ends_at, '[)'));

-- ---------------------------------------------------------------------
-- Clientes y citas
-- ---------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (length(btrim(full_name)) between 2 and 80),
  phone text not null unique check (phone ~ '^\+519[0-9]{8}$'),  -- celular peruano normalizado: +519XXXXXXXX
  email text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  notes text check (length(notes) <= 500),     -- notas internas del local
  is_demo boolean not null default false,       -- marca los datos ficticios
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger customers_touch before update on public.customers
  for each row execute function public.touch_updated_at();

-- Código corto para que el cliente consulte su reserva (8 caracteres,
-- sin letras confusas como O/0 o I/1). ~40 bits de azar.
create or replace function public.generate_public_code() returns text
language plpgsql volatile as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';  -- 32 símbolos
  raw bytea := uuid_send(gen_random_uuid());
  code text := '';
begin
  for i in 0..7 loop
    code := code || substr(alphabet, (get_byte(raw, i) % 32) + 1, 1);
  end loop;
  return code;
end $$;

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  public_code text not null unique default public.generate_public_code(),
  barber_id uuid not null references public.barbers (id) on delete restrict,
  service_id uuid not null references public.services (id) on delete restrict,
  customer_id uuid not null references public.customers (id) on delete restrict,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- Fin del bloqueo = fin del servicio + separación entre citas.
  blocked_until timestamptz not null,
  status public.appointment_status not null default 'pending',
  source public.appointment_source not null default 'online',
  -- Precio y duración "congelados" al reservar: si luego cambia el precio
  -- del servicio, la cita conserva lo que se ofreció.
  price_cents int not null check (price_cents >= 0),
  duration_min int not null check (duration_min > 0),
  customer_note text check (length(customer_note) <= 500),
  internal_note text check (length(internal_note) <= 500),
  cancel_reason text check (length(cancel_reason) <= 200),
  cancelled_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null,  -- null = reserva web
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at > starts_at),
  check (blocked_until >= ends_at),
  -- REGLA ANTIDUPLICADOS: un mismo barbero no puede tener dos citas activas
  -- cuyos rangos [inicio, fin del bloqueo) se crucen. La base de datos la
  -- hace cumplir incluso con solicitudes simultáneas.
  constraint appointments_no_overlap exclude using gist (
    barber_id with =,
    tstzrange(starts_at, blocked_until, '[)') with &&
  ) where (status in ('pending', 'confirmed', 'in_progress', 'completed'))
);
create trigger appointments_touch before update on public.appointments
  for each row execute function public.touch_updated_at();
create index appointments_barber_time_idx on public.appointments (barber_id, starts_at);
create index appointments_status_time_idx on public.appointments (status, starts_at);
create index appointments_customer_idx on public.appointments (customer_id);

-- Historial de cambios de cada cita (alimenta "actividad reciente")
create table public.appointment_events (
  id bigint generated always as identity primary key,
  appointment_id uuid not null references public.appointments (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,  -- null = cliente o sistema
  event text not null,                 -- created | status_changed | rescheduled
  from_status public.appointment_status,
  to_status public.appointment_status,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index appointment_events_recent_idx on public.appointment_events (created_at desc);
create index appointment_events_appt_idx on public.appointment_events (appointment_id);

create or replace function public.log_appointment_event() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    insert into appointment_events (appointment_id, actor_id, event, to_status, detail)
    values (new.id, auth.uid(), 'created', new.status, jsonb_build_object('source', new.source));
  elsif new.status is distinct from old.status then
    insert into appointment_events (appointment_id, actor_id, event, from_status, to_status)
    values (new.id, auth.uid(), 'status_changed', old.status, new.status);
  elsif new.starts_at is distinct from old.starts_at or new.barber_id is distinct from old.barber_id then
    insert into appointment_events (appointment_id, actor_id, event, detail)
    values (new.id, auth.uid(), 'rescheduled',
            jsonb_build_object('from', old.starts_at, 'to', new.starts_at,
                               'from_barber', old.barber_id, 'to_barber', new.barber_id));
  end if;
  return new;
end $$;
create trigger appointments_log after insert or update on public.appointments
  for each row execute function public.log_appointment_event();

-- Intentos de reserva desde la web (límite de frecuencia antispam).
-- client_key = hash de IP calculado en el servidor; nunca la IP en claro.
create table public.booking_attempts (
  id bigint generated always as identity primary key,
  client_key text not null check (length(client_key) between 16 and 128),
  created_at timestamptz not null default now()
);
create index booking_attempts_key_time_idx on public.booking_attempts (client_key, created_at desc);

-- ---------------------------------------------------------------------
-- Contenido gestionable: promociones e imágenes
-- ---------------------------------------------------------------------
create table public.promotions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 2 and 80),
  description text check (length(description) <= 600),
  image_path text,
  service_id uuid references public.services (id) on delete set null,
  promo_price_cents int check (promo_price_cents is null or promo_price_cents >= 0),
  status public.promotion_status not null default 'draft',
  starts_at timestamptz,          -- null = desde que se publica
  ends_at timestamptz,            -- null = sin fecha de fin
  sort_order int not null default 0,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create trigger promotions_touch before update on public.promotions
  for each row execute function public.touch_updated_at();
create index promotions_visible_idx on public.promotions (status, starts_at, ends_at);

-- Vista para el panel: calcula el estado efectivo de cada promoción.
create view public.promotions_admin with (security_invoker = true) as
select p.*,
  case
    when p.status = 'draft' then 'draft'
    when p.status = 'hidden' then 'hidden'
    when p.ends_at is not null and p.ends_at <= now() then 'expired'
    when p.starts_at is not null and p.starts_at > now() then 'scheduled'
    else 'published'
  end as effective_status
from public.promotions p;

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  kind public.media_kind not null,
  storage_path text not null,
  alt_text text not null check (length(btrim(alt_text)) between 3 and 200),
  is_published boolean not null default false,
  is_stock_reference boolean not null default false,  -- foto de stock: solo para la demo
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
