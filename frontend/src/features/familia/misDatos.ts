/** Reglas de «Mis datos» del apoderado (N-213), sin interfaz para poder probarlas. */

/** El correo nuevo: con forma de correo y distinto del actual. */
export function validarCorreoNuevo(nuevo: string, actual: string | null): string | null {
  const correo = nuevo.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return 'Escribe un correo válido.'
  if (actual && correo === actual.trim().toLowerCase()) return 'Es el mismo correo que ya tienes.'
  return null
}

/** Mensaje para un error de Auth al pedir el cambio de correo (sin detalles técnicos). */
export function mensajeCambioCorreo(error: { code?: string; status?: number }): string {
  switch (error.code) {
    case 'email_exists':
    case 'user_already_exists':
      return 'Ese correo ya tiene una cuenta en el sistema. Usa otro.'
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Se enviaron muchos correos seguidos. Espera unos minutos e inténtalo de nuevo.'
    case 'email_address_invalid':
    case 'validation_failed':
      return 'Revisa el correo nuevo: no parece válido.'
    case 'session_not_found':
    case 'no_authorization':
      return 'Tu sesión terminó. Vuelve a ingresar e inténtalo de nuevo.'
    default:
      return 'No se pudo enviar el enlace. Inténtalo de nuevo en unos minutos.'
  }
}
