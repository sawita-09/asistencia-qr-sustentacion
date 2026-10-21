/** Reglas puras del alcance de una excepción (institución, grado o aula). */
import { ETIQUETA_ALCANCE, type Alcance } from '../../types/organizacion'

export type ValorAlcance = { alcance: Alcance; grado: string; aula_id: string }

export const ALCANCE_INICIAL: ValorAlcance = { alcance: 'INSTITUCION', grado: '1', aula_id: '' }

export function validarAlcance(v: ValorAlcance): string | null {
  if (v.alcance === 'AULA' && !v.aula_id) return 'Elige el aula.'
  return null
}

/** Objetivo del alcance tal como lo espera la API. */
export function objetivoDeAlcance(v: ValorAlcance): {
  grado: number | null
  aula_id: string | null
} {
  return {
    grado: v.alcance === 'GRADO' ? Number(v.grado) : null,
    aula_id: v.alcance === 'AULA' ? v.aula_id : null,
  }
}

export function describirObjetivo(e: {
  alcance: string
  grado: number | null
  aula: string | null
}) {
  if (e.alcance === 'GRADO') return `${e.grado}.º grado`
  if (e.alcance === 'AULA') return `Aula ${e.aula ?? ''}`
  return ETIQUETA_ALCANCE.INSTITUCION
}
