// Reserva web: disponibilidad, antispam, Turnstile y creación de la cita.
import { z } from 'astro/zod';
import { TURNSTILE_SECRET_KEY, IP_HASH_SALT } from 'astro:env/server';
import { PUBLIC_APP_MODE } from 'astro:env/client';
import { publicDb, serverDb, DbError, isLocalDriver } from '../db';
import { limaHM, time } from '../format';

export interface Slot { barber_id: string; starts_at: string; ends_at: string }

export const slotsQuery = z.object({
  service: z.uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  barber: z.union([z.uuid(), z.literal('any')]).default('any'),
});

/** Horarios libres; con "any" une los de todos los barberos sin repetir hora */
export async function availableSlots(service: string, date: string, barber: string) {
  const rows = await publicDb().rpc<Slot>('get_available_slots', {
    p_service_id: service, p_date: date, p_barber_id: barber === 'any' ? null : barber,
  });
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.starts_at) ? false : (seen.add(r.starts_at), true)))
    .map((r) => ({ startsAt: r.starts_at, label: time(r.starts_at), hm: limaHM(r.starts_at) }));
}

export const bookingInput = z.object({
  service: z.uuid(),
  barber: z.union([z.uuid(), z.literal('any')]),
  startsAt: z.iso.datetime({ offset: true }),
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(9).max(20),
  email: z.union([z.literal(''), z.email().max(120)]).optional(),
  note: z.string().max(500).optional(),
  turnstileToken: z.string().max(2048).optional(),
  website: z.string().max(0).optional(), // campo trampa: los bots lo llenan
});

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyTurnstile(token: string | undefined, ip: string | null): Promise<boolean> {
  // Pruebas locales sin claves: se omite y se dice en el README.
  if (isLocalDriver && !TURNSTILE_SECRET_KEY) return true;
  if (!TURNSTILE_SECRET_KEY || !token) return false;
  const body = new FormData();
  body.append('secret', TURNSTILE_SECRET_KEY);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

export async function clientKey(ip: string | null): Promise<string> {
  return sha256(`${IP_HASH_SALT ?? 'magnate-local'}|${ip ?? 'sin-ip'}`);
}

export async function book(input: z.infer<typeof bookingInput>, ip: string | null) {
  if (input.website) throw new DbError('CAPTCHA_FAILED');
  if (!(await verifyTurnstile(input.turnstileToken, ip))) throw new DbError('CAPTCHA_FAILED');

  const db = serverDb();
  // Antispam en su propia transacción: cuenta también los intentos fallidos
  const allowed = await db.rpcScalar<boolean>('register_booking_attempt', { p_client_key: await clientKey(ip) });
  if (!allowed) throw new DbError('RATE_LIMITED');

  let barber = input.barber;
  if (barber === 'any') {
    // El primer barbero libre a esa hora
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date(input.startsAt));
    const slots = await publicDb().rpc<Slot>('get_available_slots', { p_service_id: input.service, p_date: date, p_barber_id: null });
    const hit = slots.find((s) => Date.parse(s.starts_at) === Date.parse(input.startsAt));
    if (!hit) throw new DbError('SLOT_UNAVAILABLE');
    barber = hit.barber_id;
  }
  const [row] = await db.rpc<{ appointment_id: string; public_code: string; status: string; starts_at: string; ends_at: string }>(
    'book_appointment', {
      p_service_id: input.service, p_barber_id: barber, p_starts_at: input.startsAt,
      p_full_name: input.name, p_phone: input.phone, p_email: input.email || null, p_note: input.note || null,
    });
  return { code: row.public_code, status: row.status, startsAt: row.starts_at, barberId: barber, demo: PUBLIC_APP_MODE !== 'production' };
}

export const lookupInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z2-9 ]{8,9}$/),
  phone: z.string().trim().min(9).max(20),
});

export async function lookup(code: string, phone: string) {
  const [row] = await publicDb().rpc<{
    public_code: string; status: string; starts_at: string; ends_at: string;
    service_name: string; barber_name: string; price_cents: number; can_cancel: boolean;
  }>('get_my_appointment', { p_code: code.replace(/\s/g, ''), p_phone: phone });
  return row ?? null;
}

export async function cancel(code: string, phone: string) {
  await publicDb().rpcScalar('cancel_my_appointment', { p_code: code.replace(/\s/g, ''), p_phone: phone });
}
