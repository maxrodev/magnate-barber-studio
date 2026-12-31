import type { APIRoute } from 'astro';
import { signOut } from '../../../lib/auth/session';
export const POST: APIRoute = async (ctx) => {
  await signOut(ctx).catch(() => {});
  return ctx.redirect('/panel/login', 303);
};
