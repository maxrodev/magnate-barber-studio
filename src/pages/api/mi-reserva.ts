// POST /api/mi-reserva { action: 'lookup' | 'cancel', code, phone }
import type { APIRoute } from 'astro';
import { cancel, clientKey, lookup, lookupInput } from '../../lib/repositories/booking';
import { serverDb } from '../../lib/db';
import { codeOf, json, jsonError } from '../../lib/errors';
import { day, soles, time, STATUS_LABEL } from '../../lib/format';

export const POST: APIRoute = async (ctx) => {
  const body = (await ctx.request.json().catch(() => null)) as { action?: string } | null;
  const parsed = lookupInput.safeParse(body);
  if (!parsed.success) return jsonError('BAD_REQUEST');
  try {
    // Frena a quien pruebe códigos al azar
    const ip = ctx.request.headers.get('cf-connecting-ip') ?? (() => { try { return ctx.clientAddress; } catch { return null; } })();
    const allowed = await serverDb().rpcScalar<boolean>('register_booking_attempt', { p_client_key: await clientKey(`lookup:${ip}`) });
    if (!allowed) return jsonError('RATE_LIMITED', 429);

    const { code, phone } = parsed.data;
    if (body?.action === 'cancel') await cancel(code, phone);
    const a = await lookup(code, phone);
    if (!a) return json({ ok: false, code: 'NOT_FOUND', message: 'No encontramos una reserva con ese código y ese celular. Revisa los dos datos.' }, 404);
    return json({
      ok: true, cancelled: body?.action === 'cancel',
      appointment: {
        code: a.public_code, status: STATUS_LABEL[a.status] ?? a.status, rawStatus: a.status, service: a.service_name,
        barber: a.barber_name, when: `${day(a.starts_at)}, ${time(a.starts_at)}`, price: soles(a.price_cents), canCancel: a.can_cancel,
      },
    });
  } catch (e) {
    const c = codeOf(e);
    return jsonError(c, c === 'UNKNOWN' ? 500 : 400);
  }
};
