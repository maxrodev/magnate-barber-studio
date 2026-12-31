// POST /api/auth/login (formulario) → inicia sesión y redirige al panel
import type { APIRoute } from 'astro';
import { signIn } from '../../../lib/auth/session';

export const POST: APIRoute = async (ctx) => {
  const fd = await ctx.request.formData();
  const email = String(fd.get('email') ?? '').trim().slice(0, 200);
  const password = String(fd.get('password') ?? '').slice(0, 200);
  const next = String(fd.get('next') ?? '/panel');
  const safeNext = next.startsWith('/panel') && !next.startsWith('//') ? next : '/panel';
  const err = email && password ? await signIn(ctx, email, password).catch(() => 'UNKNOWN') : 'BAD_CREDENTIALS';
  if (err) return ctx.redirect(`/panel/login?error=${err}&next=${encodeURIComponent(safeNext)}`, 303);
  return ctx.redirect(safeNext, 303);
};
