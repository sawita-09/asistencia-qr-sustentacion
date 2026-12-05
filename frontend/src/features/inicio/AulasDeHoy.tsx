import { ChevronRight } from 'lucide-react'
import { Link } from 'react-router'

import { marcaAula, type MisAulas } from '../../hooks/useMisAulas'
import { plural } from '../../lib/plural'
import type { Aula } from '../../types/organizacion'

type Props = {
  aulas: readonly Aula[]
  /** Cuántos llegaron hoy en cada aula (administrador y auxiliar); sin dato, solo el nombre. */
  llegaron?: ReadonlyMap<string, number>
  misAulas: MisAulas | null
}

/**
 * «Asistencia de hoy por aula» (idea de la responsable, 05-12-2026): un botón grande por aula,
 * agrupados por grado; al tocarlo se abre la Relación diaria de hoy de esa aula. La docente ve
 * solo las suyas (useAulas).
 */
export function AulasDeHoy({ aulas, llegaron, misAulas }: Props) {
  if (aulas.length === 0) return null
  const grados = [...new Set(aulas.map((a) => a.grado))].sort((x, y) => x - y)
  return (
    <section
      aria-labelledby="titulo-aulas-hoy"
      className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4"
    >
      <div>
        <h2 id="titulo-aulas-hoy" className="text-base font-semibold text-texto">
          Asistencia de hoy por aula
        </h2>
        <p className="text-sm text-texto-suave">Toca un aula para ver quién vino y quién no.</p>
      </div>
      {/* Un grado por columna, en tercios como las tarjetas de arriba. */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {grados.map((grado) => (
          <div key={grado} className="flex flex-col gap-2">
            <p className="text-sm font-semibold text-texto-suave">{grado}.º grado</p>
            <ul className="flex flex-wrap gap-2">
              {aulas
                .filter((a) => a.grado === grado)
                .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'))
                .map((aula) => {
                  const cuantos = llegaron?.get(aula.id)
                  const marca = marcaAula(aula.id, misAulas).replace(' · ', '')
                  return (
                    <li key={aula.id}>
                      <Link
                        to={`/asistencia/relacion?aula=${aula.id}`}
                        className="flex min-h-12 items-center gap-3 rounded-lg border border-borde bg-fondo px-4 py-2 hover:border-primario hover:bg-primario-suave"
                      >
                        <span className="flex flex-col">
                          <span className="text-base font-semibold text-texto">{aula.nombre}</span>
                          {cuantos !== undefined ? (
                            <span className="text-sm text-texto-suave">
                              {plural(cuantos, 'llegó', 'llegaron')}
                            </span>
                          ) : marca ? (
                            <span className="text-sm text-texto-suave">{marca}</span>
                          ) : null}
                        </span>
                        <ChevronRight className="size-4 text-texto-suave" aria-hidden="true" />
                      </Link>
                    </li>
                  )
                })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}
