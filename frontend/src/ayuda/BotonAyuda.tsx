import { CircleHelp } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'

import { Boton } from '../components/Boton'
import { Dialogo } from '../components/Dialogo'
import { contenidoDeCapitulo } from './contenido'
import { capituloDeRuta } from './indice'
import { Markdown } from './Markdown'
import { RecorridoGuiado } from './RecorridoGuiado'
import { pasosVisibles, type PasoRecorrido } from './recorridos'
import { recorridoDePantalla } from './recorridosPantalla'

const CLASE =
  'inline-flex size-11 items-center justify-center rounded-full bg-primario-suave text-primario hover:bg-borde'

/**
 * Botón «?» de la barra superior (RF-AYU-01): abre el capítulo de la pantalla actual sin
 * salir de ella. Si la pantalla no tiene capítulo (la propia ayuda), lleva al índice.
 */
export function BotonAyuda({ base }: { base: '/ayuda' | '/familia/ayuda' }) {
  const { pathname } = useLocation()
  const [abierto, setAbierto] = useState(false)
  // Los pasos del recorrido en marcha (sin los opcionales cuya zona no está en la pantalla).
  const [recorriendo, setRecorriendo] = useState<PasoRecorrido[] | null>(null)
  const capitulo = capituloDeRuta(pathname)
  // Nivel 2 (N-188): solo las pantallas clave tienen recorrido propio, a demanda.
  const recorrido = recorridoDePantalla(pathname)
  const [parametros, setParametros] = useSearchParams()
  const pedido = parametros.get('recorrido') === '1'

  // El asistente puede abrir una pantalla con «?recorrido=1» («Mostrarme en la pantalla»): el
  // recorrido empieza solo, un momento después de que la pantalla dibuje sus zonas.
  useEffect(() => {
    if (!pedido) return
    const temporizador = window.setTimeout(() => {
      if (recorrido) setRecorriendo(pasosVisibles(recorrido))
      setParametros(
        (actuales) => {
          const siguientes = new URLSearchParams(actuales)
          siguientes.delete('recorrido')
          return siguientes
        },
        { replace: true },
      )
    }, 400)
    return () => window.clearTimeout(temporizador)
  }, [pedido, recorrido, setParametros])

  if (!capitulo) {
    return (
      <Link to={base} aria-label="Ayuda" title="Ayuda" className={CLASE} data-ayuda="ayuda">
        <CircleHelp className="size-5" aria-hidden="true" />
      </Link>
    )
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Ayuda de esta pantalla"
        title="Ayuda de esta pantalla"
        className={CLASE}
        data-ayuda="ayuda"
      >
        <CircleHelp className="size-5" aria-hidden="true" />
      </button>
      {recorriendo ? (
        <RecorridoGuiado
          pasos={recorriendo}
          alTerminar={() => setRecorriendo(null)}
          alCerrar={() => setRecorriendo(null)}
        />
      ) : null}
      <Dialogo abierto={abierto} titulo="Ayuda" alCerrar={() => setAbierto(false)} amplio>
        {recorrido ? (
          <div className="flex flex-wrap items-center gap-3 rounded-lg bg-primario-suave p-3 text-sm">
            <p className="flex-1 text-texto">
              ¿Prefieres que te la muestre? El recorrido señala cada zona de esta pantalla.
            </p>
            <Boton
              onClick={() => {
                setAbierto(false)
                setRecorriendo(pasosVisibles(recorrido))
              }}
            >
              Recorrer esta pantalla
            </Boton>
          </div>
        ) : null}
        {/* El título del capítulo lo pone el Markdown (su primera línea). */}
        <div className="max-h-[70vh] overflow-y-auto">
          <Markdown texto={contenidoDeCapitulo(capitulo.id)} />
        </div>
        <Link
          to={`${base}/${capitulo.id}`}
          onClick={() => setAbierto(false)}
          className="self-start text-sm font-medium text-primario hover:underline"
        >
          Ver en la página de ayuda
        </Link>
      </Dialogo>
    </>
  )
}
