// POST /api/reservas → crea una reserva web (Turnstile + antispam + función de la base)
import type { APIRoute } from 'astro';
import { book, bookingInput } from '../../lib/repositories/booking';
import { getBarbers } from '../../lib/repositories/catalog';
import { codeOf, json, jsonError } from '../../lib/errors';
import { day, time } from '../../lib/format';

function ipOf(request: Request, clientAddress: () => string): string | null {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf;
  try { return clientAddress(); } catch { return null; }
}

export const POST: APIRoute = async (ctx) => {
  const body = await ctx.request.json().catch(() => null);
  const parsed = bookingInput.safeParse(body);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return jsonError(field === 'phone' ? 'INVALID_PHONE' : field === 'name' ? 'INVALID_NAME' : field === 'email' ? 'INVALID_EMAIL' : 'BAD_REQUEST');
  }
  try {
    const r = await book(parsed.data, ipOf(ctx.request, () => ctx.clientAddress));
    const barberName = (await getBarbers()).find((b) => b.id === r.barberId)?.display_name ?? '';
    return json({ ok: true, code: r.code, status: r.status, barberName, when: `${day(r.startsAt)}, ${time(r.startsAt)}` }, 201);
  } catch (e) {
    const code = codeOf(e);
    return jsonError(code, code === 'UNKNOWN' || code === 'CONFIG_MISSING' ? 500 : code === 'RATE_LIMITED' ? 429 : 409);
  }
};
