// GET /api/slots?service=&date=&barber= → horarios libres (público)
import type { APIRoute } from 'astro';
import { availableSlots, slotsQuery } from '../../lib/repositories/booking';
import { codeOf, json, jsonError } from '../../lib/errors';

export const GET: APIRoute = async ({ url }) => {
  const parsed = slotsQuery.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return jsonError('BAD_REQUEST');
  try {
    const { service, date, barber } = parsed.data;
    return json({ ok: true, slots: await availableSlots(service, date, barber) });
  } catch (e) {
    return jsonError(codeOf(e), 500);
  }
};
