/** Formato de las estadísticas (solo presentación). */

/** 83.3 → «83,3 %»; nulo → «Sin días evaluables» (RF-REP-06). */
export function porcentajeLegible(porcentaje: number | null): string {
  return porcentaje === null
    ? 'Sin días evaluables'
    : `${porcentaje.toFixed(1).replace('.', ',')} %`
}

/** Primer y último día del mes de una fecha aaaa-mm-dd. */
export function rangoDelMes(fecha: string): { desde: string; hasta: string } {
  const [a, m] = fecha.split('-').map(Number) as [number, number]
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate()
  const mm = String(m).padStart(2, '0')
  return { desde: `${a}-${mm}-01`, hasta: `${a}-${mm}-${String(ultimo).padStart(2, '0')}` }
}
