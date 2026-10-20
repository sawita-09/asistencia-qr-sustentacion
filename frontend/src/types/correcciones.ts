/** Contratos de las correcciones de asistencia (backend/app/modules/corrections/schemas.py). */

import type { HechoResumen } from './asistencia'
import type { EstudianteResumen } from './estudiantes'

export type AlcanceJustificacion = 'FALTA' | 'TARDANZA' | 'AMBAS'
export type ClasificacionRegularizacion =
  'PUNTUAL' | 'TARDANZA' | 'FALTA' | 'JUSTIFICADA' | 'TARDANZA_JUSTIFICADA'

export const ETIQUETA_ALCANCE: Record<AlcanceJustificacion, string> = {
  FALTA: 'Falta',
  TARDANZA: 'Tardanza',
  AMBAS: 'Falta y tardanza',
}

export const ETIQUETA_ORIGEN: Record<string, string> = {
  QR: 'Escaneo QR',
  MANUAL: 'Registro manual',
  PRESENCIA: 'Presencia confirmada',
  REGULARIZACION: 'Regularización',
  CIERRE: 'Cierre del día',
}

export const ETIQUETA_TIPO_HECHO: Record<string, string> = {
  INGRESO: 'Ingreso',
  PRESENCIA_CONFIRMADA: 'Presencia confirmada (sin hora)',
  SALIDA_REGULAR: 'Salida regular',
  SALIDA_MANUAL: 'Salida manual',
}

export const RAZON_OMITIDA: Record<FechaOmitida['razon'], string> = {
  SIN_ASIGNACION: 'sin aula asignada',
  NO_LECTIVO: 'sin clases',
}

export type Justificacion = {
  id: string
  estudiante_id: string
  alcance: AlcanceJustificacion
  referencia: string
  estado: 'ACTIVA' | 'ANULADA'
  creada_en: string
  creada_por: string | null
  anulada_en: string | null
  motivo_anulacion: string | null
  fechas: string[]
}

export type FechaOmitida = { fecha: string; razon: 'SIN_ASIGNACION' | 'NO_LECTIVO' }

export type ResultadoJustificacion = { justificacion: Justificacion; omitidas: FechaOmitida[] }

export type HechoDia = HechoResumen & {
  anulado_en: string | null
  motivo_anulacion: string | null
  relacionado_id: string | null
}

export type Regularizacion = {
  id: string
  clasificacion: ClasificacionRegularizacion
  motivo: string
  fundamento: string
  creada_en: string
  actor: string | null
}

export type EstadoDia = {
  resultado_base: string
  origen: string
  clasificacion_final: string
  hecho_id: string | null
  cierre_id: string | null
  regularizacion_id: string | null
  justificacion_id: string | null
}

export type DiaEstudiante = {
  fecha: string
  estudiante: Pick<
    EstudianteResumen,
    'id' | 'codigo' | 'apellidos' | 'nombres' | 'aula' | 'proxima_aula'
  >
  lectivo: boolean
  con_asignacion: boolean
  cerrado: boolean
  estado: EstadoDia | null
  hechos: HechoDia[]
  regularizaciones: Regularizacion[]
  justificaciones: Justificacion[]
  anulado?: Record<string, unknown> | null
}

export type Suspension = {
  id: string
  estudiante_id: string
  desde: string
  /** Fin previsto. */
  hasta: string
  /** Último día en que rige (considera el levantamiento; puede ser anterior a `desde` si se anuló entera). */
  hasta_efectivo: string
  referencia: string
  motivo: string
  creada_en: string
  creada_por: string | null
  levantada_desde: string | null
  levantada_en: string | null
  motivo_levantamiento: string | null
  excepciones: { fecha: string; motivo: string; autorizada_por: string | null }[]
}

export type ResultadoSuspension = { suspension: Suspension; caso_revision_id?: string | null }
