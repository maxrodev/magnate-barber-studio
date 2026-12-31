// POST /api/panel/admin → acciones del administrador (servicios, barberos,
// horarios, reglas y datos del negocio). La base de datos exige is_admin().
import type { APIRoute } from 'astro';
import { errRedirect, okRedirect, requireAdmin } from '../../../lib/panel-http';

const UUID = /^[0-9a-f-]{36}$/;
const HM = /^\d{2}:\d{2}$/;
const PRICE = /^\d+([.,]\d{1,2})?$/;
const cents = (v: string) => Math.round(Number(v.replace(',', '.')) * 100);
const int = (v: string, min: number, max: number) => { const n = Number(v); return Number.isInteger(n) && n >= min && n <= max ? n : null; };
const url = (v: string) => { const t = (v ?? '').trim(); return /^https:\/\/[^\s]+$/.test(t) ? t.slice(0, 200) : null; };

function days(fd: Record<string, string>) {
  const out: { weekday: number; from: string; to: string }[] = [];
  for (let d = 1; d <= 7; d++) {
    if (fd[`on${d}`] && HM.test(fd[`from${d}`]) && HM.test(fd[`to${d}`])) {
      if (fd[`to${d}`] <= fd[`from${d}`]) return null;
      out.push({ weekday: d, from: fd[`from${d}`], to: fd[`to${d}`] });
    }
  }
  return out;
}

export const POST: APIRoute = async (ctx) => {
  if (!requireAdmin(ctx)) return errRedirect(ctx, '/panel', 'FORBIDDEN');
  const fd = Object.fromEntries(await ctx.request.formData()) as Record<string, string>;
  const db = ctx.locals.db!;
  const fail = (back: string, code = 'BAD_REQUEST') => errRedirect(ctx, back, code);
  try {
    switch (fd.action) {
      case 'save-service': {
        const back = '/panel/servicios';
        const dur = int(fd.duration, 5, 480);
        if (!UUID.test(fd.id) || !dur || dur % 5 || !PRICE.test(fd.price ?? '') || (fd.name ?? '').trim().length < 2) return fail(back);
        await db.update('services', {
          name: fd.name.trim().slice(0, 80), duration_min: dur, price_cents: cents(fd.price),
          sort_order: int(fd.order, 0, 99) ?? 0, is_active: fd.active === 'on', description: (fd.description ?? '').trim().slice(0, 400) || null,
        }, [['id', 'eq', fd.id]]);
        return okRedirect(ctx, back, `“${fd.name.trim()}” guardado.`);
      }
      case 'create-service': {
        const back = '/panel/servicios';
        const dur = int(fd.duration, 5, 480);
        if (!dur || dur % 5 || !PRICE.test(fd.price ?? '') || (fd.name ?? '').trim().length < 2) return fail(back);
        await db.rpcScalar('admin_create_service', { p_name: fd.name.trim().slice(0, 80), p_duration_min: dur, p_price_cents: cents(fd.price) });
        return okRedirect(ctx, back, 'Servicio agregado.');
      }
      case 'save-barber': {
        const back = '/panel/barberos';
        if (!UUID.test(fd.id) || (fd.name ?? '').trim().length < 2) return fail(back);
        await db.update('barbers', {
          display_name: fd.name.trim().slice(0, 40), is_active: fd.active === 'on', can_view_all_agendas: fd.viewAll === 'on',
          profile_id: UUID.test(fd.profile ?? '') ? fd.profile : null,
        }, [['id', 'eq', fd.id]]);
        return okRedirect(ctx, back, 'Datos del barbero guardados.');
      }
      case 'save-schedule': {
        const back = '/panel/barberos';
        const list = days(fd);
        if (!UUID.test(fd.id) || !list) return fail(back);
        await db.rpcScalar('admin_set_barber_schedule', { p_barber_id: fd.id, p_days: JSON.stringify(list) });
        return okRedirect(ctx, back, 'Horario guardado.');
      }
      case 'save-hours': {
        const back = '/panel/configuracion';
        const list = days(fd);
        if (!list) return fail(back);
        await db.rpcScalar('admin_set_business_hours', { p_days: JSON.stringify(list) });
        return okRedirect(ctx, back, 'Horario del local guardado.');
      }
      case 'save-rules': {
        const back = '/panel/configuracion';
        const vals = {
          slot_interval_min: int(fd.slot_interval_min, 5, 120), buffer_min: int(fd.buffer_min, 0, 60),
          min_notice_min: int(fd.min_notice_min, 0, 10080), max_advance_days: int(fd.max_advance_days, 1, 365),
          cancel_notice_min: int(fd.cancel_notice_min, 0, 10080), max_active_per_customer: int(fd.max_active_per_customer, 1, 10),
        };
        if (Object.values(vals).some((x) => x === null)) return fail(back);
        await db.update('business_settings', { ...vals, auto_confirm_online: fd.auto_confirm_online === 'on' }, [['id', 'eq', 1]]);
        return okRedirect(ctx, back, 'Reglas guardadas.');
      }
      case 'save-contact': {
        const back = '/panel/configuracion';
        const wa = (fd.whatsapp ?? '').replace(/[^\d+]/g, '');
        if ((fd.address ?? '').trim().length < 5 || (wa && !/^\+519\d{8}$/.test(wa))) return fail(back);
        await db.update('business_settings', {
          address: fd.address.trim().slice(0, 160), district: (fd.district ?? '').trim().slice(0, 60) || null,
          whatsapp_phone: wa || null, email: (fd.email ?? '').trim().slice(0, 120) || null,
          facebook_url: url(fd.facebook), instagram_url: url(fd.instagram), tiktok_url: url(fd.tiktok),
        }, [['id', 'eq', 1]]);
        return okRedirect(ctx, back, 'Datos del negocio guardados.');
      }
      default:
        return fail('/panel');
    }
  } catch (e) {
    return errRedirect(ctx, '/panel/configuracion', e);
  }
};
