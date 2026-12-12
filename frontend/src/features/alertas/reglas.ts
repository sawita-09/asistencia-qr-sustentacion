import { plural } from '../../lib/plural'
import type { Alerta, EstadoAlerta, NivelAlerta, ResultadoRecalculo } from '../../types/alertas'
import { ETIQUETA_CADUCIDAD, ETIQUETA_ESTADO_ALERTA } from '../../types/alertas'
import { instanteLegible } from '../organizacion/formato'
import { porcentajeLegible } from '../reportes/formato'

export const TONO_ESTADO: Record<EstadoAlerta, 'aviso' | 'exito' | 'neutro'> = {
  ABIERTA: 'aviso',
  REVISADA: 'exito',
  DESCARTADA: 'neutro',
  CADUCADA: 'neutro',
}

export const TONO_NIVEL: Record<NivelAlerta, 'peligro' | 'aviso'> = {
  ALTA: 'peligro',
  MEDIA: 'aviso',
}

/** «4 de 10 (40,0 %)». */
export function fraccionLegible(x: number, n: number): string {
  if (n <= 0) return 'sin datos'
  return `${x} de ${n} (${porcentajeLegible((100 * x) / n)})`
}

/** Cuántas veces pasaría por azar, en las mismas palabras que la explicación (N-204). */
export function azarLegible(cola: number | null | undefined): string {
  if (cola === null || cola === undefined) return 'no se puede estimar'
  if (cola >= 0.5) return 'más de la mitad de las veces'
  if (cola <= 0 || 1 / cola > 1_000_000) return 'menos de 1 vez en un millón'
  return `alrededor de 1 vez de cada ${Math.round(1 / cola)}`
}

/** «2,8» (una decimal, coma). */
export function decimalLegible(valor: number): string {
  return valor.toFixed(1).replace('.', ',')
}

export function nombreSujeto(a: Alerta): string {
  return a.estudiante ? `${a.estudiante.apellidos}, ${a.estudiante.nombres}` : a.aula.nombre
}

/** «Revisada el 29/10/2026 21:00 por Auxiliar Uno: Se citó a la familia». */
export function describirCierre(a: Alerta): string | null {
  if (!a.cerrada_en) return null
  let texto = `${ETIQUETA_ESTADO_ALERTA[a.estado]} el ${instanteLegible(a.cerrada_en)}`
  if (a.cerrada_por) texto += ` por ${a.cerrada_por}`
  if (a.estado === 'CADUCADA' && a.motivo_caducidad) {
    texto += `: ${ETIQUETA_CADUCIDAD[a.motivo_caducidad]}`
  } else if (a.nota || a.motivo) {
    texto += `: ${a.nota ?? a.motivo}`
  }
  return texto
}

export function resumenRecalculo(r: ResultadoRecalculo): string {
  if (r.estado === 'OMITIDA') return 'Las alertas están desactivadas: no se calculó nada.'
  if (r.estado === 'FALLO') {
    const causa = (r.error ?? 'error desconocido').replace(/\.$/, '')
    return `El cálculo no terminó y las alertas quedan como estaban: ${causa}.`
  }
  return `Cálculo hecho: ${plural(r.nuevas, 'alerta nueva', 'alertas nuevas')}, ${plural(
    r.actualizadas,
    'actualizada',
    'actualizadas',
  )} y ${plural(r.caducadas, 'caducada', 'caducadas')}.`
}
