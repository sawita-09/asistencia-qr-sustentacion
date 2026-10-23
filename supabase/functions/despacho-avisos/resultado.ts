/**
 * Qué significa la respuesta del servicio de avisos para la entrega (RF-NOT-02, N-151).
 * Códigos según RFC 8030 y la documentación de FCM, Mozilla y Apple.
 */

export type Resultado = 'ENVIADA' | 'ERROR_TEMPORAL' | 'ERROR_PERMANENTE' | 'SUSCRIPCION_CADUCADA'

export interface Clasificado {
  resultado: Resultado
  /** Código corto para app.entrega.ultimo_error (nunca el texto del servicio). */
  error: string | null
}

export function clasificarRespuesta(estado: number): Clasificado {
  if (estado >= 200 && estado < 300) return { resultado: 'ENVIADA', error: null }
  // El navegador anuló la suscripción o ya no existe: no se le vuelve a enviar.
  if (estado === 404 || estado === 410) return { resultado: 'SUSCRIPCION_CADUCADA', error: `http_${estado}` }
  // Demasiadas solicitudes, servicio caído o tiempo agotado: se reintenta.
  if (estado === 408 || estado === 429 || estado >= 500) return { resultado: 'ERROR_TEMPORAL', error: `http_${estado}` }
  // 400, 401, 403, 413…: el pedido está mal formado o las claves no sirven; reintentar no ayuda.
  return { resultado: 'ERROR_PERMANENTE', error: `http_${estado}` }
}

/** Sin respuesta (red, DNS, tiempo agotado): se reintenta. */
export function clasificarFallaDeRed(error: unknown): Clasificado {
  const nombre = error instanceof Error && error.name === 'TimeoutError' ? 'tiempo_agotado' : 'sin_conexion'
  return { resultado: 'ERROR_TEMPORAL', error: nombre }
}
