/** Contratos de las correcciones de asistencia (backend/app/modules/corrections/schemas.py). */

import type { HechoResumen, Permanencia } from './asistencia'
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
  REGULARIZACION: 'Corrección',
  CIERRE: 'Cierre del día',
}

export const ETIQUETA_TIPO_HECHO: Record<string, string> = {
  INGRESO: 'Ingreso',
  PRESENCIA_CONFIRMADA: 'Presencia confirmada (sin hora)',
  SALIDA_REGULAR: 'Salida regular',
  SALIDA_MANUAL: 'Salida manual',
  SALIDA_ANTICIPADA: 'Salida anticipada',
  SALIDA_TEMPORAL: 'Salida temporal',
  RETORNO: 'Retorno',
  REINGRESO: 'Reingreso',
  SALIDA_AUTOMATICA: 'Salida automática',
  CONFIRMACION_SALIDA: 'Confirmación de salida',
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
  /** Ausente en respuestas anteriores a F10b. */
  permanencia?: Permanencia | null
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

/** Estudiante con el aula que tiene en la fecha consultada (N-180). */
export type EstudianteConAula = {
  id: string
  codigo: string
  apellidos: string
  nombres: string
  aula: string | null
}

export type SuspensionConEstudiante = Suspension & { estudiante: EstudianteConAula }
export type SuspensionesVigentes = {
  fecha: string
  total: number
  filas: SuspensionConEstudiante[]
}

export type JustificacionConEstudiante = Justificacion & { estudiante: EstudianteConAula }
export type PaginaJustificaciones = {
  total: number
  limite: number
  desplazamiento: number
  filas: JustificacionConEstudiante[]
}

export type EstadoCaso = 'ABIERTO' | 'RESUELTO' | 'DESCARTADO'
export type TipoCaso =
  | 'INCORPORACION_RETROACTIVA'
  | 'SUSPENSION_RETROACTIVA'
  | 'CAMBIO_CALENDARIO'
  | 'SALIDA_AUTOMATICA_INCIERTA'
  | 'CONFLICTO_CIERRE'
  | 'CAMBIO_HORARIO'

export const ETIQUETA_TIPO_CASO: Record<TipoCaso, string> = {
  INCORPORACION_RETROACTIVA: 'Incorporación con fecha anterior',
  SUSPENSION_RETROACTIVA: 'Suspensión sobre días con asistencia',
  CAMBIO_CALENDARIO: 'Cambio de calendario sobre días con registros',
  SALIDA_AUTOMATICA_INCIERTA: 'Salida automática incierta',
  CONFLICTO_CIERRE: 'Conflicto de cierre',
  CAMBIO_HORARIO: 'Horario especial sobre un día con ingresos',
}

export const ETIQUETA_ESTADO_CASO: Record<EstadoCaso, string> = {
  ABIERTO: 'Abierto',
  RESUELTO: 'Resuelto',
  DESCARTADO: 'Descartado',
}

export type CasoRevision = {
  id: string
  tipo: TipoCaso
  estado: EstadoCaso
  estudiante: { id: string; codigo: string; apellidos: string; nombres: string } | null
  aula_id: string | null
  aula: string | null
  desde: string | null
  hasta: string | null
  referencias: Record<string, unknown>
  creado_en: string
  creado_por: string | null
  resuelto_en: string | null
  resuelto_por: string | null
  resolucion: string | null
}

export type BandejaCasos = {
  total: number
  abiertos: number
  limite: number
  desplazamiento: number
  filas: CasoRevision[]
}
