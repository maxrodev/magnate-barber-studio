// Crea las cuentas de DEMO en Supabase Auth (admin + Diego + Gustavo),
// sus perfiles y el vínculo con cada barbero. Ejecutar UNA vez por proyecto:
//   node --env-file=.env scripts/create-demo-users.mjs
// Genera contraseñas al azar y las guarda en .demo-credentials.txt (ignorado por Git).
// Nunca uses estas cuentas en producción.
import { createClient } from '@supabase/supabase-js';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const url = process.env.PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Faltan PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en .env');
  process.exit(1);
}
const sb = createClient(url, key, { auth: { persistSession: false } });

const users = [
  { email: 'admin.demo@example.test', name: 'Admin Demo', role: 'admin', barber: null },
  { email: 'diego.demo@example.test', name: 'Diego (demo)', role: 'barber', barber: 'Diego' },
  { email: 'gustavo.demo@example.test', name: 'Gustavo (demo)', role: 'barber', barber: 'Gustavo' },
];

const lines = ['Credenciales de DEMO de Magnate Barber Studio (no son cuentas reales):', ''];
for (const u of users) {
  const password = `Mg-${randomBytes(9).toString('base64url')}`;
  const { data, error } = await sb.auth.admin.createUser({ email: u.email, password, email_confirm: true });
  if (error) { console.error(`${u.email}: ${error.message}`); continue; }
  const id = data.user.id;
  const p = await sb.from('profiles').upsert({ id, full_name: u.name, role: u.role });
  if (p.error) { console.error(`perfil ${u.email}: ${p.error.message}`); continue; }
  if (u.barber) {
    const b = await sb.from('barbers').update({ profile_id: id }).eq('display_name', u.barber);
    if (b.error) console.error(`barbero ${u.barber}: ${b.error.message}`);
  }
  lines.push(`${u.role.padEnd(7)} ${u.email}  ${password}`);
}
writeFileSync('.demo-credentials.txt', lines.join('\n') + '\n', { mode: 0o600 });
console.log(lines.join('\n'));
console.log('\nGuardadas en .demo-credentials.txt (no lo subas a GitHub).');
