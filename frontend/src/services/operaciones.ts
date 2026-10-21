import { solicitar } from './api'

export type ResultadoOperacion = {
  confirmada: boolean
  resultado: Record<string, unknown> | null
}

export const servicioOperaciones = {
  /** ¿Se confirmó un comando cuyo resultado quedó incierto (fallo de red)? */
  consultar: (operationId: string) =>
    solicitar<ResultadoOperacion>('GET', `/operaciones/${operationId}`),
}
