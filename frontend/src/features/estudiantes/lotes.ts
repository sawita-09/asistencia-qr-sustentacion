import { plural } from '../../lib/plural'
import type { DependenciasAsignacion } from '../../types/importaciones'

/** Lo que impide compensar una fila (N-39), en palabras. */
export function motivosBloqueo(d: DependenciasAsignacion): string[] {
  const motivos: string[] = []
  if (d.ingresos > 0) motivos.push(plural(d.ingresos, 'ingreso o salida', 'ingresos o salidas'))
  const anulados = d.ingresos_anulados ?? 0
  if (anulados > 0)
    motivos.push(
      plural(anulados, 'registro de asistencia anulado', 'registros de asistencia anulados'),
    )
  if (d.regularizaciones > 0)
    motivos.push(
      plural(d.regularizaciones, 'corrección de asistencia', 'correcciones de asistencia'),
    )
  if (d.justificaciones > 0)
    motivos.push(plural(d.justificaciones, 'justificación', 'justificaciones'))
  if (d.meses_cerrados.length > 0)
    motivos.push(
      `${d.meses_cerrados.length === 1 ? 'Mes cerrado' : 'Meses cerrados'}: ${d.meses_cerrados.join(', ')}`,
    )
  if (d.movimiento_posterior) motivos.push('Cambio de aula o término posterior')
  return motivos
}
