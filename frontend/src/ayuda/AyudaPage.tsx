import { ArrowLeft, BookOpen, Footprints, Printer } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'

import { useCuenta } from '../auth/contexto'
import { Aviso } from '../components/Aviso'
import { Boton } from '../components/Boton'
import { contenidoDeCapitulo } from './contenido'
import { GRUPOS_AYUDA, capitulosVisibles, type Capitulo } from './indice'
import { Markdown } from './Markdown'
import { relanzarRecorridos } from './recorridos'

type Base = '/ayuda' | '/familia/ayuda'

/** Índice de capítulos agrupado como el menú (solo los grupos con algo que mostrar). */
export function IndiceAyuda({ capitulos, base }: { capitulos: Capitulo[]; base: string }) {
  return (
    <div className="flex flex-col gap-5">
      {GRUPOS_AYUDA.map((grupo) => {
        const del = capitulos.filter((c) => c.grupo === grupo)
        if (del.length === 0) return null
        return (
          <section key={grupo} className="rounded-xl border border-borde bg-superficie p-4">
            <h2 className="text-sm font-semibold tracking-wide text-texto-suave uppercase">
              {grupo}
            </h2>
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {del.map((c) => (
                <li key={c.id}>
                  <Link
                    to={`${base}/${c.id}`}
                    className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-texto hover:bg-primario-suave"
                  >
                    <BookOpen className="size-4 shrink-0 text-primario" aria-hidden="true" />
                    {c.titulo}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

/** Un capítulo o el aviso de que no existe (o no se puede ver). */
export function LecturaCapitulo({
  capitulo,
  base,
  textoVolver,
}: {
  capitulo: Capitulo | undefined
  base: string
  textoVolver: string
}) {
  if (!capitulo) {
    return (
      <div className="flex flex-col gap-4">
        <Aviso tipo="error">No encontramos ese capítulo de la ayuda.</Aviso>
        <Link to={base} className="text-sm font-medium text-primario hover:underline">
          Ir al índice de la ayuda
        </Link>
      </div>
    )
  }
  return (
    <article className="flex flex-col gap-4">
      <Link
        to={base}
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {textoVolver}
      </Link>
      <div className="rounded-xl border border-borde bg-superficie p-5 md:p-6">
        <Markdown texto={contenidoDeCapitulo(capitulo.id)} />
      </div>
    </article>
  )
}

/** Ayuda con sesión: `base` (índice) y `base/:id` (capítulo), del personal o de la familia. */
export function AyudaPage({ base }: { base: Base }) {
  const cuenta = useCuenta()
  const { id } = useParams()
  const navegar = useNavigate()
  const capitulos = capitulosVisibles(cuenta)

  if (id !== undefined) {
    return (
      <div className="mx-auto max-w-3xl">
        <LecturaCapitulo
          capitulo={capitulos.find((c) => c.id === id)}
          base={base}
          textoVolver="Volver al índice de la ayuda"
        />
      </div>
    )
  }
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4">
      <header>
        <h1 className="text-2xl font-semibold text-texto">Ayuda</h1>
        <p className="mt-1 text-sm text-texto-suave">
          Un capítulo por pantalla. En cualquier pantalla, el botón «?» de la barra superior abre el
          suyo.
        </p>
      </header>
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm">
        <Footprints className="size-5 shrink-0 text-primario" aria-hidden="true" />
        <p className="flex-1 text-texto-suave">
          ¿Recién empiezas? El recorrido señala dónde está cada cosa y por dónde empezar.
        </p>
        <Boton
          variante="secundario"
          onClick={() => {
            relanzarRecorridos(cuenta)
            navegar(base === '/ayuda' ? '/' : '/familia')
          }}
        >
          Ver el recorrido otra vez
        </Boton>
      </div>
      <IndiceAyuda capitulos={capitulos} base={base} />
      <p className="text-sm text-texto-suave">
        <Link
          to={`${base}/manual`}
          className="inline-flex items-center gap-1 font-medium text-primario hover:underline"
        >
          <Printer className="size-4" aria-hidden="true" />
          Manual completo para imprimir o guardar como PDF
        </Link>
      </p>
    </div>
  )
}
