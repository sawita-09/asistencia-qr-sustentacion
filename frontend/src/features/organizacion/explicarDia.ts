import { ETIQUETA_TIPO_CALENDARIO } from '../../types/organizacion'
import { fechaLegible } from './formato'

const ORIGEN_LEGIBLE: Record<string, string> = {
  EXCEPCION_AULA: 'un cambio registrado para esta aula',
  EXCEPCION_GRADO: 'un cambio registrado para su grado',
  EXCEPCION_INSTITUCION: 'un cambio registrado para todo el colegio',
}

/**
 * «¿Cómo queda un día?» en palabras simples (06-12-2026: «día lectivo (patrón semanal (lunes a
 * viernes))» no se entendía).
 */
export function explicarDia(d: {
  fecha: string
  lectivo: boolean
  origen: string
  tipo?: keyof typeof ETIQUETA_TIPO_CALENDARIO | null
}): string {
  const hay = d.lectivo ? 'hay clases' : 'no hay clases'
  if (d.origen === 'PATRON') {
    return `${fechaLegible(d.fecha)}: ${hay} (${d.lectivo ? 'día normal, de lunes a viernes' : 'fin de semana'}).`
  }
  const porque = ORIGEN_LEGIBLE[d.origen]
  const tipo = d.tipo ? `${ETIQUETA_TIPO_CALENDARIO[d.tipo].toLowerCase()}, ` : ''
  return `${fechaLegible(d.fecha)}: ${hay}${porque ? ` (${tipo}${porque})` : ''}.`
}
