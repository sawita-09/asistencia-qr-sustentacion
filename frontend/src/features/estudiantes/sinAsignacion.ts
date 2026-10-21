import type { EstudianteSinAsignacion, SituacionSinAsignacion } from '../../types/estudiantes'
import { fechaLegible } from '../organizacion/formato'

export const ETIQUETA_SITUACION: Record<SituacionSinAsignacion, string> = {
  AUN_NO_ASIGNADO: 'Aún no asignado',
  ASIGNACION_TERMINADA: 'Asignación terminada',
}

/** Situación con su causa: «Asignación terminada: Retiro». */
export function textoSituacion(fila: EstudianteSinAsignacion): string {
  const base = ETIQUETA_SITUACION[fila.situacion]
  return fila.causa_descripcion ? `${base}: ${fila.causa_descripcion}` : base
}

export function textoUltimaAula(fila: EstudianteSinAsignacion): string {
  const aula = fila.ultima_aula
  return aula
    ? `${aula.nombre} · ${aula.anio} (hasta el ${fechaLegible(aula.hasta)})`
    : 'Sin aula anterior registrada'
}
