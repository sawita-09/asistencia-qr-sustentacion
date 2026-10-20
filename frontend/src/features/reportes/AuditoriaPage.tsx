import { ScrollText, Search } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes } from '../../services/reportes'
import { hoyIso, instanteLegible } from '../organizacion/formato'

const POR_PAGINA = 25

/**
 * Consulta de auditoría (RF-AUD-01): quién hizo qué, cuándo, con qué motivo y
 * qué cambió. El administrador ve toda la institución; el auxiliar, lo suyo.
 */
export function AuditoriaPage() {
  const [desde, setDesde] = useState(hoyIso())
  const [hasta, setHasta] = useState(hoyIso())
  const [texto, setTexto] = useState('')
  const [accion, setAccion] = useState('')
  const [pagina, setPagina] = useState(0)
  const filtros = {
    desde,
    hasta,
    accion: accion || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const datos = useConsulta(`auditoria:${JSON.stringify(filtros)}`, (senal) =>
    desde && hasta ? servicioReportes.auditoria(filtros, senal) : Promise.resolve(null),
  )
  const total = datos.datos?.total ?? 0

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ScrollText className="size-6" aria-hidden="true" />
          Auditoría
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Registro de cada cambio: quién, cuándo, con qué motivo y qué valores cambiaron.
        </p>
      </div>
      <form
        className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault()
          setAccion(texto.trim())
          setPagina(0)
        }}
      >
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
        />
        <Campo
          etiqueta="Acción (empieza con)"
          icono={Search}
          placeholder="Por ejemplo: asistencia. o cierre_mensual"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        <Boton type="submit" variante="secundario">
          Filtrar
        </Boton>
      </form>
      {datos.error ? <Aviso tipo="error">{datos.error}</Aviso> : null}
      {datos.cargando && !datos.datos ? <Cargando texto="Cargando…" /> : null}
      {datos.datos && datos.datos.filas.length === 0 ? (
        <p className="text-sm text-texto-suave">No hay registros con esos filtros.</p>
      ) : null}
      {datos.datos && datos.datos.filas.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {datos.datos.filas.map((f) => (
            <li key={f.id} className="rounded-lg border border-borde bg-superficie p-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-xs text-texto-suave">
                  {instanteLegible(f.ocurrido_en)}
                </span>
                <span className="font-semibold text-texto">{f.accion}</span>
                <span className="text-texto-suave">
                  {f.tipo_actor === 'SISTEMA' ? `Sistema (${f.actor})` : f.actor}
                </span>
              </div>
              {f.motivo ? <p className="mt-1 text-texto">Motivo: {f.motivo}</p> : null}
              <details className="mt-1">
                <summary className="cursor-pointer text-xs text-primario">Ver detalle</summary>
                <dl className="mt-2 grid gap-1 text-xs text-texto-suave">
                  <div>
                    <dt className="inline font-medium">Entidad: </dt>
                    <dd className="inline">
                      {f.entidad}
                      {f.entidad_id ? ` · ${f.entidad_id}` : ''}
                    </dd>
                  </div>
                  {f.request_id ? (
                    <div>
                      <dt className="inline font-medium">Código de seguimiento: </dt>
                      <dd className="inline font-mono">{f.request_id}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt className="font-medium">Antes</dt>
                    <dd>
                      <pre className="overflow-x-auto rounded bg-fondo p-2">
                        {JSON.stringify(f.antes, null, 2) ?? '—'}
                      </pre>
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium">Después</dt>
                    <dd>
                      <pre className="overflow-x-auto rounded bg-fondo p-2">
                        {JSON.stringify(f.despues, null, 2) ?? '—'}
                      </pre>
                    </dd>
                  </div>
                </dl>
              </details>
            </li>
          ))}
        </ul>
      ) : null}
      {total > POR_PAGINA ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Páginas">
          <Boton
            variante="secundario"
            disabled={pagina === 0}
            onClick={() => setPagina((p) => p - 1)}
          >
            Anterior
          </Boton>
          <span className="text-texto-suave">
            Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)} · {total} registro(s)
          </span>
          <Boton
            variante="secundario"
            disabled={(pagina + 1) * POR_PAGINA >= total}
            onClick={() => setPagina((p) => p + 1)}
          >
            Siguiente
          </Boton>
        </nav>
      ) : null}
    </div>
  )
}
