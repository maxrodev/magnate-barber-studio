// POST /api/panel/estado → cambia el estado de una cita (la base valida permiso y transición)
import type { APIRoute } from 'astro';
import { backTo, errRedirect, okRedirect } from '../../../lib/panel-http';
import { STATUS_LABEL } from '../../../lib/format';

const ALLOWED = ['confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'];

export const POST: APIRoute = async (ctx) => {
  const fd = await ctx.request.formData();
  const back = backTo(ctx, fd.get('back'));
  const id = String(fd.get('id') ?? '');
  const status = String(fd.get('status') ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id) || !ALLOWED.includes(status)) return errRedirect(ctx, back, 'BAD_REQUEST');
  try {
    await ctx.locals.db!.rpcScalar('set_appointment_status', { p_appointment_id: id, p_status: status, p_reason: status === 'cancelled' ? 'Cancelada desde el panel' : null });
    return okRedirect(ctx, back, `Cita marcada como ${STATUS_LABEL[status].toLowerCase()}.`);
  } catch (e) {
    return errRedirect(ctx, back, e);
  }
};
