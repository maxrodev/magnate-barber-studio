# Magnate Barber Studio

Web pública, reservas en línea y panel de administración para Magnate Barber Studio (Bocanegra, Callao).
Es una **demo comercial**: los clientes, las citas y las promociones son ficticios, y los precios están pendientes de confirmar con el dueño.

## Estado

| Fase | Estado |
| --- | --- |
| 1. Auditoría e investigación | Hecha |
| 2. Arquitectura y base de datos | Hecha |
| 3. Diseño UX/UI | Hecha (lienzo de diseño aprobado) |
| 4. Frontend (Astro) | Hecha: web, reserva, Mi reserva y panel completo |
| 5. Backend | Hecho en PostgreSQL: 5 migraciones, RLS, funciones y datos demo |
| 6. Integración con Supabase | **Pendiente**: necesita un proyecto de Supabase (ver abajo) |
| 7. Pruebas | En local: 17 pruebas de base de datos, 12 de navegador y Lighthouse |
| 8. Despliegue y entrega | Pendiente |

## Stack

Astro 7 + TypeScript + CSS propio · Supabase (Postgres, Auth, RLS, Realtime) · Cloudflare Workers · Cloudflare Turnstile.
Tipografía Archivo alojada en el propio sitio (sin Google Fonts).

## Estructura

```text
src/
  pages/            Rutas: / , /reservar, /mi-reserva, /panel/* y /api/*
  layouts/          Plantilla pública y plantilla del panel
  components/panel/ Botones de estado de las citas
  lib/db/           Capa de datos: supabase.ts (demo/producción) y local-pg.ts (pruebas)
  lib/repositories/ Consultas por tema: catálogo, reservas, panel
  lib/auth/         Sesión del panel
  scripts/          JavaScript del navegador: reserva y actualización en vivo
  styles/           global.css (tokens y componentes) y panel.css
supabase/
  migrations/       5 migraciones SQL, en orden
  seed.sql          Datos reales confirmados + valores [PENDIENTE]
  demo-data.sql     Clientes y citas ficticios alrededor de hoy
  tests/            Pruebas del esquema y capa local que imita Auth
scripts/            Pruebas, base local y creación de usuarios demo
```

**Regla de seguridad:** las páginas no deciden permisos. Lo que cada usuario puede ver o cambiar lo decide la base de datos (RLS y funciones). La clave `service_role` solo existe en el servidor y solo se usa para crear reservas web después de verificar Turnstile.

## Probar en tu computadora con VS Code (sin Supabase)

Funciona en Windows, Mac y Linux. Necesitas **Node.js 22 o superior** y **PostgreSQL 15 o superior** (el instalador oficial ya trae la extensión `btree_gist`). No hace falta Docker.

1. Abre la carpeta del proyecto en VS Code (Archivo → Abrir carpeta) y abre la terminal (Ver → Terminal).
2. Instala las dependencias: `npm install`
3. Copia `.env.example` como `.env` y completa:
   ```bash
   PUBLIC_APP_MODE=local
   DATA_DRIVER=local
   LOCAL_DATABASE_URL=postgres://postgres:TU_CONTRASEÑA@localhost:5432/magnate_test
   LOCAL_SESSION_SECRET=cualquier-texto-largo-de-16-o-mas-caracteres
   LOCAL_DEMO_PASSWORD=la-contraseña-que-quieras-para-el-panel
   ```
   `TU_CONTRASEÑA` es la del usuario `postgres` que pusiste al instalar PostgreSQL.
4. Crea la base con datos demo: `npm run db:setup` (borra y recrea `magnate_test` cada vez).
5. Arranca: `npm run dev` y abre http://localhost:4321
   - Web: `/`, `/reservar`, `/mi-reserva`
   - Panel: `/panel` con `admin.demo@example.test`, `diego.demo@example.test` o `gustavo.demo@example.test` y tu `LOCAL_DEMO_PASSWORD`.

Al guardar un archivo, la página se actualiza sola. En modo local no hay Turnstile ni Realtime: el panel revisa cambios cada 20 segundos.

**Antes de publicar en Cloudflare**, borra `DATA_DRIVER=local` del `.env`: con esa línea el proyecto se construye para tu computadora, no para Cloudflare.

## Pruebas

```bash
npm run test:e2e    # 12 pruebas en Chrome: reserva, Mi reserva, login y panel (con npm run dev corriendo)
npm run check       # revisa errores de TypeScript
npm run test:db     # 17 pruebas del esquema con reservas simultáneas reales (solo Linux: usa bash)
```

## Conectar Supabase (Fase 6)

1. Crea un proyecto gratuito en supabase.com (región São Paulo, la más cercana a Lima).
2. En **SQL Editor**, ejecuta en orden los 5 archivos de `supabase/migrations/`, luego `supabase/seed.sql` y, solo para la demo, `supabase/demo-data.sql`.
3. En **Authentication → Sign In / Providers**, desactiva **Allow new users to sign up**: el panel no tiene registro público.
4. Copia en `.env` la URL, la `anon key` y la `service_role key` (Project Settings → API).
5. Crea las cuentas demo: `npm run demo:users`. Las contraseñas quedan en `.demo-credentials.txt`, que Git ignora.
6. Crea un widget de Turnstile (Cloudflare → Turnstile) y copia sus dos claves en `.env`.

**Importante:** en el plan gratuito, Supabase pausa el proyecto tras 1 semana sin actividad. Entra al panel de Supabase la víspera de presentar la demo.

## Desplegar en Cloudflare Workers (Fase 8)

La configuración está en `cloudflare.config.ts` (desde `@astrojs/cloudflare` 15 ya no se usa `wrangler.jsonc`). Los secretos se cargan aparte, nunca en el código:

```bash
npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npx wrangler secret put IP_HASH_SALT
```

El comando exacto de despliegue con el adaptador 15 se verificará en la Fase 8; desde el entorno de desarrollo no hubo acceso a Cloudflare.

## Pendiente de confirmar con el dueño

Precios vigentes, lista completa de servicios, si el rojo es parte de la marca, fotos reales con permiso, Instagram y TikTok, detalles del curso, política de reservas (confirmación, anticipación y cancelación) y si se pueden mostrar sus opiniones de Facebook.

## Uso de IA

Este proyecto se desarrolló con asistencia de Claude (Anthropic) para la investigación, la arquitectura, el diseño, el código y las pruebas. Todo el código se revisó y se probó: 17 pruebas de base de datos, 12 de navegador y mediciones con Lighthouse.
