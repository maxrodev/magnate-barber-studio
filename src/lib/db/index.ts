// Punto de entrada de la capa de datos: elige el conector según el build.
import type { AstroCookies } from 'astro';
import { localDb } from '~db-local';
import { anonClient, serviceClient, userClient, wrap } from './supabase';
import type { Db } from './types';

declare const __DATA_DRIVER__: 'local' | 'supabase';
export const isLocalDriver = __DATA_DRIVER__ === 'local';

/** Visitante anónimo: solo lo público (RLS) */
export function publicDb(): Db {
  return isLocalDriver ? localDb('anon') : wrap(anonClient());
}

/** Servidor con service_role: SOLO para reservar y antispam, tras Turnstile */
export function serverDb(): Db {
  return isLocalDriver ? localDb('service_role') : wrap(serviceClient());
}

/** Usuario del panel con su sesión. userId solo lo usa el conector local. */
export function sessionDb(ctx: { request: Request; cookies: AstroCookies }, userId: string): Db {
  return isLocalDriver ? localDb('authenticated', userId) : wrap(userClient(ctx.request, ctx.cookies));
}

export type { Db } from './types';
export { DbError } from './types';
