import { Bell } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Aviso as AvisoEstado } from '../../components/Aviso'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { ErrorApi } from '../../services/api'
import { servicioMensual } from '../../services/mensual'
import { instanteLegible } from '../organizacion/formato'
import { avisarAvisosLeidos, sinLeerDe } from './leidos'

/**
 * Bandeja de avisos internos de la cuenta (RF-MES-05). Cualquier personal ve los suyos. Al
 * entrar, los avisos sin leer que la lista muestra quedan leídos (N-222); siguen marcados como
 * «Nuevo» hasta salir de la pantalla, para distinguirlos.
 */
export function AvisosPage() {
  const [soloNoLeidos, setSoloNoLeidos] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const avisos = useConsulta(`avisos:${soloNoLeidos}`, (senal) =>
    servicioMensual.avisos(soloNoLeidos, senal),
  )

  // N-222: lo que se muestra queda leído. La lista no se vuelve a pedir, para que con «Solo los
  // no leídos» no desaparezca delante de quien la está leyendo.
  const [recienLeidos, setRecienLeidos] = useState<ReadonlySet<string>>(new Set())
  const intentados = useRef(new Set<string>())
  const { datos, cargando } = avisos
  useEffect(() => {
    if (cargando || !datos) return
    const ids = sinLeerDe(datos.avisos, intentados.current)
    if (ids.length === 0) return
    ids.forEach((id) => intentados.current.add(id))
    servicioMensual.marcarLeidos(ids).then(
      () => {
        setRecienLeidos((previos) => new Set([...previos, ...ids]))
        avisarAvisosLeidos()
      },
      (e: unknown) =>
        setError(e instanceof ErrorApi ? e.message : 'No se pudieron marcar los avisos.'),
    )
  }, [cargando, datos])

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Bell className="size-6" aria-hidden="true" />
            Avisos
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Avisos del sistema para tu cuenta, por ejemplo cuando se cierra un mes. Al abrir esta
            pantalla o la campana, los avisos nuevos quedan como leídos.
          </p>
        </div>
        <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm whitespace-nowrap text-texto">
          <input
            type="checkbox"
            checked={soloNoLeidos}
            onChange={(e) => setSoloNoLeidos(e.target.checked)}
            className="size-5 accent-primario"
          />
          Solo los no leídos
        </label>
      </div>
      {error ? <AvisoEstado tipo="error">{error}</AvisoEstado> : null}
      {avisos.error ? <AvisoEstado tipo="error">{avisos.error}</AvisoEstado> : null}
      {avisos.cargando && !avisos.datos ? <Cargando texto="Cargando avisos…" /> : null}
      {avisos.datos && avisos.datos.avisos.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          No tienes avisos{soloNoLeidos ? ' sin leer' : ''}.
        </p>
      ) : null}
      {avisos.datos && avisos.datos.avisos.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {avisos.datos.avisos.map((a) => {
            const nuevo = !a.leido_en || recienLeidos.has(a.id)
            return (
              <li
                key={a.id}
                className={`flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
                  nuevo ? 'border-primario bg-primario-suave' : 'border-borde bg-superficie'
                }`}
              >
                <div>
                  <p className={nuevo ? 'font-semibold text-texto' : 'text-texto'}>{a.titulo}</p>
                  <p className="text-xs text-texto-suave">{instanteLegible(a.creado_en)}</p>
                </div>
                {nuevo ? (
                  <span className="text-xs font-semibold text-primario">Nuevo</span>
                ) : (
                  <span className="text-xs text-texto-suave">Leído</span>
                )}
              </li>
            )
          })}
        </ul>
      ) : null}
    </div>
  )
}
