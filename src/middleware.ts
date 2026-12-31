// Protege el panel y añade cabeceras de seguridad a todas las respuestas.
// Ojo: esto solo decide qué PÁGINAS se muestran. Lo que cada usuario puede
// leer o cambiar lo decide la base de datos (RLS y funciones).
import { defineMiddleware } from 'astro:middleware';
import { getSessionUser, loadStaff } from './lib/auth/session';
import { sessionDb } from './lib/db';
import { jsonError } from './lib/errors';

const PUBLIC_PANEL = ['/panel/login', '/api/auth/login'];

export const onRequest = defineMiddleware(async (ctx, next) => {
  const path = ctx.url.pathname;
  const isPanel = path.startsWith('/panel') || path.startsWith('/api/panel');

  if (isPanel && !PUBLIC_PANEL.includes(path)) {
    const user = await getSessionUser(ctx).catch(() => null);
    const staff = user ? await loadStaff(ctx, user).catch(() => null) : null;
    if (!staff) {
      if (path.startsWith('/api/')) return jsonError('FORBIDDEN', 401);
      return ctx.redirect(`/panel/login?next=${encodeURIComponent(path + ctx.url.search)}`);
    }
    ctx.locals.staff = staff;
    ctx.locals.db = sessionDb(ctx, staff.id);
  }

  const res = await next();
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (isPanel) {
    res.headers.set('Cache-Control', 'no-store');
    res.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return res;
});
