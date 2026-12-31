// POST /api/panel/promocion → guardar o eliminar (solo admin; RLS lo vuelve a exigir)
import type { APIRoute } from 'astro';
import { errRedirect, okRedirect, requireAdmin } from '../../../lib/panel-http';
import { limaToUtc } from '../../../lib/format';

const UUID = /^[0-9a-f-]{36}$/;
const BACK = '/panel/promociones';

export const POST: APIRoute = async (ctx) => {
  if (!requireAdmin(ctx)) return errRedirect(ctx, '/panel', 'FORBIDDEN');
  const fd = Object.fromEntries(await ctx.request.formData()) as Record<string, string>;
  const db = ctx.locals.db!;
  try {
    if (fd.action === 'delete') {
      if (!UUID.test(fd.id)) return errRedirect(ctx, BACK, 'BAD_REQUEST');
      await db.remove('promotions', [['id', 'eq', fd.id]]);
      return okRedirect(ctx, BACK, 'Promoción eliminada.');
    }
    const title = (fd.title ?? '').trim();
    if (title.length < 2 || title.length > 80) return errRedirect(ctx, BACK + '?editar=' + (fd.id || 'nueva'), 'BAD_REQUEST');
    const price = (fd.price ?? '').trim().replace(',', '.');
    if (price && !/^\d+(\.\d{1,2})?$/.test(price)) return errRedirect(ctx, BACK + '?editar=' + (fd.id || 'nueva'), 'BAD_REQUEST');
    const date = (v: string, hm: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? limaToUtc(v, /^\d{2}:\d{2}$/.test(hm) ? hm : '00:00') : null);
    const starts = date(fd.startDate, fd.startTime), ends = date(fd.endDate, fd.endTime);
    if (starts && ends && ends <= starts) return errRedirect(ctx, BACK + '?editar=' + (fd.id || 'nueva'), 'BAD_REQUEST');
    const values = {
      title, description: (fd.description ?? '').trim().slice(0, 600) || null,
      service_id: UUID.test(fd.service ?? '') ? fd.service : null,
      promo_price_cents: price ? Math.round(Number(price) * 100) : null,
      status: ['draft', 'published', 'hidden'].includes(fd.status) ? fd.status : 'draft',
      starts_at: starts, ends_at: ends,
    };
    if (fd.id && UUID.test(fd.id)) await db.update('promotions', values, [['id', 'eq', fd.id]]);
    else await db.insert('promotions', values);
    return okRedirect(ctx, BACK, values.status === 'published' ? 'Promoción guardada. Se mostrará en la web según sus fechas.' : 'Promoción guardada.');
  } catch (e) {
    return errRedirect(ctx, BACK, e);
  }
};
