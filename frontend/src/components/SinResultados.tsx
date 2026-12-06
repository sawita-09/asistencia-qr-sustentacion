import { X } from 'lucide-react'
import type { ReactNode } from 'react'

import { Boton } from './Boton'

type Props = {
  children: ReactNode
  /** Si la lista quedó vacía por los filtros: muestra «Quitar filtros» ahí mismo. */
  alQuitar?: (() => void) | null
}

/**
 * Lista vacía que orienta (aprobado por la responsable, 06-12-2026): además de decir que no hay
 * nada, ofrece quitar los filtros sin tener que buscar el botón en la barra de arriba.
 */
export function SinResultados({ children, alQuitar = null }: Props) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-borde bg-superficie p-6 text-center">
      <p className="text-sm text-texto-suave">{children}</p>
      {alQuitar ? (
        <Boton variante="secundario" onClick={alQuitar}>
          <X className="size-4" aria-hidden="true" />
          Quitar filtros
        </Boton>
      ) : null}
    </div>
  )
}
