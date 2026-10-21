import type { EstudianteResumen } from '../../types/estudiantes'
import { fechaLegible } from '../organizacion/formato'

/** «5.º C», «5.º C desde el 20 oct 2026» (fecha efectiva futura) o «Sin aula». */
export function textoAula(estudiante: Pick<EstudianteResumen, 'aula' | 'proxima_aula'>): string {
  if (estudiante.aula) return estudiante.aula.nombre
  if (estudiante.proxima_aula) {
    return `${estudiante.proxima_aula.nombre} desde el ${fechaLegible(estudiante.proxima_aula.desde)}`
  }
  return 'Sin aula'
}
