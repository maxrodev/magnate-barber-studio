// GET /api/panel/cambios?since=ISO → fecha del último evento visible (modo local, sin Realtime)
import type { APIRoute } from 'astro';
import { json } from '../../../lib/errors';

export const GET: APIRoute = async ({ locals, url }) => {
  const since = url.searchParams.get('since') ?? new Date(0).toISOString();
  const rows = await locals.db!.select<{ created_at: string }>('appointment_events', {
    columns: 'created_at', filters: [['created_at', 'gt', since]], order: [['created_at', 'desc']], limit: 1,
  }).catch(() => []);
  return json({ latest: rows[0]?.created_at ?? null });
};
