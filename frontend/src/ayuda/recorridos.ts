import type { CuentaActual } from '../types/acceso'

/** Recorridos guiados por rol (N-188, RF-AYU-03). */
export type RecorridoId = 'ADMIN' | 'AUXILIAR' | 'DOCENTE' | 'FAMILIA'

export type PasoRecorrido = {
  /** Valor de `data-ayuda` del elemento que se señala. */
  ancla: string
  titulo: string
  texto: string
  /** El ancla está en el menú lateral: en el celular hay que abrirlo antes. */
  menu?: boolean
}

export const RECORRIDOS: Record<RecorridoId, readonly PasoRecorrido[]> = {
  ADMIN: [],
  AUXILIAR: [],
  DOCENTE: [],
  FAMILIA: [],
}

/** Nombre del evento con el que la página de ayuda pide volver a ver el recorrido. */
export const EVENTO_RELANZAR = 'ayuda:recorrido'

export function claveVisto(id: RecorridoId): string {
  return `ayuda-recorrido-${id}`
}

/** Recorridos que corresponden a la cuenta, en el orden en que se muestran. */
export function recorridosDeCuenta(_cuenta: CuentaActual): RecorridoId[] {
  return []
}

/** Los que todavía no se vieron en este navegador. */
export function recorridosPendientes(cuenta: CuentaActual): RecorridoId[] {
  return recorridosDeCuenta(cuenta)
}

export function marcarVisto(_id: RecorridoId): void {}

/** Olvida los «vistos» de la cuenta y avisa al marco para que empiece de nuevo. */
export function relanzarRecorridos(_cuenta: CuentaActual): void {}
