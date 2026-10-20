/** Reglas puras de la recuperación de contraseña (RF-ACC-04, invariante 12). */

export const MENSAJE_SERVICIO_NO_DISPONIBLE =
  'No se pudo enviar la solicitud: el servicio no responde. Revisa tu conexión e intenta nuevamente en unos minutos.'
export const MENSAJE_DEMASIADAS_SOLICITUDES =
  'Demasiadas solicitudes. Espera unos minutos e intenta nuevamente.'

export type ResultadoSolicitud = 'aceptada' | 'limite' | 'no_disponible'

/**
 * Clasifica la respuesta de Auth sin revelar si la cuenta existe: los fallos de
 * red o del servicio (sin estado HTTP, 0 o 5xx) se informan como indisponibilidad
 * (un error de red nunca se muestra como éxito); cualquier otra respuesta
 * recibe el mismo aviso neutro.
 */
export function clasificarRespuesta(error: { status?: number } | null): ResultadoSolicitud {
  if (!error) {
    return 'aceptada'
  }
  if (error.status === 429) {
    return 'limite'
  }
  if (error.status === undefined || error.status === 0 || error.status >= 500) {
    return 'no_disponible'
  }
  return 'aceptada'
}
