/** Contratos de las alertas tempranas de asistencia (F14, Base §6.16): backend/app/modules/alerts. */

/** F18 (§6.18, solo demostración): DIA_FALTAS, DIA_TARDANZAS y FALTAN_JUNTOS son patrones. */
export type TipoAlerta =
  | 'FALTAS'
  | 'TARDANZAS'
  | 'RACHA_FALTAS'
  | 'AULA_FALTAS'
  | 'DIA_FALTAS'
  | 'DIA_TARDANZAS'
  | 'FALTAN_JUNTOS'
export type EstadoAlerta = 'ABIERTA' | 'REVISADA' | 'DESCARTADA' | 'CADUCADA'
export type NivelAlerta = 'ALTA' | 'MEDIA'
export type MotivoCaducidad =
  'YA_NO_SE_CUMPLE' | 'SIN_ASIGNACION' | 'AULA_INHABILITADA' | 'ANIO_NO_ACTIVO'

export const ETIQUETA_TIPO_ALERTA: Record<TipoAlerta, string> = {
  FALTAS: 'Más faltas de lo habitual',
  TARDANZAS: 'Más tardanzas de lo habitual',
  RACHA_FALTAS: 'Racha de faltas',
  AULA_FALTAS: 'Caída del aula',
  DIA_FALTAS: 'Faltas en un día de la semana',
  DIA_TARDANZAS: 'Tardanzas en un día de la semana',
  FALTAN_JUNTOS: 'Faltan juntos',
}

/** Patrones de F18: regularidades del estudiante, no cambios recientes. */
export const TIPOS_PATRON: readonly TipoAlerta[] = ['DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS']

/** «Faltan juntos» relaciona a estudiantes entre sí: solo administrador y auxiliar (N-235). */
export const TIPOS_SOLO_GESTION: readonly TipoAlerta[] = ['FALTAN_JUNTOS']

export const ETIQUETA_ESTADO_ALERTA: Record<EstadoAlerta, string> = {
  ABIERTA: 'Abierta',
  REVISADA: 'Revisada',
  DESCARTADA: 'Descartada',
  CADUCADA: 'Caducada',
}

export const ETIQUETA_NIVEL_ALERTA: Record<NivelAlerta, string> = { ALTA: 'Alta', MEDIA: 'Media' }

/** Por qué el sistema cerró una alerta solo (N-206). */
export const ETIQUETA_CADUCIDAD: Record<MotivoCaducidad, string> = {
  YA_NO_SE_CUMPLE: 'el patrón ya no se cumple con los datos actuales',
  SIN_ASIGNACION: 'el estudiante ya no tiene aula vigente',
  AULA_INHABILITADA: 'el aula fue inhabilitada',
  ANIO_NO_ACTIVO: 'el año escolar ya no está activo',
}

export type Periodo = { n: number; x: number; desde: string | null; hasta: string | null }

/** Cifras de «Más faltas» y «Más tardanzas» (N-204). */
export type CifrasTasa = {
  base: 'PROPIA' | 'AULA'
  p: number
  p_aula: number
  tasa: number
  cola: number | null
  cola_propia: number
  cola_aula: number
  cumple_propia: boolean
  cumple_aula: boolean
  reciente: Periodo
  propia: Periodo & { usable: boolean }
  aula: Periodo & { dias: number }
}

export type CifrasRacha = { racha: number; desde: string; hasta: string; fechas: string[] }

export type DiaAula = { fecha: string; tasa: number; n: number; faltas: number; atipico: boolean }

export type CifrasAula = {
  aula: string
  reciente: { dias: number; media: number; desde: string; hasta: string; detalle: DiaAula[] }
  propia: { dias: number; media: number; desviacion: number; desde: string; hasta: string }
  z: number
  diferencia: number
}

/** Cifras de un día de la semana con patrón (P1, N-236). */
export type DiaPatron = {
  dia: number
  nombre: string
  n: number
  x: number
  desde: string
  hasta: string
  fechas: string[]
  otros: { n: number; x: number }
  aula: { n: number; x: number }
  p: number
  tasa: number
  cola: number
  cola_ajustada: number
}

export type CifrasDia = { dias: DiaPatron[] }

/** Cifras de «faltan juntos» (P3): un elemento por compañero, sin nombres. */
export type CifrasJuntos = {
  pares_aula: number
  companeros: {
    estudiante_id: string
    juntos: number
    faltas_propias: number
    faltas_otro: number
    dias: number
    esperado: number
    cola: number
    cola_ajustada: number
    fechas: string[]
  }[]
}

export type CompaneroAlerta = {
  id: string
  codigo: string
  apellidos: string
  nombres: string
  juntos: number
}

export type Alerta = {
  id: string
  tipo: TipoAlerta
  estado: EstadoAlerta
  nivel: NivelAlerta
  desde: string
  hasta: string
  explicacion: string
  detectada_en: string
  actualizada_en: string
  actualizaciones: number
  cerrada_en: string | null
  cerrada_por: string | null
  nota: string | null
  motivo: string | null
  motivo_caducidad: MotivoCaducidad | null
  estudiante: { id: string; codigo: string; apellidos: string; nombres: string } | null
  aula: { id: string; nombre: string }
  anio: { id: string; anio: number; estado: string }
  /** Solo en el detalle. */
  cifras: Record<string, unknown> | null
  /** Solo en el detalle: lo que el actor puede hacer. */
  acciones?: { revisar: boolean; descartar: boolean }
  /** Solo en el detalle de «faltan juntos» (F18). */
  companeros?: CompaneroAlerta[] | null
}

export type BandejaAlertas = {
  total: number
  /** Abiertas visibles para el actor, sin depender de los filtros (contador del menú). */
  abiertas: number
  limite: number
  desplazamiento: number
  filas: Alerta[]
}

export type EjecucionAlertas = {
  id: string
  instante: string
  fecha: string
  origen: 'PG_CRON' | 'MANUAL'
  actor: string | null
  estado: 'HECHA' | 'OMITIDA' | 'FALLO'
  estudiantes: number
  aulas: number
  nuevas: number
  actualizadas: number
  caducadas: number
  duracion_ms: number | null
  error: string | null
}

export type EstadoAlertas = {
  activa: boolean
  actualizada_en: string
  actualizada_por: string | null
  configuracion: Record<string, number>
  ultima: EjecucionAlertas | null
  ejecuciones: EjecucionAlertas[]
}

export type ResultadoRecalculo = {
  ejecucion_id: string
  estado: 'HECHA' | 'OMITIDA' | 'FALLO'
  fecha: string
  activa?: boolean | null
  estudiantes: number
  aulas: number
  nuevas: number
  actualizadas: number
  caducadas: number
  altas: number
  duracion_ms?: number | null
  error?: string | null
}

export type ConfiguracionAlertas = {
  activa: boolean
  actualizada_en: string
  actualizada_por: string | null
}
