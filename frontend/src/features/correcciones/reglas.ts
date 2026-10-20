/**
 * Reglas de presentación de las correcciones (solo interfaz: la precedencia
 * real de la Base §7.5 la decide el servidor y aquí solo se anticipa qué
 * acciones tiene sentido ofrecer).
 */
import type { DiaEstudiante, HechoDia, Suspension } from '../../types/correcciones'

/** Máximo de fechas por justificación (lo valida también el servidor). */
export const MAXIMO_FECHAS = 120

/** Todas las fechas de calendario de [desde, hasta], inclusivas; el servidor omite las no exigibles. */
export function fechasDelRango(desde: string, hasta: string): string[] {
  const inicio = Date.parse(`${desde}T12:00:00Z`)
  const fin = Date.parse(`${hasta}T12:00:00Z`)
  if (Number.isNaN(inicio) || Number.isNaN(fin) || fin < inicio) return []
  const fechas: string[] = []
  for (let t = inicio; t <= fin && fechas.length <= MAXIMO_FECHAS; t += 86_400_000) {
    fechas.push(new Date(t).toISOString().slice(0, 10))
  }
  return fechas
}

/** El ingreso o presencia confirmada vigente (no anulado) del día. */
export function ingresoVigente(dia: DiaEstudiante): HechoDia | null {
  return (
    dia.hechos.find(
      (h) => (h.tipo === 'INGRESO' || h.tipo === 'PRESENCIA_CONFIRMADA') && !h.anulado_en,
    ) ?? null
  )
}

/** Hechos vigentes que se anularían junto con el ingreso (su salida). */
export function dependientesVigentes(dia: DiaEstudiante, ingreso: HechoDia): HechoDia[] {
  return dia.hechos.filter((h) => h.relacionado_id === ingreso.id && !h.anulado_en)
}

export type AccionesDia = {
  regularizar: boolean
  confirmarPresencia: boolean
  anular: HechoDia | null
  /** Por qué no se puede corregir el día (o null). */
  bloqueo: string | null
}

export function accionesDisponibles(dia: DiaEstudiante): AccionesDia {
  if (!dia.con_asignacion) {
    return {
      regularizar: false,
      confirmarPresencia: false,
      anular: null,
      bloqueo: 'Ese día el estudiante no tenía aula asignada: no se le exige asistencia.',
    }
  }
  if (!dia.lectivo) {
    return {
      regularizar: false,
      confirmarPresencia: false,
      anular: null,
      bloqueo: 'Ese día no hubo clases para su aula.',
    }
  }
  const ingreso = ingresoVigente(dia)
  const presenciaRegularizada =
    dia.estado?.origen === 'REGULARIZACION' &&
    (dia.estado.resultado_base === 'PUNTUAL' || dia.estado.resultado_base === 'TARDANZA')
  return {
    regularizar: true,
    confirmarPresencia: !ingreso && !presenciaRegularizada,
    anular: ingreso,
    bloqueo: null,
  }
}

export type Tono = 'neutro' | 'primario' | 'exito' | 'aviso' | 'peligro'

export function tonoClasificacion(clasificacion: string | null | undefined): Tono {
  switch (clasificacion) {
    case 'PUNTUAL':
      return 'exito'
    case 'TARDANZA':
      return 'aviso'
    case 'FALTA':
      return 'peligro'
    case 'JUSTIFICADA':
    case 'TARDANZA_JUSTIFICADA':
      return 'primario'
    default:
      return 'neutro'
  }
}

/** «16 mar. 2026», o «del 16 mar. al 20 mar. (5 días)» si son muchas. */
export function resumenFechas(fechas: string[], legible: (f: string) => string): string {
  if (fechas.length <= 3) return fechas.map(legible).join(', ')
  return `del ${legible(fechas[0]!)} al ${legible(fechas[fechas.length - 1]!)} (${fechas.length} días)`
}

export type EstadoSuspension = 'VIGENTE' | 'PROGRAMADA' | 'TERMINADA' | 'LEVANTADA' | 'ANULADA'

export const ETIQUETA_SUSPENSION: Record<EstadoSuspension, string> = {
  VIGENTE: 'Vigente',
  PROGRAMADA: 'Programada',
  TERMINADA: 'Terminada',
  LEVANTADA: 'Levantada',
  ANULADA: 'Anulada (levantada desde el inicio)',
}

/** Estado visible de una suspensión en una fecha (aaaa-mm-dd). */
export function estadoSuspension(
  s: Pick<Suspension, 'desde' | 'hasta_efectivo' | 'levantada_desde'>,
  hoy: string,
): EstadoSuspension {
  if (s.levantada_desde && s.hasta_efectivo < s.desde) return 'ANULADA'
  if (hoy >= s.desde && hoy <= s.hasta_efectivo) return 'VIGENTE'
  if (hoy < s.desde) return 'PROGRAMADA'
  return s.levantada_desde ? 'LEVANTADA' : 'TERMINADA'
}
