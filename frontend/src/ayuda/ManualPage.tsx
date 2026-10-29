import { Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router'

import { useSesion } from '../auth/contexto'
import { Boton } from '../components/Boton'
import { Escudo } from '../components/Escudo'
import { Selector } from '../components/Selector'
import { useConsulta } from '../hooks/useConsulta'
import { servicioOrganizacion } from '../services/organizacion'
import { contenidoDeCapitulo } from './contenido'
import { GRUPOS_AYUDA, capitulosVisibles, type Capitulo } from './indice'
import { ETIQUETA_PERFIL, capitulosDelManual, perfilDelManual, type PerfilManual } from './manual'
import { Markdown } from './Markdown'

type Props = { modo: 'personal' | 'familia' | 'publico' }

/** Nombre que muestra la aplicación cuando no hay datos de Configuración → Institución. */
const NOMBRE_FIJO = 'I. E. N.º 88021 «Alfonso Ugarte»'

/**
 * Manual de uso completo, pensado para imprimir o guardar como PDF (RF-AYU-04, N-189):
 * portada, índice y todos los capítulos del perfil, con sus capturas. El script
 * `e2e/capturas/manual.ts` genera los PDF de cada perfil con la misma página.
 */
export function ManualPage({ modo }: Props) {
  const { sesion } = useSesion()
  const cuenta = sesion.estado === 'autenticado' ? sesion.cuenta : null
  const [parametros, setParametros] = useSearchParams()
  const { pathname } = useLocation()
  const perfil = modo === 'personal' ? perfilDelManual(cuenta, parametros.get('rol')) : 'familia'
  const esAdmin = modo === 'personal' && cuenta?.roles.includes('ADMIN') === true
  const capitulos = modo === 'publico' ? capitulosVisibles(null) : capitulosDelManual(perfil)
  // Solo el personal puede leer la institución; la familia y el público usan el nombre fijo.
  const institucion = useConsulta(`manual-institucion:${modo}`, (senal) =>
    modo === 'personal' ? servicioOrganizacion.consultarInstitucion(senal) : Promise.resolve(null),
  )
  const datos = institucion.datos
  const base = pathname.replace(/\/manual$/, '')
  // La fecha de generación se fija al abrir la página (no cambia en cada render).
  const [generado] = useState(() =>
    new Intl.DateTimeFormat('es-PE', { dateStyle: 'long' }).format(new Date()),
  )

  return (
    <div className="manual mx-auto flex max-w-3xl flex-col gap-8">
      {/* Barra solo en pantalla: no se imprime. */}
      <div className="no-imprimir flex flex-wrap items-center gap-3 rounded-xl border border-borde bg-superficie p-4">
        <Link to={base} className="text-sm font-medium text-primario hover:underline">
          ← Volver a la ayuda
        </Link>
        <div className="ml-auto flex flex-wrap items-center gap-3">
          {esAdmin ? (
            <Selector
              etiqueta="Perfil del manual"
              value={perfil}
              onChange={(e) => setParametros({ rol: e.target.value })}
            >
              {(Object.keys(ETIQUETA_PERFIL) as PerfilManual[]).map((p) => (
                <option key={p} value={p}>
                  {ETIQUETA_PERFIL[p]}
                </option>
              ))}
            </Selector>
          ) : null}
          <Boton onClick={() => window.print()}>
            <Printer className="size-4" aria-hidden="true" />
            Imprimir o guardar como PDF
          </Boton>
        </div>
      </div>

      <header className="portada flex flex-col items-center gap-3 py-10 text-center">
        <Escudo className="size-28" />
        <p className="text-sm font-semibold tracking-wide text-texto-suave uppercase">
          Sistema de asistencia QR
        </p>
        <h1 className="text-3xl font-bold text-texto">Manual de uso</h1>
        <p className="perfil text-lg font-semibold text-texto">{ETIQUETA_PERFIL[perfil]}</p>
        <div className="mt-4 text-sm text-texto">
          {datos ? (
            <>
              <p className="font-semibold">
                I. E. N.º {datos.numero_ie} «<span>{datos.nombre_ie}</span>»
              </p>
              <p>
                Código modular <span>{datos.codigo_modular}</span> · {datos.nivel} · {datos.gestion}
              </p>
              {/* Los nombres ya traen «UGEL …» y «DRE …» tal como están en Configuración. */}
              <p>
                {datos.ugel_nombre} · {datos.dre_nombre}
              </p>
              <p>
                {datos.distrito}, {datos.provincia}, {datos.departamento}
              </p>
            </>
          ) : (
            <p className="font-semibold">{NOMBRE_FIJO}</p>
          )}
        </div>
        <p className="mt-6 text-xs text-texto-suave">
          Generado el {generado}. Las pantallas de ejemplo muestran datos ficticios.
        </p>
      </header>

      <nav
        aria-label="Índice"
        className="salto-antes rounded-xl border border-borde bg-superficie p-5"
      >
        <h2 className="text-lg font-semibold text-texto">Índice</h2>
        <ol className="mt-3 columns-2 gap-6 text-sm">
          {GRUPOS_AYUDA.map((grupo) => {
            const del = capitulos.filter((c) => c.grupo === grupo)
            if (del.length === 0) return null
            return (
              <li key={grupo} className="mb-3 break-inside-avoid">
                <p className="font-semibold text-texto-suave uppercase">{grupo}</p>
                <ol className="list-decimal pl-5">
                  {del.map((c) => (
                    <li key={c.id}>
                      <a href={`#capitulo-${c.id}`} className="text-primario hover:underline">
                        {c.titulo}
                      </a>
                    </li>
                  ))}
                </ol>
              </li>
            )
          })}
        </ol>
      </nav>

      {GRUPOS_AYUDA.map((grupo) => {
        const del = capitulos.filter((c) => c.grupo === grupo)
        if (del.length === 0) return null
        return (
          <section key={grupo} aria-label={grupo} className="salto-antes flex flex-col gap-6">
            <p className="grupo border-b-2 border-primario pb-1 text-sm font-semibold tracking-wide text-primario uppercase">
              {grupo}
            </p>
            {del.map((c) => (
              <Capitulo key={c.id} capitulo={c} />
            ))}
          </section>
        )
      })}
    </div>
  )
}

/** Un capítulo del manual: su Markdown, con el título como sección de nivel 2. */
function Capitulo({ capitulo }: { capitulo: Capitulo }) {
  // El Markdown trae el título como h1: aquí cada capítulo es una sección (h2) del manual.
  const texto = contenidoDeCapitulo(capitulo.id).replace(/^# .*\n/, '')
  return (
    <article
      id={`capitulo-${capitulo.id}`}
      className="capitulo flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-5"
    >
      <h2 className="text-xl font-semibold text-texto">{capitulo.titulo}</h2>
      <Markdown texto={texto} imagenesInmediatas />
    </article>
  )
}
