// Configuración de Cloudflare Workers (reemplaza a wrangler.jsonc desde @astrojs/cloudflare 15).
// Los secretos se declaran aquí, pero su VALOR se carga aparte:
//   npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
// Para desarrollo con este adaptador, los valores van en .dev.vars (no se sube a GitHub).
import { bindings, defineConfig } from '@cloudflare/config/public';

export default defineConfig(() => ({
  worker: {
    name: 'magnate-barber-studio',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['nodejs_compat'],
    observability: { enabled: true },
    env: {
      PUBLIC_APP_MODE: bindings.text('demo'),
      PUBLIC_SUPABASE_URL: bindings.secret(),
      PUBLIC_SUPABASE_ANON_KEY: bindings.secret(),
      PUBLIC_TURNSTILE_SITE_KEY: bindings.secret(),
      SUPABASE_SERVICE_ROLE_KEY: bindings.secret(),
      TURNSTILE_SECRET_KEY: bindings.secret(),
      IP_HASH_SALT: bindings.secret(),
    },
  },
}));
