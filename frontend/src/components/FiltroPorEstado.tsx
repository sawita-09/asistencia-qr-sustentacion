/** Una opción del filtro: `cantidad` se muestra al lado del texto. */
export type OpcionFiltro = { valor: string; texto: string; cantidad?: number }

/**
 * Botones para filtrar una lista por estado («Todos», «Falta», «Tardanza»…), como en las
 * maquetas de la usuaria (W16, W17). Uno solo está marcado (`aria-pressed`).
 */
export function FiltroPorEstado({
  etiqueta,
  opciones,
  valor,
  alCambiar,
}: {
  etiqueta: string
  opciones: readonly OpcionFiltro[]
  valor: string
  alCambiar: (valor: string) => void
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex flex-col gap-1.5">
      <p aria-hidden="true" className="text-sm font-medium text-texto">
        {etiqueta}
      </p>
      <div className="flex flex-wrap gap-2">
        {opciones.map((opcion) => {
          const elegido = opcion.valor === valor
          return (
            <button
              key={opcion.valor}
              type="button"
              aria-pressed={elegido}
              onClick={() => alCambiar(opcion.valor)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium ${
                elegido
                  ? 'border-primario bg-primario text-sobre-primario'
                  : 'border-borde bg-superficie text-texto hover:bg-primario-suave'
              }`}
            >
              {opcion.texto}
              {/* El espacio separa el número en el nombre accesible («Falta 3»). */}
              {opcion.cantidad !== undefined ? ' ' : null}
              {opcion.cantidad !== undefined ? (
                <span
                  className={`rounded-full px-1.5 text-xs ${
                    elegido ? 'bg-sobre-primario/20' : 'bg-fondo text-texto-suave'
                  }`}
                >
                  {opcion.cantidad}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
