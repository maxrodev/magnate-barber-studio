// Prepara la base de datos local para probar sin Supabase.
// Funciona en Windows, Mac y Linux con PostgreSQL 15+ instalado.
//   npm run db:setup
// Usa LOCAL_DATABASE_URL de tu archivo .env. ATENCIÓN: borra y vuelve a crear
// esa base de datos (por defecto "magnate_test"), así que no apuntes a una base con datos que te importen.
import pg from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const url = process.env.LOCAL_DATABASE_URL;
if (!url) {
  console.error('✗ Falta LOCAL_DATABASE_URL en el archivo .env');
  process.exit(1);
}
const target = new URL(url);
const dbName = decodeURIComponent(target.pathname.slice(1));
if (!/^[a-z0-9_]+$/.test(dbName)) {
  console.error(`✗ El nombre de la base "${dbName}" solo puede tener minúsculas, números y _`);
  process.exit(1);
}

// 1. Conectarse a la base "postgres" del servidor para borrar y crear la de pruebas
const admin = new URL(url);
admin.pathname = '/postgres';
const server = new pg.Client({ connectionString: admin.toString() });
try {
  await server.connect();
} catch (e) {
  console.error(`✗ No pude conectarme a PostgreSQL (${e.message}).`);
  console.error('  Revisa que PostgreSQL esté encendido y que usuario, contraseña y puerto de LOCAL_DATABASE_URL sean correctos.');
  process.exit(1);
}
await server.query(`drop database if exists ${dbName} with (force)`);
await server.query(`create database ${dbName}`);
await server.end();
console.log(`✓ Base "${dbName}" creada`);

// 2. Ejecutar los archivos SQL en orden
const root = fileURLToPath(new URL('..', import.meta.url));
const files = [
  'supabase/tests/00_local_supabase_shim.sql',
  ...readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort().map((f) => `supabase/migrations/${f}`),
  'supabase/seed.sql',
  'supabase/tests/20_local_demo_users.sql',
  'supabase/demo-data.sql',
];
const db = new pg.Client({ connectionString: url });
await db.connect();
for (const f of files) {
  try {
    await db.query(readFileSync(join(root, f), 'utf8'));
    console.log(`✓ ${f}`);
  } catch (e) {
    console.error(`✗ Falló ${f}: ${e.message}`);
    if (/btree_gist/.test(e.message)) console.error('  Tu PostgreSQL no trae la extensión btree_gist. Instálalo con el instalador oficial (incluye las extensiones).');
    await db.end();
    process.exit(1);
  }
}
await db.end();
console.log('\n✓ Lista. Cuentas del panel: admin.demo@example.test, diego.demo@example.test y gustavo.demo@example.test');
console.log('  Todas usan la contraseña que pusiste en LOCAL_DEMO_PASSWORD.');
