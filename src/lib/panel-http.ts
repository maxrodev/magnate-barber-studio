// Ayudantes para los formularios del panel: volver a la página con un aviso.
import type { APIContext } from 'astro';
import { codeOf } from './errors';

export function backTo(ctx: APIContext, back: unknown, fallback = '/panel'): string {
  const b = typeof back === 'string' ? back : '';
  return b.startsWith('/panel') && !b.startsWith('//') ? b : fallback;
}

function withParam(url: string, key: string, value: string): string {
  const u = new URL(url, 'http://x');
  u.searchParams.delete('ok'); u.searchParams.delete('error');
  u.searchParams.set(key, value);
  return u.pathname + u.search;
}

export const okRedirect = (ctx: APIContext, back: string, msg: string) => ctx.redirect(withParam(back, 'ok', msg), 303);
export const errRedirect = (ctx: APIContext, back: string, err: unknown) =>
  ctx.redirect(withParam(back, 'error', typeof err === 'string' ? err : codeOf(err)), 303);

/** Solo admin. La base de datos lo vuelve a comprobar con RLS. */
export function requireAdmin(ctx: APIContext): boolean {
  return ctx.locals.staff?.role === 'admin';
}
