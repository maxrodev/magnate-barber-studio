// Prueba de punta a punta en un navegador real (Chrome sin ventana).
// Requiere el servidor corriendo: BASE=http://localhost:4321 node scripts/e2e.mjs
import puppeteer from 'puppeteer-core';

const BASE = process.env.BASE ?? 'http://localhost:4321';
const PASS = process.env.LOCAL_DEMO_PASSWORD;
// Ruta de Chrome: se puede cambiar con la variable CHROME en .env
const CHROME = process.env.CHROME ?? ({
  win32: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
}[process.platform] ?? '/usr/bin/google-chrome');
const results = [];
// Celular distinto en cada ejecución (la base limita a 2 reservas activas por celular)
const PHONE = '95' + String(Math.floor(Math.random() * 1e7)).padStart(7, '0');
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond }); console.log(`${cond ? 'OK ' : 'FALLÓ'} ${name}${extra ? ' · ' + extra : ''}`); };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('net::ERR')) errors.push(m.text()); });
await page.setViewport({ width: 390, height: 844, isMobile: true });

// 1. Reserva web en 5 pasos
await page.goto(`${BASE}/reservar`, { waitUntil: 'networkidle0' });
ok('Paso 1 sin botón Atrás', await page.$eval('[data-back]', (b) => b.hidden));
await page.click('[data-step="1"] .opcion');
await page.click('[data-next]');
await page.click('[data-step="2"] .opcion'); // el primero libre
await page.click('[data-next]');
let found = false;
const dates = await page.$$eval('input[name=date]:not([disabled])', (els) => els.map((e) => e.value));
for (const d of dates.slice(1)) { // desde mañana, para no chocar con la anticipación mínima
  await page.click(`input[name=date][value="${d}"] + span`);
  await page.waitForFunction(() => !document.querySelector('[data-slots] .esqueleto'), { timeout: 10000 });
  if (await page.$('input[name=slot]')) { found = true; break; }
}
ok('Se cargan horarios libres', found);
await page.click('label.hora');
await page.click('[data-next]');
await page.type('#f-nombre', 'Cliente E2E');
await page.type('#f-cel', '12345');
await page.click('[data-next]');
ok('Paso 4 no avanza con celular inválido', await page.$eval('[data-error]', (e) => !e.hidden && e.textContent.includes('9 dígitos')));
await page.$eval('#f-cel', (e) => (e.value = ''));
await page.type('#f-cel', PHONE.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3'));
await page.click('[data-next]');
ok('Resumen muestra el nombre', await page.waitForFunction(() => document.querySelector('[data-summary]')?.textContent.includes('Cliente E2E'), { timeout: 5000 }).then(() => true, () => false));
await page.click('[data-next]');
const done = await page.waitForSelector('[data-done]:not([hidden])', { timeout: 20000 }).then(() => true, () => false);
if (!done) {
  console.log('FALLÓ La reserva no se completó · ' + (await page.$eval('[data-error]', (e) => e.textContent.trim())));
  await browser.close();
  process.exit(1);
}
const code = (await page.$eval('[data-code]', (e) => e.textContent)).replace(/\s/g, '');
ok('Reserva creada con código de 8 caracteres', /^[A-Z2-9]{8}$/.test(code), code);

// 2. Mi reserva: consultar y cancelar
await page.goto(`${BASE}/mi-reserva`, { waitUntil: 'networkidle0' });
await page.type('#m-codigo', code);
await page.type('#m-cel', PHONE);
await page.click('[data-form] button[type=submit]');
await page.waitForSelector('[data-result]:not([hidden])', { timeout: 10000 });
ok('Mi reserva encuentra la cita', await page.$eval('[data-dl]', (e) => e.textContent.includes('Pendiente')));

// 3. Panel: entrar como admin y ver la cita
await page.setViewport({ width: 1440, height: 900 });
await page.goto(`${BASE}/panel`, { waitUntil: 'networkidle0' });
ok('Panel sin sesión lleva al login', page.url().includes('/panel/login'));
await page.type('#email', 'admin.demo@example.test');
await page.type('#password', PASS ?? '');
await Promise.all([page.waitForNavigation(), page.click('form button[type=submit]')]);
ok('Login de admin', page.url().endsWith('/panel'));
await page.goto(`${BASE}/panel/reservas?q=${code}&desde=2000-01-01&hasta=2100-01-01`, { waitUntil: 'networkidle0' });
ok('La reserva aparece en el panel', await page.$eval('[data-live-region]', (e) => e.textContent.includes('Cliente E2E')));
page.on('dialog', (d) => d.accept());
const rows = await page.$$eval('[data-live-region] tbody tr', (trs) => trs.map((t) => t.textContent));
ok('La búsqueda por código devuelve solo esa reserva', rows.length === 1, `${rows.length} fila(s)`);
await Promise.all([page.waitForNavigation(), page.click('[data-live-region] tbody tr form[action="/api/panel/estado"] button.btn--claro')]);
await page.goto(`${BASE}/panel/reservas?q=${code}&desde=2000-01-01&hasta=2100-01-01`, { waitUntil: 'networkidle0' });
ok('Admin confirma la reserva', await page.$eval('[data-live-region]', (e) => e.textContent.includes('Confirmada')));

ok('Sin errores de JavaScript en consola', errors.length === 0, errors.join(' | '));
await browser.close();
const failed = results.filter((r) => !r.pass).length;
console.log(failed ? `✗ ${failed} prueba(s) fallaron` : `✓ ${results.length} pruebas de navegador pasaron`);
process.exit(failed ? 1 : 0);
