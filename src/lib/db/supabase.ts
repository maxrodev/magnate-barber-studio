// Conector de Supabase (demo y producción).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import type { AstroCookies } from 'astro';
import { PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY } from 'astro:env/client';
import { SUPABASE_SERVICE_ROLE_KEY } from 'astro:env/server';
import { DbError, toDbError, type Db, type Filter, type Query } from './types';

function requireEnv(value: string | undefined, name: string): string {
  if (!value) throw new DbError('CONFIG_MISSING', `Falta la variable ${name}`);
  return value;
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false } };

export function anonClient(): SupabaseClient {
  return createClient(requireEnv(PUBLIC_SUPABASE_URL, 'PUBLIC_SUPABASE_URL'),
    requireEnv(PUBLIC_SUPABASE_ANON_KEY, 'PUBLIC_SUPABASE_ANON_KEY'), noSession);
}

/** Solo en el servidor. La clave service_role nunca llega al navegador. */
export function serviceClient(): SupabaseClient {
  return createClient(requireEnv(PUBLIC_SUPABASE_URL, 'PUBLIC_SUPABASE_URL'),
    requireEnv(SUPABASE_SERVICE_ROLE_KEY, 'SUPABASE_SERVICE_ROLE_KEY'), noSession);
}

/** Cliente con la sesión del usuario (cookies). RLS decide qué puede ver. */
export function userClient(request: Request, cookies: AstroCookies): SupabaseClient {
  return createServerClient(requireEnv(PUBLIC_SUPABASE_URL, 'PUBLIC_SUPABASE_URL'),
    requireEnv(PUBLIC_SUPABASE_ANON_KEY, 'PUBLIC_SUPABASE_ANON_KEY'), {
      cookies: {
        getAll: () => parseCookieHeader(request.headers.get('cookie') ?? '').map((c) => ({ name: c.name, value: c.value ?? '' })),
        setAll: (list) => list.forEach(({ name, value, options }) => cookies.set(name, value, { ...options, path: '/' })),
      },
    });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyFilters(q: any, filters: Filter[] = []) {
  for (const [col, op, val] of filters) {
    q = op === 'in' ? q.in(col, val as unknown[]) : q[op](col, val);
  }
  return q;
}

export function wrap(client: SupabaseClient): Db {
  return {
    async rpc(fn, args = {}) {
      const { data, error } = await client.rpc(fn, args);
      if (error) throw toDbError(error);
      return (data ?? []) as never[];
    },
    async rpcScalar(fn, args = {}) {
      const { data, error } = await client.rpc(fn, args);
      if (error) throw toDbError(error);
      return data as never;
    },
    async select(table, q: Query = {}) {
      let b = client.from(table).select(q.columns ?? '*');
      b = applyFilters(b, q.filters);
      if (q.or?.length) {
        b = b.or(q.or.map(([c, op, v]) => `${c}.${op}.${String(v)}`).join(','));
      }
      for (const [col, dir] of q.order ?? []) b = b.order(col, { ascending: dir === 'asc' });
      if (q.limit) b = b.limit(q.limit);
      const { data, error } = await b;
      if (error) throw toDbError(error);
      return (data ?? []) as never[];
    },
    async insert(table, values) {
      const { error } = await client.from(table).insert(values);
      if (error) throw toDbError(error);
    },
    async update(table, values, filters) {
      const { error } = await applyFilters(client.from(table).update(values), filters);
      if (error) throw toDbError(error);
    },
    async remove(table, filters) {
      const { error } = await applyFilters(client.from(table).delete(), filters);
      if (error) throw toDbError(error);
    },
  };
}
