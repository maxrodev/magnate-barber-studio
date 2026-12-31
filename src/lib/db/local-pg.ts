// Conector LOCAL, solo para pruebas (DATA_DRIVER=local). Nunca se usa en
// Cloudflare: astro.config lo reemplaza por local-stub.ts en ese build.
// Imita a Supabase: cada consulta corre en una transacción con el rol
// (anon, authenticated, service_role) y el usuario en request.jwt.claims,
// así RLS y las funciones se comportan igual que en producción.
import pg from 'pg';
import { LOCAL_DATABASE_URL } from 'astro:env/server';
import { DbError, toDbError, type Db, type Filter, type Query } from './types';

type Role = 'anon' | 'authenticated' | 'service_role';

// Fechas como texto ISO, igual que las devuelve Supabase
pg.types.setTypeParser(1184, (v) => new Date(v).toISOString()); // timestamptz
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(20, (v) => Number(v)); // bigint (ids de eventos)

let pool: pg.Pool | null = null;
function getPool() {
  if (!LOCAL_DATABASE_URL) throw new DbError('CONFIG_MISSING', 'Falta LOCAL_DATABASE_URL');
  pool ??= new pg.Pool({ connectionString: LOCAL_DATABASE_URL, max: 10 });
  return pool;
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
function ident(name: string): string {
  if (!IDENT.test(name)) throw new DbError('BAD_IDENTIFIER', name);
  return `"${name}"`;
}

const OPS: Record<string, string> = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=', ilike: 'ilike' };

function where(filters: Filter[] = [], params: unknown[], joiner = ' and '): string {
  return filters.map(([col, op, val]) => {
    if (op === 'is') return `${ident(col)} is ${val === null ? 'null' : val ? 'true' : 'false'}`;
    params.push(val);
    if (op === 'in') return `${ident(col)} = any($${params.length})`;
    return `${ident(col)} ${OPS[op]} $${params.length}`;
  }).join(joiner);
}

async function run<T>(role: Role, sub: string | null, sql: string, params: unknown[]): Promise<T[]> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    await client.query(
      `select set_config('request.jwt.claims', $1, true), set_config('role', $2, true)`,
      [JSON.stringify(sub ? { sub, role } : { role }), role],
    );
    const res = await client.query(sql, params);
    await client.query('commit');
    return res.rows as T[];
  } catch (err) {
    await client.query('rollback').catch(() => {});
    throw toDbError(err);
  } finally {
    client.release();
  }
}

export function localDb(role: Role, sub: string | null = null): Db {
  const args = (a: Record<string, unknown>, params: unknown[]) =>
    Object.entries(a).map(([k, v]) => { params.push(v); return `${ident(k)} => $${params.length}`; }).join(', ');
  return {
    async rpc(fn, a = {}) {
      const params: unknown[] = [];
      return run(role, sub, `select * from public.${ident(fn)}(${args(a, params)})`, params);
    },
    async rpcScalar(fn, a = {}) {
      const params: unknown[] = [];
      const rows = await run<{ v: unknown }>(role, sub, `select public.${ident(fn)}(${args(a, params)}) as v`, params);
      return rows[0]?.v as never;
    },
    async select(table, q: Query = {}) {
      const params: unknown[] = [];
      const cols = (q.columns ?? '*') === '*' ? '*' : q.columns!.split(',').map((c) => ident(c.trim())).join(', ');
      const conds: string[] = [];
      if (q.filters?.length) conds.push(where(q.filters, params));
      if (q.or?.length) conds.push(`(${where(q.or, params, ' or ')})`);
      let sql = `select ${cols} from public.${ident(table)}`;
      if (conds.length) sql += ` where ${conds.join(' and ')}`;
      if (q.order?.length) sql += ` order by ${q.order.map(([c, d]) => `${ident(c)} ${d === 'desc' ? 'desc' : 'asc'}`).join(', ')}`;
      if (q.limit) sql += ` limit ${Math.floor(q.limit)}`;
      return run(role, sub, sql, params);
    },
    async insert(table, values) {
      const params: unknown[] = [];
      const cols = Object.keys(values).map(ident).join(', ');
      const ph = Object.values(values).map((v) => { params.push(v); return `$${params.length}`; }).join(', ');
      await run(role, sub, `insert into public.${ident(table)} (${cols}) values (${ph})`, params);
    },
    async update(table, values, filters) {
      const params: unknown[] = [];
      const set = Object.entries(values).map(([k, v]) => { params.push(v); return `${ident(k)} = $${params.length}`; }).join(', ');
      await run(role, sub, `update public.${ident(table)} set ${set} where ${where(filters, params)}`, params);
    },
    async remove(table, filters) {
      const params: unknown[] = [];
      await run(role, sub, `delete from public.${ident(table)} where ${where(filters, params)}`, params);
    },
  };
}

/** Inicio de sesión local: valida el correo contra auth.users (tabla imitada). */
export async function localFindUserByEmail(email: string): Promise<{ id: string; email: string } | null> {
  const client = await getPool().connect();
  try {
    const r = await client.query('select id, email from auth.users where lower(email) = lower($1)', [email]);
    return r.rows[0] ?? null;
  } finally {
    client.release();
  }
}
