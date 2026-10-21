import { Inbox } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import {
  ETIQUETA_TIPO_CASO,
  type CasoRevision,
  type EstadoCaso,
  type TipoCaso,
} from '../../types/correcciones'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { describirCaso } from './reglas'

const POR_PAGINA = 20

const ETIQUETA_ESTADO: Record<EstadoCaso, string> = {
  ABIERTO: 'Abierto',
  RESUELTO: 'Resuelto',
  DESCARTADO: 'Descartado',
}
const TONO: Record<EstadoCaso, 'aviso' | 'exito' | 'neutro'> = {
  ABIERTO: 'aviso',
  RESUELTO: 'exito',
  DESCARTADO: 'neutro',
}

/**
 * Bandeja de casos en revisión (RF-REV-01): situaciones que el sistema no
 * resuelve solo. Se atienden con las pantallas de corrección y se cierran con
 * una resolución auditada. ADMIN y AUXILIAR.
 */
export function CasosRevisionPage() {
  const [estado, setEstado] = useState<EstadoCaso | 'TODOS'>('ABIERTO')
  const [tipo, setTipo] = useState<TipoCaso | ''>('')
  const [pagina, setPagina] = useState(0)
  const [resolviendo, setResolviendo] = useState<CasoRevision | null>(null)
  const [decision, setDecision] = useState<'RESUELTO' | 'DESCARTADO' | ''>('')
  const [mensaje, setMensaje] = useState<string | null>(null)

  const filtros = {
    estado,
    tipo: tipo || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const bandeja = useConsulta(`casos:${JSON.stringify(filtros)}`, (senal) =>
    servicioCorrecciones.casos(filtros, senal),
  )
  const total = bandeja.datos?.total ?? 0

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Inbox className="size-6" aria-hidden="true" />
          Casos en revisión
          {bandeja.datos && bandeja.datos.abiertos > 0 ? (
            <Insignia tono="aviso">{bandeja.datos.abiertos} abierto(s)</Insignia>
          ) : null}
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Situaciones que el sistema no corrige solo para no inventar asistencia. Revisa cada una,
          corrige lo que haga falta (por ejemplo, en Corrección del día o deshaciendo un cierre) y
          ciérrala explicando qué se hizo.
        </p>
      </div>

      <div className="grid gap-4 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as EstadoCaso | 'TODOS')
            setPagina(0)
          }}
        >
          <option value="ABIERTO">Abiertos</option>
          <option value="RESUELTO">Resueltos</option>
          <option value="DESCARTADO">Descartados</option>
          <option value="TODOS">Todos</option>
        </Selector>
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => {
            setTipo(e.target.value as TipoCaso | '')
            setPagina(0)
          }}
        >
          <option value="">Todos los tipos</option>
          {(Object.keys(ETIQUETA_TIPO_CASO) as TipoCaso[]).map((t) => (
            <option key={t} value={t}>
              {ETIQUETA_TIPO_CASO[t]}
            </option>
          ))}
        </Selector>
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {bandeja.error ? <Aviso tipo="error">{bandeja.error}</Aviso> : null}
      {bandeja.cargando && !bandeja.datos ? <Cargando texto="Cargando casos…" /> : null}
      {bandeja.datos && bandeja.datos.filas.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          {estado === 'ABIERTO' ? 'No hay casos pendientes de revisión.' : 'No hay casos.'}
        </p>
      ) : null}
      {bandeja.datos && bandeja.datos.filas.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {bandeja.datos.filas.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO[c.estado]}>{ETIQUETA_ESTADO[c.estado]}</Insignia>
                <span className="font-semibold text-texto">{ETIQUETA_TIPO_CASO[c.tipo]}</span>
                <span className="text-xs text-texto-suave">
                  abierto {instanteLegible(c.creado_en)}
                  {c.creado_por ? ` · ${c.creado_por}` : ''}
                </span>
              </div>
              {c.estudiante ? (
                <p>
                  <Link
                    to={`/estudiantes/${c.estudiante.id}`}
                    className="font-medium text-primario hover:underline"
                  >
                    {c.estudiante.apellidos}, {c.estudiante.nombres}
                  </Link>{' '}
                  <span className="text-texto-suave">
                    · {c.estudiante.codigo}
                    {c.aula ? ` · ${c.aula}` : ''}
                  </span>
                </p>
              ) : c.aula ? (
                <p className="text-texto">{c.aula}</p>
              ) : null}
              <p className="text-texto">{describirCaso(c, fechaLegible)}</p>
              {c.resuelto_en ? (
                <p className="text-xs text-texto-suave">
                  {ETIQUETA_ESTADO[c.estado]} el {instanteLegible(c.resuelto_en)}
                  {c.resuelto_por ? ` por ${c.resuelto_por}` : ''}: {c.resolucion}
                </p>
              ) : null}
              {c.estado === 'ABIERTO' ? (
                <div className="flex justify-end">
                  <Boton
                    variante="secundario"
                    onClick={() => {
                      setDecision('')
                      setResolviendo(c)
                    }}
                  >
                    Cerrar caso
                  </Boton>
                </div>
              ) : null}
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
            Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)}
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

      {resolviendo ? (
        <DialogoMotivo
          abierto
          titulo="Cerrar el caso"
          descripcion={`${ETIQUETA_TIPO_CASO[resolviendo.tipo]}. ${describirCaso(resolviendo, fechaLegible)}`}
          textoBoton="Cerrar caso"
          etiquetaMotivo="Resolución"
          validar={() => (decision ? null : 'Elige si quedó resuelto o se descarta.')}
          ejecutar={(operationId, resolucion) =>
            servicioCorrecciones.resolverCaso(
              operationId,
              resolviendo.id,
              decision as 'RESUELTO' | 'DESCARTADO',
              resolucion,
            )
          }
          alCerrar={() => setResolviendo(null)}
          alCompletar={(c) => {
            setMensaje(`Caso ${ETIQUETA_ESTADO[c.estado].toLowerCase()}.`)
            bandeja.recargar()
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium text-texto">El caso queda</legend>
            <div className="flex flex-wrap gap-2">
              {(['RESUELTO', 'DESCARTADO'] as const).map((d) => (
                <label
                  key={d}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    decision === d ? 'border-primario bg-primario-suave' : 'border-borde'
                  }`}
                >
                  <input
                    type="radio"
                    name="decision-caso"
                    value={d}
                    checked={decision === d}
                    onChange={() => setDecision(d)}
                    className="accent-primario"
                  />
                  {d === 'RESUELTO' ? 'Resuelto (se corrigió)' : 'Descartado (no requería cambios)'}
                </label>
              ))}
            </div>
          </fieldset>
        </DialogoMotivo>
      ) : null}
    </div>
  )
}
