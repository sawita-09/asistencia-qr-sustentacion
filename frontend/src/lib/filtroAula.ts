/**
 * El valor de `BotonesAula` ('' = todas · 'g:1' = un grado · 'a:<id>' = un aula) a partir del
 * grado y el aula que guardan las pantallas por separado, y al revés.
 */
export function valorAula(grado: string, aulaId: string): string {
  if (aulaId) return `a:${aulaId}`
  return grado ? `g:${grado}` : ''
}

export function leerValorAula(valor: string): { grado: string; aulaId: string } {
  return {
    grado: valor.startsWith('g:') ? valor.slice(2) : '',
    aulaId: valor.startsWith('a:') ? valor.slice(2) : '',
  }
}

/**
 * Las aulas que solo se conocen por su nombre («1.º A», de las filas de una lista) en la forma
 * que piden los botones: el grado sale del número del nombre.
 */
export function aulasPorNombre(
  nombres: readonly string[],
): { id: string; nombre: string; grado: number }[] {
  return nombres.map((nombre) => ({ id: nombre, nombre, grado: Number.parseInt(nombre, 10) || 0 }))
}
