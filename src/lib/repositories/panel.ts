// Datos del panel. Siempre con la sesión del usuario: RLS decide qué ve
// cada barbero, y las funciones de la base validan permisos y estados.
import type { Db } from '../db';
import { addDays, limaToUtc } from '../format';

export interface Appt {
  id: string; public_code: string; barber_id: string; barber_name: string; service_id: string; service_name: string;
  customer_id: string; customer_name: string; customer_phone: string; starts_at: string; ends_at: string;
  status: string; source: string; price_cents: number; duration_min: number; customer_note: string | null;
  internal_note: string | null; is_demo: boolean; created_at: string;
}
export interface ActivityRow {
  id: number; created_at: string; event: string; from_status: string | null; to_status: string | null;
  customer_name: string; barber_name: string; service_name: string; starts_at: string; source: string; actor_name: string | null;
}

/** Citas de un día de Lima (de 00:00 a 24:00) */
export async function appointmentsOn(db: Db, date: string, barberId?: string): Promise<Appt[]> {
  const filters: [string, 'gte' | 'lt' | 'eq', unknown][] = [
    ['starts_at', 'gte', limaToUtc(date, '00:00')],
    ['starts_at', 'lt', limaToUtc(addDays(date, 1), '00:00')],
  ];
  if (barberId) filters.push(['barber_id', 'eq', barberId]);
  return db.select<Appt>('appointment_details', { filters, order: [['starts_at', 'asc']] });
}

export interface ApptFilters { from: string; to: string; barber?: string; status?: string; q?: string }

export async function searchAppointments(db: Db, f: ApptFilters): Promise<Appt[]> {
  const filters: [string, 'gte' | 'lt' | 'eq', unknown][] = [
    ['starts_at', 'gte', limaToUtc(f.from, '00:00')],
    ['starts_at', 'lt', limaToUtc(addDays(f.to, 1), '00:00')],
  ];
  if (f.barber) filters.push(['barber_id', 'eq', f.barber]);
  if (f.status) filters.push(['status', 'eq', f.status]);
  // Búsqueda: se limpian comas y paréntesis, que romperían el filtro "or"
  const q = (f.q ?? '').replace(/[,()*%\\]/g, ' ').trim().slice(0, 40);
  const digits = q.replace(/\D/g, '');
  // El celular solo se busca si lo escrito parece un número (evita que "VYUF7" encuentre todo lo que tenga un 7)
  const or = q ? ([
    ['customer_name', 'ilike', `%${q}%`],
    ['public_code', 'ilike', `%${q.toUpperCase().replace(/\s/g, '')}%`],
    ...(digits.length >= 3 && digits.length === q.replace(/[\s+-]/g, '').length ? [['customer_phone', 'ilike', `%${digits}%`]] : []),
  ] as [string, 'ilike', string][]) : undefined;
  return db.select<Appt>('appointment_details', { filters, or, order: [['starts_at', 'asc']], limit: 300 });
}

export async function recentActivity(db: Db, limit = 8): Promise<ActivityRow[]> {
  return db.select<ActivityRow>('activity_feed', { order: [['created_at', 'desc']], limit });
}

export async function barbersForStaff(db: Db) {
  return db.select<{ id: string; display_name: string; is_active: boolean; can_view_all_agendas: boolean; profile_id: string | null; sort_order: number }>(
    'barbers', { order: [['sort_order', 'asc']] });
}

export async function servicesForStaff(db: Db) {
  return db.select<{ id: string; name: string; description: string | null; duration_min: number; price_cents: number; is_active: boolean; sort_order: number }>(
    'services', { order: [['sort_order', 'asc']] });
}

export function kpis(list: Appt[]) {
  const active = list.filter((a) => !['cancelled', 'no_show'].includes(a.status));
  return {
    total: active.length,
    pending: list.filter((a) => a.status === 'pending').length,
    completed: list.filter((a) => a.status === 'completed').length,
    // Estimado: suma de citas no canceladas (precio congelado al reservar)
    revenueCents: active.reduce((s, a) => s + a.price_cents, 0),
  };
}

/** Resumen por servicio y por barbero en un rango (solo lo que el usuario puede ver) */
export function summarize(list: Appt[]) {
  const byService = new Map<string, { name: string; count: number; cents: number }>();
  const byBarber = new Map<string, { name: string; completed: number; noShow: number; cents: number }>();
  for (const a of list) {
    if (a.status !== 'cancelled' && a.status !== 'no_show') {
      const s = byService.get(a.service_id) ?? { name: a.service_name, count: 0, cents: 0 };
      s.count++; s.cents += a.price_cents; byService.set(a.service_id, s);
    }
    const b = byBarber.get(a.barber_id) ?? { name: a.barber_name, completed: 0, noShow: 0, cents: 0 };
    if (a.status === 'completed') { b.completed++; b.cents += a.price_cents; }
    if (a.status === 'no_show') b.noShow++;
    byBarber.set(a.barber_id, b);
  }
  return {
    services: [...byService.values()].sort((x, y) => y.count - x.count),
    barbers: [...byBarber.values()].sort((x, y) => x.name.localeCompare(y.name)),
  };
}

export const NEXT_ACTIONS: Record<string, { to: string; label: string; primary?: boolean }[]> = {
  pending: [{ to: 'confirmed', label: 'Confirmar', primary: true }, { to: 'cancelled', label: 'Cancelar' }],
  confirmed: [{ to: 'in_progress', label: 'Empezar', primary: true }, { to: 'no_show', label: 'No asistió' }, { to: 'cancelled', label: 'Cancelar' }],
  in_progress: [{ to: 'completed', label: 'Terminar', primary: true }],
};
