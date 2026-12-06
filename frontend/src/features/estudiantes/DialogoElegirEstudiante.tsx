import { Search } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Dialogo } from '../../components/Dialogo'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { EstudianteResumen } from '../../types/estudiantes'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { textoAula } from './aula'
import { useAulas } from './useAulas'

/**
 * Elegir a un estudiante sin saber su nombre exacto (pedido de la usuaria, 10-11-2026): se
 * elige el aula y se toca a quien corresponda; también se puede escribir el nombre o el ID.
 */
export function DialogoElegirEstudiante({
  titulo,
  abierto,
  alCerrar,
  alElegir,
}: {
  titulo: string
  abierto: boolean
  alCerrar: () => void
  alElegir: (estudiante: EstudianteResumen) => void
}) {
  const anio = useAnioElegido()
  const aulas = useAulas(anio.elegido?.id ?? null)
  const [aulaId, setAulaId] = useState('')
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  useEffect(() => {
    const espera = window.setTimeout(() => setBuscar(texto.trim()), 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  const hayFiltro = aulaId !== '' || buscar.length >= 2
  const lista = useConsulta(`elegir-estudiante:${aulaId}|${buscar}`, (senal) =>
    abierto && hayFiltro
      ? servicioEstudiantes.buscar(
          {
            aula_id: aulaId || undefined,
            buscar: buscar.length >= 2 ? buscar : undefined,
            limite: 100,
            desplazamiento: 0,
          },
          senal,
        )
      : Promise.resolve(null),
  )
  const filas = lista.datos?.filas ?? []

  return (
    <Dialogo abierto={abierto} titulo={titulo} alCerrar={alCerrar}>
      <div className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
          <Campo
            etiqueta="O busca por nombre o N.º de carnet"
            icono={Search}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            autoComplete="off"
          />
        </div>
        {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
        {!hayFiltro ? (
          <p className="text-sm text-texto-suave">Elige un aula o escribe al menos dos letras.</p>
        ) : lista.cargando && !lista.datos ? (
          <Cargando texto="Cargando estudiantes…" />
        ) : lista.datos && filas.length === 0 ? (
          <p className="text-sm text-texto-suave">No hay estudiantes con ese filtro.</p>
        ) : (
          <ul aria-label="Estudiantes" className="max-h-80 divide-y divide-borde overflow-y-auto">
            {filas.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => alElegir(e)}
                  className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-2 text-left text-sm hover:bg-primario-suave"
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
        )}
      </div>
    </Dialogo>
  )
}
