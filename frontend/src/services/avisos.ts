import { desuscribir, endpointActual } from '../lib/avisosNavegador'
import { ErrorApi, nuevoOperationId, solicitar } from './api'

export type ConfiguracionAvisos = { disponible: boolean; clave_publica: string | null }
export type EstadoAvisos = { activa: boolean; dispositivos: number }

/**
 * Contratos: backend/app/modules/family/avisos_router.py (F11e). El endpoint del
 * navegador viaja siempre en el cuerpo, nunca en la URL (§11.2).
 */
export const servicioAvisos = {
  configuracion: (senal?: AbortSignal) =>
    solicitar<ConfiguracionAvisos>('GET', '/familia/avisos/configuracion', { senal }),
  estado: (endpoint: string | null, senal?: AbortSignal) =>
    solicitar<EstadoAvisos>('POST', '/familia/avisos/estado', { cuerpo: { endpoint }, senal }),
  activar: (operationId: string, destino: { endpoint: string; p256dh: string; auth: string }) =>
    solicitar<EstadoAvisos>('POST', '/familia/avisos/activar', {
      cuerpo: { operation_id: operationId, ...destino },
    }),
  desactivar: (operationId: string, endpoint: string) =>
    solicitar<EstadoAvisos>('POST', '/familia/avisos/desactivar', {
      cuerpo: { operation_id: operationId, endpoint },
    }),
}

/**
 * Al cerrar sesión, este celular deja de recibir avisos (N-159). Nunca bloquea el cierre:
 * como mucho espera unos segundos. Si la cuenta no es de un apoderado (403), no toca la
 * suscripción del navegador, que puede ser de otra persona del mismo equipo.
 */
export async function desactivarEsteDispositivo(esperaMs = 4000): Promise<void> {
  const tarea = (async () => {
    const endpoint = await endpointActual().catch(() => null)
    if (!endpoint) return
    try {
      await servicioAvisos.desactivar(nuevoOperationId(), endpoint)
    } catch (error) {
      if (error instanceof ErrorApi && error.estado === 403) return
    }
    await desuscribir().catch(() => {})
  })()
  await Promise.race([tarea, new Promise((listo) => setTimeout(listo, esperaMs))])
}
