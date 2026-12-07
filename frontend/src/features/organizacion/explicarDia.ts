import { fechaEnPalabras } from '../../lib/fechaEnPalabras'
import {
  ETIQUETA_CATEGORIA_CORTA,
  ETIQUETA_TIPO_CALENDARIO,
  type DiaEscolar,
  type ExcepcionCalendario,
} from '../../types/organizacion'
import { horaCorta } from './formato'

const PARA_QUIEN: Record<string, string> = {
  EXCEPCION_AULA: 'solo para esta aula',
  EXCEPCION_GRADO: 'para todo su grado',
  EXCEPCION_INSTITUCION: 'para todo el colegio',
}

export type DiaExplicado = { hay: boolean; titular: string; detalle: string }

/**
 * «¿Hay clases ese día?» en palabras simples (07-12-2026, aprobado por la responsable):
 * «Martes, 8 de diciembre de 2026: NO hay clases.» + «Feriado (…), para todo el colegio.».
 * Antes: «día lectivo (patrón semanal (lunes a viernes))», que no se entendía. `excepcion` es la
 * del calendario que decidió el día, si se conoce (trae la categoría y el motivo).
 */
export function explicarDia(
  d: Pick<DiaEscolar, 'fecha' | 'lectivo' | 'origen' | 'tipo' | 'hora_interrupcion'>,
  excepcion?: Pick<ExcepcionCalendario, 'categoria' | 'motivo'> | null,
): DiaExplicado {
  const titular = `${fechaEnPalabras(d.fecha) ?? d.fecha}: ${d.lectivo ? 'SÍ' : 'NO'} hay clases.`
  if (d.origen === 'PATRON') {
    return {
      hay: d.lectivo,
      titular,
      detalle: d.lectivo
        ? 'Es un día normal de clases: no tiene feriados ni cambios registrados.'
        : 'Es fin de semana.',
    }
  }
  const que = excepcion?.categoria
    ? ETIQUETA_CATEGORIA_CORTA[excepcion.categoria]
    : d.tipo
      ? ETIQUETA_TIPO_CALENDARIO[d.tipo]
      : 'Cambio registrado'
  const hora =
    d.tipo === 'INTERRUPCION' && d.hora_interrupcion
      ? ` desde las ${horaCorta(d.hora_interrupcion)}`
      : ''
  const motivo = excepcion?.motivo ? ` («${excepcion.motivo}»)` : ''
  const quien = PARA_QUIEN[d.origen] ? `, ${PARA_QUIEN[d.origen]}` : ''
  return { hay: d.lectivo, titular, detalle: `${que}${hora}${motivo}${quien}.` }
}
