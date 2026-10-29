import type { PasoRecorrido } from './recorridos'

type Props = {
  pasos: readonly PasoRecorrido[]
  alTerminar: () => void
  alCerrar: () => void
  /** Antes de señalar un paso del menú (en el celular lo abre); al terminar lo cierra. */
  alNecesitarMenu?: (abierto: boolean) => void
}

/** Cajita paso a paso con una capa oscura que deja ver el elemento señalado. */
export function RecorridoGuiado({ pasos }: Props) {
  return <div>{pasos.length}</div>
}
