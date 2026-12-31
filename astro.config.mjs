// @ts-check
import { defineConfig, envField } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import node from '@astrojs/node';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

// DATA_DRIVER=local → servidor Node + PostgreSQL local (solo pruebas).
// Por defecto → Cloudflare Workers + Supabase (demo y producción).
// Se lee de la variable de entorno o del archivo .env (así funciona igual en Windows).
const fileEnv = loadEnv(process.env.NODE_ENV ?? 'development', process.cwd(), '');
const isLocal = (process.env.DATA_DRIVER ?? fileEnv.DATA_DRIVER) === 'local';

export default defineConfig({
  // CAMBIAR al dominio real en producción (lo usan el sitemap y las URL canónicas)
  site: process.env.SITE_URL ?? 'https://magnate-barber-studio.workers.dev',
  output: 'server',
  adapter: isLocal ? node({ mode: 'standalone' }) : cloudflare(),
  security: { checkOrigin: true },
  // La barra de desarrollo de Astro tapa los botones fijos de la reserva en celular
  devToolbar: { enabled: false },
  env: {
    schema: {
      PUBLIC_APP_MODE: envField.enum({ context: 'client', access: 'public', values: ['demo', 'production', 'local'], default: 'demo' }),
      PUBLIC_SUPABASE_URL: envField.string({ context: 'client', access: 'public', optional: true }),
      PUBLIC_SUPABASE_ANON_KEY: envField.string({ context: 'client', access: 'public', optional: true }),
      PUBLIC_TURNSTILE_SITE_KEY: envField.string({ context: 'client', access: 'public', optional: true }),
      SUPABASE_SERVICE_ROLE_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      TURNSTILE_SECRET_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      IP_HASH_SALT: envField.string({ context: 'server', access: 'secret', optional: true }),
      LOCAL_DATABASE_URL: envField.string({ context: 'server', access: 'secret', optional: true }),
      LOCAL_SESSION_SECRET: envField.string({ context: 'server', access: 'secret', optional: true }),
      LOCAL_DEMO_PASSWORD: envField.string({ context: 'server', access: 'secret', optional: true }),
    },
  },
  vite: {
    define: { __DATA_DRIVER__: JSON.stringify(isLocal ? 'local' : 'supabase') },
    resolve: {
      alias: {
        // El conector local (pg) nunca entra en el paquete de Cloudflare
        '~db-local': fileURLToPath(new URL(isLocal ? './src/lib/db/local-pg.ts' : './src/lib/db/local-stub.ts', import.meta.url)),
      },
    },
    ssr: isLocal ? { external: ['pg'] } : {},
  },
});
