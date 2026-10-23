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

/** Permanencia autorizada después de la salida (RF-SAL-06, N-62 a N-68). */
export type Permanencia = {
  id: string
  tipo: 'PERMANENCIA'
  desde: string
  hasta: string
  hora_limite: string
  /** La actividad. */
  motivo: string
  autoriza: string
  responsable: string
  responsable_cuenta: { id: string; nombre: string | null } | null
  registrada_en: string
  registrada_por: string | null
  anulada_en: string | null
  motivo_anulacion: string | null
  estudiantes: {
    estudiante_id: string
    codigo: string
    apellidos: string
    nombres: string
    quitado_en: string | null
    motivo_quitado: string | null
  }[]
}

export type EstadoEnPermanencia =
  | 'SIN_INGRESO'
  | 'DENTRO'
  | 'VENCIDA'
  | 'SALIO'
  | 'FUERA_TEMPORAL'
  | 'SALIDA_AUTOMATICA_NO_CONFIRMADA'

export type PermanenciaDelDia = Permanencia & {
  situacion: { estudiante_id: string; estado: EstadoEnPermanencia; aula: string | null }[]
}

export type PermanenciasDelDia = {
  fecha: string
  generado_en: string
  permanencias: PermanenciaDelDia[]
}

export type Responsable = { id: string; nombre: string; roles: string[] }

/** Pendientes de salida (RF-SAL-08, N-69). */
export type CategoriaPendiente =
  'SIN_SALIDA' | 'TEMPORAL_SIN_RETORNO' | 'PERMANENCIA_VENCIDA' | 'AUTOMATICA_SIN_CONFIRMAR'

export type FilaPendiente = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
  aula_id: string
  aula: string
  categoria: CategoriaPendiente
  ingreso: { hora: string | null; origen: string } | null
  ultimo: HechoResumen | null
  /** Hoy, en una salida temporal: minutos de retraso hasta ahora. */
  minutos_retraso: number | null
  permanencia: { id: string; motivo: string; responsable: string; hora_limite: string } | null
}

export type PendientesSalida = {
  fecha: string
  generado_en: string
  alcance: 'AULA' | 'GRADO' | 'SECUNDARIA'
  conteos: Record<CategoriaPendiente, number>
  filas: FilaPendiente[]
}
