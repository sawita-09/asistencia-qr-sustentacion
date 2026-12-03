/** Contratos de la predicción del riesgo de inasistencia (F19, Base §6.19): backend/app/modules/risk. */

export type NivelRiesgo = 'ALTO' | 'MEDIO' | 'BAJO'

export const ETIQUETA_NIVEL_RIESGO: Record<NivelRiesgo, string> = {
  ALTO: 'Riesgo alto',
  MEDIO: 'Riesgo medio',
  BAJO: 'Riesgo bajo',
}

/** Qué significa cada característica, para la lista de factores (las mismas que en SQL). */
export const ETIQUETA_CARACTERISTICA: Record<string, string> = {
  f10: 'faltas sin justificar en sus últimos 10 días',
  f20: 'faltas sin justificar en sus últimos 20 días',
  f40: 'faltas sin justificar en sus últimos 40 días',
  tendencia: 'faltas de los últimos 20 días frente a los 20 anteriores',
  racha: 'días seguidos con falta sin justificar',
  t20: 'tardanzas en sus últimos 20 días',
  dias_ultima: 'días desde su última falta sin justificar',
  max_dia: 'faltas en su día de la semana más faltado',
  tasa_aula: 'faltas del resto de su aula en los últimos 20 días',
}

export type Factor = { nombre: string; valor: number; peso: number; efecto: 'SUBE' | 'BAJA' }

export type ModeloRiesgo = {
  id: string
  version: string
  origen_datos: 'SIMULADOS' | 'REALES'
  descripcion: string
  entrenado_en: string
  caracteristicas: string[]
  umbral_alto: number
  umbral_medio: number
  metricas: {
    auc?: number
    umbral_alto?: { precision: number; exhaustividad: number; marcados: number }
    umbral_medio?: { precision: number; exhaustividad: number; marcados: number }
    regla_simple?: { precision: number; exhaustividad: number; marcados: number; auc: number }
    evaluacion?: {
      puntos: number
      positivos: number
      prevalencia: number
      desde: string
      hasta: string
    }
    [clave: string]: unknown
  }
}

export type Prediccion = {
  estudiante: { id: string; codigo: string; apellidos: string; nombres: string }
  aula: { id: string; nombre: string }
  probabilidad: number
  nivel: NivelRiesgo
  fecha: string
  dias: number
  factores: Factor[]
  caracteristicas: Record<string, number>
  calculada_en: string
}

export type ListaRiesgo = {
  activa: boolean
  modelo: ModeloRiesgo | null
  calculada_en: string | null
  evaluados: number
  altos: number
  medios: number
  total: number
  filas: Prediccion[]
}

export type RiesgoEstudiante = {
  activa: boolean
  modelo: ModeloRiesgo | null
  prediccion: Prediccion | null
}
