// Lógica del navegador para la reserva en 5 pasos.
// La validación real ocurre en el servidor y en la base de datos;
// aquí solo se guía al cliente y se muestran los mensajes.
type Data = { services: { id: string; name: string; duration: number; price: number }[]; barbers: { id: string; name: string }[]; whatsapp: string | null };

const TITLES = ['', 'Elige el servicio', 'Elige tu barbero', 'Elige día y hora', 'Tus datos', 'Revisa y confirma'];

export function initBooking(root: HTMLElement) {
  const data = JSON.parse(root.dataset.booking!) as Data;
  const form = root.querySelector<HTMLFormElement>('[data-form]')!;
  const $ = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const steps = [...root.querySelectorAll<HTMLFieldSetElement>('[data-step]')];
  const errorBox = $('[data-error]');
  const nextBtn = $<HTMLButtonElement>('[data-next]');
  const backBtn = $<HTMLButtonElement>('[data-back]');
  const slotsBox = $('[data-slots]');
  let step = 1;
  let slotsRequest = 0;

  const val = (name: string) => (form.elements.namedItem(name) as RadioNodeList | HTMLInputElement | null)?.value ?? '';
  const digits = () => val('phone').replace(/\D/g, '').replace(/^51(?=9\d{8}$)/, '');
  const phoneOk = () => /^9\d{8}$/.test(digits());

  function ready(): boolean {
    if (step === 1) return !!val('service');
    if (step === 2) return !!val('barber');
    if (step === 3) return !!val('slot');
    if (step === 4) return val('name').trim().length >= 2 && phoneOk();
    return true;
  }

  function showError(msg: string | null) {
    errorBox.hidden = !msg;
    errorBox.innerHTML = msg ? `<strong>No se pudo completar</strong><br>${msg}` : '';
  }

  function render(focusTitle = true) {
    steps.forEach((fs) => (fs.hidden = Number(fs.dataset.step) !== step));
    $('[data-step-text]').textContent = `Paso ${step} de 5`;
    $('[data-bar]').style.width = `${step * 20}%`;
    $('[role=progressbar]').setAttribute('aria-valuenow', String(step));
    const title = $('[data-title]');
    title.textContent = TITLES[step];
    backBtn.hidden = step === 1;
    nextBtn.textContent = step === 5 ? 'Confirmar reserva' : 'Continuar';
    nextBtn.setAttribute('aria-disabled', ready() ? 'false' : 'true');
    if (step === 5) renderSummary();
    if (focusTitle) title.focus();
  }

  function renderSummary() {
    const s = data.services.find((x) => x.id === val('service'))!;
    const b = val('barber') === 'any' ? 'El primero libre' : data.barbers.find((x) => x.id === val('barber'))?.name ?? '';
    const slotInput = form.querySelector<HTMLInputElement>('input[name=slot]:checked');
    const dateInput = form.querySelector<HTMLInputElement>('input[name=date]:checked');
    const rows: [string, string][] = [
      ['Servicio', s.name], ['Barbero', b], ['Fecha y hora', `${dateInput?.dataset.long ?? ''}, ${slotInput?.dataset.label ?? ''}`],
      ['A nombre de', val('name').trim()], ['Celular', digits().replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')], ['Total en el local', `S/ ${s.price}`],
    ];
    const dl = $('[data-summary]');
    dl.replaceChildren(...rows.map(([k, v]) => {
      const div = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      div.append(dt, dd);
      return div;
    }));
  }

  async function loadSlots() {
    const date = val('date');
    const service = val('service');
    if (!date || !service) return;
    const id = ++slotsRequest;
    const title = $('[data-slots-title]');
    const label = form.querySelector<HTMLInputElement>('input[name=date]:checked')?.dataset.long ?? '';
    title.textContent = `Buscando horarios libres para el ${label}…`;
    slotsBox.innerHTML = '<div class="esqueleto"></div>'.repeat(6);
    try {
      const qs = new URLSearchParams({ service, date, barber: val('barber') || 'any' });
      const res = await fetch(`/api/slots?${qs}`);
      const body = await res.json();
      if (id !== slotsRequest) return; // llegó una respuesta vieja
      if (!res.ok) throw new Error(body.message);
      const slots = body.slots as { startsAt: string; label: string }[];
      if (!slots.length) {
        title.textContent = `No quedan horarios libres el ${label}.`;
        slotsBox.innerHTML = '<p class="secundario" style="grid-column: 1 / -1">Prueba otro día u otro barbero.</p>';
      } else {
        title.textContent = `Horarios libres el ${label}`;
        slotsBox.replaceChildren(...slots.map((s) => {
          const l = document.createElement('label'); l.className = 'hora';
          const i = document.createElement('input'); i.type = 'radio'; i.name = 'slot'; i.value = s.startsAt; i.dataset.label = s.label;
          const sp = document.createElement('span'); sp.textContent = s.label;
          l.append(i, sp);
          return l;
        }));
      }
    } catch (e) {
      title.textContent = 'No pudimos cargar los horarios.';
      slotsBox.innerHTML = '';
      showError((e as Error).message || 'Revisa tu conexión e inténtalo otra vez.');
    }
    render(false);
  }

  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    // El aviso de error NO se quita aquí: el "change" llega al salir del campo,
    // justo al tocar Continuar, y si el aviso desaparece el botón se mueve
    // bajo el dedo y el toque se pierde. Se quita al enviar (abajo).
    if (t.name === 'date' || t.name === 'service' || t.name === 'barber') {
      if (step >= 3 || t.name === 'date') loadSlots();
    }
    nextBtn.setAttribute('aria-disabled', ready() ? 'false' : 'true');
  });
  form.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'phone') {
      const help = $('[data-phone-help]');
      const bad = digits().length >= 9 && !phoneOk();
      t.setAttribute('aria-invalid', bad ? 'true' : 'false');
      help.className = bad ? 'error' : 'ayuda';
      help.textContent = bad ? 'Escribe un celular de 9 dígitos que empiece con 9.' : 'Te escribiremos solo por esta cita.';
    }
    nextBtn.setAttribute('aria-disabled', ready() ? 'false' : 'true');
  });

  backBtn.addEventListener('click', () => { showError(null); step = Math.max(1, step - 1); render(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showError(null);
    if (!ready()) {
      const msgs = ['', 'Elige un servicio para continuar.', 'Elige un barbero o "el primero libre".', 'Elige una fecha y un horario libre.',
        phoneOk() ? 'Escribe tu nombre (al menos 2 letras).' : 'Escribe un celular de 9 dígitos que empiece con 9.'];
      showError(msgs[step]);
      return;
    }
    if (step < 5) { step++; render(); if (step === 3) loadSlots(); return; }

    nextBtn.setAttribute('aria-disabled', 'true');
    nextBtn.textContent = 'Reservando…';
    const token = (form.querySelector('[name="cf-turnstile-response"]') as HTMLInputElement | null)?.value;
    try {
      const res = await fetch('/api/reservas', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          service: val('service'), barber: val('barber'), startsAt: val('slot'), name: val('name'), phone: digits(),
          email: val('email'), note: val('note'), website: val('website'), turnstileToken: token,
        }),
      });
      const body = await res.json();
      if (!res.ok || !body.ok) {
        // Si el horario se ocupó, volvemos al paso 3 con la lista actualizada
        if (body.code === 'SLOT_TAKEN' || body.code === 'SLOT_UNAVAILABLE') { step = 3; render(); await loadSlots(); }
        showError(body.message ?? 'Algo salió mal. Inténtalo otra vez.');
        (window as unknown as { turnstile?: { reset: () => void } }).turnstile?.reset();
        nextBtn.setAttribute('aria-disabled', 'false');
        nextBtn.textContent = step === 5 ? 'Confirmar reserva' : 'Continuar';
        return;
      }
      showDone(body);
    } catch {
      showError('No pudimos conectar. Revisa tu internet e inténtalo otra vez.');
      nextBtn.setAttribute('aria-disabled', 'false');
      nextBtn.textContent = 'Confirmar reserva';
    }
  });

  function showDone(body: { code: string; barberName: string; when: string }) {
    form.hidden = true;
    $('[data-head]').hidden = true;
    const done = $('[data-done]');
    done.hidden = false;
    const s = data.services.find((x) => x.id === val('service'))!;
    $('[data-done-text]').textContent = `${s.name} con ${body.barberName}, ${body.when}.`;
    $('[data-code]').textContent = `${body.code.slice(0, 4)} ${body.code.slice(4)}`;
    const wa = $<HTMLAnchorElement>('[data-wa]');
    if (data.whatsapp) wa.href = `https://wa.me/${data.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(`Hola, acabo de reservar con el código ${body.code}`)}`;
    else wa.hidden = true;
    done.querySelector<HTMLElement>('h1')!.focus();
  }

  render(false);
}
