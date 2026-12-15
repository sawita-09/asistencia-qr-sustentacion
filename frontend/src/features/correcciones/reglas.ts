/**
 * Reglas de presentación de las correcciones (solo interfaz: la precedencia
 * real de la Base §7.5 la decide el servidor y aquí solo se anticipa qué
 * acciones tiene sentido ofrecer).
 */
import type { CasoRevision, DiaEstudiante, HechoDia, Suspension } from '../../types/correcciones'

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

/** Hechos vigentes que se anularían junto con el ingreso: todos los movimientos del día (N-57). */
export function dependientesVigentes(dia: DiaEstudiante, ingreso: HechoDia): HechoDia[] {
  return dia.hechos.filter(
    (h) =>
      h.id !== ingreso.id &&
      !h.anulado_en &&
      h.tipo !== 'INGRESO' &&
      h.tipo !== 'PRESENCIA_CONFIRMADA',
  )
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

const TIPO_EXCEPCION: Record<string, string> = {
  NO_LECTIVO: 'día sin clases',
  JORNADA_ESPECIAL: 'jornada especial',
}

/** Qué pasó en un caso en revisión, a partir de sus referencias (solo presentación). */
export function describirCaso(caso: CasoRevision, legible: (f: string) => string): string {
  const ref = caso.referencias
  switch (caso.tipo) {
    case 'INCORPORACION_RETROACTIVA':
      return `Se incorporó al aula con fecha ${caso.desde ? legible(caso.desde) : '—'} y el aula ya tenía registros hasta el ${caso.hasta ? legible(caso.hasta) : '—'}. No se crearon faltas ni presencias para esos días.`
    case 'SUSPENSION_RETROACTIVA': {
      const fechas = Array.isArray(ref.fechas) ? (ref.fechas as string[]) : []
      return `La suspensión abarca días con asistencia ya registrada (${fechas.map(legible).join(', ')}). No se cambió nada.`
    }
    case 'CAMBIO_CALENDARIO': {
      const excepcion = (ref.excepcion ?? {}) as { tipo?: string; fecha?: string }
      const aulas = Array.isArray(ref.aulas) ? (ref.aulas as { aula: string }[]) : []
      const accion = ref.accion === 'ELIMINAR' ? 'Se eliminó' : 'Se registró'
      const tipo = TIPO_EXCEPCION[excepcion.tipo ?? ''] ?? excepcion.tipo ?? 'una excepción'
      return `${accion} «${tipo}» para el ${excepcion.fecha ? legible(excepcion.fecha) : '—'} y ya había registros en ${aulas.map((a) => a.aula).join(', ')}. No se recalculó nada.`
    }
    case 'CAMBIO_HORARIO': {
      // Hallazgo 36: el horario especial no reclasifica lo ya registrado; quien revisa necesita
      // saber a quiénes mirar.
      const estudiantes = Array.isArray(ref.estudiantes)
        ? (ref.estudiantes as {
            apellidos: string
            nombres: string
            aula: string
            hora?: string | null
          }[])
        : []
      const horario = (ref.horario ?? {}) as { entrada?: string; tolerancia_minutos?: number }
      const entrada = horario.entrada
        ? ` (entrada ${horario.entrada.slice(0, 5)}${horario.tolerancia_minutos ? ` con ${horario.tolerancia_minutos} min de tolerancia` : ''})`
        : ''
      const nombres = estudiantes
        .slice(0, 10)
        .map(
          (e) =>
            `${e.apellidos}, ${e.nombres} (${e.aula}${e.hora ? `, llegó ${e.hora.slice(0, 5)}` : ''})`,
        )
      const mas = estudiantes.length > 10 ? ` y ${estudiantes.length - 10} más` : ''
      return `Se registró un horario especial para el ${caso.desde ? legible(caso.desde) : '—'}${entrada} cuando ya había ${estudiantes.length === 1 ? '1 ingreso' : `${estudiantes.length} ingresos`}. No se cambió su puntualidad: revisa si hay que corregirla. Afectados: ${nombres.join('; ')}${mas}.`
    }
    case 'SALIDA_AUTOMATICA_INCIERTA': {
      // Sin el día y el motivo, quien revisa no sabe qué mirar (revisión del 12-12-2026).
      const motivo = typeof ref.motivo === 'string' ? ` ${ref.motivo}` : ''
      return `No se le registró la salida automática del ${caso.desde ? legible(caso.desde) : '—'}.${motivo} Revisa sus registros de ese día y registra la salida si corresponde.`
    }
    default:
      return ''
  }
}
