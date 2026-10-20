/** Meses de un año escolar para elegir en pantalla (solo presentación). */

const NOMBRE_MES = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** «2026-09-01» → «septiembre de 2026» con mayúscula inicial. */
export function nombreMes(mes: string): string {
  const texto = NOMBRE_MES.format(new Date(`${mes.slice(0, 7)}-01T12:00:00Z`))
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** Primer día (aaaa-mm-01) de cada mes que toca el año escolar. */
export function mesesDelAnio(anio: { inicio: string; fin: string }): string[] {
  const meses: string[] = []
  let [a, m] = anio.inicio.split('-').map(Number) as [number, number]
  const [af, mf] = anio.fin.split('-').map(Number) as [number, number]
  while (a < af || (a === af && m <= mf)) {
    meses.push(`${a}-${String(m).padStart(2, '0')}-01`)
    m += 1
    if (m > 12) {
      m = 1
      a += 1
    }
  }
  return meses
}

/** El último mes ya terminado del año (lo que normalmente se cierra); si no hay, el primero. */
export function mesPorDefecto(anio: { inicio: string; fin: string }, hoy: string): string {
  const actual = `${hoy.slice(0, 7)}-01`
  const terminados = mesesDelAnio(anio).filter((m) => m < actual)
  return terminados[terminados.length - 1] ?? mesesDelAnio(anio)[0] ?? actual
}
