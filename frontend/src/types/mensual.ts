/** Contratos del cierre mensual y los avisos (backend/app/modules/monthly/schemas.py). */

export type AlcanceMensual = 'AULA' | 'GRADO' | 'SECUNDARIA'
export type EstadoAulaMensual =
  | 'LISTO'
  | 'CERRADO'
  | 'YA_CERRADO'
  | 'MES_EN_CURSO'
  | 'ANIO_CERRADO'
  | 'DIAS_SIN_CERRAR'
  | 'PENDIENTES'
  | 'SIN_CLASIFICAR'

export const ETIQUETA_ESTADO_MENSUAL: Record<EstadoAulaMensual, string> = {
  LISTO: 'Lista para cerrar',
  CERRADO: 'Cerrada ahora',
  YA_CERRADO: 'Cerrada',
  MES_EN_CURSO: 'El mes no ha terminado',
  ANIO_CERRADO: 'Año cerrado',
  DIAS_SIN_CERRAR: 'Faltan días por cerrar',
  PENDIENTES: 'Hay puntualidades pendientes',
  SIN_CLASIFICAR: 'Hay estudiantes sin clasificar',
}

/** Estudiante asignado sin clasificación en un día cerrado (N-61): su casilla saldría en blanco. */
export type SinClasificar = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
  fecha: string
}

export type AulaMensual = {
  aula_id: string
  aula: string
  mes: string
  estado: EstadoAulaMensual
  dias_sin_cerrar: string[]
  pendientes: number
  salidas_sin_registrar: number
  /** Ausente con una API anterior a F10b2. */
  sin_clasificar?: SinClasificar[]
  estudiantes: number
  cierre: { id: string; version: number; cerrado_en: string; cerrado_por: string | null } | null
  version_anterior: number | null
}

export type ResultadoMensual = { mes: string; alcance: AlcanceMensual; aulas: AulaMensual[] }

export type CierreMensual = {
  id: string
  aula_id: string
  aula: string
  mes: string
  version: number
  estado: 'VIGENTE' | 'SUSTITUIDA'
  cerrado_en: string
  cerrado_por: string | null
  sustituido_en: string | null
  sustituido_por: string | null
  motivo_reapertura: string | null
  resumen: Record<string, unknown>
}

export type MesPendiente = { mes: string; aulas: string[] }

export type Aviso = {
  id: string
  tipo: string
  titulo: string
  referencia: Record<string, unknown>
  creado_en: string
  leido_en: string | null
}

export type Avisos = { no_leidos: number; avisos: Aviso[] }
