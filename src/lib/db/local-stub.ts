// Reemplazo vacío del conector local en el build de Cloudflare.
// Si algo lo llama, es un error de configuración.
import { DbError, type Db } from './types';

export function localDb(..._args: unknown[]): Db {
  throw new DbError('CONFIG_MISSING', 'El conector local no existe en este build');
}
export async function localFindUserByEmail(..._args: unknown[]): Promise<null> {
  throw new DbError('CONFIG_MISSING', 'El conector local no existe en este build');
}
