/**
 * Reglas de presentación de los movimientos (solo interfaz: la máquina de
 * estados de la Base §7.10 la aplica el servidor; aquí se anticipa qué acciones
 * tiene sentido ofrecer para no mostrar botones que siempre fallarían).
 */
import type { Permanencia } from '../../types/asistencia'
import type { DiaEstudiante, HechoDia } from '../../types/correcciones'

export type AccionMovimiento = 'TEMPORAL' | 'ANTICIPADA' | 'RETORNO' | 'CONVERTIR' | 'REINGRESO'

export type AccionesMovimiento = {
  permanencia: Permanencia
  acciones: AccionMovimiento[]
  /** La salida que se puede convertir en definitiva (temporal sin retorno o manual de C1). */
  convertible: HechoDia | null
  /** El último movimiento vigente: el único que se puede anular (N-57). */
  anulable: HechoDia | null
  /** Por qué no se puede registrar nada (o null). */
  bloqueo: string | null
}

const INGRESOS = ['INGRESO', 'PRESENCIA_CONFIRMADA']

/** El último hecho vigente del día, en el orden en que se registró. */
export function ultimoVigente(dia: DiaEstudiante): HechoDia | null {
  const vigentes = dia.hechos.filter((h) => !h.anulado_en)
  return vigentes.reduce<HechoDia | null>(
    (ultimo, h) => (ultimo === null || h.registrada_en >= ultimo.registrada_en ? h : ultimo),
    null,
  )
}

export function accionesMovimiento(dia: DiaEstudiante): AccionesMovimiento {
  const permanencia = dia.permanencia ?? 'SIN_INGRESO'
  const ultimo = ultimoVigente(dia)
  const anulable = ultimo && !INGRESOS.includes(ultimo.tipo) ? ultimo : null
  const base = { permanencia, acciones: [], convertible: null, anulable, bloqueo: null }
  if (!dia.con_asignacion) {
    return { ...base, anulable: null, bloqueo: 'Ese día el estudiante no tenía aula asignada.' }
  }
  if (!dia.lectivo) {
    return { ...base, anulable: null, bloqueo: 'Ese día no hubo clases para su aula.' }
  }
  switch (permanencia) {
    case 'DENTRO':
      return { ...base, acciones: ['TEMPORAL', 'ANTICIPADA'] }
    case 'FUERA_TEMPORAL':
      return { ...base, acciones: ['RETORNO', 'CONVERTIR'], convertible: ultimo }
    case 'SALIDA_DEFINITIVA': {
      // N-50: una salida manual (de C1) todavía puede pasar a anticipada; el servidor
      // comprueba que haya sido antes de la hora de salida.
      const manual = ultimo?.tipo === 'SALIDA_MANUAL' ? ultimo : null
      return {
        ...base,
        acciones: manual ? ['REINGRESO', 'CONVERTIR'] : ['REINGRESO'],
        convertible: manual,
      }
    }
    case 'SIN_INGRESO':
      return {
        ...base,
        bloqueo:
          'No tiene ingreso registrado ese día: regístralo primero con el escáner o en Registro manual.',
      }
    default:
      return base
  }
}

/** «Retraso de 1 h 05 min», «Aún no vence» o «Sin retorno» (fecha pasada). */
export function textoRetraso(minutos: number | null): string {
  if (minutos === null) return 'Sin retorno registrado'
  if (minutos <= 0) return 'Aún no vence'
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  return horas > 0
    ? `Retraso de ${horas} h ${String(resto).padStart(2, '0')} min`
    : `Retraso de ${resto} min`
}
