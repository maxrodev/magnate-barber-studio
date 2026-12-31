// POST /api/panel/bloqueo → crear/quitar bloqueos y descansos. RLS decide si se permite.
import type { APIRoute } from 'astro';
import { errRedirect, okRedirect } from '../../../lib/panel-http';
import { limaToUtc } from '../../../lib/format';

const UUID = /^[0-9a-f-]{36}$/;
const HM = /^\d{2}:\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const BACK = '/panel/bloqueos';

export const POST: APIRoute = async (ctx) => {
  const fd = Object.fromEntries(await ctx.request.formData()) as Record<string, string>;
  const db = ctx.locals.db!;
  const staff = ctx.locals.staff!;
  try {
    switch (fd.action) {
      case 'create': {
        if (!DATE.test(fd.startDate) || !DATE.test(fd.endDate) || !HM.test(fd.startTime) || !HM.test(fd.endTime)) return errRedirect(ctx, BACK, 'BAD_REQUEST');
        const barber = fd.barber && UUID.test(fd.barber) ? fd.barber : null;
        const kind = ['block', 'vacation', 'holiday'].includes(fd.kind) ? fd.kind : 'block';
        const starts = limaToUtc(fd.startDate, fd.startTime), ends = limaToUtc(fd.endDate, fd.endTime);
        if (ends <= starts) return errRedirect(ctx, BACK, 'BAD_REQUEST');
        await db.insert('time_off', { barber_id: barber, kind, starts_at: starts, ends_at: ends, reason: (fd.reason ?? '').slice(0, 200) || null, created_by: staff.id });
        return okRedirect(ctx, BACK, 'Horario bloqueado. Ya no se ofrece en la web.');
      }
      case 'delete':
        if (!UUID.test(fd.id)) return errRedirect(ctx, BACK, 'BAD_REQUEST');
        await db.remove('time_off', [['id', 'eq', fd.id]]);
        return okRedirect(ctx, BACK, 'Bloqueo quitado.');
      case 'create-break': {
        const wd = Number(fd.weekday);
        if (!UUID.test(fd.barber) || !(wd >= 1 && wd <= 7) || !HM.test(fd.start) || !HM.test(fd.end) || fd.end <= fd.start) return errRedirect(ctx, BACK, 'BAD_REQUEST');
        await db.insert('barber_breaks', { barber_id: fd.barber, weekday: wd, start_time: fd.start, end_time: fd.end, label: (fd.label ?? '').slice(0, 40) || null });
        return okRedirect(ctx, BACK, 'Descanso agregado.');
      }
      case 'delete-break':
        if (!UUID.test(fd.id)) return errRedirect(ctx, BACK, 'BAD_REQUEST');
        await db.remove('barber_breaks', [['id', 'eq', fd.id]]);
        return okRedirect(ctx, BACK, 'Descanso quitado.');
      default:
        return errRedirect(ctx, BACK, 'BAD_REQUEST');
    }
  } catch (e) {
    return errRedirect(ctx, BACK, e);
  }
};
