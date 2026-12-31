import type { APIRoute } from 'astro';
import { PUBLIC_APP_MODE } from 'astro:env/client';
// En demo no se indexa nada; en producción, todo menos el panel.
export const GET: APIRoute = ({ site }) => new Response(
  PUBLIC_APP_MODE === 'production'
    ? `User-agent: *\nDisallow: /panel\nDisallow: /api\nSitemap: ${new URL('/sitemap.xml', site)}\n`
    : 'User-agent: *\nDisallow: /\n',
  { headers: { 'content-type': 'text/plain; charset=utf-8' } });
