import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { EstudianteResumen } from '../../types/estudiantes'
import { textoAula } from './aula'

type Props = {
  elegido: EstudianteResumen | null
  alElegir: (estudiante: EstudianteResumen) => void
  /** La pantalla empieza en el buscador (N-186: Movimientos). */
  focoInicial?: boolean
}

/** Búsqueda rápida de un estudiante (nombres, ID o documento) para elegirlo en un formulario. */
export function BuscadorEstudiante({ elegido, alElegir, focoInicial = false }: Props) {
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')

  useEffect(() => {
    const espera = window.setTimeout(() => setBuscar(texto.trim()), 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  const resultados = useConsulta(`buscador:${buscar}`, (senal) =>
    buscar.length >= 2
      ? servicioEstudiantes.buscar({ buscar, limite: 8, desplazamiento: 0 }, senal)
      : Promise.resolve(null),
  )

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4">
      <Campo
        etiqueta="Estudiante"
        type="search"
        icono={Search}
        placeholder="Apellidos, nombres, N.º de carnet o documento"
        autoFocus={focoInicial}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
      />
      {resultados.error ? <Aviso tipo="error">{resultados.error}</Aviso> : null}
      {resultados.datos && resultados.datos.filas.length > 0 ? (
        <ul className="divide-y divide-borde rounded-md border border-borde">
          {resultados.datos.filas.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => alElegir(e)}
                aria-pressed={elegido?.id === e.id}
                className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-fondo ${
                  elegido?.id === e.id ? 'bg-primario-suave' : ''
                }`}
              >
                <span className="font-medium text-texto">
                  {e.apellidos}, {e.nombres}
                </span>
                <span className="text-xs text-texto-suave">
                  {e.codigo} · {textoAula(e)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : resultados.datos ? (
        <p className="text-sm text-texto-suave">Sin coincidencias.</p>
      ) : null}
    </section>
  )
}
