// Contrato de acceso a datos. Lo cumplen dos conectores:
//   - supabase.ts: la demo y producción (API de Supabase, RLS real)
//   - local-pg.ts: pruebas locales contra PostgreSQL (mismas funciones y RLS)
// Ninguna página habla con la base de datos sin pasar por aquí.

export type FilterOp = 'eq' | 'neq' | 'gt' | 'gte' | 'lt' | 'lte' | 'in' | 'ilike' | 'is';
export type Filter = [column: string, op: FilterOp, value: unknown];

export interface Query {
  columns?: string; // lista separada por comas; por defecto *
  filters?: Filter[];
  or?: Filter[]; // al menos una debe cumplirse (búsquedas)
  order?: [column: string, dir: 'asc' | 'desc'][];
  limit?: number;
}

export interface Db {
  /** Función que devuelve filas (returns table / setof) */
  rpc<T = Record<string, unknown>>(fn: string, args?: Record<string, unknown>): Promise<T[]>;
  /** Función que devuelve un solo valor (uuid, boolean, enum…) */
  rpcScalar<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T>;
  select<T = Record<string, unknown>>(table: string, q?: Query): Promise<T[]>;
  insert(table: string, values: Record<string, unknown>): Promise<void>;
  update(table: string, values: Record<string, unknown>, filters: Filter[]): Promise<void>;
  remove(table: string, filters: Filter[]): Promise<void>;
}

/** Error de negocio con un código corto (SLOT_TAKEN, FORBIDDEN…) */
export class DbError extends Error {
  constructor(public code: string, message?: string) {
    super(message ?? code);
    this.name = 'DbError';
  }
}

/** Convierte los errores del driver en DbError con el código que lanzó Postgres */
export function toDbError(err: unknown): DbError {
  const e = err as { message?: string; code?: string };
  const msg = e?.message ?? String(err);
  // Nuestros códigos son palabras en MAYÚSCULAS_CON_GUIONES lanzadas con raise exception
  if (/^[A-Z][A-Z_]+$/.test(msg)) return new DbError(msg);
  if (e?.code === '42501' || /permission denied/i.test(msg)) return new DbError('FORBIDDEN', msg);
  return new DbError('UNKNOWN', msg);
}
