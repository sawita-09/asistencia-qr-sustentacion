import type { DependenciasAsignacion } from '../../types/importaciones'

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

/** Lo que impide compensar una fila (N-39), en palabras. */
export function motivosBloqueo(d: DependenciasAsignacion): string[] {
  const motivos: string[] = []
  if (d.ingresos > 0) motivos.push(plural(d.ingresos, 'ingreso o salida', 'ingresos o salidas'))
  if (d.regularizaciones > 0)
    motivos.push(plural(d.regularizaciones, 'regularización', 'regularizaciones'))
  if (d.justificaciones > 0)
    motivos.push(plural(d.justificaciones, 'justificación', 'justificaciones'))
  if (d.meses_cerrados.length > 0)
    motivos.push(
      `${d.meses_cerrados.length === 1 ? 'Mes cerrado' : 'Meses cerrados'}: ${d.meses_cerrados.join(', ')}`,
    )
  if (d.movimiento_posterior) motivos.push('Cambio de aula o término posterior')
  return motivos
}
