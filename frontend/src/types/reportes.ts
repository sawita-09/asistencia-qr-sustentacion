/** Contratos del reporte mensual (backend/app/modules/reports/schemas.py). */

export type Sombra = 'NO_ACADEMICO' | 'SIN_MATRICULA' | 'TRASLADADO' | 'RETIRADO' | 'FALLECIDO'

export const ETIQUETA_SOMBRA: Record<Sombra, string> = {
  NO_ACADEMICO: 'Día no académico',
  SIN_MATRICULA: 'Sin matrícula',
  TRASLADADO: 'Trasladado',
  RETIRADO: 'Retirado',
  FALLECIDO: 'Fallecido',
}

/** Abreviatura en la primera celda de cada tramo (igual que en el Excel). */
export const ABREVIATURA_SOMBRA: Partial<Record<Sombra, string>> = {
  SIN_MATRICULA: 'SM',
  TRASLADADO: 'TR',
  RETIRADO: 'RE',
  FALLECIDO: 'FA',
}

export type Celda = { s: string; z?: Sombra | null }

export type AulaReporte = {
  aula_id: string
  aula: string
  grado: number
  grado_nombre: string
  seccion: string
  anio: number
  tipo: 'DEFINITIVO' | 'PRELIMINAR'
  version: number | null
  cerrado_en: string | null
  dias: { dia: number; fecha: string; inicial: string; lectivo: boolean }[]
  filas: {
    orden: number
    estudiante_id: string
    codigo: string
    apellidos: string
    nombres: string
    documento: { tipo: string; numero: string } | null
    celdas: Celda[]
  }[]
}

export type ReporteMensual = {
  mes: string
  generado_en: string
  institucion: Record<string, string>
  aulas: AulaReporte[]
}

export type Conteo = {
  puntuales: number
  tardanzas: number
  tardanzas_justificadas: number
  faltas: number
  justificadas: number
  pendientes: number
  /** Nulo = sin días evaluables (RF-REP-06). */
  porcentaje: number | null
}

export type Estadisticas = {
  desde: string
  hasta: string
  alcance: 'AULA' | 'GRADO' | 'SECUNDARIA'
  total: Conteo
  grados: (Conteo & { grado: number })[]
  aulas: (Conteo & { aula_id: string; aula: string })[]
  estudiantes:
    | (Conteo & { estudiante_id: string; codigo: string; apellidos: string; nombres: string })[]
    | null
  /**
   * Días del periodo con ingresos en algún aula que aún no cerró: ahí todavía no hay faltas y
   * el porcentaje solo cuenta a quienes llegaron. Ausente si la base aún no lo informa.
   */
  dias_sin_cerrar?: number
}

export type ActividadPersona = {
  cuenta_id: string
  nombre: string
  ingresos_qr: number
  ingresos_manuales: number
  salidas: number
  /** Retornos y reingresos (F10b). */
  retornos: number
  correcciones: number
  cierres_diarios: number
  cierres_mensuales: number
}

export type Actividad = {
  desde: string
  hasta: string
  personas: ActividadPersona[]
  automaticos: Record<string, number> | null
}

export type FilaAuditoria = {
  id: number
  ocurrido_en: string
  tipo_actor: 'USUARIO' | 'SISTEMA'
  /** Cuenta de quien actuó (null si fue un proceso automático). */
  actor_id: string | null
  actor: string | null
  accion: string
  entidad: string
  entidad_id: string | null
  /** «Sobre qué» en palabras (estudiante y aula, persona, aula…); nunca el DNI. */
  objeto: string | null
  motivo: string | null
  antes: unknown
  despues: unknown
  request_id: string | null
}

export type PaginaAuditoria = {
  total: number
  limite: number
  desplazamiento: number
  filas: FilaAuditoria[]
}
