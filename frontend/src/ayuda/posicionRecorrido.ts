/**
 * Dónde va la cajita del recorrido guiado (RF-AYU-03) para que nunca quede fuera de la
 * pantalla. Sin interfaz, para poder probarlo con medidas concretas.
 */
export type Rectangulo = { top: number; left: number; width: number; height: number }
export type Tamano = { ancho: number; alto: number }

/** Aire entre la cajita, el elemento señalado y los bordes de la pantalla. */
export const SEPARACION = 12

/**
 * Debajo del elemento si cabe; si no, encima; si no (un elemento alto: una lista, el
 * calendario), a su derecha o a su izquierda; y si tampoco hay sitio, pegada abajo y sobre
 * él. Siempre dentro de la pantalla. Sin elemento (`marco` nulo) devuelve null: la cajita va
 * al centro.
 */
export function posicionDeCaja(
  marco: Rectangulo | null,
  caja: Tamano,
  vista: Tamano,
): { top: number; left: number } | null {
  if (!marco) return null
  const topMaximo = Math.max(SEPARACION, vista.alto - caja.alto - SEPARACION)
  const leftMaximo = Math.max(SEPARACION, vista.ancho - caja.ancho - SEPARACION)
  const acotar = (top: number, left: number) => ({
    top: Math.min(Math.max(top, SEPARACION), topMaximo),
    left: Math.min(Math.max(left, SEPARACION), leftMaximo),
  })
  const debajo = marco.top + marco.height + SEPARACION
  if (debajo <= topMaximo) return acotar(debajo, marco.left)
  const encima = marco.top - SEPARACION - caja.alto
  if (encima >= SEPARACION) return acotar(encima, marco.left)
  const derecha = marco.left + marco.width + SEPARACION
  if (derecha <= leftMaximo) return acotar(marco.top, derecha)
  const izquierda = marco.left - SEPARACION - caja.ancho
  if (izquierda >= SEPARACION) return acotar(marco.top, izquierda)
  return acotar(topMaximo, marco.left)
}

/** El elemento se ve entero en la pantalla (no hay que desplazar para señalarlo). */
export function seVeEntero(r: { top: number; bottom: number }, altoVista: number): boolean {
  return r.top >= 0 && r.bottom <= altoVista
}
