import type { ActividadSesion, CuentaActual } from '../types/acceso'
import { solicitar } from './api'

export const servicioSesion = {
  /** Registra la sesión recién abierta en Auth. Recibe el token explícito. */
  iniciar: (token: string) => solicitar<CuentaActual>('POST', '/sesion/iniciar', { token }),
  yo: (senal?: AbortSignal) => solicitar<CuentaActual>('GET', '/sesion/yo', { senal }),
  registrarActividad: () => solicitar<ActividadSesion>('POST', '/sesion/actividad'),
  cerrar: () => solicitar<void>('POST', '/sesion/cerrar', { plazoMs: 5_000 }),
}
