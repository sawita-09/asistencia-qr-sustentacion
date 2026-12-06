import { Search, X } from 'lucide-react'
import type { ReactNode } from 'react'

import { Boton } from './Boton'
import { Campo } from './Campo'

type Props = {
  /** El buscador de estudiante, siempre primero (si la lista lo permite). */
  buscar?: {
    valor: string
    alCambiar: (valor: string) => void
    ayuda?: string
    /** Por defecto, «Buscar estudiante» con «Apellido, nombre o ID». */
    etiqueta?: string
    placeholder?: string
  }
  /** Los demás filtros (fecha, aula, estado…), en el orden de la pantalla. */
  children?: ReactNode
  /** Si hay algún filtro distinto del inicial: muestra «Quitar filtros». */
  hayFiltros: boolean
  alQuitar: () => void
  /** Qué se está viendo: «Mostrando 3 de 12 estudiantes». */
  resumen?: ReactNode
}

/**
 * La misma barra de filtros en todas las listas (bloque B de diseño, 05-12-2026: a las personas
 * mayores les cuesta encontrar y deshacer filtros). Siempre en el mismo orden: buscar, los
 * demás filtros, y abajo qué se está viendo y «Quitar filtros».
 */
export function BarraFiltros({ buscar, children, hayFiltros, alQuitar, resumen }: Props) {
  return (
    <section
      aria-label="Filtros"
      className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
    >
      <div className="grid items-start gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {buscar ? (
          <Campo
            etiqueta={buscar.etiqueta ?? 'Buscar estudiante'}
            icono={Search}
            type="search"
            placeholder={buscar.placeholder ?? 'Apellido, nombre o N.º de carnet'}
            value={buscar.valor}
            onChange={(e) => buscar.alCambiar(e.target.value)}
            ayuda={buscar.ayuda}
          />
        ) : null}
        {children}
      </div>
      {resumen || hayFiltros ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borde pt-3">
          <p className="text-sm text-texto" aria-live="polite">
            {resumen}
          </p>
          {hayFiltros ? (
            <Boton variante="secundario" onClick={alQuitar}>
              <X className="size-4" aria-hidden="true" />
              Quitar filtros
            </Boton>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
