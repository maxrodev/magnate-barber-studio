// Formatos para Perú: hora de Lima y soles.
export const TZ = 'America/Lima';

const timeFmt = new Intl.DateTimeFormat('es-PE', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true });
const dayFmt = new Intl.DateTimeFormat('es-PE', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
const shortDayFmt = new Intl.DateTimeFormat('es-PE', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
const ymdFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hmFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });

/** "4:30 p. m." → normalizado a "4:30 pm" */
export function time(iso: string | Date): string {
  return timeFmt.format(new Date(iso)).replace(/\s?a\.\s?m\./i, ' am').replace(/\s?p\.\s?m\./i, ' pm').replace(/\u00a0/g, ' ');
}
export function day(iso: string | Date): string {
  return dayFmt.format(new Date(iso));
}
export function shortDay(iso: string | Date): string {
  return shortDayFmt.format(new Date(iso)).replace(/\./g, '');
}
/** Fecha de Lima como YYYY-MM-DD */
export function limaDate(d: Date = new Date()): string {
  return ymdFmt.format(d);
}
/** Hora de Lima como HH:MM (24 h) */
export function limaHM(iso: string | Date): string {
  return hmFmt.format(new Date(iso));
}
/** Minutos desde medianoche (hora de Lima) */
export function limaMinutes(iso: string | Date): number {
  const [h, m] = limaHM(iso).split(':').map(Number);
  return h * 60 + m;
}
/** Instante UTC de una fecha y hora locales de Lima (Lima no tiene horario de verano: UTC−5) */
export function limaToUtc(date: string, hm: string): string {
  return new Date(`${date}T${hm}:00-05:00`).toISOString();
}
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00-05:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return limaDate(d);
}
export function soles(cents: number): string {
  const v = cents / 100;
  return `S/ ${Number.isInteger(v) ? v.toLocaleString('es-PE') : v.toLocaleString('es-PE', { minimumFractionDigits: 2 })}`;
}
export function phoneDisplay(e164: string): string {
  const d = e164.replace(/^\+51/, '');
  return `+51 ${d.slice(0, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;
}
export function waLink(phoneE164: string, text: string): string {
  return `https://wa.me/${phoneE164.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
}

export const STATUS_LABEL: Record<string, string> = {
  pending: 'Pendiente', confirmed: 'Confirmada', in_progress: 'En curso',
  completed: 'Completada', cancelled: 'Cancelada', no_show: 'No asistió',
};
export const SOURCE_LABEL: Record<string, string> = {
  online: 'Reserva web', walk_in: 'En el local', phone: 'Por teléfono', whatsapp: 'Por WhatsApp',
};
export const WEEKDAYS = ['', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
