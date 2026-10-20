import { Bell } from 'lucide-react'
import { useState } from 'react'

import { Aviso as AvisoEstado } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { ErrorApi } from '../../services/api'
import { servicioMensual } from '../../services/mensual'
import { instanteLegible } from '../organizacion/formato'

/** Bandeja de avisos internos de la cuenta (RF-MES-05). Cualquier personal ve los suyos. */
export function AvisosPage() {
  const [soloNoLeidos, setSoloNoLeidos] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const avisos = useConsulta(`avisos:${soloNoLeidos}`, (senal) =>
    servicioMensual.avisos(soloNoLeidos, senal),
  )

  async function marcar(id: string) {
    setError(null)
    try {
      await servicioMensual.marcarLeido(id)
      avisos.recargar()
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo marcar el aviso.')
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Bell className="size-6" aria-hidden="true" />
            Avisos
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Avisos del sistema para tu cuenta, por ejemplo cuando se cierra un mes.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-texto">
          <input
            type="checkbox"
            checked={soloNoLeidos}
            onChange={(e) => setSoloNoLeidos(e.target.checked)}
            className="accent-primario"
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
          {avisos.datos.avisos.map((a) => (
            <li
              key={a.id}
              className={`flex flex-col gap-2 rounded-lg border p-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
                a.leido_en ? 'border-borde bg-superficie' : 'border-primario bg-primario-suave'
              }`}
            >
              <div>
                <p className={a.leido_en ? 'text-texto' : 'font-semibold text-texto'}>{a.titulo}</p>
                <p className="text-xs text-texto-suave">{instanteLegible(a.creado_en)}</p>
              </div>
              {a.leido_en ? (
                <span className="text-xs text-texto-suave">Leído</span>
              ) : (
                <Boton variante="secundario" onClick={() => marcar(a.id)}>
                  Marcar como leído
                </Boton>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
