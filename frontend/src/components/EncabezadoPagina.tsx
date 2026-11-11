import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/**
 * Encabezado común de las pantallas (maquetas de la usuaria, 10-11-2026): ícono en un recuadro,
 * título, una insignia opcional al lado («8 abiertas»), la explicación debajo y las acciones a
 * la derecha. El nombre accesible del título es solo el texto.
 */
export function EncabezadoPagina({
  Icono,
  titulo,
  insignia,
  descripcion,
  acciones,
}: {
  Icono: LucideIcon
  titulo: string
  insignia?: ReactNode
  descripcion?: ReactNode
  acciones?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="mt-0.5 hidden size-11 shrink-0 items-center justify-center rounded-xl bg-primario-suave text-primario sm:inline-flex"
        >
          <Icono className="size-6" />
        </span>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="text-2xl font-semibold text-texto">{titulo}</h1>
            {insignia}
          </div>
          {descripcion ? <p className="mt-1 text-sm text-texto-suave">{descripcion}</p> : null}
        </div>
      </div>
      {acciones ? <div className="flex shrink-0 flex-wrap gap-2 self-start">{acciones}</div> : null}
    </div>
  )
}

/** Título de una sección de la pantalla con su total a la derecha («Alertas para revisar · 8»). */
export function TituloSeccion({
  titulo,
  total,
  id,
}: {
  titulo: string
  total?: ReactNode
  id?: string
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-base font-semibold text-texto">
        {titulo}
      </h2>
      {total !== undefined ? <p className="text-xs text-texto-suave">{total}</p> : null}
    </div>
  )
}
