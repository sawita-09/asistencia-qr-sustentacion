import { capituloDeRuta } from './indice'
import type { PasoRecorrido } from './recorridos'

/**
 * Recorridos por pantalla (N-188, nivel 2): solo en las pantallas clave, a demanda desde el
 * «?». Las anclas son `pantalla:<capítulo>:<zona>` dentro de la propia página.
 */
export const RECORRIDOS_PANTALLA: Record<string, readonly PasoRecorrido[]> = {}

/** Pasos del recorrido de la pantalla en la que se está, si la tiene. */
export function recorridoDePantalla(pathname: string): readonly PasoRecorrido[] | undefined {
  const capitulo = capituloDeRuta(pathname)
  return capitulo ? RECORRIDOS_PANTALLA[capitulo.id] : undefined
}
