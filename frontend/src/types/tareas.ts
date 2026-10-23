/** Contratos de las tareas automáticas (backend/app/modules/tasks/schemas.py, F10d). */

export type Tarea = 'CIERRE_DIARIO' | 'SALIDA_AUTOMATICA'
export type EstadoEjecucion = 'HECHA' | 'OMITIDA' | 'FALLO'

export const NOMBRE_TAREA: Record<Tarea, string> = {
  CIERRE_DIARIO: 'Cierre automático del día',
  SALIDA_AUTOMATICA: 'Salida automática',
}

export type TareaConfiguracion = {
  tarea: Tarea
  activa: boolean
  minutos: number
  actualizada_en: string
  actualizada_por: string | null
  ultima?: { fecha: string; hora_efectiva: string; estado: EstadoEjecucion } | null
  fallos?: number | null
}

export type AulaHoy = {
  aula_id: string
  aula: string
  lectivo: boolean | null
  limite_qr: string | null
  fin_salida: string | null
  cierre_previsto: string | null
  salida_prevista: string | null
}

export type Ejecucion = {
  tarea: Tarea
  fecha: string
  aula_id: string
  aula: string | null
  hora_prevista: string
  hora_efectiva: string
  retraso_minutos: number
  intentos: number
  estado: EstadoEjecucion
  origen: 'PG_CRON' | 'MANUAL'
  detalle: Record<string, unknown>
  error: string | null
}

export type EstadoTareas = {
  fecha: string
  generado_en: string
  tareas: TareaConfiguracion[]
  hoy: AulaHoy[]
  ejecuciones: Ejecucion[]
}

export type ResultadoEjecucion = {
  instante: string
  hechas: number
  omitidas: number
  fallos: number
}
