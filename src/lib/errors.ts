// Códigos de error de la base de datos → mensajes claros en español.
// Explican qué pasó y qué hacer; nunca muestran detalles técnicos.
export const ERROR_MESSAGES: Record<string, string> = {
  SLOT_TAKEN: 'Alguien acaba de tomar ese horario. Elige otro de la lista actualizada.',
  SLOT_UNAVAILABLE: 'Ese horario ya no está disponible. Elige otro.',
  SERVICE_UNAVAILABLE: 'Ese servicio no está disponible en este momento.',
  INVALID_PHONE: 'Escribe un celular peruano de 9 dígitos que empiece con 9.',
  INVALID_NAME: 'Escribe tu nombre (entre 2 y 80 caracteres).',
  INVALID_EMAIL: 'Revisa el correo: parece incompleto.',
  INVALID_NOTE: 'El comentario puede tener hasta 500 caracteres.',
  TOO_MANY_ACTIVE: 'Ya tienes 2 reservas activas con este celular. Cancela una o escríbenos por WhatsApp.',
  RATE_LIMITED: 'Hiciste muchos intentos seguidos. Espera unos minutos e inténtalo otra vez.',
  CAPTCHA_FAILED: 'No pudimos verificar que no eres un robot. Recarga la página e inténtalo otra vez.',
  CANNOT_CANCEL: 'Esta reserva ya no se puede cancelar en línea. Escríbenos por WhatsApp.',
  NOT_FOUND: 'No encontramos esa cita o no tienes permiso para cambiarla.',
  FORBIDDEN: 'No tienes permiso para hacer esto.',
  INVALID_TRANSITION: 'La cita no puede pasar a ese estado desde el estado actual.',
  BLOCKED_TIME: 'Ese horario está bloqueado (descanso, vacaciones o feriado).',
  INVALID_SOURCE: 'Elige cómo llegó la cita: en el local, por teléfono o por WhatsApp.',
  FORBIDDEN_ROLE_CHANGE: 'Solo un administrador puede cambiar roles.',
  BAD_CREDENTIALS: 'Correo o contraseña incorrectos.',
  BAD_REQUEST: 'Faltan datos o hay un dato con formato incorrecto.',
  CONFIG_MISSING: 'El sistema no está configurado todavía. Avisa al administrador.',
  UNKNOWN: 'Algo salió mal. Inténtalo otra vez en unos segundos.',
};

export function messageFor(code: string): string {
  return ERROR_MESSAGES[code] ?? ERROR_MESSAGES.UNKNOWN;
}

export function codeOf(err: unknown): string {
  const c = (err as { code?: string })?.code;
  return c && ERROR_MESSAGES[c] ? c : 'UNKNOWN';
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

export function jsonError(code: string, status = 400): Response {
  return json({ ok: false, code, message: messageFor(code) }, status);
}
