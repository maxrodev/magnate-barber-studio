// Actualización en vivo del panel.
// - Con Supabase: Realtime avisa cuando cambian citas o bloqueos (RLS filtra
//   qué cambios recibe cada usuario).
// - En pruebas locales: consulta cada 20 s si hubo eventos nuevos.
// En ambos casos se vuelve a pedir la página y se reemplaza solo la zona
// marcada con data-live-region, sin recargar ni perder la posición.

let refreshing = false;

async function refresh(announce: (t: string) => void) {
  if (refreshing) return;
  const region = document.querySelector('[data-live-region]');
  if (!region) return;
  // No interrumpir a alguien que está escribiendo en un formulario de la zona
  if (region.contains(document.activeElement) && document.activeElement?.matches('input, textarea, select')) return;
  refreshing = true;
  try {
    const res = await fetch(location.href, { headers: { 'x-live': '1' } });
    if (!res.ok) return;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const fresh = doc.querySelector('[data-live-region]');
    if (fresh) {
      region.innerHTML = fresh.innerHTML;
      announce(`Actualizado a las ${new Date().toLocaleTimeString('es-PE', { hour: 'numeric', minute: '2-digit' })}`);
    }
  } finally {
    refreshing = false;
  }
}

export function initLive() {
  // Confirmación antes de acciones que no se deshacen (cancelar, eliminar)
  document.addEventListener('submit', (e) => {
    const btn = (e as SubmitEvent).submitter as HTMLElement | null;
    if (btn?.dataset.confirm && !window.confirm(btn.dataset.confirm)) e.preventDefault();
  });
  const cfg = document.querySelector<HTMLElement>('[data-live-config]');
  const badge = document.querySelector<HTMLElement>('[data-live]');
  if (!cfg || !badge) return;
  const text = badge.querySelector<HTMLElement>('[data-live-text]')!;
  badge.hidden = false;
  const announce = (t: string) => (text.textContent = t);

  if (cfg.dataset.mode === 'realtime') {
    import('@supabase/ssr').then(({ createBrowserClient }) => {
      const sb = createBrowserClient(cfg.dataset.url!, cfg.dataset.key!);
      let timer: number | undefined;
      const onChange = () => { clearTimeout(timer); timer = window.setTimeout(() => refresh(announce), 600); };
      sb.channel('panel')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'time_off' }, onChange)
        .subscribe((status) => announce(status === 'SUBSCRIBED' ? 'Se actualiza en vivo' : 'Reconectando…'));
    });
    return;
  }

  let since = new Date().toISOString();
  window.setInterval(async () => {
    if (document.hidden) return;
    const res = await fetch(`/api/panel/cambios?since=${encodeURIComponent(since)}`).catch(() => null);
    if (!res?.ok) return;
    const body = (await res.json()) as { latest: string | null };
    if (body.latest && body.latest > since) {
      since = body.latest;
      refresh(announce);
    }
  }, 20_000);
}
