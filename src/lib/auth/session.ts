// Sesión del panel. En Supabase usa Supabase Auth (cookies httpOnly
// gestionadas por @supabase/ssr). En pruebas locales usa una cookie
// firmada con HMAC y una contraseña de demo definida en .env.
import type { AstroCookies } from 'astro';
import { LOCAL_DEMO_PASSWORD, LOCAL_SESSION_SECRET } from 'astro:env/server';
import { isLocalDriver, sessionDb } from '../db';
import { localFindUserByEmail } from '~db-local';
import { userClient } from '../db/supabase';

export interface SessionUser { id: string; email: string }
export interface StaffUser extends SessionUser {
  fullName: string;
  role: 'admin' | 'barber';
  barberId: string | null;
  canViewAll: boolean;
}

type Ctx = { request: Request; cookies: AstroCookies; url: URL };
const LOCAL_COOKIE = 'mb_local_session';

async function hmac(value: string): Promise<string> {
  if (!LOCAL_SESSION_SECRET || LOCAL_SESSION_SECRET.length < 16) throw new Error('LOCAL_SESSION_SECRET debe tener 16+ caracteres');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(LOCAL_SESSION_SECRET),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function getSessionUser(ctx: Ctx): Promise<SessionUser | null> {
  if (isLocalDriver) {
    const raw = ctx.cookies.get(LOCAL_COOKIE)?.value;
    if (!raw) return null;
    const [payload, sig] = raw.split('.');
    if (!payload || !sig || !safeEqual(sig, await hmac(payload))) return null;
    const [id, email, exp] = atob(payload).split('|');
    if (!id || !email || Number(exp) < Date.now()) return null;
    return { id, email };
  }
  const { data, error } = await userClient(ctx.request, ctx.cookies).auth.getUser();
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? '' };
}

/** Devuelve un código de error o null si entró bien */
export async function signIn(ctx: Ctx, email: string, password: string): Promise<string | null> {
  if (isLocalDriver) {
    if (!LOCAL_DEMO_PASSWORD || !safeEqual(password, LOCAL_DEMO_PASSWORD)) return 'BAD_CREDENTIALS';
    const user = await localFindUserByEmail(email);
    if (!user) return 'BAD_CREDENTIALS';
    const payload = btoa(`${user.id}|${user.email}|${Date.now() + 8 * 3600_000}`);
    ctx.cookies.set(LOCAL_COOKIE, `${payload}.${await hmac(payload)}`, {
      path: '/', httpOnly: true, sameSite: 'lax', secure: ctx.url.protocol === 'https:', maxAge: 8 * 3600,
    });
    return null;
  }
  const { error } = await userClient(ctx.request, ctx.cookies).auth.signInWithPassword({ email, password });
  return error ? 'BAD_CREDENTIALS' : null;
}

export async function signOut(ctx: Ctx): Promise<void> {
  if (isLocalDriver) {
    ctx.cookies.delete(LOCAL_COOKIE, { path: '/' });
    return;
  }
  await userClient(ctx.request, ctx.cookies).auth.signOut();
}

/** Perfil del panel: rol, barbero vinculado y permisos. null si no tiene acceso. */
export async function loadStaff(ctx: Ctx, user: SessionUser): Promise<StaffUser | null> {
  const db = sessionDb(ctx, user.id);
  const [profile] = await db.select<{ full_name: string; role: 'admin' | 'barber'; is_active: boolean }>('profiles', {
    columns: 'full_name,role,is_active', filters: [['id', 'eq', user.id]],
  });
  if (!profile?.is_active) return null;
  const barberId = await db.rpcScalar<string | null>('current_barber_id');
  let canViewAll = profile.role === 'admin';
  if (barberId && !canViewAll) {
    const [b] = await db.select<{ can_view_all_agendas: boolean }>('barbers', { columns: 'can_view_all_agendas', filters: [['id', 'eq', barberId]] });
    canViewAll = !!b?.can_view_all_agendas;
  }
  return { ...user, fullName: profile.full_name, role: profile.role, barberId: barberId ?? null, canViewAll };
}
