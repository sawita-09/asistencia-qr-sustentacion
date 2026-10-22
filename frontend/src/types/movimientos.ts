/** Contratos de los movimientos (backend/app/modules/movements/schemas.py). */

import type { HechoResumen } from './asistencia'

export type FilaFuera = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
  aula_id: string
  aula: string
  salida: HechoResumen
  hora_prevista_retorno: string
  /** Hoy: minutos de retraso hasta ahora (0 si aún no vence). Otro día: nulo. */
  minutos_retraso: number | null
}

export type FueraAhora = { fecha: string; generado_en: string; filas: FilaFuera[] }
