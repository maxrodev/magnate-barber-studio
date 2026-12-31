// POST /api/panel/cita → cita registrada por el personal (staff_create_appointment)
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { errRedirect, okRedirect } from '../../../lib/panel-http';
import { limaToUtc } from '../../../lib/format';

const input = z.object({
  barber: z.uuid(), service: z.uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), time: z.string().regex(/^\d{2}:\d{2}$/),
  name: z.string().trim().min(2).max(80), phone: z.string().trim().min(9).max(20),
  source: z.enum(['walk_in', 'phone', 'whatsapp']), note: z.string().max(500).optional(),
});

export const POST: APIRoute = async (ctx) => {
  const parsed = input.safeParse(Object.fromEntries(await ctx.request.formData()));
  if (!parsed.success) {
    const f = parsed.error.issues[0]?.path[0];
    return errRedirect(ctx, '/panel/nueva-cita', f === 'phone' ? 'INVALID_PHONE' : f === 'name' ? 'INVALID_NAME' : 'BAD_REQUEST');
  }
  const d = parsed.data;
  try {
    await ctx.locals.db!.rpcScalar('staff_create_appointment', {
      p_barber_id: d.barber, p_service_id: d.service, p_starts_at: limaToUtc(d.date, d.time),
      p_full_name: d.name, p_phone: d.phone, p_source: d.source, p_internal_note: d.note || null,
    });
    return okRedirect(ctx, `/panel?fecha=${d.date}`, `Cita de ${d.name} registrada a las ${d.time}.`);
  } catch (e) {
    return errRedirect(ctx, `/panel/nueva-cita?fecha=${d.date}`, e);
  }
};
