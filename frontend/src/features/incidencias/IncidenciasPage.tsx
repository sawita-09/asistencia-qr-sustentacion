import { MessageSquareWarning, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../../hooks/useConsulta'
import { servicioIncidencias } from '../../services/incidencias'
import {
  ETIQUETA_ESTADO_INCIDENCIA,
  ETIQUETA_VISTA,
  type EstadoIncidencia,
  type Incidencia,
  type ResultadoIncidencia,
  type VistaIncidencias,
} from '../../types/incidencias'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible } from '../organizacion/formato'
import { DialogoIncidencia } from './DialogoIncidencia'
import { TONO_ESTADO } from './reglas'

/**
 * Incidencias docentes (§6.12): el docente reporta y sigue sus casos; el
 * auxiliar atiende los que recibe; el administrador ve todos y reasigna
 * (matriz §5). Las acciones de cada caso las indica el servidor.
 */
export function IncidenciasPage() {
  const { roles } = useCuenta()
  const vistas = (
    [
      ['TODAS', 'ADMIN'],
      ['RECIBIDAS', 'AUXILIAR'],
      ['PROPIAS', 'DOCENTE'],
    ] as const
  )
    .filter(([, rol]) => tieneAlgunRol(roles, [rol]))
    .map(([vista]) => vista)
  const esDocente = tieneAlgunRol(roles, ['DOCENTE'])
  const [vista, setVista] = useState<VistaIncidencias>(vistas[0] ?? 'PROPIAS')
  const [estado, setEstado] = useState<EstadoIncidencia | ''>('')
  const [nueva, setNueva] = useState(false)
  const [asumiendo, setAsumiendo] = useState<Incidencia | null>(null)
  const [mensaje, setMensaje] = useState<{ tipo: 'exito' | 'aviso'; texto: string } | null>(null)

  const filtros = { vista, estado: estado || undefined }
  const lista = useConsulta(
    `incidencias:${vista}|${estado}`,
    (senal) => servicioIncidencias.listar(filtros, senal),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const incidencias = lista.datos?.incidencias ?? []

  function creada(resultado: ResultadoIncidencia) {
    const avisos = resultado.advertencias.map((a) => a.mensaje).join(' ')
    setMensaje(
      avisos
        ? { tipo: 'aviso', texto: `Incidencia enviada. Posible duplicado: ${avisos}` }
        : { tipo: 'exito', texto: 'Incidencia enviada a los auxiliares.' },
    )
    if (vista !== 'PROPIAS' && vistas.includes('PROPIAS')) setVista('PROPIAS')
    lista.recargar()
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <MessageSquareWarning className="size-6" aria-hidden="true" />
            Incidencias
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Situaciones que un docente comunica a los auxiliares. No cambian la asistencia ni se
            envían a las familias.
          </p>
        </div>
        {esDocente ? (
          <Boton onClick={() => setNueva(true)} className="shrink-0">
            <Plus className="size-4" aria-hidden="true" />
            Reportar incidencia
          </Boton>
        ) : null}
      </div>

      <div className="grid gap-4 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
        {vistas.length > 1 ? (
          <Selector
            etiqueta="Ver"
            value={vista}
            onChange={(e) => setVista(e.target.value as VistaIncidencias)}
          >
            {vistas.map((v) => (
              <option key={v} value={v}>
                {ETIQUETA_VISTA[v]}
              </option>
            ))}
          </Selector>
        ) : null}
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) => setEstado(e.target.value as EstadoIncidencia | '')}
        >
          <option value="">Todos</option>
          {(Object.keys(ETIQUETA_ESTADO_INCIDENCIA) as EstadoIncidencia[]).map((e) => (
            <option key={e} value={e}>
              {ETIQUETA_ESTADO_INCIDENCIA[e]}
            </option>
          ))}
        </Selector>
      </div>

      {mensaje ? <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso> : null}
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando incidencias…" /> : null}
      {lista.datos && incidencias.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          No hay incidencias{estado ? ' con ese estado' : ''}.
        </p>
      ) : null}

      {incidencias.length > 0 ? (
        <ul className="flex flex-col gap-3" aria-label="Incidencias">
          {incidencias.map((i) => (
            <li
              key={i.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO_ESTADO[i.estado]}>
                  {ETIQUETA_ESTADO_INCIDENCIA[i.estado]}
                </Insignia>
                <span className="font-semibold text-texto">
                  {i.aula.nombre} · {i.curso}
                </span>
                <span className="text-xs text-texto-suave">
                  {fechaLegible(i.fecha)}, {i.hora.slice(0, 5)}
                </span>
              </div>
              <p className="text-texto">
                {i.estudiantes.map((e) => `${e.apellidos}, ${e.nombres}`).join(' · ')}
              </p>
              <p className="line-clamp-2 whitespace-pre-line text-texto-suave">{i.observacion}</p>
              <p className="text-xs text-texto-suave">
                {vista !== 'PROPIAS' ? `Reporta: ${i.autor.nombre ?? '—'}` : null}
                {vista !== 'PROPIAS' && i.responsable ? ' · ' : null}
                {i.responsable ? `Responsable: ${i.responsable.nombre ?? '—'}` : null}
              </p>
              <div className="flex flex-wrap justify-end gap-2">
                {i.acciones?.asumir ? (
                  <Boton variante="secundario" onClick={() => setAsumiendo(i)}>
                    Asumir
                  </Boton>
                ) : null}
                <Link
                  to={`/incidencias/${i.id}`}
                  className="inline-flex min-h-10 items-center rounded-lg px-3 text-sm font-medium text-primario hover:underline"
                >
                  Ver detalle
                </Link>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {nueva ? <DialogoIncidencia alCerrar={() => setNueva(false)} alCompletar={creada} /> : null}
      {asumiendo ? (
        <DialogoMotivo
          abierto
          titulo="Asumir la incidencia"
          descripcion={`${asumiendo.aula.nombre} · ${asumiendo.curso}. Pasarás a ser el único responsable de atenderla y resolverla.`}
          textoBoton="Asumir"
          requiereMotivo={false}
          ejecutar={(operationId) => servicioIncidencias.asumir(operationId, asumiendo.id)}
          alCerrar={() => {
            setAsumiendo(null)
            lista.recargar()
          }}
          alCompletar={() => setMensaje({ tipo: 'exito', texto: 'Asumiste la incidencia.' })}
        />
      ) : null}
    </div>
  )
}
