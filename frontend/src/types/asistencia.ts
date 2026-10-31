/** Contratos de asistencia (backend/app/modules/attendance/schemas.py). */

import type { EstudianteResumen } from './estudiantes'

export type Clasificacion = 'PUNTUAL' | 'TARDANZA'
export type ResultadoComando =
  'CONFIRMADO' | 'DUPLICADO' | 'YA_REGISTRADO_MANUALMENTE' | 'RECHAZADO'
export type AlcanceCierre = 'AULA' | 'GRADO' | 'SECUNDARIA'
export type ModoEscaner = 'INGRESO' | 'SALIDA'

export const ETIQUETA_CLASIFICACION: Record<string, string> = {
  PUNTUAL: 'Puntual',
  TARDANZA: 'Tardanza',
  FALTA: 'Falta',
  JUSTIFICADA: 'Falta justificada',
  TARDANZA_JUSTIFICADA: 'Tardanza justificada',
  PENDIENTE: 'Pendiente',
  SIN_INGRESO: 'Sin ingreso registrado',
  NO_LECTIVO: 'Día no lectivo',
}

export const ETIQUETA_RESULTADO: Record<ResultadoComando, string> = {
  CONFIRMADO: 'Registrado',
  DUPLICADO: 'Ya estaba registrado',
  YA_REGISTRADO_MANUALMENTE: 'Ya registrado manualmente',
  RECHAZADO: 'Rechazado',
}

/** Estado de permanencia (Base §7.10); lo calcula el servidor con los hechos del día. */
export type Permanencia =
  | 'SIN_INGRESO'
  | 'DENTRO'
  | 'FUERA_TEMPORAL'
  | 'SALIDA_DEFINITIVA'
  | 'SALIDA_AUTOMATICA_NO_CONFIRMADA'

export const ETIQUETA_PERMANENCIA: Record<Permanencia, string> = {
  SIN_INGRESO: 'Sin ingreso',
  DENTRO: 'Dentro',
  FUERA_TEMPORAL: 'Fuera (salida temporal)',
  SALIDA_DEFINITIVA: 'Salió',
  SALIDA_AUTOMATICA_NO_CONFIRMADA: 'Salida automática sin confirmar',
}

/** Motivo y persona que autoriza un movimiento (N-48). */
export type AutorizacionResumen = {
  id: string
  tipo: string
  motivo: string
  autoriza: string
  hora_prevista_retorno: string | null
}

export type HechoResumen = {
  id: string
  tipo: string
  origen: 'QR' | 'MANUAL' | 'SISTEMA'
  fecha: string
  hora_observada: string | null
  registrada_en: string
  clasificacion: Clasificacion | null
  motivo_codigo: string | null
  nota: string | null
  motivo: string | null
  aula_id: string
  aula: string
  /** Movimientos (F10b): hecho del que depende, retraso del retorno y autorización. */
  relacionado_id?: string | null
  minutos_retraso?: number | null
  /** Solo en la salida automática (F10d): no tiene hora observada. */
  hora_programada?: string | null
  /** Lectura del escáner registrada sin conexión (N-196) y la hora del equipo. */
  diferido?: boolean
  hora_dispositivo?: string | null
  autorizacion?: AutorizacionResumen | null
}

export type ResultadoAsistencia = {
  resultado: ResultadoComando
  fecha: string
  estudiante: Pick<
    EstudianteResumen,
    'id' | 'codigo' | 'apellidos' | 'nombres' | 'aula' | 'proxima_aula'
  >
  /** Nulo cuando la presencia se fijó por regularización (no hay hecho de ingreso). */
  hecho: HechoResumen | null
  estado: { resultado_base: string; origen: string; clasificacion_final: string } | null
  /** REEMPLAZA_AUSENTE_MANUAL: el ingreso reemplazó un «Ausente» manual (Base §7.5). */
  advertencia?: string | null
  /** Solo con RECHAZADO (p. ej. suspensión activa): el intento quedó auditado, sin asistencia. */
  rechazo?: { codigo: string; mensaje: string } | null
  /** Solo en los movimientos: cómo queda el estudiante después del comando. */
  permanencia?: Permanencia | null
}

export type MotivoManual = { codigo: string; nombre: string }

export type EstadoAulaCierre =
  'LISTA' | 'CERRADA' | 'YA_CERRADA' | 'NO_LECTIVO' | 'ANTES_DE_HORA' | 'SIN_HORARIO'

export const ETIQUETA_ESTADO_CIERRE: Record<EstadoAulaCierre, string> = {
  LISTA: 'Lista para cerrar',
  CERRADA: 'Cerrada ahora',
  YA_CERRADA: 'Ya estaba cerrada',
  NO_LECTIVO: 'Día no lectivo',
  ANTES_DE_HORA: 'Todavía no (antes de entrada + tolerancia)',
  SIN_HORARIO: 'Sin horario configurado',
}

export type AulaCierre = {
  aula_id: string
  aula: string
  estado: EstadoAulaCierre
  con_ingreso: number
  sin_ingreso: number
  cierre: { id: string; hora_efectiva: string; faltas: number; presentes: number } | null
}

export type ResultadoCierreAulas = { fecha: string; aulas: AulaCierre[] }

export type ResultadoDeshacerCierre = AulaCierre & { revertidos: number }

export type ResultadoCierre = { fecha: string; alcance: AlcanceCierre; aulas: AulaCierre[] }

export type CierresPendientes = {
  fecha: string
  aulas: { aula_id: string; aula: string; sin_ingreso: number }[]
}

export type FilaRelacion = {
  estudiante_id: string
  codigo: string
  apellidos: string
  nombres: string
  documento: { tipo: string; numero: string } | null
  aula_id: string
  aula: string
  grado: number
  seccion: string
  estado: string
  origen: string | null
  ingreso: { hora: string | null; origen: string; registrada_en: string } | null
  salida: {
    hora: string | null
    tipo: string
    motivo: string | null
    hora_programada?: string | null
  } | null
  /** Nula para el docente (N-58). */
  permanencia?: Permanencia | null
}

export type RelacionDiaria = {
  fecha: string
  generado_en: string
  aulas: {
    aula_id: string
    aula: string
    grado: number
    seccion: string
    lectivo: boolean
    cerrada: boolean
  }[]
  filas: FilaRelacion[]
}
