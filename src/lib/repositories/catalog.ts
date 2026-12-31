// Datos públicos de la web: negocio, horario, servicios, barberos y promociones.
import { publicDb, type Db } from '../db';

export interface Settings {
  business_name: string; address: string; district: string | null; city: string; postal_code: string | null;
  latitude: number | null; longitude: number | null; whatsapp_phone: string | null; email: string | null;
  instagram_url: string | null; facebook_url: string | null; tiktok_url: string | null; timezone: string;
}
export interface Hours { weekday: number; opens_at: string; closes_at: string }
export interface Service { id: string; name: string; description: string | null; duration_min: number; price_cents: number; sort_order: number; is_active?: boolean }
export interface Barber { id: string; display_name: string; bio: string | null; photo_path: string | null; sort_order: number }
export interface Promotion { id: string; title: string; description: string | null; image_path: string | null; promo_price_cents: number | null; ends_at: string | null; service_id: string | null }

export async function getSettings(db: Db = publicDb()): Promise<Settings> {
  const [s] = await db.select<Settings>('business_settings', {
    columns: 'business_name,address,district,city,postal_code,latitude,longitude,whatsapp_phone,email,instagram_url,facebook_url,tiktok_url,timezone',
  });
  return s;
}

export async function getHours(db: Db = publicDb()): Promise<Hours[]> {
  return db.select<Hours>('business_hours', { columns: 'weekday,opens_at,closes_at', order: [['weekday', 'asc'], ['opens_at', 'asc']] });
}

export async function getServices(db: Db = publicDb()): Promise<Service[]> {
  return db.select<Service>('services', {
    columns: 'id,name,description,duration_min,price_cents,sort_order', filters: [['is_active', 'eq', true]], order: [['sort_order', 'asc']],
  });
}

export async function getBarbers(db: Db = publicDb()): Promise<Barber[]> {
  return db.select<Barber>('barbers', {
    columns: 'id,display_name,bio,photo_path,sort_order', filters: [['is_active', 'eq', true]], order: [['sort_order', 'asc']],
  });
}

/** Las RLS ya filtran a publicadas y vigentes para el visitante anónimo */
export async function getActivePromotions(db: Db = publicDb()): Promise<Promotion[]> {
  return db.select<Promotion>('promotions', {
    columns: 'id,title,description,image_path,promo_price_cents,ends_at,service_id', order: [['sort_order', 'asc'], ['created_at', 'desc']],
  });
}

/** "14:00:00" → "2:00 pm" */
export function hourLabel(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const suffix = h >= 12 ? 'pm' : 'am';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Agrupa días con el mismo horario: "Lunes a viernes", "Sábado"… */
export function groupHours(hours: Hours[]): { label: string; range: string | null }[] {
  const names = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
  const byDay = new Map<number, string>();
  for (const h of hours) {
    const r = `${hourLabel(h.opens_at)} – ${hourLabel(h.closes_at)}`;
    byDay.set(h.weekday, byDay.has(h.weekday) ? `${byDay.get(h.weekday)}, ${r}` : r);
  }
  const out: { label: string; range: string | null }[] = [];
  let start = 1;
  for (let d = 1; d <= 8; d++) {
    if (d === 8 || byDay.get(d) !== byDay.get(start)) {
      const end = d - 1;
      const label = start === end ? names[start] : `${names[start]} a ${names[end].toLowerCase()}`;
      out.push({ label, range: byDay.get(start) ?? null });
      start = d;
    }
  }
  return out;
}
