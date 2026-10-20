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
